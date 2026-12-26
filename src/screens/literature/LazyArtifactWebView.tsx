import { actionError } from "../../i18n/feedback";
import { cleanup, effect, Image, Scroll, signal, Text, untracked, View, WebView, type WebViewRef } from "nsh";
import type { LiteratureAnnotation } from "../../client";
import { HorizonStreamBar } from "../../motion";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";
import { buildAnnotationsScript } from "./annotations";
import { buildSinglePageSelectionScript, parseWebViewMessage } from "./reader-pdf-perf";
import { lt } from "./strings";
import {
  buildWebElementPickerInjectedJs,
  parseWebElementPickerMessage,
  type PickedWebElement,
  type WebViewContextMenuPayload,
} from "./webview-element-picker";

export type ArtifactPreviewKind = "pdf" | "html" | "mermaid";

export interface LazyArtifactWebViewProps {
  /** Strictly controls `<WebView>` lifecycle: `false` mounts 0 WebView nodes. */
  open: boolean;
  pdfHtml?: string;
  /** Optional zoom factor (e.g. "0.75", "1", "fit", "1.25", "1.5") applied to rendered HTML. */
  zoom?: string;
  /** Optional search highlight term injected into the rendered HTML. */
  highlightQuery?: string;
  /** Optional saved annotations rendered onto PDF text spans via safe DOM APIs. */
  annotations?: readonly LiteratureAnnotation[];
  /** Current page number (used to scope annotations in single-page mode). */
  currentPage?: number;
  onPassage?: (text: string) => void;
  /** Called when continuous-mode viewport scroll detects a new visible page. */
  onVisiblePageChange?: (page: number) => void;
  /** Artifact title shown in the preview header bar. */
  title?: string;
  /** Preview artifact kind for semantic badge labeling. */
  kind?: ArtifactPreviewKind;
  /** External loading state while resolving preview URL. */
  loading?: boolean;
  /** External error message if URL resolution failed. */
  error?: string | null;
  /** Optional retry callback displayed in the error banner. */
  onRetry?: () => void;
  /** Optional trigger callback; when provided and `open === false`, renders a lightweight placeholder bar. */
  onOpen?: () => void;
  /** Destroys and unmounts the `<WebView>` immediately. */
  onClose: () => void;
  /** Custom label for the placeholder open button. */
  openButtonLabel?: string;
  /** Hide the internal toolbar when hosted inside a parent reader header. */
  hideHeader?: boolean;
  /** Stretch WebView to fill available vertical space (immersive reader mode). */
  fillHeight?: boolean;
  /** Optional explicit height when `fillHeight` is false (defaults to 300). */
  height?: number;
  /** Optional explicit override for the WebView drag-event shield (defaults to `workbenchWindowRegistry.isDockDragging()`). */
  dragShieldActive?: boolean;
  /** Opt-in element picker & context-menu bridge for controlled local HTML/SVG previews. */
  enableElementPicker?: boolean;
  /** When true (and `enableElementPicker` is true), hover-highlights DOM/SVG elements and intercepts click to pick. */
  elementPickerActive?: boolean;
  /** Called when the user clicks an element in HTML/SVG element-picker mode. */
  onElementPicked?: (element: PickedWebElement) => void;
  /** Called when the user right-clicks inside a controlled HTML/SVG WebView. */
  onWebContextMenu?: (pos: WebViewContextMenuPayload) => void;
  /** Test ID applied directly to the mounted `<WebView>` element. */
  testID?: string;
}

export function isLocalPdf(kind: string, path: string) {
  return kind === "pdf" && /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) && /\.pdf$/i.test(path);
}

/**
 * Generates an XSS-safe inline script that highlights `query` across text nodes using DOM APIs only
 * (never `innerHTML`, escapes `<`, `>`, U+2028, U+2029 so `</script>` / HTML-comment breakout is
 * impossible, escapes all RegExp metacharacters including `{}` to prevent ReDoS / quantifier errors,
 * and cleanly unwraps prior highlights before re-applying so repeated runs never nest `<mark>`).
 */
export function buildHighlightScript(rawQuery: string): string {
  const query = rawQuery.trim();
  if (!query) return "";
  const safeJson = JSON.stringify(query)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `<script>(function(){var q=${safeJson};if(!q||!document.body)return;var old=document.querySelectorAll('mark[data-drone-hl="1"]');for(var i=0;i<old.length;i++){var om=old[i],op=om.parentNode;if(op){op.replaceChild(document.createTextNode(om.textContent||""),om);op.normalize();}}var re=new RegExp(q.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),"gi");var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);var nodes=[];while(w.nextNode())nodes.push(w.currentNode);nodes.forEach(function(n){var p=n.parentElement;if(!p||(p.closest&&p.closest("script,style,noscript,textarea,title,mark"))||p.tagName==="SCRIPT"||p.tagName==="STYLE"||p.tagName==="NOSCRIPT"||p.tagName==="TEXTAREA"||p.tagName==="TITLE"||p.tagName==="MARK")return;var txt=n.nodeValue||"";re.lastIndex=0;if(!re.test(txt))return;re.lastIndex=0;var frag=document.createDocumentFragment();var last=0;var m;while((m=re.exec(txt))!==null){if(m[0].length===0){re.lastIndex++;continue;}if(m.index>last)frag.appendChild(document.createTextNode(txt.slice(last,m.index)));var mark=document.createElement("mark");mark.setAttribute("data-drone-hl","1");mark.style.cssText="background:#FDE68A;color:#111;padding:0 2px;border-radius:2px";mark.textContent=m[0];frag.appendChild(mark);last=m.index+m[0].length;}if(last<txt.length)frag.appendChild(document.createTextNode(txt.slice(last)));n.parentNode.replaceChild(frag,n);});var first=document.querySelector('mark[data-drone-hl="1"]');if(first&&first.scrollIntoView)first.scrollIntoView({block:"center"});})();</script>`;
}

function insertBeforeLastTag(html: string, closingTag: string, snippet: string): string {
  const idx = html.toLowerCase().lastIndexOf(closingTag.toLowerCase());
  if (idx === -1) return closingTag === "</head>" ? `${snippet}${html}` : `${html}${snippet}`;
  return `${html.slice(0, idx)}${snippet}${html.slice(idx)}`;
}

/**
 * Safely injects validated zoom CSS and XSS-hardened highlight script into preview HTML.
 * Uses index-based slicing (never `String.prototype.replace` with a string replacement) so
 * `$&`, `` $` ``, `$'`, and `$$` in search queries or script bodies can never expand into HTML.
 */
export function decoratePreviewHtml(
  raw: string | undefined,
  options: {
    kind?: ArtifactPreviewKind;
    zoom?: string;
    highlightQuery?: string;
    annotations?: readonly LiteratureAnnotation[];
    currentPage?: number;
  },
): string | undefined {
  if (!raw) return undefined;
  const allowScripts = options.kind !== "html";
  let zoomStyle = "";
  if (options.zoom === "fit") {
    zoomStyle = `.page{box-sizing:border-box !important;max-width:none !important;width:calc(100% - 24px) !important;padding:32px 36px 44px !important;}`;
  } else if (options.zoom && options.zoom !== "1" && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(options.zoom)) {
    const parsed = Number(options.zoom);
    if (Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 5) {
      zoomStyle = `body{zoom:${parsed};}`;
    }
  }
  const highlightScript =
    allowScripts && options.highlightQuery?.trim()
      ? buildHighlightScript(options.highlightQuery)
      : "";
  const annotationsScript =
    allowScripts && options.annotations && options.annotations.length > 0
      ? buildAnnotationsScript(options.annotations, options.currentPage)
      : "";
  const selectionBridge =
    allowScripts && !raw.includes("drone-page-tpl") ? buildSinglePageSelectionScript() : "";
  if (!zoomStyle && !highlightScript && !annotationsScript && !selectionBridge) return raw;
  let html = raw;
  if (zoomStyle) {
    html = insertBeforeLastTag(html, "</head>", `<style>${zoomStyle}</style>`);
  }
  if (annotationsScript) {
    html = insertBeforeLastTag(html, "</body>", annotationsScript);
  }
  if (highlightScript) {
    html = insertBeforeLastTag(html, "</body>", highlightScript);
  }
  if (selectionBridge) {
    html = insertBeforeLastTag(html, "</body>", selectionBridge);
  }
  return html;
}

export function LazyArtifactWebView(props: LazyArtifactWebViewProps) {
  const loadState = signal<"loading" | "ready" | "error">("loading");
  const webError = signal<string | null>(null);
  let webViewRef: WebViewRef | undefined;
  let prevOpen: boolean | undefined;
  let prevPdfHtml: string | undefined;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  const pickerToken = `pk_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;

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

  const syncPicker = () => {
    if (props.kind === "html" && props.enableElementPicker) {
      webViewRef?.injectJavaScript(buildPickerJs(untracked(() => Boolean(props.elementPickerActive))));
    }
  };

  const scheduleInlineReady = (expectedHtml: string | undefined) => {
    clearReadyTimer();
    if (!expectedHtml) return;
    readyTimer = setTimeout(() => {
      readyTimer = undefined;
      if (loadState() === "loading" && prevOpen && prevPdfHtml === expectedHtml) {
        loadState.set("ready");
        syncPicker();
      }
    }, 120);
  };

  effect(() => {
    const open = props.open;
    const html = props.pdfHtml;
    if (open === prevOpen && html === prevPdfHtml) return;
    const isInitial = prevOpen === undefined;
    prevOpen = open;
    prevPdfHtml = html;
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

  const kindLabel = (): string =>
    props.kind === "html" ? lt("lit.previewKindHtml") : props.kind === "mermaid" ? lt("lit.previewKindMermaid") : lt("lit.previewKindPdf");

  // Keep mounted WebView alive across page flips when pdfHtml is already present (zero flicker/unmount)
  const canMountWebView = () =>
    props.open && (props.kind === "pdf" || props.kind === "html" || props.kind === "mermaid") && !!props.pdfHtml && !props.error;
  const pageImage = () => props.pdfHtml?.match(/<img src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)?.[1];
  const dragShieldActive = () =>
    props.dragShieldActive !== undefined ? props.dragShieldActive : workbenchWindowRegistry.isDockDragging();
  const decoratedHtml = (): string | undefined =>
    decoratePreviewHtml(props.pdfHtml, {
      kind: props.kind, zoom: props.zoom, highlightQuery: props.highlightQuery,
      annotations: props.annotations, currentPage: props.currentPage,
    });
  const initialPickerJs = (): string | undefined =>
    props.kind === "html" && props.enableElementPicker
      ? buildPickerJs(untracked(() => Boolean(props.elementPickerActive)))
      : undefined;

  return (
    <View testID="lazy-artifact-host" style={props.fillHeight ? { flex: 1, minHeight: 0 } : undefined}>
      {/* Closed state: ZERO WebView nodes */}
      <If when={!props.open && Boolean(props.onOpen)}>
        <View
          testID="lazy-webview-placeholder"
          style={{
            borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle, paddingHorizontal: 12, paddingVertical: 10,
            flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10,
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

      {/* Open state: on-demand WebView mount with instant teardown on close */}
      <If when={props.open}>
        <View
          testID="lazy-webview-frame"
          style={{
            flex: props.fillHeight ? 1 : undefined, minHeight: props.fillHeight ? 0 : undefined,
            borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().borderStrong,
            backgroundColor: palette().surface, overflow: "hidden", gap: 0,
          }}
        >
          {/* Viewer Toolbar (hidden when parent reader owns header) */}
          <If when={!props.hideHeader}>
            <View
              style={{
                flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8,
                paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1,
                borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle,
              }}
            >
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
                <MetaTag tone="accent">{kindLabel()}</MetaTag>
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {props.title ?? ""}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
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

          {/* 2px subtle HorizonStreamBar while resolving or loading */}
          <If when={Boolean(props.loading) || (canMountWebView() && loadState() === "loading")}>
            <HorizonStreamBar active={true} progress={0.45} height={2} />
          </If>

          {/* URL resolution error */}
          <If when={Boolean(props.error || webError())}>
            <View style={{ padding: 12 }}>
              <InlineBanner
                tone="err"
                title={lt("lit.previewError")}
                actions={
                  props.onRetry ? (
                    <V2Button
                      variant="secondary"
                      size="xs"
                      testID="lazy-webview-retry"
                      onPress={() => {
                        loadState.set("loading");
                        webError.set(null);
                        props.onRetry?.();
                      }}
                    >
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
            <View
              style={
                props.fillHeight
                  ? { flex: 1, minHeight: 360, position: "relative" }
                  : { height: props.height ?? 300, position: "relative" }
              }
            >
              <WebView
                ref={(r) => { webViewRef = r; }}
                testID={props.testID ?? "lazy-artifact-webview"}
                html={decoratedHtml()}
                injectedJavaScript={initialPickerJs()}
                onMessage={event => {
                  if (!props.pdfHtml || typeof event.data !== "string") return;
                  if (loadState() === "loading") { clearReadyTimer(); loadState.set("ready"); }
                  if (props.kind === "html") {
                    if (!props.enableElementPicker) return;
                    const pickerMsg = parseWebElementPickerMessage(event.data, pickerToken);
                    if (!pickerMsg) return;
                    if (pickerMsg.type === "web_element") {
                      if (props.elementPickerActive) props.onElementPicked?.(pickerMsg.element);
                    } else {
                      props.onWebContextMenu?.(pickerMsg.position);
                    }
                    return;
                  }
                  const parsed = parseWebViewMessage(event.data);
                  if (!parsed) return;
                  if (parsed.type === "page") {
                    props.onVisiblePageChange?.(parsed.page);
                  } else {
                    props.onPassage?.(parsed.text);
                  }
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
                  syncPicker();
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
