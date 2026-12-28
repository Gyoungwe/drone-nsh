import { cleanup, Clipboard, effect, signal, Text, untracked, View } from "nsh";
import type { DroneClient } from "../client";
import { language } from "../i18n";
import { CopyActionButton, LabelTooltip, MetaTag, UiIcon, V2Button } from "../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import type { ArtifactSiblingImage } from "./artifact-image-siblings";

export interface ArtifactPreviewHeaderBarProps {
  readonly path: string;
  readonly formatLabel: string;
  readonly isImage: boolean;
  readonly dimensions?: { readonly width: number; readonly height: number } | null;
  readonly siblings?: readonly ArtifactSiblingImage[];
  readonly activeSiblingIndex?: number;
  readonly onStepSibling?: (delta: -1 | 1) => void;
  readonly client?: DroneClient | null;
  readonly projectCwd?: string;
  readonly canCopyText?: boolean;
  readonly copiedText?: boolean;
  readonly onCopyText?: () => boolean | void | Promise<boolean | void>;
  readonly supportsSourceToggle?: boolean;
  readonly viewMode?: "rendered" | "source";
  readonly onToggleViewMode?: () => void;
  readonly onOpenExternal?: () => void;
  readonly commentButtonLabel?: string;
  readonly commentButtonTestID?: string;
  readonly commentButtonActive?: boolean;
  readonly onAddComment?: () => void;
  readonly textZoomScale?: number;
  readonly onResetTextZoom?: () => void;
  readonly readOnly?: boolean;
  readonly onPullToLocal?: () => Promise<void> | void;
}

/**
 * Compact Right Inspector preview header bar:
 * - For images: single-line `PNG · W×H` metadata, Prev/Next `← / →` with counter (`3 / 9`),
 *   「复制图片」, 「系统打开」, and a 1-line truncated absolute path with adjacent
 *   「复制路径」 and 「打开所在文件夹」 icon buttons (zero duplicate filenames).
 * - For non-image files: format badge, actions, and the same 1-line absolute path quick-action row.
 */
export function ArtifactPreviewHeaderBar(props: ArtifactPreviewHeaderBarProps) {
  const isZh = () => language() === "zh";
  const revealError = signal(false);
  const pullingLocal = signal(false);
  let revealErrorTimer: ReturnType<typeof setTimeout> | null = null;
  let actionSeq = 0;

  const clearFeedbackTimers = () => {
    if (revealErrorTimer !== null) {
      clearTimeout(revealErrorTimer);
      revealErrorTimer = null;
    }
  };

  effect(() => {
    void props.path;
    actionSeq += 1;
    clearFeedbackTimers();
    untracked(() => {
      revealError.set(false);
      pullingLocal.set(false);
    });
    cleanup(() => {
      actionSeq += 1;
      clearFeedbackTimers();
    });
  });

  const imageMetaText = () => {
    const ext = props.formatLabel.toUpperCase();
    const d = props.dimensions;
    return d && d.width > 0 && d.height > 0 ? `${ext} · ${d.width}×${d.height}` : ext;
  };

  const siblingCount = () => props.siblings?.length ?? 0;
  const activeIdx = () => props.activeSiblingIndex ?? -1;
  const showImageNav = () => props.isImage && siblingCount() > 1 && activeIdx() >= 0;

  const handleCopyPath = async (): Promise<boolean> => {
    if (!props.path) return false;
    try {
      const res = await Clipboard.writeText(props.path);
      return res !== "failed";
    } catch {
      return false;
    }
  };

  const handleRevealInFolder = () => {
    const fn = props.client?.workspace?.revealInFolder;
    if (!props.path || typeof fn !== "function") return;
    const seq = actionSeq;
    revealError.set(false);
    void fn({ path: props.path, cwd: props.projectCwd }).catch(() => {
      if (seq !== actionSeq) return;
      revealError.set(true);
      if (revealErrorTimer !== null) clearTimeout(revealErrorTimer);
      revealErrorTimer = setTimeout(() => {
        revealErrorTimer = null;
        if (seq === actionSeq) revealError.set(false);
      }, 2000);
    });
  };

  const handleCopyImage = async (): Promise<boolean> => {
    const fn = props.client?.workspace?.copyImage;
    if (!props.path || typeof fn !== "function") return false;
    try {
      const res = await fn({ path: props.path, cwd: props.projectCwd });
      return res?.ok !== false;
    } catch {
      return false;
    }
  };

  return (
    <View testID="artifact-preview-header-bar" style={{ width: "100%", gap: 6 }}>
      {/* Row 1: Compact Metadata / Format + Image Navigation + Practical Actions */}
      <View
        testID="artifact-preview-toolbar"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 }}>
          <If
            when={props.isImage}
            else={<MetaTag tone="accent" testID="artifact-preview-format-badge">{props.formatLabel}</MetaTag>}
          >
            <Text
              testID="artifact-preview-image-meta"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().inkMuted,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {imageMetaText()}
            </Text>
          </If>

          <If when={showImageNav()}>
            <View
              testID="artifact-preview-image-nav"
              style={{ flexDirection: "row", alignItems: "center", gap: 2 }}
            >
              <V2Button
                testID="artifact-preview-prev-image"
                variant="ghost"
                size="xs"
                iconOnly
                accessibilityLabel={isZh() ? "上一张" : "Previous image"}
                onPress={() => props.onStepSibling?.(-1)}
              >
                <UiIcon name="chevron-left" size={13} color={palette().inkMuted} strokeWidth={1.8} />
              </V2Button>
              <Text
                testID="artifact-preview-image-counter"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  paddingHorizontal: 2,
                }}
              >
                {`${activeIdx() + 1} / ${siblingCount()}`}
              </Text>
              <V2Button
                testID="artifact-preview-next-image"
                variant="ghost"
                size="xs"
                iconOnly
                accessibilityLabel={isZh() ? "下一张" : "Next image"}
                onPress={() => props.onStepSibling?.(1)}
              >
                <UiIcon name="chevron-right" size={13} color={palette().inkMuted} strokeWidth={1.8} />
              </V2Button>
            </View>
          </If>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}>
          <If when={typeof props.textZoomScale === "number" && Math.abs(props.textZoomScale - 1) > 0.01 && Boolean(props.onResetTextZoom)}>
            <V2Button
              testID="artifact-preview-text-zoom-reset"
              variant="ghost"
              size="xs"
              accessibilityLabel={isZh() ? "点击重置字号 100%" : "Reset font size to 100%"}
              tooltip={<LabelTooltip label={isZh() ? "点击重置字号 100% (⌘0)" : "Reset font size to 100% (⌘0)"} />}
              onPress={() => props.onResetTextZoom?.()}
            >
              {`${Math.round((props.textZoomScale ?? 1) * 100)}%`}
            </V2Button>
          </If>
          <If when={!props.readOnly && props.isImage && Boolean(props.path)}>
            <CopyActionButton
              testID="artifact-preview-copy-image"
              variant="secondary"
              size="xs"
              resetKey={props.path}
              label={isZh() ? "复制图片" : "Copy Image"}
              copiedLabel={isZh() ? "已复制图片" : "Image Copied"}
              errorLabel={isZh() ? "复制失败" : "Copy Failed"}
              accessibilityLabel={isZh() ? "复制图片" : "Copy Image"}
              onCopy={handleCopyImage}
            />
          </If>
          <If when={Boolean(props.commentButtonLabel && props.onAddComment)}>
            <V2Button
              testID={props.commentButtonTestID}
              variant={props.commentButtonActive ? "primary" : "secondary"}
              size="xs"
              onPress={() => props.onAddComment?.()}
            >
              {props.commentButtonLabel ?? ""}
            </V2Button>
          </If>
          <If when={Boolean(props.supportsSourceToggle && props.onToggleViewMode)}>
            <V2Button
              testID="artifact-preview-mode-toggle"
              variant="ghost"
              size="xs"
              onPress={() => props.onToggleViewMode?.()}
            >
              {props.viewMode === "rendered" ? (isZh() ? "源码" : "Source") : (isZh() ? "渲染" : "Rendered")}
            </V2Button>
          </If>
          <If when={Boolean(props.canCopyText && props.onCopyText)}>
            <CopyActionButton
              testID="artifact-preview-copy"
              variant="ghost"
              size="xs"
              resetKey={props.path}
              copied={props.copiedText}
              label={isZh() ? "复制" : "Copy"}
              copiedLabel={isZh() ? "已复制" : "Copied"}
              accessibilityLabel={isZh() ? "复制内容" : "Copy content"}
              onCopy={() => props.onCopyText?.()}
            />
          </If>
          <If when={Boolean(props.onPullToLocal)}>
            <V2Button
              testID="artifact-preview-pull-local"
              variant="primary"
              size="xs"
              busy={pullingLocal()}
              disabled={pullingLocal()}
              onPress={() => {
                if (pullingLocal() || !props.onPullToLocal) return;
                const seq = actionSeq;
                pullingLocal.set(true);
                void Promise.resolve(props.onPullToLocal()).finally(() => { if (seq === actionSeq) pullingLocal.set(false); });
              }}
            >
              {isZh() ? "拉取到本地" : "Pull to Local"}
            </V2Button>
          </If>
          <If when={!props.readOnly && Boolean(props.path && props.onOpenExternal)}>
            <V2Button
              testID="artifact-preview-open-external"
              variant="secondary"
              size="xs"
              onPress={() => props.onOpenExternal?.()}
            >
              {isZh() ? "系统打开" : "Open"}
            </V2Button>
          </If>
        </View>
      </View>

      {/* Row 2: Single-line Truncated Absolute Path + Adjacent Copy Path & Reveal in Folder */}
      <If when={Boolean(props.path)}>
        <View
          testID="artifact-preview-path-row"
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingLeft: 8,
            paddingRight: 4,
            paddingVertical: 2,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
          }}
        >
          <Text
            testID="artifact-preview-abs-path"
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontFamily: "monospace",
              color: palette().inkSubtle,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.path}
          </Text>
          <CopyActionButton
            testID="artifact-preview-copy-path"
            variant="ghost"
            size="xs"
            iconOnly
            resetKey={props.path}
            accessibilityLabel={isZh() ? "复制路径" : "Copy path"}
            copiedAccessibilityLabel={isZh() ? "已复制" : "Copied"}
            tooltip={<LabelTooltip label={isZh() ? "复制路径" : "Copy path"} />}
            onCopy={handleCopyPath}
          />
          <If when={!props.readOnly}>
            <V2Button
              testID="artifact-preview-reveal-folder"
              variant="ghost"
              size="xs"
              iconOnly
              accessibilityLabel={isZh() ? "打开所在文件夹" : "Reveal in Folder"}
              tooltip={<LabelTooltip label={revealError() ? (isZh() ? "打开失败" : "Reveal failed") : (isZh() ? "打开所在文件夹" : "Reveal in Folder")} />}
              onPress={handleRevealInFolder}
            >
              <UiIcon
                name="folder-open"
                size={13}
                color={revealError() ? palette().destructive : palette().inkMuted}
                strokeWidth={1.7}
              />
            </V2Button>
          </If>
        </View>
      </If>
    </View>
  );
}
