import { Text, View } from "nsh";
import { language } from "../i18n";
import { PressableRow } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { popupPaper } from "../theme/overlay";

export { ArtifactFloatingCommentCard, type ArtifactFloatingCommentCardProps } from "./ArtifactFloatingCommentCard";

export interface SelectionBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MarkdownSelectionDraft {
  readonly text: string;
  readonly start?: number;
  readonly end?: number;
  readonly startLine?: number;
  readonly endLine?: number;
  readonly bounds?: SelectionBounds;
}

/** Formats a minimal single-line comment label (`批注 1：内容` / `Note 1: body`) with zero coordinate/selector noise. */
export function formatMinimalCommentLine(index: number, body: string, zh = language() === "zh"): string {
  const clean = body.trim().replace(/\s+/g, " ");
  return zh ? `批注 ${index}：${clean}` : `Note ${index}: ${clean}`;
}

/** Clamps a floating overlay's vertical top offset inside a preview container so it never clips out of bounds. */
export function computeFloatingOverlayTop(
  preferredY: number | undefined,
  containerHeight: number,
  overlayHeight: number,
  padding = 8,
): number {
  const maxTop = Math.max(padding, containerHeight - overlayHeight - padding);
  const raw = typeof preferredY === "number" && Number.isFinite(preferredY) ? preferredY : padding + 12;
  return Math.max(padding, Math.min(maxTop, Math.round(raw)));
}

/**
 * Anchors a floating comment card below the commented line/bubble (`anchorTop + anchorHeight + gap`)
 * so it never covers the annotated text; flips above the anchor only when remaining space below is insufficient.
 */
export function computeFloatingCardTopBelowAnchor(opts: {
  readonly anchorTopY: number | undefined;
  readonly anchorHeight?: number;
  readonly containerHeight: number;
  readonly overlayHeight: number;
  readonly gap?: number;
  readonly padding?: number;
}): number {
  const padding = opts.padding ?? 8;
  const gap = opts.gap ?? 8;
  if (typeof opts.anchorTopY !== "number" || !Number.isFinite(opts.anchorTopY)) {
    return computeFloatingOverlayTop(undefined, opts.containerHeight, opts.overlayHeight, padding);
  }
  const anchorH =
    typeof opts.anchorHeight === "number" && Number.isFinite(opts.anchorHeight)
      ? Math.max(0, opts.anchorHeight)
      : 0;
  const maxTop = Math.max(padding, opts.containerHeight - opts.overlayHeight - padding);
  const belowTop = Math.round(opts.anchorTopY + anchorH + gap);
  if (belowTop <= maxTop) {
    return Math.max(padding, belowTop);
  }
  const aboveTop = Math.round(opts.anchorTopY - gap - opts.overlayHeight);
  if (aboveTop >= padding && aboveTop <= maxTop) {
    return aboveTop;
  }
  return computeFloatingOverlayTop(
    aboveTop >= padding ? maxTop : belowTop,
    opts.containerHeight,
    opts.overlayHeight,
    padding,
  );
}

export interface ArtifactCommentSelectionBarProps {
  readonly selection: MarkdownSelectionDraft | null;
  readonly containerHeight?: number;
  readonly rightOffset?: number;
  readonly floating?: boolean;
  readonly onAddComment: (selection: MarkdownSelectionDraft) => void;
  readonly onQuoteSelection?: (selection: MarkdownSelectionDraft) => void;
  readonly onDismiss: () => void;
}

/**
 * Dual-button floating selection pill aligned with reference screenshot 1:
 * `[ 评论 C | 引用 ⌘L ]` positioned near the selection with 1px center divider & dual-theme paper.
 */
export function ArtifactCommentSelectionBar(props: ArtifactCommentSelectionBarProps) {
  const zh = () => language() === "zh";
  const hasSelection = () => Boolean(props.selection && props.selection.text.trim());

  const floatingTop = () => {
    const b = props.selection?.bounds;
    const preferred = b ? b.y + b.height + 6 : 8;
    return computeFloatingOverlayTop(preferred, props.containerHeight ?? 360, 34, 6);
  };

  return (
    <If when={hasSelection()}>
      <View
        testID="artifact-selection-comment-bar"
        style={
          props.floating !== false
            ? {
                position: "absolute",
                top: floatingTop(),
                right: props.rightOffset ?? 14,
                flexDirection: "row",
                alignItems: "center",
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                overflow: "hidden",
                ...popupPaper(),
              }
            : {
                alignSelf: "flex-end",
                flexDirection: "row",
                alignItems: "center",
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                overflow: "hidden",
                ...popupPaper(),
              }
        }
      >
        <PressableRow
          testID="artifact-selection-add-comment-btn"
          radius={RADIUS.none}
          accessibilityLabel={zh() ? "对选中内容添加评论 (C)" : "Add comment to selection (C)"}
          onPress={() => {
            const sel = props.selection;
            if (sel) props.onAddComment(sel);
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, paddingHorizontal: SPACE.md, paddingVertical: SPACE.smOptical }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink }}>
            {zh() ? "评论" : "Comment"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            C
          </Text>
        </PressableRow>

        <View testID="artifact-selection-divider" style={{ width: 1, height: 16, backgroundColor: palette().border }} />

        <PressableRow
          testID="artifact-selection-quote-btn"
          radius={RADIUS.none}
          accessibilityLabel={zh() ? "引用选中内容到输入框 (⌘L)" : "Quote selection into composer (⌘L)"}
          onPress={() => {
            const sel = props.selection;
            if (sel) props.onQuoteSelection?.(sel);
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, paddingHorizontal: SPACE.md, paddingVertical: SPACE.smOptical }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink }}>
            {zh() ? "引用" : "Quote"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            ⌘L
          </Text>
        </PressableRow>
      </View>
    </If>
  );
}
