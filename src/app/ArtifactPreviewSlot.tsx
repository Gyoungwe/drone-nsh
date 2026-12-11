import { Scroll, Text, View } from "nsh";
import { language } from "../i18n";
import { LazyArtifactWebView } from "../screens/literature";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import type { ArtifactPreviewState } from "./use-drone-app";

export interface ArtifactPreviewSlotProps {
  readonly artifact: ArtifactPreviewState;
  readonly onClose: () => void;
}

/**
 * Right-rail artifact preview renderer.
 * - For `.pdf` / `.html` / `drone-html:` mounts `LazyArtifactWebView` on demand and destroys it on close.
 * - For code/text files renders a crisp Quiet Monochrome read-only monospace preview.
 */
export function ArtifactPreviewSlot(props: ArtifactPreviewSlotProps) {
  const isZh = () => language() === "zh";

  return (
    <View testID="artifact-preview-slot" style={{ gap: 6 }}>
      <If when={Boolean(props.artifact.webviewUrl)}>
        <LazyArtifactWebView
          testID="inspector-lazy-webview"
          open={true}
          url={props.artifact.webviewUrl ?? null}
          title={props.artifact.title}
          kind={props.artifact.webviewKind ?? "html"}
          onClose={props.onClose}
        />
      </If>

      <If when={!props.artifact.webviewUrl}>
        <If when={Boolean(props.artifact.loading)}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {isZh() ? "正在读取文件内容…" : "Loading file preview…"}
          </Text>
        </If>

        <If when={Boolean(props.artifact.error)}>
          <Text
            testID="artifact-preview-error"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}
          >
            {props.artifact.error ?? ""}
          </Text>
        </If>

        <If when={!props.artifact.loading && !props.artifact.error}>
          <Scroll
            style={{
              maxHeight: 200,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              padding: 8,
            }}
          >
            <Text
              testID="artifact-preview-code"
              style={{
                fontFamily: "monospace",
                fontSize: 11,
                lineHeight: 16,
                color: palette().ink,
              }}
            >
              {props.artifact.content ?? (isZh() ? "(空文件)" : "(Empty file)")}
            </Text>
          </Scroll>
        </If>
      </If>
    </View>
  );
}
