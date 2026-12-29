import { cleanup, effect, Image, Scroll, signal, Text, untracked, View, WebView, type WebViewRef } from "nsh";
import type { McpAppJsonRpcRequest, McpAppJsonRpcResponse } from "../../client";
import { actionError } from "../../i18n/feedback";
import { HorizonStreamBar } from "../../motion";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { buildMcpAppThemeVariables } from "../shell/mcp-app-theme-sync";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  buildHighlightScript, buildSidecarThemeVariables, createWebViewReadyController, decoratePreviewHtml, isLocalPdf,
  isOpaqueSidecarId, isSidecarBlockedNavError, parseSidecarInboundMessage, sanitizeSidecarNotice,
  tryParseBridgePayload, validateSidecarEndpoint,
  type ArtifactPreviewKind, type SidecarThemeTokens,
} from "./lazy-webview-html";
import { parseWebViewMessage } from "./reader-pdf-perf";
import { lt } from "./strings";
import { buildWebElementPickerInjectedJs, parseWebElementPickerMessage, type PickedWebElement, type WebViewContextMenuPayload } from "./webview-element-picker";

export { buildHighlightScript, createWebViewReadyController, decoratePreviewHtml, isLocalPdf, type ArtifactPreviewKind };

export interface SidecarWebViewConfig {
  readonly url: string;
  readonly origin: string;
  readonly instanceId: string;
  readonly bootstrapTicket: string;
  readonly csrfToken: string;
  readonly themeMode: "warm" | "glass";
  readonly reloadNonce?: number;
  readonly onReviewSnippet?: (payload: { readonly text: string; readonly locator?: string }) => void;
  readonly onExportCsv?: (payload?: { readonly filename?: string }) => void;
  readonly onExportXlsx?: (payload?: { readonly filename?: string }) => void;
  readonly onMcpBridgeRequest?: (msg: McpAppJsonRpcRequest, reply: (res: McpAppJsonRpcResponse) => void) => void;
  readonly onBlockedNavigation?: (detail: string) => void;
  readonly onBootstrapConsumed?: () => void;
}

export interface LazyArtifactWebViewHandle {
  readonly injectJavaScript: (js: string) => void;
  readonly postMessage?: (data: string) => void;
}

export interface LazyArtifactWebViewProps {
  /** Strictly controls `<WebView>` lifecycle: `false` mounts 0 WebView nodes. */
  open: boolean;
  pdfHtml?: string;
  zoom?: string;
  highlightQuery?: string;
  onPassage?: (text: string) => void;
  onVisiblePageChange?: (page: number) => void;
  extraBridgeJs?: string;
  onBridgeMessage?: (msg: unknown) => void;
  onReady?: (handle: LazyArtifactWebViewHandle) => void;
  title?: string;
  kind?: ArtifactPreviewKind;
  sidecar?: SidecarWebViewConfig;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpen?: () => void;
  onClose: () => void;
  openButtonLabel?: string;
  hideHeader?: boolean;
  hideLoadingBar?: boolean;
  frameless?: boolean;
  fillHeight?: boolean;
  height?: number;
  dragShieldActive?: boolean;
  enableElementPicker?: boolean;
  elementPickerActive?: boolean;
  onElementPicked?: (element: PickedWebElement) => void;
  onWebContextMenu?: (pos: WebViewContextMenuPayload) => void;
  testID?: string;
}

function buildSidecarTheme(mode: "warm" | "glass"): SidecarThemeTokens {
  const p = palette();
  return { mode, canvas: p.canvas, surface: p.surface, ink: p.ink, inkMuted: p.inkMuted, border: p.border, primary: p.primary };
}

export function LazyArtifactWebView(props: LazyArtifactWebViewProps) {
  const loadState = signal<"loading" | "ready" | "error">("loading");
  const webError = signal<string | null>(null);
  let webViewRef: WebViewRef | undefined;
  let prevKey: string | undefined;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let lastInjectedExtraBridgeJs: string | undefined;
  let bootstrappedKey: string | undefined;
  let lastReloadNonce: number | undefined;
  const pickerToken = `pk_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;

  const validatedSidecar = () => {
    if (props.kind !== "sidecar" || !props.sidecar) return null;
    const sc = props.sidecar;
    if (!isOpaqueSidecarId(sc.instanceId)) return null;
    const endpoint = validateSidecarEndpoint(sc.url, sc.origin, [sc.bootstrapTicket, sc.csrfToken]);
    if (!endpoint) return null;
    return { ...sc, url: endpoint.url, origin: endpoint.origin };
  };
  const isSidecarMode = () => props.kind === "sidecar";
  const isSidecar = () => validatedSidecar() !== null;
  const sidecarConfigError = () =>
    isSidecarMode() && props.open && !isSidecar() && !props.loading
      ? "Invalid sidecar loopback origin"
      : null;
  const handle: LazyArtifactWebViewHandle = {
    injectJavaScript: (js: string) => { if (!isSidecarMode() && js) webViewRef?.injectJavaScript(js); },
    postMessage: (data: string) => { if (data) webViewRef?.postMessage(data); },
  };
  const readyCtrl = createWebViewReadyController(() => props.onReady?.(handle));
  const clearReadyTimer = () => { if (readyTimer !== undefined) { clearTimeout(readyTimer); readyTimer = undefined; } };

  const buildPickerJs = (active: boolean): string => {
    const p = palette();
    return buildWebElementPickerInjectedJs({
      active, accentColor: p.primary, surfaceColor: p.popover, inkColor: p.ink, borderColor: p.borderStrong, token: pickerToken,
    });
  };

  const syncBridgesAndReady = (source: "fallback" | "load") => {
    if (!isSidecar()) {
      if (props.kind === "html" && props.enableElementPicker) webViewRef?.injectJavaScript(buildPickerJs(untracked(() => Boolean(props.elementPickerActive))));
      const extra = untracked(() => props.extraBridgeJs);
      if (extra && extra !== lastInjectedExtraBridgeJs) { lastInjectedExtraBridgeJs = extra; webViewRef?.injectJavaScript(extra); }
    }
    if (source === "fallback") readyCtrl.notifyFallback();
    else readyCtrl.notifyRealLoad();
  };

  const scheduleInlineReady = (expectedKey: string | undefined) => {
    clearReadyTimer();
    if (!expectedKey || isSidecar()) return;
    readyTimer = setTimeout(() => {
      readyTimer = undefined;
      if (loadState() === "loading" && prevKey === expectedKey) { loadState.set("ready"); syncBridgesAndReady("fallback"); }
    }, 120);
  };

  effect(() => {
    const sc = validatedSidecar();
    const key = props.open
      ? (sc ? `sidecar:${sc.instanceId}:${sc.url}` : `artifact:${props.pdfHtml ?? ""}`)
      : "closed";
    if (key === prevKey) return;
    const isInitial = prevKey === undefined;
    prevKey = key;
    readyCtrl.reset(); lastInjectedExtraBridgeJs = undefined; bootstrappedKey = undefined;
    if (!isInitial) queueMicrotask(() => { if (prevKey === key) { loadState.set("loading"); webError.set(null); } });
    if (props.open && !isSidecarMode() && props.pdfHtml) scheduleInlineReady(key);
    else clearReadyTimer();
    cleanup(() => {
      clearReadyTimer();
      bootstrappedKey = undefined;
    });
  });

  effect(() => {
    const active = Boolean(props.elementPickerActive);
    const enabled = !isSidecarMode() && props.kind === "html" && Boolean(props.enableElementPicker);
    void palette();
    if (enabled && canMountWebView()) webViewRef?.injectJavaScript(buildPickerJs(active));
  });

  effect(() => {
    const extra = props.extraBridgeJs;
    if (isSidecarMode() || !extra || extra === lastInjectedExtraBridgeJs || !canMountWebView() || loadState() !== "ready") return;
    lastInjectedExtraBridgeJs = extra;
    webViewRef?.injectJavaScript(extra);
  });

  // Push allowlisted theme tokens & CSS variables to sidecar over postMessage (never ref.evaluate).
  effect(() => {
    const sc = validatedSidecar();
    if (!sc || !canMountWebView() || loadState() !== "ready") return;
    webViewRef?.postMessage(JSON.stringify({
      type: "sidecar:theme",
      theme: buildSidecarTheme(sc.themeMode),
      variables: { ...buildSidecarThemeVariables(sc.themeMode), ...buildMcpAppThemeVariables(sc.themeMode) },
    }));
  });

  // Trigger clean native WebView reload when MCP App domain approval or manual refresh increments reloadNonce.
  effect(() => {
    const sc = validatedSidecar();
    const nonce = sc?.reloadNonce ?? 0;
    if (!sc || !canMountWebView()) { lastReloadNonce = nonce; return; }
    if (lastReloadNonce !== undefined && nonce !== lastReloadNonce) {
      bootstrappedKey = undefined;
      loadState.set("loading");
      webViewRef?.reload();
    }
    lastReloadNonce = nonce;
  });

  const kindLabel = (): string =>
    props.kind === "sidecar" ? "Sidecar" : props.kind === "html" ? lt("lit.previewKindHtml")
      : props.kind === "mermaid" ? lt("lit.previewKindMermaid") : lt("lit.previewKindPdf");

  const canMountWebView = () => {
    if (!props.open || props.error) return false;
    if (isSidecar()) return true;
    return (props.kind === "pdf" || props.kind === "html" || props.kind === "mermaid" || props.kind === "artifact") && !!props.pdfHtml;
  };
  const pageImage = () => (isSidecar() ? undefined : props.pdfHtml?.match(/<img src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)?.[1]);
  const dragShieldActive = () =>
    props.dragShieldActive !== undefined ? props.dragShieldActive : workbenchWindowRegistry.isDockDragging();
  const decoratedHtml = (): string | undefined =>
    isSidecar() ? undefined : decoratePreviewHtml(props.pdfHtml, {
      kind: props.kind, zoom: props.zoom, highlightQuery: props.highlightQuery,
      disableSelectionBridge: Boolean(props.extraBridgeJs || props.onBridgeMessage),
    });
  const initialInjectedJs = (): string | undefined => {
    if (isSidecar()) return undefined;
    const parts: string[] = [];
    if (props.kind === "html" && props.enableElementPicker) parts.push(buildPickerJs(untracked(() => Boolean(props.elementPickerActive))));
    const extra = untracked(() => props.extraBridgeJs);
    if (extra) { lastInjectedExtraBridgeJs = extra; parts.push(extra); }
    return parts.length > 0 ? parts.join("\n") : undefined;
  };

  const handleSidecarMessage = (raw: string) => {
    const sc = validatedSidecar();
    if (!sc) return;
    if (sc.onMcpBridgeRequest && raw.length <= 262_144) {
      const parsed = tryParseBridgePayload(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        if (rec.jsonrpc === "2.0" && typeof rec.method === "string" && rec.method.trim().length > 0) {
          const targetRef = webViewRef;
          const expectedKey = `${sc.instanceId}:${sc.url}`;
          sc.onMcpBridgeRequest(rec as unknown as McpAppJsonRpcRequest, (res) => {
            const cur = validatedSidecar();
            if (targetRef && webViewRef === targetRef && cur && `${cur.instanceId}:${cur.url}` === expectedKey) {
              targetRef.postMessage(JSON.stringify(res));
            }
          });
          return;
        }
      }
    }
    const msg = parseSidecarInboundMessage(raw);
    if (!msg) return;
    if (msg.instanceId && msg.instanceId !== sc.instanceId) return;
    if (msg.type === "sidecar:ready") {
      if (loadState() === "loading") { clearReadyTimer(); loadState.set("ready"); }
      const targetRef = webViewRef;
      if (!targetRef) return;
      const instanceKey = `${sc.instanceId}:${sc.url}`;
      if (bootstrappedKey !== instanceKey) {
        bootstrappedKey = instanceKey;
        const theme = buildSidecarTheme(sc.themeMode);
        const variables = { ...buildSidecarThemeVariables(sc.themeMode), ...buildMcpAppThemeVariables(sc.themeMode) };
        if (sc.bootstrapTicket) {
          targetRef.postMessage(JSON.stringify({
            type: "sidecar:bootstrap", ticket: sc.bootstrapTicket, csrfToken: sc.csrfToken, theme, variables,
          }));
          sc.onBootstrapConsumed?.();
        } else {
          targetRef.postMessage(JSON.stringify({ type: "sidecar:theme", theme, variables }));
        }
      }
    } else if (msg.type === "sidecar:review_snippet") {
      sc.onReviewSnippet?.({ text: msg.text, locator: msg.locator });
    } else if (msg.type === "sidecar:export_csv") {
      sc.onExportCsv?.(msg.filename ? { filename: msg.filename } : undefined);
    } else if (msg.type === "sidecar:export_xlsx") {
      sc.onExportXlsx?.(msg.filename ? { filename: msg.filename } : undefined);
    }
  };

  return (
    <View testID="lazy-artifact-host" style={props.fillHeight ? { flex: 1, minHeight: 0 } : undefined}>
      <If when={!props.open && Boolean(props.onOpen)}>
        <View testID="lazy-webview-placeholder" style={{
          borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle,
          paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.mdOptical,
        }}>
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{lt("lit.previewIdleHint")}</Text>
          <V2Button variant="secondary" size="xs" testID="lazy-webview-open-placeholder" onPress={props.onOpen}>
            {props.openButtonLabel ?? kindLabel()}
          </V2Button>
        </View>
      </If>
      <If when={props.open}>
        <View testID="lazy-webview-frame" style={{
          flex: props.fillHeight ? 1 : undefined, minHeight: props.fillHeight ? 0 : undefined,
          borderRadius: props.frameless ? RADIUS.none : RADIUS.panel,
          borderWidth: props.frameless ? 0 : 1, borderColor: palette().borderStrong,
          backgroundColor: palette().surface, overflow: "hidden", gap: SPACE.none,
        }}>
          <If when={!props.hideHeader}>
            <View style={{
              flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingHorizontal: SPACE.md,
              paddingVertical: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle,
            }}>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                <MetaTag tone="accent">{kindLabel()}</MetaTag>
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {props.title ?? ""}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                <StatusChip tone={props.error || webError() ? "err" : props.loading || loadState() === "loading" ? "working" : "ok"} testID="lazy-webview-status">
                  {props.error || webError() ? lt("lit.previewError") : props.loading || loadState() === "loading" ? lt("lit.previewLoading") : lt("lit.previewReady")}
                </StatusChip>
                <V2Button variant="secondary" size="xs" testID="lazy-webview-close" onPress={() => { loadState.set("loading"); webError.set(null); props.onClose(); }}>
                  {lt("lit.btnClosePreview")}
                </V2Button>
              </View>
            </View>
          </If>
          <If when={!props.hideLoadingBar && (Boolean(props.loading) || (canMountWebView() && loadState() === "loading"))}>
            <HorizonStreamBar active={true} progress={0.45} height={2} />
          </If>
          <If when={Boolean(props.error || webError() || sidecarConfigError())}>
            <View style={{ padding: SPACE.md }}>
              <InlineBanner tone="err" title={lt("lit.previewError")} actions={props.onRetry ? (
                <V2Button variant="secondary" size="xs" testID="lazy-webview-retry" onPress={() => { loadState.set("loading"); webError.set(null); props.onRetry?.(); }}>
                  {lt("lit.previewRetry")}
                </V2Button>
              ) : undefined}>
                {props.error ?? webError() ?? sidecarConfigError() ?? ""}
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
                src={validatedSidecar()?.url}
                allowOrigin={validatedSidecar()?.origin}
                html={decoratedHtml()}
                injectedJavaScript={initialInjectedJs()}
                onMessage={(event) => {
                  if (typeof event.data !== "string") return;
                  if (isSidecarMode()) { handleSidecarMessage(event.data); return; }
                  if (!props.pdfHtml) return;
                  if (loadState() === "loading") { clearReadyTimer(); loadState.set("ready"); }
                  if (props.kind === "html" && props.enableElementPicker) {
                    const pickerMsg = parseWebElementPickerMessage(event.data, pickerToken);
                    if (pickerMsg) {
                      if (pickerMsg.type === "web_element") { if (props.elementPickerActive) props.onElementPicked?.(pickerMsg.element); }
                      else props.onWebContextMenu?.(pickerMsg.position);
                      return;
                    }
                  }
                  if (props.onBridgeMessage) { props.onBridgeMessage(tryParseBridgePayload(event.data)); return; }
                  const parsed = parseWebViewMessage(event.data);
                  if (!parsed) return;
                  if (parsed.type === "page") props.onVisiblePageChange?.(parsed.page);
                  else props.onPassage?.(parsed.text);
                }}
                incognito={true}
                zoomable={!isSidecarMode()}
                onLoadStart={() => { loadState.set("loading"); webError.set(null); scheduleInlineReady(prevKey); }}
                onLoad={() => { clearReadyTimer(); loadState.set("ready"); syncBridgesAndReady("load"); }}
                onError={(e) => {
                  if (isSidecarMode() && isSidecarBlockedNavError(e)) {
                    const rawMsg = typeof e === "object" && e && "message" in e ? String((e as { message?: unknown }).message ?? "") : String(e ?? "");
                    const sc = props.sidecar;
                    sc?.onBlockedNavigation?.(sanitizeSidecarNotice(rawMsg, [sc.bootstrapTicket, sc.csrfToken]));
                    return;
                  }
                  clearReadyTimer();
                  loadState.set("error");
                  if (!pageImage()) webError.set(actionError(e, "请检查原文是否可用，或稍后重试。", "Check that the paper is available or try again later."));
                }}
                style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}
              />
              <If when={dragShieldActive()}>
                <View testID="webview-drag-event-shield" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 30, backgroundColor: "transparent" }} />
              </If>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
