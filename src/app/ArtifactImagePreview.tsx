import {
  cleanup, effect, Image, keymap, reduceMotion, Scroll, signal, Text, untracked, View,
  type ContextMenuEvent, type MouseEvent, type PinchEvent, type Point, type PressEvent, type ScrollRef, type WheelEvent,
} from "nsh";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../client";
import { language } from "../i18n";
import { V2Button } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { popupPaper } from "../theme/overlay";
import {
  formatImageLoadError, IMAGE_ORIGINAL_UPGRADE_ZOOM_THRESHOLD, IMAGE_PREVIEW_THUMBNAIL_MAX_WIDTH,
  isAbsoluteLocalPath, isImageTooLargePixelsError, resolveImagePreviewSrc, resolveLocalImageSrc, toFileImageSrc,
} from "./artifact-image-src";
import {
  classifyPinOrRegionGesture, clampImageZoom, computeActualSizeZoomScale, computeDoubleClickZoomTarget,
  computeDragBoxStageRect, computeFocusPointForAnchor, computeZoomStep, IMAGE_MAX_ZOOM, IMAGE_MIN_ZOOM,
  sanitizeImageDimensions, stagePointToNormalizedImage, viewportPointToContentPoint,
  type NormalizedImagePoint, type Point2D, type Rect2D, type Size2D,
} from "./artifact-image-viewport";
import { ArtifactImagePinOverlay, ArtifactImageZoomCapsule } from "./ArtifactImagePinOverlay";

export { isAbsoluteLocalPath, resolveLocalImageSrc, toFileImageSrc };

export interface ImageZoomCommand {
  readonly seq: number;
  readonly action: "in" | "out" | "fit" | "actual";
}

export interface ImageFocusRequest {
  readonly seq: number;
  readonly commentId: string;
  readonly anchor: ArtifactCommentAnchor;
  readonly preserveZoom?: boolean;
}

export interface ArtifactImagePreviewProps {
  readonly path: string;
  readonly title: string;
  readonly maxHeight: number;
  readonly client?: DroneClient | null;
  readonly projectCwd?: string;
  readonly annotateMode?: boolean;
  readonly showOutdatedGhost?: boolean;
  readonly reanchoringComment?: ArtifactComment | null;
  readonly comments?: readonly ArtifactComment[];
  readonly activeCommentId?: string | null;
  readonly zoomCommand?: ImageZoomCommand | null;
  readonly focusRequest?: ImageFocusRequest | null;
  readonly onOpenExternal?: () => void;
  readonly onDimensionsChange?: (dims: Size2D | null) => void;
  readonly onCreateAnchor?: (anchor: ArtifactCommentAnchor) => void;
  readonly onSelectComment?: (comment: ArtifactComment) => void;
  readonly onCommentContextMenu?: (comment: ArtifactComment, event: ContextMenuEvent) => void;
  readonly onImageContextMenu?: (info: { readonly pagePosition: Point; readonly normalizedPoint: NormalizedImagePoint }) => void;
}

export function ArtifactImagePreview(props: ArtifactImagePreviewProps) {
  const isZh = () => language() === "zh";
  const resolvedSrc = signal<string | null>(null);
  const usingThumbnail = signal(false);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const originalUpgradeNotice = signal<string | null>(null);
  const zoomScale = signal(1);
  const naturalDims = signal<Size2D | null>(null);
  const stageSize = signal<Size2D>({ width: 0, height: 0 });
  const dragStart = signal<Point2D | null>(null);
  const draftDragRect = signal<Rect2D | null>(null);
  const pulseCommentId = signal<string | null>(null);
  const isPanning = signal(false);

  let scrollRef: ScrollRef | undefined;
  let scrollOffset: Point2D = { x: 0, y: 0 };
  let panAnchor: { pageX: number; pageY: number; startX: number; startY: number } | null = null;
  let lastClick: { time: number; x: number; y: number } | null = null;
  let loadSeq = 0;
  let upgradeAttempted = false;
  let lastZoomCmdSeq = 0;
  let lastFocusSeq = 0;
  let pulseTimer: ReturnType<typeof setTimeout> | null = null;

  const clearPulseTimer = () => { if (pulseTimer !== null) { clearTimeout(pulseTimer); pulseTimer = null; } };
  effect(() => () => clearPulseTimer());

  effect(() => {
    const filePath = props.path;
    const thumbnailReader = props.client?.workspace;
    const cwd = props.projectCwd;
    const seq = ++loadSeq;
    cleanup(() => { loadSeq += 1; });
    untracked(() => {
      resolvedSrc.set(null); usingThumbnail.set(false); loadError.set(null); originalUpgradeNotice.set(null);
      upgradeAttempted = false; zoomScale.set(1); naturalDims.set(null); dragStart.set(null);
      draftDragRect.set(null); pulseCommentId.set(null); isPanning.set(false); panAnchor = null; lastClick = null;
      clearPulseTimer();
      scrollOffset = { x: 0, y: 0 };
      scrollRef?.zoomTo({ scale: 1, animated: false });
      scrollRef?.scrollTo({ x: 0, y: 0, animated: false });
      props.onDimensionsChange?.(null);
      if (!filePath.trim()) {
        loading.set(false);
        loadError.set(isZh() ? "图片路径无效" : "Invalid image path");
        return;
      }
      loading.set(true);
      void resolveImagePreviewSrc(filePath, { thumbnailReader, cwd, maxWidth: IMAGE_PREVIEW_THUMBNAIL_MAX_WIDTH }).then((result) => {
        if (seq !== loadSeq) return;
        loading.set(false);
        if (result.error || !result.src) {
          loadError.set(formatImageLoadError(result.error, isZh()));
          return;
        }
        resolvedSrc.set(result.src);
        usingThumbnail.set(result.isThumbnail);
        if (result.dimensions) { naturalDims.set(result.dimensions); props.onDimensionsChange?.(result.dimensions); }
      });
    });
  });

  effect(() => {
    const scale = zoomScale();
    if (!usingThumbnail() || scale <= IMAGE_ORIGINAL_UPGRADE_ZOOM_THRESHOLD || upgradeAttempted) return;
    upgradeAttempted = true;
    const filePath = untracked(() => props.path);
    const seq = loadSeq;
    void resolveLocalImageSrc(filePath).then((res) => {
      if (seq !== loadSeq) return;
      if (res.src && !res.error) {
        resolvedSrc.set(res.src);
        usingThumbnail.set(false);
        originalUpgradeNotice.set(null);
      } else if (isImageTooLargePixelsError(res.error)) {
        originalUpgradeNotice.set(formatImageLoadError(res.error, isZh()));
      }
    });
  });

  const stageHeight = () => Math.max(240, props.maxHeight - 88);
  const effectiveStage = (): Size2D => {
    const measured = stageSize();
    return { width: measured.width > 0 ? measured.width : 480, height: measured.height > 0 ? measured.height : stageHeight() };
  };

  const applyZoom = (nextScale: number, focus?: Point2D) => {
    const clamped = clampImageZoom(nextScale);
    zoomScale.set(clamped);
    const st = effectiveStage();
    scrollRef?.zoomTo({ scale: clamped, x: focus?.x ?? st.width / 2, y: focus?.y ?? st.height / 2, animated: !reduceMotion() });
  };

  const zoomIn = () => applyZoom(computeZoomStep(zoomScale(), "in"));
  const zoomOut = () => applyZoom(computeZoomStep(zoomScale(), "out"));
  const zoomFit = () => applyZoom(1);
  const zoomActual = () => applyZoom(computeActualSizeZoomScale(effectiveStage(), naturalDims()));

  effect(() => {
    const cmd = props.zoomCommand;
    if (!cmd || cmd.seq <= lastZoomCmdSeq) return;
    lastZoomCmdSeq = cmd.seq;
    untracked(() => {
      if (cmd.action === "in") zoomIn();
      else if (cmd.action === "out") zoomOut();
      else if (cmd.action === "fit") zoomFit();
      else if (cmd.action === "actual") zoomActual();
    });
  });

  effect(() => {
    const req = props.focusRequest;
    if (!req || req.seq <= lastFocusSeq || !resolvedSrc() || !naturalDims()) return;
    lastFocusSeq = req.seq;
    untracked(() => {
      if (!req.preserveZoom) {
        const target = computeFocusPointForAnchor(req.anchor, effectiveStage(), naturalDims(), zoomScale());
        if (target) applyZoom(target.targetScale, { x: target.x, y: target.y });
      }
      pulseCommentId.set(req.commentId);
      clearPulseTimer();
      pulseTimer = setTimeout(() => { pulseTimer = null; pulseCommentId.set(null); }, reduceMotion() ? 600 : 1200);
    });
  });

  effect(() =>
    keymap.bind(
      { "mod+plus": zoomIn, "mod+=": zoomIn, "mod+minus": zoomOut, "mod+0": zoomFit, "mod+1": zoomActual },
      { when: "notEditing" },
    ),
  );

  effect(() => {
    void props.annotateMode;
    untracked(() => {
      dragStart.set(null);
      draftDragRect.set(null);
      panAnchor = null;
      isPanning.set(false);
    });
  });

  const handlePinch = (e: PinchEvent) => {
    if (!Number.isFinite(e.delta) || e.delta === 0) return;
    const prev = zoomScale();
    const next = clampImageZoom(prev * Math.exp(Math.max(-2, Math.min(2, e.delta))));
    const focus = viewportPointToContentPoint(e.position, scrollOffset, effectiveStage(), prev);
    zoomScale.set(next);
    scrollRef?.zoomTo({ scale: next, x: focus.x, y: focus.y, animated: false });
  };

  const handleWheel = (e: WheelEvent) => {
    if (!e.modifiers?.platform && !e.modifiers?.control) return;
    if (!Number.isFinite(e.delta.y) || e.delta.y === 0) return;
    const prev = zoomScale();
    const next = clampImageZoom(prev * (e.delta.y < 0 ? 1.12 : 1 / 1.12));
    const focus = viewportPointToContentPoint(e.position, scrollOffset, effectiveStage(), prev);
    zoomScale.set(next);
    scrollRef?.zoomTo({ scale: next, x: focus.x, y: focus.y, animated: false });
  };

  const handlePressDown = (e: PressEvent) => {
    if (props.annotateMode) {
      dragStart.set({ x: e.position.x, y: e.position.y });
      draftDragRect.set(null);
      return;
    }
    const now = Date.now();
    const isDoubleClick =
      e.clickCount >= 2 ||
      (lastClick !== null &&
        now - lastClick.time < 320 &&
        Math.hypot(e.position.x - lastClick.x, e.position.y - lastClick.y) < 10);
    if (isDoubleClick) {
      lastClick = null;
      applyZoom(computeDoubleClickZoomTarget(zoomScale(), effectiveStage(), naturalDims()), { x: e.position.x, y: e.position.y });
      return;
    }
    lastClick = { time: now, x: e.position.x, y: e.position.y };
    if (zoomScale() > 1.02) {
      isPanning.set(true);
      panAnchor = { pageX: e.pagePosition.x, pageY: e.pagePosition.y, startX: scrollOffset.x, startY: scrollOffset.y };
    }
  };

  const cancelActivePointer = () => {
    dragStart.set(null);
    draftDragRect.set(null);
    if (panAnchor) {
      panAnchor = null;
      isPanning.set(false);
    }
  };
  const clearCanvasInteraction = () => {
    lastClick = null;
    cancelActivePointer();
  };

  const handleMouseMove = (e: MouseEvent) => {
    if (!e.pressedButton) {
      if (panAnchor || dragStart()) cancelActivePointer();
      return;
    }
    if (props.annotateMode) {
      const start = dragStart();
      if (start) draftDragRect.set(computeDragBoxStageRect(start, e.position, effectiveStage(), naturalDims(), zoomScale()));
      return;
    }
    if (panAnchor) {
      const st = effectiveStage();
      const scale = zoomScale();
      const maxX = Math.max(0, st.width * scale - st.width);
      const maxY = Math.max(0, st.height * scale - st.height);
      const nextX = Math.max(0, Math.min(maxX, panAnchor.startX - (e.pagePosition.x - panAnchor.pageX)));
      const nextY = Math.max(0, Math.min(maxY, panAnchor.startY - (e.pagePosition.y - panAnchor.pageY)));
      scrollOffset = { x: nextX, y: nextY };
      scrollRef?.scrollTo({ x: nextX, y: nextY, animated: false });
    }
  };

  const handleMouseUp = (e: MouseEvent) => {
    if (props.annotateMode) {
      const start = dragStart();
      dragStart.set(null);
      draftDragRect.set(null);
      if (!start) return;
      const anchor = classifyPinOrRegionGesture(start, e.position, effectiveStage(), naturalDims(), zoomScale());
      if (anchor) props.onCreateAnchor?.(anchor);
      return;
    }
    if (panAnchor) { panAnchor = null; isPanning.set(false); }
  };

  const handleContextMenu = (e: ContextMenuEvent) => {
    props.onImageContextMenu?.({
      pagePosition: e.pagePosition,
      normalizedPoint: stagePointToNormalizedImage(e.position, effectiveStage(), naturalDims()),
    });
  };

  return (
    <View testID="artifact-preview-image-card" style={{ width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: 10, gap: 8 }}>
      <If when={loading()}>
        <View testID="artifact-preview-image-loading" style={{ width: "100%", height: stageHeight(), borderRadius: RADIUS.control, backgroundColor: palette().canvas, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{isZh() ? "正在加载图片…" : "Loading image…"}</Text>
        </View>
      </If>

      <If when={!loading() && Boolean(loadError())}>
        <View testID="artifact-preview-image-error" style={{ width: "100%", minHeight: 140, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: SPACE.lg, gap: SPACE.sm, justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().destructive }}>{isZh() ? "无法内嵌预览该图片" : "Unable to preview image inline"}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>{loadError() ?? ""}</Text>
          <If when={Boolean(props.onOpenExternal)}>
            <View style={{ flexDirection: "row", paddingTop: 2 }}>
              <V2Button testID="artifact-preview-image-open-btn" variant="primary" size="xs" onPress={() => props.onOpenExternal?.()}>
                {isZh() ? "用系统预览打开" : "Open in System Viewer"}
              </V2Button>
            </View>
          </If>
        </View>
      </If>

      <If when={!loading() && !loadError() && Boolean(resolvedSrc())}>
        <View testID="artifact-image-stage-shell" style={{ width: "100%", height: stageHeight(), position: "relative", borderRadius: RADIUS.control, overflow: "hidden", backgroundColor: palette().canvas }} onPinch={handlePinch} onWheel={handleWheel}>
          <Scroll
            ref={(r) => { scrollRef = r; }}
            testID="artifact-image-scroll"
            zoomable={true} minimumZoomScale={IMAGE_MIN_ZOOM} maximumZoomScale={IMAGE_MAX_ZOOM} zoomScale={zoomScale()} centerContent={true}
            onScroll={(e) => {
              scrollOffset = { x: e.offset.x, y: e.offset.y };
              if (Number.isFinite(e.zoomScale) && Math.abs(e.zoomScale - zoomScale()) > 0.01) zoomScale.set(clampImageZoom(e.zoomScale));
            }}
            style={{ width: "100%", height: "100%" }}
          >
            <View
              testID="artifact-image-canvas"
              onLayout={(e) => { const s = e.bounds?.size; if (s && s.width > 0 && s.height > 0) stageSize.set({ width: s.width, height: s.height }); }}
              style={{ width: "100%", height: stageHeight(), position: "relative" }}
            >
              <View
                testID="artifact-image-gesture-layer"
                onPressDown={handlePressDown} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp} onMouseLeave={cancelActivePointer} onContextMenu={handleContextMenu}
                style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, cursor: props.annotateMode ? "crosshair" : isPanning() ? "grabbing" : zoomScale() > 1.02 ? "grab" : "default" }}
              >
                <Image
                  testID="artifact-preview-image" src={resolvedSrc() ?? ""}
                  onLoad={(e) => { const dims = sanitizeImageDimensions(e?.size); if (dims) { naturalDims.set(dims); props.onDimensionsChange?.(dims); } }}
                  onError={(e) => { loadError.set(e?.message || (isZh() ? "图片解码失败，可尝试使用系统预览打开。" : "Failed to decode image.")); }}
                  style={{ width: "100%", height: stageHeight(), objectFit: "contain" }}
                />
              </View>
              <ArtifactImagePinOverlay
                comments={props.comments ?? []} stageSize={effectiveStage()} naturalDims={naturalDims()} zoomScale={zoomScale()}
                annotateMode={props.annotateMode} showOutdatedGhost={props.showOutdatedGhost} activeCommentId={props.activeCommentId} pulseCommentId={pulseCommentId()} draftDragRect={draftDragRect()}
                onSelectComment={(c) => { clearCanvasInteraction(); props.onSelectComment?.(c); }} onCommentContextMenu={props.onCommentContextMenu} onPinPointerDown={clearCanvasInteraction}
              />
            </View>
          </Scroll>

          <If when={Boolean(props.annotateMode)}>
            <View testID="artifact-image-annotate-hint" style={{ position: "absolute", pointerEvents: "none", top: 10, alignSelf: "center", paddingHorizontal: SPACE.md, paddingVertical: SPACE.xs, borderRadius: RADIUS.tag, borderWidth: 1, borderColor: palette().borderStrong, ...popupPaper() }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().ink }}>
                {props.reanchoringComment
                  ? (isZh() ? "重新框选旧批注 · 单击落针或拖拽框选 · 按 Esc 取消" : "Re-anchoring outdated comment · Click pin or drag region · Esc to cancel")
                  : (isZh() ? "单击落针 · 拖拽框选局部区域 · 按 Esc 退出" : "Click to drop pin · Drag to select region · Press Esc to exit")}
              </Text>
            </View>
          </If>

          <ArtifactImageZoomCapsule zoomScale={zoomScale()} onZoomIn={zoomIn} onZoomOut={zoomOut} onZoomFit={zoomFit} onZoomActual={zoomActual} />
        </View>
      </If>

      <If when={!loading() && !loadError() && Boolean(originalUpgradeNotice())}>
        <View testID="artifact-preview-image-oom-notice" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle }}>
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 16 }}>{originalUpgradeNotice() ?? ""}</Text>
          <If when={Boolean(props.onOpenExternal)}>
            <V2Button testID="artifact-preview-image-oom-open-btn" variant="primary" size="xs" onPress={() => props.onOpenExternal?.()}>
              {isZh() ? "用系统预览打开" : "Open in System Viewer"}
            </V2Button>
          </If>
        </View>
      </If>
    </View>
  );
}
