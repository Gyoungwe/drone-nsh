import { cleanup, Clipboard, effect, signal, Text, untracked, View } from "nsh";
import type { DroneClient } from "../client";
import { language } from "../i18n";
import { LabelTooltip, MetaTag, UiIcon, V2Button } from "../primitives";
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
  readonly onCopyText?: () => void;
  readonly supportsSourceToggle?: boolean;
  readonly viewMode?: "rendered" | "source";
  readonly onToggleViewMode?: () => void;
  readonly onOpenExternal?: () => void;
  readonly commentButtonLabel?: string;
  readonly commentButtonTestID?: string;
  readonly onAddComment?: () => void;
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
  const pathCopied = signal(false);
  const imageCopyState = signal<"idle" | "copied" | "error">("idle");
  const revealError = signal(false);
  let pathCopiedTimer: ReturnType<typeof setTimeout> | null = null;
  let imageCopyTimer: ReturnType<typeof setTimeout> | null = null;
  let revealErrorTimer: ReturnType<typeof setTimeout> | null = null;
  let actionSeq = 0;

  const clearFeedbackTimers = () => {
    if (pathCopiedTimer !== null) {
      clearTimeout(pathCopiedTimer);
      pathCopiedTimer = null;
    }
    if (imageCopyTimer !== null) {
      clearTimeout(imageCopyTimer);
      imageCopyTimer = null;
    }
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
      pathCopied.set(false);
      imageCopyState.set("idle");
      revealError.set(false);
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

  const handleCopyPath = () => {
    if (!props.path) return;
    const seq = actionSeq;
    void Clipboard.writeText(props.path)
      .then((res) => {
        if (seq !== actionSeq) return;
        if (res === "written" || res === undefined) {
          pathCopied.set(true);
          if (pathCopiedTimer !== null) clearTimeout(pathCopiedTimer);
          pathCopiedTimer = setTimeout(() => {
            pathCopiedTimer = null;
            if (seq === actionSeq) pathCopied.set(false);
          }, 1600);
        }
      })
      .catch(() => {});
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

  const handleCopyImage = () => {
    const fn = props.client?.workspace?.copyImage;
    const seq = actionSeq;
    const scheduleReset = (ms: number) => {
      if (imageCopyTimer !== null) clearTimeout(imageCopyTimer);
      imageCopyTimer = setTimeout(() => {
        imageCopyTimer = null;
        if (seq === actionSeq) imageCopyState.set("idle");
      }, ms);
    };
    if (!props.path || typeof fn !== "function") {
      imageCopyState.set("error");
      scheduleReset(2000);
      return;
    }
    void fn({ path: props.path, cwd: props.projectCwd })
      .then((res) => {
        if (seq !== actionSeq) return;
        imageCopyState.set(res?.ok === false ? "error" : "copied");
        scheduleReset(1800);
      })
      .catch(() => {
        if (seq !== actionSeq) return;
        imageCopyState.set("error");
        scheduleReset(2000);
      });
  };

  const copyImageLabel = () => {
    const st = imageCopyState();
    if (st === "copied") return isZh() ? "已复制图片" : "Image Copied";
    if (st === "error") return isZh() ? "复制失败" : "Copy Failed";
    return isZh() ? "复制图片" : "Copy Image";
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

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          <If when={props.isImage && Boolean(props.path)}>
            <V2Button
              testID="artifact-preview-copy-image"
              variant="secondary"
              size="xs"
              onPress={handleCopyImage}
            >
              {copyImageLabel()}
            </V2Button>
          </If>
          <If when={Boolean(props.commentButtonLabel && props.onAddComment)}>
            <V2Button
              testID={props.commentButtonTestID}
              variant="secondary"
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
            <V2Button
              testID="artifact-preview-copy"
              variant="ghost"
              size="xs"
              onPress={() => props.onCopyText?.()}
            >
              {props.copiedText ? (isZh() ? "已复制" : "Copied") : (isZh() ? "复制" : "Copy")}
            </V2Button>
          </If>
          <If when={Boolean(props.path && props.onOpenExternal)}>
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
          <V2Button
            testID="artifact-preview-copy-path"
            variant="ghost"
            size="xs"
            iconOnly
            accessibilityLabel={pathCopied() ? (isZh() ? "已复制" : "Copied") : (isZh() ? "复制路径" : "Copy path")}
            tooltip={<LabelTooltip label={pathCopied() ? (isZh() ? "已复制" : "Copied") : (isZh() ? "复制路径" : "Copy path")} />}
            onPress={handleCopyPath}
          >
            <UiIcon
              name={pathCopied() ? "check" : "copy"}
              size={13}
              color={pathCopied() ? palette().ok : palette().inkMuted}
              strokeWidth={1.7}
            />
          </V2Button>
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
        </View>
      </If>
    </View>
  );
}
