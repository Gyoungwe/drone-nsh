import { cleanup, effect, Image, Scroll, signal, Text, untracked, View, WebView, type WebViewRef } from "nsh";
import { actionError } from "../../i18n/feedback";
import { HorizonStreamBar } from "../../motion";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";
import { buildSinglePageSelectionScript, parseWebViewMessage } from "./reader-pdf-perf";
import { lt } from "./strings";
import {
  buildWebElementPickerInjectedJs,
  parseWebElementPickerMessage,
  type PickedWebElement,
  type WebViewContextMenuPayload,
} from "./webview-element-picker";

export type ArtifactPreviewKind = "pdf" | "html" | "mermaid";

export interface LazyArtifactWebViewHandle {
  readonly injectJavaScript: (js: string) => void;
}

export interface LazyArtifactWebViewProps {
  /** Strictly controls `<WebView>` lifecycle: `false` mounts 0 WebView nodes. */
  open: boolean;
  pdfHtml?: string;
  /** Optional zoom factor (e.g. "0.75", "1", "fit", "1.25", "1.5") applied to rendered HTML. */
  zoom?: string;
  /** Optional search highlight term injected into the rendered HTML. */
  highlightQuery?: string;
  onPassage?: (text: string) => void;
  /** Called when continuous-mode viewport scroll detects a new visible page. */
  onVisiblePageChange?: (page: number) => void;
  /** Generic bridge JS injected on ready/update (reusable by Literature Reader & Slide Studio). */
  extraBridgeJs?: string;
  onBridgeMessage?: (msg: unknown) => void;
  onReady?: (handle: LazyArtifactWebViewHandle) => void;
  title?: string;
  kind?: ArtifactPreviewKind;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpen?: () => void;
  onClose: () => void;
  openButtonLabel?: string;
  hideHeader?: boolean;
  fillHeight?: boolean;
  height?: number;
  dragShieldActive?: boolean;
  enableElementPicker?: boolean;
  elementPickerActive?: boolean;
  onElementPicked?: (element: PickedWebElement) => void;
  onWebContextMenu?: (pos: WebViewContextMenuPayload) => void;
  testID?: string;
}

export function isLocalPdf(kind: string, path: string) {
  return kind === "pdf" && /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) && /\.pdf$/i.test(path);
}

/**
 * Generates an XSS-safe inline script that highlights `query` across text nodes using DOM APIs only.
 */
export function buildHighlightScript(rawQuery: string): string {
  const query = rawQuery.trim();
  if (!query) return "";
  const safeJson = JSON.stringify(query).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<script>(function(){var q=${safeJson};if(!q||!document.body)return;var old=document.querySelectorAll('mark[data-drone-hl="1"]');for(var i=0;i<old.length;i++){var om=old[i],op=om.parentNode;if(op){op.replaceChild(document.createTextNode(om.textContent||""),om);op.normalize();}}var re=new RegExp(q.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),"gi");var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);var nodes=[];while(w.nextNode())nodes.push(w.currentNode);nodes.forEach(function(n){var p=n.parentElement;if(!p||(p.closest&&p.closest("script,style,noscript,textarea,title,mark"))||p.tagName==="SCRIPT"||p.tagName==="STYLE"||p.tagName==="NOSCRIPT"||p.tagName==="TEXTAREA"||p.tagName==="TITLE"||p.tagName==="MARK")return;var txt=n.nodeValue||"";re.lastIndex=0;if(!re.test(txt))return;re.lastIndex=0;var frag=document.createDocumentFragment();var last=0;var m;while((m=re.exec(txt))!==null){if(m[0].length===0){re.lastIndex++;continue;}if(m.index>last)frag.appendChild(document.createTextNode(txt.slice(last,m.index)));var mark=document.createElement("mark");mark.setAttribute("data-drone-hl","1");mark.style.cssText="background:#FDE68A;color:#111;padding:0 2px;border-radius:2px";mark.textContent=m[0];frag.appendChild(mark);last=m.index+m[0].length;}if(last<txt.length)frag.appendChild(document.createTextNode(txt.slice(last)));n.parentNode.replaceChild(frag,n);});var first=document.querySelector('mark[data-drone-hl="1"]');if(first&&first.scrollIntoView)first.scrollIntoView({block:"center"});})();</script>`;
}

function insertBeforeLastTag(html: string, closingTag: string, snippet: string): string {
  const idx = html.toLowerCase().lastIndexOf(closingTag.toLowerCase());
  if (idx === -1) return closingTag === "</head>" ? `${snippet}${html}` : `${html}${snippet}`;
  return `${html.slice(0, idx)}${snippet}${html.slice(idx)}`;
}

/**
 * Safely injects validated zoom CSS and XSS-hardened search highlight script into preview HTML.
 * Annotations are no longer re-stitched into HTML; they hot-update via `injectJavaScript`.
 */
export function decoratePreviewHtml(
  raw: string | undefined,
  options: {
    kind?: ArtifactPreviewKind;
    zoom?: string;
    highlightQuery?: string;
    disableSelectionBridge?: boolean;
  },
): string | undefined {
  if (!raw) return undefined;
  const allowScripts = options.kind !== "html";
  const isContinuousShell = raw.includes("data-drone-continuous") || raw.includes("drone-page-tpl");
  let zoomStyle = "";
  if (!isContinuousShell) {
    if (options.zoom === "fit") {
      zoomStyle = `.page{box-sizing:border-box !important;max-width:none !important;width:calc(100% - 24px) !important;padding:32px 36px 44px !important;}`;
    } else if (options.zoom && options.zoom !== "1" && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(options.zoom)) {
      const parsed = Number(options.zoom);
      if (Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 5) {
        zoomStyle = `body{zoom:${parsed};}`;
      }
    }
  }
  const highlightScript =
    allowScripts && !isContinuousShell && options.highlightQuery?.trim()
      ? buildHighlightScript(options.highlightQuery)
      : "";
  const selectionBridge =
    allowScripts && !isContinuousShell && !options.disableSelectionBridge
      ? buildSinglePageSelectionScript()
      : "";
  if (!zoomStyle && !highlightScript && !selectionBridge) return raw;
  let html = raw;
  if (zoomStyle) html = insertBeforeLastTag(html, "</head>", `<style>${zoomStyle}</style>`);
  if (highlightScript) html = insertBeforeLastTag(html, "</body>", highlightScript);
  if (selectionBridge) html = insertBeforeLastTag(html, "</body>", selectionBridge);
  return html;
}

function tryParseBridgePayload(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try { return JSON.parse(trimmed); } catch { return raw; }
  }
  return raw;
}

export function createWebViewReadyController(notify: () => void) {
  let fallbackFired = false;
  let realLoadFired = false;
  return {
    reset: () => { fallbackFired = false; realLoadFired = false; },
    notifyFallback: () => { if (!fallbackFired && !realLoadFired) { fallbackFired = true; notify(); } },
    notifyRealLoad: () => { if (!realLoadFired) { realLoadFired = true; notify(); } },
  };
}

export function LazyArtifactWebView(props: LazyArtifactWebViewProps) {
  const loadState = signal<"loading" | "ready" | "error">("loading");
  const webError = signal<string | null>(null);
  let webViewRef: WebViewRef | undefined;
  let prevOpen: boolean | undefined;
  let prevPdfHtml: string | undefined;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let lastInjectedExtraBridgeJs: string | undefined;
  const pickerToken = `pk_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;

  const handle: LazyArtifactWebViewHandle = {
    injectJavaScript: (js: string) => {
      if (js) webViewRef?.injectJavaScript(js);
    },
  };
  const readyCtrl = createWebViewReadyController(() => props.onReady?.(handle));

  const clearReadyTimer = () => {
    if (readyTimer !== undefined) { clearTimeout(readyTimer); readyTimer = undefined; }
  };

  const buildPickerJs = (active: boolean): string => {
    const p = palette();
    return buildWebElementPickerInjectedJs({
      active, accentColor: p.primary, surfaceColor: p.popover,
      inkColor: p.ink, borderColor: p.borderStrong, token: pickerToken,
    });
  };

  const syncBridgesAndReady = (source: "fallback" | "load") => {
    if (props.kind === "html" && props.enableElementPicker) {
      webViewRef?.injectJavaScript(buildPickerJs(untracked(() => Boolean(props.elementPickerActive))));
    }
    const extra = untracked(() => props.extraBridgeJs);
    if (extra && extra !== lastInjectedExtraBridgeJs) { lastInjectedExtraBridgeJs = extra; webViewRef?.injectJavaScript(extra); }
    if (source === "fallback") readyCtrl.notifyFallback();
    else readyCtrl.notifyRealLoad();
  };

  const scheduleInlineReady = (expectedHtml: string | undefined) => {
    clearReadyTimer();
    if (!expectedHtml) return;
    readyTimer = setTimeout(() => {
      readyTimer = undefined;
      if (loadState() === "loading" && prevOpen && prevPdfHtml === expectedHtml) {
        loadState.set("ready");
        syncBridgesAndReady("fallback");
      }
    }, 120);
  };

  effect(() => {
    const open = props.open;
    const html = props.pdfHtml;
    if (open === prevOpen && html === prevPdfHtml) return;
    const isInitial = prevOpen === undefined;
    prevOpen = open; prevPdfHtml = html;
    readyCtrl.reset(); lastInjectedExtraBridgeJs = undefined;
    if (!isInitial) {
      queueMicrotask(() => {
        if (prevOpen === open && prevPdfHtml === html) { loadState.set("loading"); webError.set(null); }
      });
    }
    if (open && html) scheduleInlineReady(html);
    else clearReadyTimer();
    cleanup(clearReadyTimer);
  });

  effect(() => {
    const active = Boolean(props.elementPickerActive);
    const enabled = props.kind === "html" && Boolean(props.enableElementPicker);
    void palette();
    if (!enabled || !canMountWebView()) return;
    webViewRef?.injectJavaScript(buildPickerJs(active));
  });

  effect(() => {
    const extra = props.extraBridgeJs;
    if (!extra || extra === lastInjectedExtraBridgeJs || !canMountWebView() || loadState() !== "ready") return;
    lastInjectedExtraBridgeJs = extra;
    webViewRef?.injectJavaScript(extra);
  });

  const kindLabel = (): string =>
    props.kind === "html" ? lt("lit.previewKindHtml") : props.kind === "mermaid" ? lt("lit.previewKindMermaid") : lt("lit.previewKindPdf");

  const canMountWebView = () =>
    props.open && (props.kind === "pdf" || props.kind === "html" || props.kind === "mermaid") && !!props.pdfHtml && !props.error;
  const pageImage = () => props.pdfHtml?.match(/<img src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)?.[1];
  const dragShieldActive = () =>
    props.dragShieldActive !== undefined ? props.dragShieldActive : workbenchWindowRegistry.isDockDragging();
  const decoratedHtml = (): string | undefined =>
    decoratePreviewHtml(props.pdfHtml, {
      kind: props.kind,
      zoom: props.zoom,
      highlightQuery: props.highlightQuery,
      disableSelectionBridge: Boolean(props.extraBridgeJs || props.onBridgeMessage),
    });
  const initialInjectedJs = (): string | undefined => {
    const parts: string[] = [];
    if (props.kind === "html" && props.enableElementPicker) parts.push(buildPickerJs(untracked(() => Boolean(props.elementPickerActive))));
    const extra = untracked(() => props.extraBridgeJs);
    if (extra) { lastInjectedExtraBridgeJs = extra; parts.push(extra); }
    return parts.length > 0 ? parts.join("\n") : undefined;
  };

  return (
    <View testID="lazy-artifact-host" style={props.fillHeight ? { flex: 1, minHeight: 0 } : undefined}>
      <If when={!props.open && Boolean(props.onOpen)}>
        <View
          testID="lazy-webview-placeholder"
          style={{
            borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle, paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical,
            flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.mdOptical,
          }}
        >
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {lt("lit.previewIdleHint")}
          </Text>
          <V2Button variant="secondary" size="xs" testID="lazy-webview-open-placeholder" onPress={props.onOpen}>
            {props.openButtonLabel ?? kindLabel()}
          </V2Button>
        </View>
      </If>

      <If when={props.open}>
        <View
          testID="lazy-webview-frame"
          style={{
            flex: props.fillHeight ? 1 : undefined, minHeight: props.fillHeight ? 0 : undefined,
            borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().borderStrong,
            backgroundColor: palette().surface, overflow: "hidden", gap: SPACE.none,
          }}
        >
          <If when={!props.hideHeader}>
            <View
              style={{
                flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm,
                paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderBottomWidth: 1,
                borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle,
              }}
            >
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                <MetaTag tone="accent">{kindLabel()}</MetaTag>
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {props.title ?? ""}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                <StatusChip
                  tone={props.error || webError() ? "err" : props.loading || loadState() === "loading" ? "working" : "ok"}
                  testID="lazy-webview-status"
                >
                  {props.error || webError() ? lt("lit.previewError") : props.loading || loadState() === "loading" ? lt("lit.previewLoading") : lt("lit.previewReady")}
                </StatusChip>
                <V2Button variant="secondary" size="xs" testID="lazy-webview-close" onPress={() => { loadState.set("loading"); webError.set(null); props.onClose(); }}>
                  {lt("lit.btnClosePreview")}
                </V2Button>
              </View>
            </View>
          </If>

          <If when={Boolean(props.loading) || (canMountWebView() && loadState() === "loading")}>
            <HorizonStreamBar active={true} progress={0.45} height={2} />
          </If>

          <If when={Boolean(props.error || webError())}>
            <View style={{ padding: SPACE.md }}>
              <InlineBanner
                tone="err"
                title={lt("lit.previewError")}
                actions={
                  props.onRetry ? (
                    <V2Button variant="secondary" size="xs" testID="lazy-webview-retry" onPress={() => { loadState.set("loading"); webError.set(null); props.onRetry?.(); }}>
                      {lt("lit.previewRetry")}
                    </V2Button>
                  ) : undefined
                }
              >
                {props.error ?? webError() ?? ""}
              </InlineBanner>
            </View>
          </If>

          <If when={canMountWebView() && loadState() === "error" && !!pageImage()}>
            <Scroll style={{ flex: 1 }}>
              <Image testID="pdf-native-page" src={pageImage() ?? ""} style={{ width: "100%", height: 960 }} />
            </Scroll>
          </If>
          <If when={canMountWebView() && loadState() !== "error"}>
            <View style={props.fillHeight ? { flex: 1, minHeight: 360, position: "relative" } : { height: props.height ?? 300, position: "relative" }}>
              <WebView
                ref={(r) => { webViewRef = r; }}
                testID={props.testID ?? "lazy-artifact-webview"}
                html={decoratedHtml()}
                injectedJavaScript={initialInjectedJs()}
                onMessage={(event) => {
                  if (!props.pdfHtml || typeof event.data !== "string") return;
                  if (loadState() === "loading") { clearReadyTimer(); loadState.set("ready"); }
                  if (props.kind === "html" && props.enableElementPicker) {
                    const pickerMsg = parseWebElementPickerMessage(event.data, pickerToken);
                    if (pickerMsg) {
                      if (pickerMsg.type === "web_element") {
                        if (props.elementPickerActive) props.onElementPicked?.(pickerMsg.element);
                      } else {
                        props.onWebContextMenu?.(pickerMsg.position);
                      }
                      return;
                    }
                  }
                  if (props.onBridgeMessage) {
                    props.onBridgeMessage(tryParseBridgePayload(event.data));
                    return;
                  }
                  const parsed = parseWebViewMessage(event.data);
                  if (!parsed) return;
                  if (parsed.type === "page") props.onVisiblePageChange?.(parsed.page);
                  else props.onPassage?.(parsed.text);
                }}
                incognito={true}
                zoomable={true}
                onLoadStart={() => {
                  loadState.set("loading");
                  webError.set(null);
                  scheduleInlineReady(props.pdfHtml);
                }}
                onLoad={() => {
                  clearReadyTimer();
                  loadState.set("ready");
                  syncBridgesAndReady("load");
                }}
                onError={(e) => {
                  clearReadyTimer();
                  loadState.set("error");
                  if (!pageImage()) webError.set(actionError(e, "请检查原文是否可用，或稍后重试。", "Check that the paper is available or try again later."));
                }}
                style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}
              />
              <If when={dragShieldActive()}>
                <View
                  testID="webview-drag-event-shield"
                  style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 30, backgroundColor: "transparent" }}
                />
              </If>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
