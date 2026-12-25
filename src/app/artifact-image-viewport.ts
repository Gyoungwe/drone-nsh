import type { ArtifactCommentAnchor } from "../client";

export const IMAGE_MIN_ZOOM = 0.25;
export const IMAGE_MAX_ZOOM = 6;
export const IMAGE_ZOOM_STEP = 1.25;
export const DRAG_REGION_THRESHOLD = 6;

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
  if (typeof anchor.x !== "number" || typeof anchor.y !== "number") return null;
  const rect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims?.width,
    naturalDims?.height,
  );
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = rect.x + clamp01(anchor.x) * rect.width;
  const y = rect.y + clamp01(anchor.y) * rect.height;
  const width = anchor.kind === "image_region" && typeof anchor.width === "number"
    ? clamp01(anchor.width) * rect.width
    : 0;
  const height = anchor.kind === "image_region" && typeof anchor.height === "number"
    ? clamp01(anchor.height) * rect.height
    : 0;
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
): ArtifactCommentAnchor | null {
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const startNorm = stagePointToNormalizedImage(start, stageSize, naturalDims);
  const endNorm = stagePointToNormalizedImage(end, stageSize, naturalDims);
  const dimsFields =
    naturalDims && naturalDims.width > 0 && naturalDims.height > 0
      ? { imageWidth: naturalDims.width, imageHeight: naturalDims.height }
      : {};

  if (dist < DRAG_REGION_THRESHOLD) {
    if (!startNorm.inside) return null;
    return {
      kind: "image_pin",
      x: startNorm.x,
      y: startNorm.y,
      ...dimsFields,
    };
  }

  if (!startNorm.inside && !endNorm.inside) return null;
  const left = Math.min(startNorm.x, endNorm.x);
  const top = Math.min(startNorm.y, endNorm.y);
  const width = roundCoord(Math.abs(endNorm.x - startNorm.x));
  const height = roundCoord(Math.abs(endNorm.y - startNorm.y));
  if (width < 0.005 || height < 0.005) {
    if (!startNorm.inside) return null;
    return { kind: "image_pin", x: startNorm.x, y: startNorm.y, ...dimsFields };
  }
  return {
    kind: "image_region",
    x: roundCoord(left),
    y: roundCoord(top),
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
): Rect2D | null {
  if (Math.hypot(current.x - start.x, current.y - start.y) < DRAG_REGION_THRESHOLD) return null;
  const imgRect = computeContainImageRect(
    stageSize.width,
    stageSize.height,
    naturalDims?.width,
    naturalDims?.height,
  );
  if (imgRect.width <= 0 || imgRect.height <= 0) return null;
  const clampX = (v: number) => Math.max(imgRect.x, Math.min(imgRect.x + imgRect.width, v));
  const clampY = (v: number) => Math.max(imgRect.y, Math.min(imgRect.y + imgRect.height, v));
  const x1 = clampX(start.x);
  const y1 = clampY(start.y);
  const x2 = clampX(current.x);
  const y2 = clampY(current.y);
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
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
