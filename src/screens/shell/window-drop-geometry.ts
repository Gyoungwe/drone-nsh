/**
 * Pure screen-space geometry for cross-window dock drops (Item #519, Orca #63447 / #68108).
 *
 * - `resolveOutsideDropTarget`: decides whether a panel dropped outside its source window lands
 *   in another open window (and which quadrant) or spawns a new secondary window.
 * - `clampToDisplayWorkArea`: places a new window so its tab bar is always reachable on some
 *   display's visible work area (negative-X secondary displays, mixed resolutions, menu bar / Dock).
 *
 * Zero nsh runtime imports: deterministic and unit-testable.
 */

export type SecondaryWindowId = `sec-${string}`;
export type WindowId = "main" | SecondaryWindowId;
export type DropQuadrant = "left" | "right" | "bottom" | "center";

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface WindowSize {
  readonly width: number;
  readonly height: number;
}

export interface WindowBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Shape of nsh `Bounds` (`{ origin, size }`). */
export interface NshBoundsLike {
  readonly origin: ScreenPoint;
  readonly size: WindowSize;
}

export interface DisplayWorkArea {
  readonly id?: string;
  /** Whole display area in screen coordinates. */
  readonly bounds: WindowBounds;
  /** Usable area without menu bar / Dock / taskbar. */
  readonly visibleBounds: WindowBounds;
  readonly primary?: boolean;
}

export type OutsideDropTarget =
  | { readonly kind: "new-window"; readonly position: ScreenPoint | "center" }
  | { readonly kind: "dock-into-window"; readonly targetWindowId: WindowId; readonly quadrant: DropQuadrant };

export const QUADRANT_THRESHOLDS = { left: 0.22, right: 0.78, bottom: 0.72 } as const;
export const DEFAULT_SECONDARY_WINDOW_SIZE: WindowSize = { width: 960, height: 720 };
/** Vertical offset so the pointer lands on the new window's tab bar rather than its top edge. */
export const TAB_GRAB_OFFSET_Y = 24;
/** Smallest window extent we ever place (keeps a reachable title/tab bar). */
const MIN_WINDOW_EXTENT = 120;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidScreenPoint(point: ScreenPoint | null | undefined): point is ScreenPoint {
  return Boolean(point) && isFiniteNumber(point!.x) && isFiniteNumber(point!.y);
}

function isValidBounds(bounds: WindowBounds | null | undefined): bounds is WindowBounds {
  return (
    Boolean(bounds) &&
    isFiniteNumber(bounds!.x) &&
    isFiniteNumber(bounds!.y) &&
    isFiniteNumber(bounds!.width) &&
    isFiniteNumber(bounds!.height) &&
    bounds!.width > 0 &&
    bounds!.height > 0
  );
}

/** Normalize either a flat `WindowBounds` or an nsh `{ origin, size }` into `WindowBounds`. */
export function toWindowBounds(bounds: WindowBounds | NshBoundsLike): WindowBounds {
  if ("origin" in bounds && "size" in bounds) {
    return { x: bounds.origin.x, y: bounds.origin.y, width: bounds.size.width, height: bounds.size.height };
  }
  const flat = bounds as WindowBounds;
  return { x: flat.x, y: flat.y, width: flat.width, height: flat.height };
}

/** Adapt nsh/desktop `displays()` to `DisplayWorkArea[]`. */
export function toDisplayWorkAreas(
  displays: readonly {
    readonly id?: string;
    readonly bounds: NshBoundsLike | WindowBounds;
    readonly visibleBounds: NshBoundsLike | WindowBounds;
    readonly primary?: boolean;
  }[],
): DisplayWorkArea[] {
  return displays.map((d) => ({
    ...(d.id !== undefined ? { id: d.id } : {}),
    bounds: toWindowBounds(d.bounds),
    visibleBounds: toWindowBounds(d.visibleBounds),
    ...(d.primary !== undefined ? { primary: d.primary } : {}),
  }));
}

export function boundsContainPoint(bounds: WindowBounds, point: ScreenPoint): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

/** Quadrant of `point` inside `bounds`: horizontal edges win over bottom, bottom over center. */
export function classifyDropQuadrant(point: ScreenPoint, bounds: WindowBounds): DropQuadrant {
  const rx = Math.min(1, Math.max(0, (point.x - bounds.x) / Math.max(1, bounds.width)));
  const ry = Math.min(1, Math.max(0, (point.y - bounds.y) / Math.max(1, bounds.height)));
  if (rx < QUADRANT_THRESHOLDS.left) return "left";
  if (rx > QUADRANT_THRESHOLDS.right) return "right";
  if (ry > QUADRANT_THRESHOLDS.bottom) return "bottom";
  return "center";
}

/** Candidate windows in hit-test order: `zOrder` (front-most first), then any remaining known windows. */
function orderedCandidates(
  sourceWindowId: WindowId,
  windowBoundsMap: ReadonlyMap<WindowId, WindowBounds>,
  zOrder: readonly WindowId[],
): WindowId[] {
  const seen = new Set<WindowId>();
  const ordered: WindowId[] = [];
  for (const id of [...zOrder, ...windowBoundsMap.keys()]) {
    if (id === sourceWindowId || seen.has(id) || !windowBoundsMap.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  return ordered;
}

/**
 * Resolve where a panel dropped outside `sourceWindowId` should go.
 * `screenPoint == null` (Linux / keyboard) always opens a centered new window.
 */
export function resolveOutsideDropTarget(
  screenPoint: ScreenPoint | null | undefined,
  sourceWindowId: WindowId,
  windowBoundsMap: ReadonlyMap<WindowId, WindowBounds>,
  zOrder: readonly WindowId[],
  options?: { readonly size?: WindowSize; readonly displays?: readonly DisplayWorkArea[] },
): OutsideDropTarget {
  if (!isValidScreenPoint(screenPoint)) return { kind: "new-window", position: "center" };
  for (const id of orderedCandidates(sourceWindowId, windowBoundsMap, zOrder)) {
    const bounds = windowBoundsMap.get(id);
    if (!isValidBounds(bounds) || !boundsContainPoint(bounds, screenPoint)) continue;
    return { kind: "dock-into-window", targetWindowId: id, quadrant: classifyDropQuadrant(screenPoint, bounds) };
  }
  const size = options?.size ?? DEFAULT_SECONDARY_WINDOW_SIZE;
  return { kind: "new-window", position: clampToDisplayWorkArea(screenPoint, size, options?.displays ?? []) };
}

function squaredDistanceToBounds(bounds: WindowBounds, point: ScreenPoint): number {
  const dx = point.x < bounds.x ? bounds.x - point.x : point.x > bounds.x + bounds.width ? point.x - (bounds.x + bounds.width) : 0;
  const dy = point.y < bounds.y ? bounds.y - point.y : point.y > bounds.y + bounds.height ? point.y - (bounds.y + bounds.height) : 0;
  return dx * dx + dy * dy;
}

/** The display whose full area contains `point`, else the nearest one (Euclidean), preferring primary on ties. */
export function pickDisplayForPoint(point: ScreenPoint, displays: readonly DisplayWorkArea[]): DisplayWorkArea | null {
  const valid = displays.filter((d) => isValidBounds(d.bounds) && isValidBounds(d.visibleBounds));
  if (valid.length === 0) return null;
  const containing = valid.find((d) => boundsContainPoint(d.bounds, point));
  if (containing) return containing;
  let best: DisplayWorkArea | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const d of valid) {
    const dist = squaredDistanceToBounds(d.bounds, point);
    if (dist < bestDist || (dist === bestDist && d.primary && !best?.primary)) {
      best = d;
      bestDist = dist;
    }
  }
  return best;
}

function clampAxis(value: number, min: number, extent: number, available: number): number {
  if (extent >= available) return min;
  return Math.min(Math.max(value, min), min + available - extent);
}

/** Size fitted into a work area (never larger than it, never below the minimum reachable extent). */
export function fitSizeToWorkArea(size: WindowSize, workArea: WindowBounds): WindowSize {
  const width = isFiniteNumber(size.width) && size.width > 0 ? size.width : DEFAULT_SECONDARY_WINDOW_SIZE.width;
  const height = isFiniteNumber(size.height) && size.height > 0 ? size.height : DEFAULT_SECONDARY_WINDOW_SIZE.height;
  return {
    width: Math.max(Math.min(width, workArea.width), Math.min(MIN_WINDOW_EXTENT, workArea.width)),
    height: Math.max(Math.min(height, workArea.height), Math.min(MIN_WINDOW_EXTENT, workArea.height)),
  };
}

/**
 * Top-left origin for a new window of `size` whose tab bar is centered under `screenPoint`
 * (`x = p.x - w/2`, `y = p.y - 24`), clamped inside the chosen display's visible work area.
 * Without displays the unclamped origin is returned.
 */
export function clampToDisplayWorkArea(
  screenPoint: ScreenPoint,
  size: WindowSize,
  displays: readonly DisplayWorkArea[],
): ScreenPoint {
  const point = isValidScreenPoint(screenPoint) ? screenPoint : { x: 0, y: 0 };
  const display = pickDisplayForPoint(point, displays);
  if (!display) {
    return { x: Math.round(point.x - size.width / 2), y: Math.round(point.y - TAB_GRAB_OFFSET_Y) };
  }
  const area = display.visibleBounds;
  const fitted = fitSizeToWorkArea(size, area);
  const rawX = point.x - fitted.width / 2;
  const rawY = point.y - TAB_GRAB_OFFSET_Y;
  return {
    x: Math.round(clampAxis(rawX, area.x, fitted.width, area.width)),
    y: Math.round(clampAxis(rawY, area.y, fitted.height, area.height)),
  };
}

/** Full placement (origin + fitted size) for a new secondary window. */
export function placeNewWindow(
  screenPoint: ScreenPoint | null | undefined,
  size: WindowSize,
  displays: readonly DisplayWorkArea[],
): { readonly position: ScreenPoint | "center"; readonly size: WindowSize } {
  if (!isValidScreenPoint(screenPoint)) return { position: "center", size };
  const display = pickDisplayForPoint(screenPoint, displays);
  const fitted = display ? fitSizeToWorkArea(size, display.visibleBounds) : size;
  return { position: clampToDisplayWorkArea(screenPoint, fitted, displays), size: fitted };
}
