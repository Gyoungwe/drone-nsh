import { expect, test } from "nsh/test";
import type { SessionSummary } from "../../client/types";
import { getPaletteForPreset } from "../../theme";
import {
  nextClosingTabGhost,
  reconcileStableSessionTabs,
  resolveActiveTabRect,
  type ClosingTabGhost,
} from "./SessionTabMarker";
import {
  computeRailIndicatorY,
  createThemeCrossfadeController,
  RAIL_ROUTE_IDS,
  resolveThemeTransitionValue,
} from "./ShellMotion";

function mkSession(overrides: Partial<SessionSummary> & { id: string }): SessionSummary {
  return {
    title: overrides.id,
    cwd: "/research/demo",
    botId: "bee",
    updatedAt: 1000,
    messageCount: 3,
    running: false,
    ...overrides,
  };
}

test("reconcileStableSessionTabs keeps 5-tab order rock-steady during streaming updatedAt ticks", () => {
  const initial: SessionSummary[] = [
    mkSession({ id: "s1", updatedAt: 500, running: true }),
    mkSession({ id: "s2", updatedAt: 400 }),
    mkSession({ id: "s3", updatedAt: 300 }),
    mkSession({ id: "s4", updatedAt: 200 }),
    mkSession({ id: "s5", updatedAt: 100 }),
  ];

  const first = reconcileStableSessionTabs([], initial, "s3", undefined, 5);
  const initialOrder = first.map((s) => s.id);
  expect(initialOrder).toEqual(["s1", "s3", "s2", "s4", "s5"]);

  // Simulate streaming updates where s5 and s4 tick updatedAt rapidly above s1/s2/s3
  let prevOrder = initialOrder;
  for (let tick = 1; tick <= 20; tick++) {
    const ticked = initial.map((s) =>
      s.id === "s5"
        ? { ...s, updatedAt: 1000 + tick * 100, running: true }
        : s.id === "s4"
          ? { ...s, updatedAt: 900 + tick * 100 }
          : s,
    );
    const next = reconcileStableSessionTabs(prevOrder, ticked, "s3", undefined, 5);
    expect(next.map((s) => s.id)).toEqual(initialOrder);
    prevOrder = next.map((s) => s.id);
  }
});

test("reconcileStableSessionTabs handles 5-tab switching, middle/last close, and eviction cleanly", () => {
  const sessions: SessionSummary[] = [
    mkSession({ id: "t1", updatedAt: 500 }),
    mkSession({ id: "t2", updatedAt: 400 }),
    mkSession({ id: "t3", updatedAt: 300 }),
    mkSession({ id: "t4", updatedAt: 200 }),
    mkSession({ id: "t5", updatedAt: 100 }),
  ];

  const seeded = reconcileStableSessionTabs([], sessions, "t1", undefined, 5);
  const order = seeded.map((s) => s.id);
  expect(order).toEqual(["t1", "t2", "t3", "t4", "t5"]);

  // Switching focus across all 5 tabs never shuffles slot order
  for (const activeId of ["t2", "t3", "t4", "t5", "t1"]) {
    const switched = reconcileStableSessionTabs(order, sessions, activeId, undefined, 5);
    expect(switched.map((s) => s.id)).toEqual(order);
  }

  // Closing middle tab t3 removes it immediately without reordering survivors
  const afterCloseMiddle = reconcileStableSessionTabs(
    order,
    sessions,
    "t1",
    new Set(["t3"]),
    5,
  );
  expect(afterCloseMiddle.map((s) => s.id)).toEqual(["t1", "t2", "t4", "t5"]);

  // Closing last tab t5 removes it cleanly
  const afterCloseLast = reconcileStableSessionTabs(
    afterCloseMiddle.map((s) => s.id),
    sessions,
    "t1",
    new Set(["t3", "t5"]),
    5,
  );
  expect(afterCloseLast.map((s) => s.id)).toEqual(["t1", "t2", "t4"]);

  // When 6th session becomes active at capacity (5), oldest idle non-active tab is evicted
  const withSixth = [...sessions, mkSession({ id: "t6", updatedAt: 600 })];
  const afterEvict = reconcileStableSessionTabs(order, withSixth, "t6", undefined, 5);
  expect(afterEvict.map((s) => s.id)).toEqual(["t1", "t2", "t3", "t4", "t6"]);
});

test("resolveActiveTabRect tracks active conversation tab and hides on non-conversation routes", () => {
  const tabs = [mkSession({ id: "a" }), mkSession({ id: "b" })];
  const bounds = {
    a: { x: 2, width: 92 },
    b: { x: 96, width: 108 },
  };

  expect(resolveActiveTabRect(tabs, "b", "conversation", bounds)).toEqual({
    x: 96,
    width: 108,
  });
  expect(resolveActiveTabRect(tabs, "b", "home", bounds)).toBeNull();
  expect(resolveActiveTabRect(tabs, "b", "projects", bounds)).toBeNull();
  expect(resolveActiveTabRect(tabs, "missing", "conversation", bounds)).toBeNull();
  expect(resolveActiveTabRect(tabs, "a", "conversation", {})).toBeNull();
});

test("nextClosingTabGhost keeps only the latest retracting marker across rapid consecutive closes", () => {
  let ghost: ClosingTabGhost | null = null;
  ghost = nextClosingTabGhost(ghost, "t1", { x: 4, width: 88 });
  expect(ghost).toEqual({ id: "t1", x: 4, width: 88, token: 1 });

  ghost = nextClosingTabGhost(ghost, "t2", { x: 94, width: 100 });
  expect(ghost).toEqual({ id: "t2", x: 94, width: 100, token: 2 });

  expect(nextClosingTabGhost(ghost, "t3", undefined)).toBeNull();
});

test("computeRailIndicatorY maps 52px SidebarIconRail routes monotonically and hides on non-rail routes", () => {
  const offsets = RAIL_ROUTE_IDS.map((route) => computeRailIndicatorY(route));
  expect(offsets).toEqual([8, 46, 84, 122, 160]);
  expect(computeRailIndicatorY("conversation")).toBeNull();
  expect(computeRailIndicatorY("settings")).toBeNull();
});

test("theme crossfade controller handles 10 rapid switches and 0ms reduceMotion direct switch", () => {
  expect(resolveThemeTransitionValue("light-glass", true, true)).toBe("light-glass");
  expect(resolveThemeTransitionValue("warm-alabaster", false, true)).toBe("static");
  expect(resolveThemeTransitionValue("warm-alabaster", true, false)).toBe("static");

  const ctrl = createThemeCrossfadeController("light-glass");
  expect(ctrl.current().active).toBe(false);

  // Switch to warm-alabaster: veil uses previous light-glass backdrop
  const first = ctrl.onPresetChange("warm-alabaster", true);
  expect(first.active).toBe(true);
  expect(first.generation).toBe(1);
  expect(first.backdropColor).toBe(getPaletteForPreset("light-glass").shellBackdrop);

  // 10 rapid toggles supersede prior generations cleanly
  let latest = first;
  for (let i = 0; i < 10; i++) {
    const nextPreset = i % 2 === 0 ? "light-glass" : "warm-alabaster";
    latest = ctrl.onPresetChange(nextPreset, true);
  }
  expect(latest.active).toBe(true);
  expect(latest.generation).toBe(11);

  // Stale completion does NOT clear active veil
  const afterStale = ctrl.onFadeComplete(1);
  expect(afterStale.active).toBe(true);

  // Latest completion clears veil completely
  const afterDone = ctrl.onFadeComplete(latest.generation);
  expect(afterDone.active).toBe(false);
  expect(afterDone.backdropColor).toBeNull();

  // Under reduceMotion (allowed=false), switching never activates a veil (0ms direct switch)
  const reduced = ctrl.onPresetChange("light-glass", false);
  expect(reduced.active).toBe(false);
  expect(reduced.backdropColor).toBeNull();
});

test("theme crossfade controller clears an active veil immediately when reduceMotion flips on mid-fade", () => {
  const ctrl = createThemeCrossfadeController("light-glass");
  const active = ctrl.onPresetChange("warm-alabaster", true);
  expect(active.active).toBe(true);
  expect(active.generation).toBe(1);

  // Preset unchanged, but reduceMotion flips ON mid-fade (allowed: true -> false)
  const cleared = ctrl.onPresetChange("warm-alabaster", false);
  expect(cleared.active).toBe(false);
  expect(cleared.backdropColor).toBeNull();
  expect(cleared.generation).toBeGreaterThan(active.generation);

  // Stale completion from gen 1 remains a no-op
  const afterStale = ctrl.onFadeComplete(active.generation);
  expect(afterStale.active).toBe(false);
});
