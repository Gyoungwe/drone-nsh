import { actionError } from "../../i18n/feedback";
import { effect, signal, Text, View, WebView } from "nsh";
import { HorizonStreamBar } from "../../motion";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { lt } from "./strings";

export type ArtifactPreviewKind = "pdf" | "html" | "mermaid";

export interface LazyArtifactWebViewProps {
  /** Strictly controls `<WebView>` lifecycle: `false` mounts 0 WebView nodes. */
  open: boolean;
  /** Resolved preview URL (`file://`, `https://`, `drone-html://`, etc.). */
  url: string | null;
  /** Artifact title shown in the preview header bar. */
  title?: string;
  /** Preview artifact kind for semantic badge labeling. */
  kind?: ArtifactPreviewKind;
  /** External loading state while resolving preview URL. */
  loading?: boolean;
  /** External error message if URL resolution failed. */
  error?: string | null;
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
  /** Test ID applied directly to the mounted `<WebView>` element. */
  testID?: string;
}

const INLINE_HTML_DATA_URL = /^data:text\/html(?:;charset=[^;,]+)?(;base64)?,/i;

/**
 * Splits a preview URL into the `<WebView>` source props. Inline `data:text/html` documents
 * (Mock fixtures) are decoded and rendered through the `html` prop, because the native host
 * refuses navigation to `data:` URLs; every other URL (`https://`,
 * `file://`) is passed through `src` untouched.
 */
export function resolveWebViewSource(url: string | null | undefined): { src?: string; html?: string } {
  if (!url) return {};
  const match = INLINE_HTML_DATA_URL.exec(url);
  if (!match) return { src: url };
  const payload = url.slice(match[0].length);
  try {
    if (match[1]) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { html: new TextDecoder().decode(bytes) };
    }
    return { html: decodeURIComponent(payload) };
  } catch {
    return { src: url };
  }
}

/**
 * Zero-idle `<WebView>` lazy loader for PDFs, Mermaid diagrams, and `drone-html:` artifacts.
 *
 * **Ironclad memory rule**:
 * - When `open === false`, NEVER renders any `<WebView>` node (returns `null` or a lightweight button).
 * - Mounts NSH `<WebView>` strictly when `open === true && Boolean(url)`.
 * - Unmounts and destroys the native `<WebView>` the instant `open` becomes `false`.
 */
export function LazyArtifactWebView(props: LazyArtifactWebViewProps) {
  const loadState = signal<"loading" | "ready" | "error">("loading");
  const webError = signal<string | null>(null);

  effect(() => {
    const isOpen = props.open;
    const currentUrl = props.url;
    if (!isOpen || !currentUrl) {
      loadState.set("loading");
      webError.set(null);
    } else {
      loadState.set("loading");
      webError.set(null);
    }
  });

  const kindLabel = (): string => {
    switch (props.kind) {
      case "html":
        return lt("lit.previewKindHtml");
      case "mermaid":
        return lt("lit.previewKindMermaid");
      default:
        return lt("lit.previewKindPdf");
    }
  };

  const canMountWebView = () => props.open && Boolean(props.url) && !props.loading && !props.error;

  return (
    <View testID="lazy-artifact-host" style={props.fillHeight ? { flex: 1, minHeight: 0 } : undefined}>
      {/* Closed state: ZERO WebView nodes */}
      <If when={!props.open && Boolean(props.onOpen)}>
        <View
          testID="lazy-webview-placeholder"
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            paddingHorizontal: 12,
            paddingVertical: 10,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {lt("lit.previewIdleHint")}
          </Text>
          <V2Button
            variant="secondary"
            size="xs"
            testID="lazy-webview-open-placeholder"
            onPress={props.onOpen}
          >
            {props.openButtonLabel ?? kindLabel()}
          </V2Button>
        </View>
      </If>

      {/* Open state: on-demand WebView mount with instant teardown on close */}
      <If when={props.open}>
        <View
          testID="lazy-webview-frame"
          style={{
            flex: props.fillHeight ? 1 : undefined,
            minHeight: props.fillHeight ? 0 : undefined,
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
            overflow: "hidden",
            gap: 0,
          }}
        >
          {/* Viewer Toolbar (hidden when parent reader owns header) */}
          <If when={!props.hideHeader}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderBottomColor: palette().border,
                backgroundColor: palette().surfaceSubtle,
              }}
            >
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
                <MetaTag tone="accent">{kindLabel()}</MetaTag>
                <Text
                  style={{
                    flex: 1,
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "600",
                    color: palette().ink,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {props.title ?? props.url ?? ""}
                </Text>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <StatusChip
                  tone={
                    props.error || webError()
                      ? "err"
                      : props.loading || loadState() === "loading"
                        ? "working"
                        : "ok"
                  }
                  testID="lazy-webview-status"
                >
                  {props.error || webError()
                    ? lt("lit.previewError")
                    : props.loading || loadState() === "loading"
                      ? lt("lit.previewLoading")
                      : lt("lit.previewReady")}
                </StatusChip>
                <V2Button
                  variant="secondary"
                  size="xs"
                  testID="lazy-webview-close"
                  onPress={() => {
                    loadState.set("loading");
                    webError.set(null);
                    props.onClose();
                  }}
                >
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
              <InlineBanner tone="err" title={lt("lit.previewError")}>
                {props.error ?? webError() ?? ""}
              </InlineBanner>
            </View>
          </If>

          {/* Native WebView — strictly mounted ONLY while open && url resolved */}
          <If when={canMountWebView()}>
            <WebView
              testID={props.testID ?? "lazy-artifact-webview"}
              src={resolveWebViewSource(props.url).src}
              html={resolveWebViewSource(props.url).html}
              incognito={true}
              zoomable={true}
              onLoadStart={() => {
                loadState.set("loading");
                webError.set(null);
              }}
              onLoad={() => {
                loadState.set("ready");
              }}
              onError={(e) => {
                loadState.set("error");
                webError.set(actionError(e, "请检查原文是否可用，或稍后重试。", "Check that the paper is available or try again later."));
              }}
              style={
                props.fillHeight
                  ? {
                      flex: 1,
                      minHeight: 360,
                      backgroundColor: palette().canvas,
                    }
                  : {
                      height: 300,
                      backgroundColor: palette().canvas,
                    }
              }
            />
          </If>
        </View>
      </If>
    </View>
  );
}
