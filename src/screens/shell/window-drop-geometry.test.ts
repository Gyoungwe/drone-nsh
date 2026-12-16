import { expect, test } from "nsh/test";
import {
  clampToDisplayWorkArea,
  classifyDropQuadrant,
  DEFAULT_SECONDARY_WINDOW_SIZE,
  pickDisplayForPoint,
  placeNewWindow,
  resolveOutsideDropTarget,
  TAB_GRAB_OFFSET_Y,
  toDisplayWorkAreas,
  toWindowBounds,
  type DisplayWorkArea,
  type WindowBounds,
  type WindowId,
} from "./window-drop-geometry";

// Primary 1512x982 MacBook (menu bar 37pt, Dock 70pt at bottom) + external 2560x1440 on the LEFT (negative X).
const PRIMARY: DisplayWorkArea = {
  id: "builtin",
  primary: true,
  bounds: { x: 0, y: 0, width: 1512, height: 982 },
  visibleBounds: { x: 0, y: 37, width: 1512, height: 875 },
};
const EXTERNAL_LEFT: DisplayWorkArea = {
  id: "ext-4k",
  bounds: { x: -2560, y: -200, width: 2560, height: 1440 },
  visibleBounds: { x: -2560, y: -175, width: 2560, height: 1415 },
};
const DISPLAYS = [PRIMARY, EXTERNAL_LEFT];

const MAIN: WindowBounds = { x: 100, y: 100, width: 1000, height: 700 };

test("classifyDropQuadrant: left / right / bottom / center thresholds", () => {
  expect(classifyDropQuadrant({ x: 100 + 0.1 * 1000, y: 400 }, MAIN)).toBe("left");
  expect(classifyDropQuadrant({ x: 100 + 0.9 * 1000, y: 400 }, MAIN)).toBe("right");
  expect(classifyDropQuadrant({ x: 600, y: 100 + 0.8 * 700 }, MAIN)).toBe("bottom");
  expect(classifyDropQuadrant({ x: 600, y: 400 }, MAIN)).toBe("center");
  // Horizontal edges win over the bottom band (bottom-left corner → left).
  expect(classifyDropQuadrant({ x: 120, y: 790 }, MAIN)).toBe("left");
});

test("resolveOutsideDropTarget: null screenPoint (Linux / keyboard) → centered new window", () => {
  const map = new Map<WindowId, WindowBounds>([["main", MAIN]]);
  expect(resolveOutsideDropTarget(null, "sec-1", map, ["main"])).toEqual({ kind: "new-window", position: "center" });
  expect(resolveOutsideDropTarget(undefined, "main", map, ["main"])).toEqual({ kind: "new-window", position: "center" });
  expect(resolveOutsideDropTarget({ x: Number.NaN, y: 3 }, "main", map, [])).toEqual({ kind: "new-window", position: "center" });
});

test("resolveOutsideDropTarget: bare desktop → clamped new window, source window is never a target", () => {
  const map = new Map<WindowId, WindowBounds>([["main", MAIN]]);
  // Dropping from main inside main's own rect is not a cross-window dock.
  const self = resolveOutsideDropTarget({ x: 600, y: 400 }, "main", map, ["main"], { displays: DISPLAYS });
  expect(self.kind).toBe("new-window");
  const res = resolveOutsideDropTarget({ x: 1400, y: 500 }, "main", map, ["main"], { displays: DISPLAYS });
  // Right edge and Dock clamp: the whole 960x720 window stays inside the primary work area.
  expect(res).toEqual({
    kind: "new-window",
    position: { x: 1512 - DEFAULT_SECONDARY_WINDOW_SIZE.width, y: 37 + 875 - DEFAULT_SECONDARY_WINDOW_SIZE.height },
  });
});

test("resolveOutsideDropTarget: secondary window → main quadrants (left/right/bottom/center)", () => {
  const map = new Map<WindowId, WindowBounds>([["main", MAIN], ["sec-1", { x: 1200, y: 100, width: 300, height: 300 }]]);
  const z: WindowId[] = ["sec-1", "main"];
  expect(resolveOutsideDropTarget({ x: 150, y: 400 }, "sec-1", map, z)).toEqual({ kind: "dock-into-window", targetWindowId: "main", quadrant: "left" });
  expect(resolveOutsideDropTarget({ x: 1050, y: 400 }, "sec-1", map, z)).toEqual({ kind: "dock-into-window", targetWindowId: "main", quadrant: "right" });
  expect(resolveOutsideDropTarget({ x: 600, y: 750 }, "sec-1", map, z)).toEqual({ kind: "dock-into-window", targetWindowId: "main", quadrant: "bottom" });
  expect(resolveOutsideDropTarget({ x: 600, y: 300 }, "sec-1", map, z)).toEqual({ kind: "dock-into-window", targetWindowId: "main", quadrant: "center" });
});

test("resolveOutsideDropTarget: overlapping windows resolve by Z-order (front-most first)", () => {
  const map = new Map<WindowId, WindowBounds>([
    ["main", MAIN],
    ["sec-a", { x: 400, y: 200, width: 600, height: 500 }],
    ["sec-b", { x: 500, y: 300, width: 600, height: 500 }],
  ]);
  const point = { x: 700, y: 450 }; // inside all three
  expect(resolveOutsideDropTarget(point, "sec-c" as WindowId, map, ["sec-b", "sec-a", "main"])).toMatchObject({ targetWindowId: "sec-b" });
  expect(resolveOutsideDropTarget(point, "sec-c" as WindowId, map, ["sec-a", "sec-b", "main"])).toMatchObject({ targetWindowId: "sec-a" });
  // Front-most is the source → next one in z-order wins.
  expect(resolveOutsideDropTarget(point, "sec-a", map, ["sec-a", "main", "sec-b"])).toMatchObject({ targetWindowId: "main" });
  // Windows missing from zOrder are still hit-tested after it.
  expect(resolveOutsideDropTarget(point, "main", map, [])).toMatchObject({ kind: "dock-into-window" });
  // Degenerate bounds are ignored.
  const broken = new Map<WindowId, WindowBounds>([["main", { x: 0, y: 0, width: 0, height: 0 }]]);
  expect(resolveOutsideDropTarget({ x: 0, y: 0 }, "sec-1", broken, ["main"]).kind).toBe("new-window");
});

test("clampToDisplayWorkArea: negative-X external display on the left keeps the window on that display", () => {
  const size = { width: 960, height: 720 };
  const mid = clampToDisplayWorkArea({ x: -1200, y: 400 }, size, DISPLAYS);
  expect(mid).toEqual({ x: -1200 - 480, y: 400 - TAB_GRAB_OFFSET_Y });
  // Far left edge of the external display → flush to x = -2560, never off-screen.
  expect(clampToDisplayWorkArea({ x: -2550, y: 0 }, size, DISPLAYS)).toEqual({ x: -2560, y: -24 });
  // Near the seam (still on the external display) the window does not spill onto the primary.
  const seam = clampToDisplayWorkArea({ x: -10, y: 300 }, size, DISPLAYS);
  expect(seam.x + size.width).toBeLessThanOrEqual(0);
});

test("clampToDisplayWorkArea: menu bar and Dock are avoided on the primary display", () => {
  const size = { width: 800, height: 600 };
  const top = clampToDisplayWorkArea({ x: 700, y: 5 }, size, DISPLAYS);
  expect(top.y).toBe(37); // title bar never under the macOS menu bar
  const bottom = clampToDisplayWorkArea({ x: 700, y: 975 }, size, DISPLAYS);
  expect(bottom.y + size.height).toBeLessThanOrEqual(37 + 875); // above the Dock
  const right = clampToDisplayWorkArea({ x: 1510, y: 400 }, size, DISPLAYS);
  expect(right.x + size.width).toBeLessThanOrEqual(1512);
});

test("clampToDisplayWorkArea: points in the gap between displays snap to the nearest one; oversize windows pin to origin", () => {
  // Below the primary display entirely (no display contains it).
  const below = clampToDisplayWorkArea({ x: 700, y: 1100 }, { width: 400, height: 300 }, DISPLAYS);
  expect(below.y).toBe(37 + 875 - 300);
  expect(pickDisplayForPoint({ x: 700, y: 1100 }, DISPLAYS)?.id).toBe("builtin");
  expect(pickDisplayForPoint({ x: -3000, y: 100 }, DISPLAYS)?.id).toBe("ext-4k");
  // A window larger than the work area keeps its title bar at the work area's top-left.
  expect(clampToDisplayWorkArea({ x: 800, y: 500 }, { width: 4000, height: 3000 }, DISPLAYS)).toEqual({ x: 0, y: 37 });
  // No displays known → unclamped tab-bar-centered origin.
  expect(clampToDisplayWorkArea({ x: 500, y: 500 }, { width: 400, height: 300 }, [])).toEqual({ x: 300, y: 476 });
});

test("placeNewWindow fits size to smaller displays and centers when no point is known", () => {
  const small: DisplayWorkArea = { bounds: { x: 0, y: 0, width: 800, height: 600 }, visibleBounds: { x: 0, y: 25, width: 800, height: 575 } };
  const placed = placeNewWindow({ x: 400, y: 300 }, { width: 960, height: 720 }, [small]);
  expect(placed.size).toEqual({ width: 800, height: 575 });
  expect(placed.position).toEqual({ x: 0, y: 25 });
  expect(placeNewWindow(null, { width: 960, height: 720 }, [small]).position).toBe("center");
});

test("toWindowBounds / toDisplayWorkAreas adapt nsh { origin, size } shapes", () => {
  expect(toWindowBounds({ origin: { x: -5, y: 7 }, size: { width: 10, height: 20 } })).toEqual({ x: -5, y: 7, width: 10, height: 20 });
  expect(toWindowBounds({ x: 1, y: 2, width: 3, height: 4 })).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  const [d] = toDisplayWorkAreas([
    { id: "a", primary: true, bounds: { origin: { x: 0, y: 0 }, size: { width: 100, height: 80 } }, visibleBounds: { origin: { x: 0, y: 10 }, size: { width: 100, height: 70 } } },
  ]);
  expect(d).toEqual({ id: "a", primary: true, bounds: { x: 0, y: 0, width: 100, height: 80 }, visibleBounds: { x: 0, y: 10, width: 100, height: 70 } });
});
