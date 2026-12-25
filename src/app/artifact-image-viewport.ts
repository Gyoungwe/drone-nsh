import type { ArtifactCommentAnchor } from "../client";

export const IMAGE_MIN_ZOOM = 0.25;
export const IMAGE_MAX_ZOOM = 6;
export const IMAGE_ZOOM_STEP = 1.25;
export const DRAG_REGION_THRESHOLD = 6;
export const MAX_IMAGE_DIMENSION = 65_536;

export function sanitizeImageDimensions(dims: Size2D | null | undefined): Size2D | null {
  if (!dims || !Number.isFinite(dims.width) || !Number.isFinite(dims.height)) return null;
  const width = Math.round(dims.width);
  const height = Math.round(dims.height);
  if (width < 1 || height < 1 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    return null;
  }
  return { width, height };
}

/**
 * Converts a pointer position in the outer `<Scroll>` viewport (`artifact-image-stage-shell`)
 * into unzoomed content coordinates expected by `scrollRef.zoomTo({ x, y })`.
 */
export function viewportPointToContentPoint(
  viewportPoint: Point2D,
  scrollOffset: Point2D,
  stageSize: Size2D,
  zoomScale: number,
): Point2D {
  const sw = Number.isFinite(stageSize.width) && stageSize.width > 0 ? stageSize.width : 0;
  const sh = Number.isFinite(stageSize.height) && stageSize.height > 0 ? stageSize.height : 0;
  const scale = clampImageZoom(zoomScale);
  const padX = Math.max(0, (sw - sw * scale) / 2);
  const padY = Math.max(0, (sh - sh * scale) / 2);
  const offX = Number.isFinite(scrollOffset.x) ? Math.max(0, scrollOffset.x) : 0;
  const offY = Number.isFinite(scrollOffset.y) ? Math.max(0, scrollOffset.y) : 0;
  const vx = Number.isFinite(viewportPoint.x) ? viewportPoint.x : sw / 2;
  const vy = Number.isFinite(viewportPoint.y) ? viewportPoint.y : sh / 2;
  const cx = (offX + vx - padX) / scale;
  const cy = (offY + vy - padY) / scale;
  return {
    x: sw > 0 ? Math.max(0, Math.min(sw, cx)) : Math.max(0, cx),
    y: sh > 0 ? Math.max(0, Math.min(sh, cy)) : Math.max(0, cy),
  };
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Size2D {
  readonly width: number;
  readonly height: number;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface NormalizedImagePoint {
  readonly x: number;
  readonly y: number;
  readonly inside: boolean;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function roundCoord(value: number): number {
  return Math.round(clamp01(value) * 10000) / 10000;
}

export function clampImageZoom(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.round(Math.max(IMAGE_MIN_ZOOM, Math.min(IMAGE_MAX_ZOOM, scale)) * 1000) / 1000;
}

export function computeZoomStep(currentScale: number, direction: "in" | "out"): number {
  const safe = clampImageZoom(currentScale);
  return clampImageZoom(direction === "in" ? safe * IMAGE_ZOOM_STEP : safe / IMAGE_ZOOM_STEP);
}

/** Inverse scale factor so image pins & corner badges keep a crisp fixed visual size when zoomed in. */
export function computeOverlayInverseScale(zoomScale: number): number {
  const safe = Math.max(0.75, clampImageZoom(zoomScale));
  return Math.round((1 / safe) * 10000) / 10000;
}

/** Inverse-scaled stroke/radius width so region outlines stay thin and crisp at 200%–600% zoom. */
export function computeOverlayBorderWidth(baseWidth: number, zoomScale: number): number {
  const safeBase = Number.isFinite(baseWidth) && baseWidth > 0 ? baseWidth : 1;
  const safe = Math.max(1, clampImageZoom(zoomScale));
  return Math.max(0.35, Math.round((safeBase / safe) * 1000) / 1000);
}

/**
 * Computes the rendered image rectangle inside a container using `objectFit: "contain"`.
 * Strictly excludes horizontal or vertical letterbox whitespace so normalized `[0, 1]`
 * coordinates always map to true image pixels.
 */
export function computeContainImageRect(
  stageWidth: number,
  stageHeight: number,
  naturalWidth?: number,
  naturalHeight?: number,
): Rect2D {
  const sw = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 0;
  const sh = Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 0;
  if (sw === 0 || sh === 0) return { x: 0, y: 0, width: 0, height: 0 };
  if (
    typeof naturalWidth !== "number" ||
    typeof naturalHeight !== "number" ||
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return { x: 0, y: 0, width: sw, height: sh };
  }
  const stageAspect = sw / sh;
  const imageAspect = naturalWidth / naturalHeight;
  if (imageAspect > stageAspect) {
    const width = sw;
    const height = sw / imageAspect;
    return { x: 0, y: (sh - height) / 2, width, height };
  }
  const height = sh;
  const width = sh * imageAspect;
  return { x: (sw - width) / 2, y: 0, width, height };
}

/**
 * Maps an unzoomed stage point (`e.position`) into normalized `[0, 1]` coordinates relative
 * to the actual rendered image rect (excluding contain letterbox margins).
 */
export function stagePointToNormalizedImage(
  point: Point2D,
  stageSize: Size2D,
  naturalDims: Size2D | null,
): NormalizedImagePoint {
  const rect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims?.width,
    naturalDims?.height,
  );
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0.5, y: 0.5, inside: false };
  }
  const inside =
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height;
  const nx = roundCoord((point.x - rect.x) / rect.width);
  const ny = roundCoord((point.y - rect.y) / rect.height);
  return { x: nx, y: ny, inside };
}

/**
 * Maps a normalized `image_pin` or `image_region` anchor back into unzoomed stage coordinates
 * for rendering overlays directly aligned to the `contain`-fitted image.
 */
export function normalizedImageToStageRect(
  anchor: Pick<ArtifactCommentAnchor, "kind" | "x" | "y" | "width" | "height">,
  stageSize: Size2D,
  naturalDims: Size2D | null,
): Rect2D | null {
  if (typeof anchor.x !== "number" || typeof anchor.y !== "number" || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) {
    return null;
  }
  const rect = computeContainImageRect(stageSize.width, stageSize.height, naturalDims?.width, naturalDims?.height);
  if (rect.width <= 0 || rect.height <= 0) return null;
  const nx = clamp01(anchor.x);
  const ny = clamp01(anchor.y);
  const x = rect.x + nx * rect.width;
  const y = rect.y + ny * rect.height;
  let width = 0;
  let height = 0;
  if (anchor.kind === "image_region") {
    if (typeof anchor.width !== "number" || typeof anchor.height !== "number" || !Number.isFinite(anchor.width) || !Number.isFinite(anchor.height) || anchor.width <= 0 || anchor.height <= 0) {
      return null;
    }
    width = Math.min(clamp01(anchor.width) * rect.width, rect.x + rect.width - x);
    height = Math.min(clamp01(anchor.height) * rect.height, rect.y + rect.height - y);
  }
  return { x, y, width, height };
}

/** Computes the `<Scroll>` zoomScale that renders the image at 1:1 natural pixels. */
export function computeActualSizeZoomScale(
  stageSize: Size2D,
  naturalDims: Size2D | null,
): number {
  if (!naturalDims || naturalDims.width <= 0 || naturalDims.height <= 0) return 1;
  const rect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims.width,
    naturalDims.height,
  );
  if (rect.width <= 0) return 1;
  return clampImageZoom(naturalDims.width / rect.width);
}

/**
 * Double-click toggle target:
 * - If currently zoomed (not Fit), resets to Fit (`1`).
 * - If at Fit (`~1`), zooms to 100% actual size (or `2` = 200% if the image is smaller than the viewport).
 */
export function computeDoubleClickZoomTarget(
  currentScale: number,
  stageSize: Size2D,
  naturalDims: Size2D | null,
): number {
  if (Math.abs(currentScale - 1) > 0.05) return 1;
  if (!naturalDims || naturalDims.width <= 0 || naturalDims.height <= 0) return 2;
  const rect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims.width,
    naturalDims.height,
  );
  if (rect.width <= 0 || rect.height <= 0) return 2;
  if (naturalDims.width <= rect.width + 1 && naturalDims.height <= rect.height + 1) {
    return 2;
  }
  const actual = clampImageZoom(naturalDims.width / rect.width);
  return actual > 1.05 ? actual : 2;
}

/**
 * Classifies a pointer down→up gesture in annotate mode:
 * - Displacement `< DRAG_REGION_THRESHOLD` (6pt): `image_pin` (requires start inside rendered image)
 * - Displacement `>= DRAG_REGION_THRESHOLD`: `image_region` clamped to `[0, 1]`
 */
export function classifyPinOrRegionGesture(
  start: Point2D,
  end: Point2D,
  stageSize: Size2D,
  naturalDims: Size2D | null,
  zoomScale = 1,
): ArtifactCommentAnchor | null {
  const safeScale = Math.max(1, clampImageZoom(zoomScale));
  const threshold = DRAG_REGION_THRESHOLD / safeScale;
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const startNorm = stagePointToNormalizedImage(start, stageSize, naturalDims);
  const safeDims = sanitizeImageDimensions(naturalDims);
  const dimsFields = safeDims ? { imageWidth: safeDims.width, imageHeight: safeDims.height } : {};

  if (dist < threshold) {
    if (!startNorm.inside) return null;
    return {
      kind: "image_pin",
      x: startNorm.x,
      y: startNorm.y,
      ...dimsFields,
    };
  }

  const clipped = computeDragBoxStageRect(start, end, stageSize, naturalDims, zoomScale);
  if (!clipped) return null;
  const imgRect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims?.width,
    naturalDims?.height,
  );
  if (imgRect.width <= 0 || imgRect.height <= 0) return null;
  const left = roundCoord((clipped.x - imgRect.x) / imgRect.width);
  const top = roundCoord((clipped.y - imgRect.y) / imgRect.height);
  const width = roundCoord(Math.min(clipped.width / imgRect.width, 1 - left));
  const height = roundCoord(Math.min(clipped.height / imgRect.height, 1 - top));
  if (width < 0.002 || height < 0.002) {
    if (!startNorm.inside) return null;
    return { kind: "image_pin", x: startNorm.x, y: startNorm.y, ...dimsFields };
  }
  return {
    kind: "image_region",
    x: left,
    y: top,
    width,
    height,
    ...dimsFields,
  };
}

/** Computes a live drag preview rect in unzoomed stage coordinates clamped to the rendered image. */
export function computeDragBoxStageRect(
  start: Point2D,
  current: Point2D,
  stageSize: Size2D,
  naturalDims: Size2D | null,
  zoomScale = 1,
): Rect2D | null {
  const threshold = DRAG_REGION_THRESHOLD / Math.max(1, clampImageZoom(zoomScale));
  if (Math.hypot(current.x - start.x, current.y - start.y) < threshold) return null;
  const imgRect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims?.width,
    naturalDims?.height,
  );
  if (imgRect.width <= 0 || imgRect.height <= 0) return null;
  const rawLeft = Math.min(start.x, current.x);
  const rawRight = Math.max(start.x, current.x);
  const rawTop = Math.min(start.y, current.y);
  const rawBottom = Math.max(start.y, current.y);
  const x1 = Math.max(imgRect.x, rawLeft);
  const x2 = Math.min(imgRect.x + imgRect.width, rawRight);
  const y1 = Math.max(imgRect.y, rawTop);
  const y2 = Math.min(imgRect.y + imgRect.height, rawBottom);
  if (x2 <= x1 || y2 <= y1) return null;
  return {
    x: x1,
    y: y1,
    width: x2 - x1,
    height: y2 - y1,
  };
}

/** Computes the unzoomed content center and target zoom scale to focus an image anchor. */
export function computeFocusPointForAnchor(
  anchor: ArtifactCommentAnchor,
  stageSize: Size2D,
  naturalDims: Size2D | null,
  currentScale: number,
): { readonly x: number; readonly y: number; readonly targetScale: number } | null {
  const rect = normalizedImageToStageRect(anchor, stageSize, naturalDims);
  if (!rect) return null;
  if (anchor.kind === "image_region" && rect.width > 4 && rect.height > 4) {
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    const fitW = (stageSize.width * 0.65) / rect.width;
    const fitH = (stageSize.height * 0.65) / rect.height;
    const targetScale = clampImageZoom(Math.max(1.5, Math.min(3.5, Math.min(fitW, fitH))));
    return { x: cx, y: cy, targetScale };
  }
  const targetScale = clampImageZoom(Math.max(currentScale, 2));
  return { x: rect.x, y: rect.y, targetScale };
}
