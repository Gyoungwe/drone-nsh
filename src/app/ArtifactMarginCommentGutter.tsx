import { signal, Text, View } from "nsh";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import { PressableRow, UiIcon } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { overlayShadow } from "../theme/overlay";
import { resolveCommentRangeInPlainText } from "./artifact-markdown-highlight";

export interface MarginCommentCluster {
  readonly id: string;
  readonly topY: number;
  readonly primary: ArtifactComment;
  readonly comments: readonly ArtifactComment[];
}

export const MARGIN_BUBBLE_SIZE = 26;
const BUBBLE_SIZE = MARGIN_BUBBLE_SIZE;
const MIN_CLUSTER_GAP = 32;

/** Computes normalized vertical ratio `[0, 1]` for an artifact comment in text/code/table previews. */
export function computeCommentVerticalRatio(
  comment: ArtifactComment,
  plainText: string,
  totalLines: number,
  fallbackIndex: number,
  totalCount: number,
): number {
  const { startOffset, exact, startLine } = comment.anchor;
  if (plainText.length > 0) {
    const resolved = resolveCommentRangeInPlainText(plainText, comment);
    if (resolved) return Math.max(0, Math.min(1, resolved.start / plainText.length));
  }
  if (typeof startOffset === "number" && Number.isFinite(startOffset) && plainText.length > 0) {
    return Math.max(0, Math.min(1, startOffset / plainText.length));
  }
  if (exact && exact.trim().length > 0 && plainText.length > 0) {
    const idx = plainText.indexOf(exact.trim());
    if (idx >= 0) return Math.max(0, Math.min(1, idx / plainText.length));
  }
  if (typeof startLine === "number" && Number.isFinite(startLine) && totalLines > 0) {
    return Math.max(0, Math.min(1, (startLine - 1) / Math.max(1, totalLines)));
  }
  if (totalCount <= 1) return 0.08;
  return Math.max(0, Math.min(1, fallbackIndex / Math.max(1, totalCount - 1)));
}

/** Groups active comments into non-overlapping right-margin circular bubble anchors. */
export function groupMarginCommentClusters(
  comments: readonly ArtifactComment[],
  plainText: string,
  totalLines: number,
  containerHeight: number,
): MarginCommentCluster[] {
  const active = comments.filter((c) => c.status !== "outdated" && !c.archivedHistory);
  if (active.length === 0) return [];
  const usableHeight = Math.max(0, containerHeight - BUBBLE_SIZE - 16);
  const maxTop = usableHeight + 8;
  const raw = active.map((comment, idx) => {
    const ratio = computeCommentVerticalRatio(comment, plainText, totalLines, idx, active.length);
    return { comment, rawY: Math.round(8 + ratio * usableHeight) };
  });
  raw.sort((a, b) => a.rawY - b.rawY);

  const clusters: { topY: number; comments: ArtifactComment[] }[] = [];
  for (const item of raw) {
    const prev = clusters[clusters.length - 1];
    if (prev && (Math.abs(item.rawY - prev.topY) < 12 || prev.topY + MIN_CLUSTER_GAP > maxTop)) {
      prev.comments.push(item.comment);
    } else {
      const clampedY = prev ? Math.max(prev.topY + MIN_CLUSTER_GAP, item.rawY) : item.rawY;
      clusters.push({
        topY: Math.min(maxTop, clampedY),
        comments: [item.comment],
      });
    }
  }
  return clusters.map((c) => ({
    id: c.comments[0]!.id,
    topY: c.topY,
    primary: c.comments[0]!,
    comments: c.comments,
  }));
}

/** Finds the right-margin cluster containing `commentId` so left-chip jumps align identically to margin bubbles. */
export function findMarginClusterForComment(
  comments: readonly ArtifactComment[],
  commentId: string,
  plainText: string,
  totalLines: number,
  containerHeight: number,
): MarginCommentCluster | null {
  const clusters = groupMarginCommentClusters(comments, plainText, totalLines, containerHeight);
  return clusters.find((cl) => cl.comments.some((c) => c.id === commentId)) ?? null;
}

export interface ArtifactMarginCommentGutterProps {
  readonly comments: readonly ArtifactComment[];
  readonly activeCommentId?: string | null;
  readonly plainText?: string;
  readonly totalLines?: number;
  readonly containerHeight: number;
  readonly hasPendingDraft?: boolean;
  readonly pendingTopY?: number;
  readonly onSelectCluster: (cluster: MarginCommentCluster) => void;
}

/**
 * Right-margin comment bubble track matching reference screenshots 2/3/4:
 * - While creating a new comment: shows a solid primary blue `+` circle anchor.
 * - For saved comments: shows refined circular speech-bubble icons (subtle filled circle + outline icon;
 *   turns solid primary blue with white icon when active/editing).
 */
export function ArtifactMarginCommentGutter(props: ArtifactMarginCommentGutterProps) {
  const zh = () => language() === "zh";
  const measuredHeight = signal<number | null>(null);
  const effectiveHeight = () => {
    const m = measuredHeight();
    return m && m > 0 ? Math.min(props.containerHeight, m) : props.containerHeight;
  };
  const clusters = () =>
    groupMarginCommentClusters(
      props.comments,
      props.plainText ?? "",
      props.totalLines ?? 0,
      effectiveHeight(),
    );

  const showGutter = () => clusters().length > 0 || Boolean(props.hasPendingDraft);

  return (
    <If when={showGutter()}>
      <View
        testID="artifact-margin-comment-gutter"
        onLayout={(e) => {
          const h = e.bounds?.size?.height;
          if (h && h > 0) measuredHeight.set(h);
        }}
        style={{
          width: 34,
          flexShrink: 0,
          position: "relative",
          minHeight: Math.min(props.containerHeight, 120),
          alignItems: "center",
        }}
      >
        <If when={Boolean(props.hasPendingDraft)}>
          <View
            testID="artifact-margin-pending-anchor"
            style={{
              position: "absolute",
              top: Math.max(6, Math.min(Math.max(6, effectiveHeight() - BUBBLE_SIZE - 8), Math.round(props.pendingTopY ?? 12))),
              width: BUBBLE_SIZE,
              height: BUBBLE_SIZE,
              borderRadius: RADIUS.pill,
              backgroundColor: palette().primary,
              alignItems: "center",
              justifyContent: "center",
              ...overlayShadow(),
            }}
          >
            <UiIcon name="plus" size={14} color={palette().primaryForeground} strokeWidth={2.2} />
          </View>
        </If>

        <Each of={clusters()} key={(c) => c.id}>
          {(cluster) => {
            const isSelected = () =>
              cluster().comments.some((c) => c.id === props.activeCommentId);
            const count = () => cluster().comments.length;
            return (
              <View
                style={{
                  position: "absolute",
                  top: cluster().topY,
                  width: BUBBLE_SIZE,
                  height: BUBBLE_SIZE,
                }}
              >
                <PressableRow
                  testID={`artifact-margin-bubble-${cluster().primary.id}`}
                  radius={RADIUS.pill}
                  accessibilityLabel={
                    zh()
                      ? `查看或编辑批注（${count()} 条）`
                      : `View or edit comment (${count()})`
                  }
                  onPress={() => props.onSelectCluster(cluster())}
                  style={{
                    width: BUBBLE_SIZE,
                    height: BUBBLE_SIZE,
                    borderRadius: RADIUS.pill,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().primary : palette().border,
                    backgroundColor: isSelected() ? palette().primary : palette().surfaceSubtle,
                    alignItems: "center",
                    justifyContent: "center",
                    ...(isSelected() ? overlayShadow() : {}),
                  }}
                >
                  <UiIcon
                    name="message-square"
                    size={13}
                    color={isSelected() ? palette().primaryForeground : palette().inkMuted}
                    strokeWidth={1.9}
                  />
                </PressableRow>
                <If when={count() > 1}>
                  <View
                    testID={`artifact-margin-bubble-count-${cluster().primary.id}`}
                    style={{
                      position: "absolute",
                      top: -4,
                      right: -4,
                      minWidth: 15,
                      height: 15,
                      paddingHorizontal: SPACE.xs,
                      borderRadius: RADIUS.pill,
                      backgroundColor: palette().accent,
                      alignItems: "center",
                      justifyContent: "center",
                      pointerEvents: "none",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        fontWeight: "700",
                        color: palette().primaryForeground,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {String(count())}
                    </Text>
                  </View>
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}

export interface ArtifactCornerCommentBadgesProps {
  readonly comments: readonly ArtifactComment[];
  readonly activeCommentId?: string | null;
  readonly onSelectComment: (comment: ArtifactComment) => void;
}

/**
 * Floating top-right circular comment bubble anchors for HTML/SVG & PDF previews (zero bottom list).
 * Clicking any circular anchor opens the in-place floating edit card.
 */
export function ArtifactCornerCommentBadges(props: ArtifactCornerCommentBadgesProps) {
  const zh = () => language() === "zh";
  const active = () => props.comments.filter((c) => c.status !== "outdated" && !c.archivedHistory);

  return (
    <If when={active().length > 0}>
      <View
        testID="artifact-corner-comment-badges"
        style={{
          position: "absolute",
          top: 10,
          right: 10,
          maxWidth: "85%",
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "flex-end",
          alignItems: "center",
          gap: 6,
        }}
      >
        <Each of={active()} key={(item) => item.id}>
          {(item, idx) => {
            const isSelected = () => props.activeCommentId === item().id;
            return (
              <PressableRow
                testID={`artifact-corner-bubble-${item().id}`}
                radius={RADIUS.pill}
                accessibilityLabel={zh() ? `编辑批注 ${idx() + 1}` : `Edit comment ${idx() + 1}`}
                onPress={() => props.onSelectComment(item())}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: SPACE.xs,
                  height: BUBBLE_SIZE,
                  paddingHorizontal: SPACE.sm,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1,
                  borderColor: isSelected() ? palette().primary : palette().borderStrong,
                  backgroundColor: isSelected() ? palette().primary : palette().popover,
                  ...overlayShadow(),
                }}
              >
                <UiIcon
                  name="message-square"
                  size={12}
                  color={isSelected() ? palette().primaryForeground : palette().inkMuted}
                  strokeWidth={1.9}
                />
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontWeight: "600",
                    color: isSelected() ? palette().primaryForeground : palette().ink,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {String(idx() + 1)}
                </Text>
              </PressableRow>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
