import { actionError } from "../../i18n/feedback";
import { effect, Image, Scroll, signal, Text, View, WebView } from "nsh";
import { HorizonStreamBar } from "../../motion";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { lt } from "./strings";

export type ArtifactPreviewKind = "pdf" | "html" | "mermaid";

export interface LazyArtifactWebViewProps {
  /** Strictly controls `<WebView>` lifecycle: `false` mounts 0 WebView nodes. */
  open: boolean;
  pdfHtml?: string;
  onPassage?: (text: string) => void;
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

export function isLocalPdf(kind: string, path: string) {
  return kind === "pdf" && /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) && /\.pdf$/i.test(path);
}

export function LazyArtifactWebView(props: LazyArtifactWebViewProps) {
  const loadState = signal<"loading" | "ready" | "error">("loading");
  const webError = signal<string | null>(null);

  effect(() => {
    void props.open;
    void props.pdfHtml;
    loadState.set("loading");
    webError.set(null);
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

  const canMountWebView = () => props.open && props.kind === "pdf" && !!props.pdfHtml && !props.loading && !props.error;
  const pageImage = () => props.pdfHtml?.match(/<img src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)"/)?.[1];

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
                  {props.title ?? ""}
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

          <If when={canMountWebView() && loadState() === "error" && !!pageImage()}>
            <Scroll style={{ flex: 1 }}>
              <Image testID="pdf-native-page" src={pageImage() ?? ""} style={{ width: "100%", height: 960 }} />
            </Scroll>
          </If>
          <If when={canMountWebView() && loadState() !== "error"}>
            <WebView
              testID={props.testID ?? "lazy-artifact-webview"}
              html={props.pdfHtml}
              onMessage={event => {
                if (props.pdfHtml && typeof event.data === "string") props.onPassage?.(event.data.slice(0, 4000));
              }}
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
                if (!pageImage()) webError.set(actionError(e, "请检查原文是否可用，或稍后重试。", "Check that the paper is available or try again later."));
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
