import { Text, View, type ContextMenuEvent } from "nsh";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import { V2Button } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { overlayShadow, popupPaper } from "../theme/overlay";
import {
  computeOverlayBorderWidth,
  computeOverlayInverseScale,
  normalizedImageToStageRect,
  type Rect2D,
  type Size2D,
} from "./artifact-image-viewport";

export interface ArtifactImagePinOverlayProps {
  readonly comments: readonly ArtifactComment[];
  readonly stageSize: Size2D;
  readonly naturalDims: Size2D | null;
  readonly zoomScale?: number;
  readonly annotateMode?: boolean;
  readonly showOutdatedGhost?: boolean;
  readonly activeCommentId?: string | null;
  readonly pulseCommentId?: string | null;
  readonly draftDragRect?: Rect2D | null;
  readonly onSelectComment?: (comment: ArtifactComment) => void;
  readonly onCommentContextMenu?: (comment: ArtifactComment, event: ContextMenuEvent) => void;
  readonly onPinPointerDown?: () => void;
}

export interface IndexedImageAnchorComment {
  readonly index: number;
  readonly comment: ArtifactComment;
  readonly rect: Rect2D;
}

/** Collects active `image_pin` / `image_region` comments with sequential 1-based badge numbers. */
export function resolveImageAnchorComments(
  comments: readonly ArtifactComment[],
  stageSize: Size2D,
  naturalDims: Size2D | null,
): IndexedImageAnchorComment[] {
  const out: IndexedImageAnchorComment[] = [];
  let idx = 0;
  for (const comment of comments) {
    if (comment.status === "outdated" || comment.archivedHistory) continue;
    const kind = comment.anchor.kind;
    if (kind !== "image_pin" && kind !== "image_region") continue;
    const rect = normalizedImageToStageRect(comment.anchor, stageSize, naturalDims);
    if (!rect) continue;
    idx += 1;
    out.push({ index: idx, comment, rect });
  }
  return out;
}

/** Collects non-archived outdated image anchors for opt-in low-opacity dashed ghost preview (off by default). */
export function resolveOutdatedGhostComments(
  comments: readonly ArtifactComment[],
  stageSize: Size2D,
  naturalDims: Size2D | null,
): IndexedImageAnchorComment[] {
  const out: IndexedImageAnchorComment[] = [];
  let idx = 0;
  for (const comment of comments) {
    if (comment.status !== "outdated" || comment.archivedHistory) continue;
    const kind = comment.anchor.kind;
    if (kind !== "image_pin" && kind !== "image_region") continue;
    const rect = normalizedImageToStageRect(comment.anchor, stageSize, naturalDims);
    if (!rect) continue;
    idx += 1;
    out.push({ index: idx, comment, rect });
  }
  return out;
}

const PIN_SIZE = 22;

/**
 * Renders numbered `image_pin` markers, `image_region` boxes, and live drag-selection
 * preview directly aligned over the `contain`-fitted image inside the zoomable stage.
 */
export function ArtifactImagePinOverlay(props: ArtifactImagePinOverlayProps) {
  const isZh = () => language() === "zh";
  const items = () =>
    resolveImageAnchorComments(props.comments, props.stageSize, props.naturalDims);
  const ghostItems = () =>
    props.showOutdatedGhost
      ? resolveOutdatedGhostComments(props.comments, props.stageSize, props.naturalDims)
      : [];
  const invScale = () => computeOverlayInverseScale(props.zoomScale ?? 1);
  const borderW = (base: number) => computeOverlayBorderWidth(base, props.zoomScale ?? 1);
  const invTransform = () => {
    const s = invScale();
    return s !== 1 ? [{ scale: s }] : undefined;
  };

  return (
    <View
      testID="artifact-image-pin-overlay"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        pointerEvents: props.annotateMode ? "none" : "box-none",
      }}
    >
      <Each of={items()} key={(entry) => entry.comment.id}>
        {(entry) => {
          const isActive = () => props.activeCommentId === entry().comment.id;
          const isPulsing = () => props.pulseCommentId === entry().comment.id;
          const isRegion = () => entry().comment.anchor.kind === "image_region";
          const isResolved = () => entry().comment.status === "resolved";
          const pinBg = () => {
            const p = palette();
            if (isActive() || isPulsing()) return p.primary;
            if (isResolved()) return p.ok;
            return p.accent;
          };

          return (
            <If
              when={isRegion()}
              else={
                <View
                  testID={`artifact-image-pin-${entry().comment.id}`}
                  role="button"
                  accessibilityLabel={
                    isZh()
                      ? `图片批注 #${entry().index}`
                      : `Image comment pin #${entry().index}`
                  }
                  onPressDown={() => props.onPinPointerDown?.()}
                  onPress={() => props.onSelectComment?.(entry().comment)}
                  onContextMenu={(e) => props.onCommentContextMenu?.(entry().comment, e)}
                  style={{
                    position: "absolute",
                    left: Math.max(-Math.floor(((isPulsing() ? PIN_SIZE + 4 : PIN_SIZE) * (1 - invScale())) / 2), Math.round(entry().rect.x - (isPulsing() ? PIN_SIZE + 4 : PIN_SIZE) / 2)),
                    top: Math.max(-Math.floor(((isPulsing() ? PIN_SIZE + 4 : PIN_SIZE) * (1 - invScale())) / 2), Math.round(entry().rect.y - (isPulsing() ? PIN_SIZE + 4 : PIN_SIZE) / 2)),
                    width: isPulsing() ? PIN_SIZE + 4 : PIN_SIZE,
                    height: isPulsing() ? PIN_SIZE + 4 : PIN_SIZE,
                    borderRadius: RADIUS.pill,
                    backgroundColor: pinBg(),
                    borderWidth: isActive() || isPulsing() ? 2 : 1.5,
                    borderColor: palette().popover,
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    transform: invTransform(),
                    ...overlayShadow(),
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
                    {String(entry().index)}
                  </Text>
                </View>
              }
            >
              <View
                testID={`artifact-image-region-${entry().comment.id}`}
                role="button"
                accessibilityLabel={
                  isZh()
                    ? `图片框选批注 #${entry().index}`
                    : `Image region comment #${entry().index}`
                }
                onPressDown={() => props.onPinPointerDown?.()}
                onPress={() => props.onSelectComment?.(entry().comment)}
                onContextMenu={(e) => props.onCommentContextMenu?.(entry().comment, e)}
                style={{
                  position: "absolute",
                  left: Math.round(entry().rect.x),
                  top: Math.round(entry().rect.y),
                  width: Math.max(16, Math.round(entry().rect.width)),
                  height: Math.max(16, Math.round(entry().rect.height)),
                  borderRadius: borderW(RADIUS.tag),
                  borderWidth: borderW(isActive() || isPulsing() ? 2.5 : 1.5),
                  borderColor: pinBg(),
                  backgroundColor: isActive() || isPulsing()
                    ? palette().infoSurface
                    : palette().warnSurface,
                  opacity: isActive() || isPulsing() ? 0.82 : 0.58,
                  cursor: "pointer",
                }}
              >
                <View
                  style={{
                    position: "absolute",
                    top: -9,
                    left: -9,
                    minWidth: 18,
                    height: 18,
                    paddingHorizontal: 4,
                    borderRadius: RADIUS.pill,
                    backgroundColor: pinBg(),
                    borderWidth: 1,
                    borderColor: palette().popover,
                    alignItems: "center",
                    justifyContent: "center",
                    transform: invTransform(),
                    ...overlayShadow(),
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
                    {String(entry().index)}
                  </Text>
                </View>
              </View>
            </If>
          );
        }}
      </Each>

      <If when={Boolean(props.showOutdatedGhost) && ghostItems().length > 0}>
        <Each of={ghostItems()} key={(entry) => `ghost-${entry.comment.id}`}>
          {(entry) => {
            const isRegion = () => entry().comment.anchor.kind === "image_region";
            return (
              <If
                when={isRegion()}
                else={
                  <View
                    testID={`artifact-image-ghost-${entry().comment.id}`}
                    style={{
                      position: "absolute",
                      pointerEvents: "none",
                      left: Math.round(entry().rect.x - PIN_SIZE / 2),
                      top: Math.round(entry().rect.y - PIN_SIZE / 2),
                      width: PIN_SIZE,
                      height: PIN_SIZE,
                      borderRadius: RADIUS.pill,
                      borderWidth: borderW(1.5),
                      borderStyle: "dashed",
                      borderColor: palette().warn,
                      backgroundColor: palette().warnSurface,
                      opacity: 0.45,
                    }}
                  />
                }
              >
                <View
                  testID={`artifact-image-ghost-${entry().comment.id}`}
                  style={{
                    position: "absolute",
                    pointerEvents: "none",
                    left: Math.round(entry().rect.x),
                    top: Math.round(entry().rect.y),
                    width: Math.max(16, Math.round(entry().rect.width)),
                    height: Math.max(16, Math.round(entry().rect.height)),
                    borderRadius: borderW(RADIUS.tag),
                    borderWidth: borderW(1.5),
                    borderStyle: "dashed",
                    borderColor: palette().warn,
                    backgroundColor: palette().warnSurface,
                    opacity: 0.45,
                  }}
                />
              </If>
            );
          }}
        </Each>
      </If>

      <If when={Boolean(props.draftDragRect && props.draftDragRect.width >= 2 && props.draftDragRect.height >= 2)}>
        <View
          testID="artifact-image-drag-region-preview"
          style={{
            position: "absolute",
            pointerEvents: "none",
            left: Math.round(props.draftDragRect?.x ?? 0),
            top: Math.round(props.draftDragRect?.y ?? 0),
            width: Math.round(props.draftDragRect?.width ?? 0),
            height: Math.round(props.draftDragRect?.height ?? 0),
            borderRadius: borderW(RADIUS.tag),
            borderWidth: borderW(1.5),
            borderStyle: "dashed",
            borderColor: palette().accent,
            backgroundColor: palette().warnSurface,
            opacity: 0.65,
          }}
        />
      </If>
    </View>
  );
}

export interface ArtifactImageZoomCapsuleProps {
  readonly zoomScale: number;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onZoomFit: () => void;
  readonly onZoomActual: () => void;
}

/** Minimalist bottom-centered floating zoom capsule for `ArtifactImagePreview`. */
export function ArtifactImageZoomCapsule(props: ArtifactImageZoomCapsuleProps) {
  const isZh = () => language() === "zh";
  const isNotFit = () => Math.abs(props.zoomScale - 1) > 0.02;
  return (
    <View
      testID="artifact-image-zoom-capsule"
      style={{
        position: "absolute", bottom: 10, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: SPACE.xxs,
        paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xs, borderRadius: RADIUS.pill,
        borderWidth: 1, borderColor: palette().borderStrong, ...popupPaper(),
      }}
    >
      <V2Button testID="artifact-image-zoom-out" variant="ghost" size="xs" accessibilityLabel={isZh() ? "缩小" : "Zoom out"} onPress={props.onZoomOut}>−</V2Button>
      <Text testID="artifact-image-zoom-pct" style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], paddingHorizontal: 4 }}>
        {`${Math.round(props.zoomScale * 100)}%`}
      </Text>
      <V2Button testID="artifact-image-zoom-in" variant="ghost" size="xs" accessibilityLabel={isZh() ? "放大" : "Zoom in"} onPress={props.onZoomIn}>+</V2Button>
      <V2Button testID="artifact-image-zoom-fit" variant={!isNotFit() ? "secondary" : "ghost"} size="xs" onPress={props.onZoomFit}>
        {isZh() ? "适应" : "Fit"}
      </V2Button>
      <V2Button testID="artifact-image-zoom-actual" variant="ghost" size="xs" onPress={props.onZoomActual}>1:1</V2Button>
      <If when={isNotFit()}>
        <V2Button testID="artifact-image-zoom-reset" variant="ghost" size="xs" accessibilityLabel={isZh() ? "重置缩放" : "Reset zoom"} onPress={props.onZoomFit}>
          {isZh() ? "复位" : "Reset"}
        </V2Button>
      </If>
    </View>
  );
}
