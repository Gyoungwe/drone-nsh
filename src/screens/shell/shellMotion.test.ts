import { expect, test } from "nsh/test";
import { getPaletteForPreset } from "../../theme";
import { NAV_ROUTES } from "./nav-routes";
import {
  computeRailIndicatorY,
  createThemeCrossfadeController,
  RAIL_ROUTE_IDS,
  resolveThemeTransitionValue,
} from "./ShellMotion";

test("computeRailIndicatorY maps all 7 NAV_ROUTES monotonically and hides on non-rail routes", () => {
  expect(RAIL_ROUTE_IDS).toEqual(NAV_ROUTES.map((r) => r.id));
  expect(RAIL_ROUTE_IDS).toEqual([
    "home",
    "projects",
    "knowledge",
    "literature",
    "slides",
    "squadron",
    "resources",
  ]);
  const offsets = RAIL_ROUTE_IDS.map((route) => computeRailIndicatorY(route));
  expect(offsets).toEqual([8, 46, 84, 122, 160, 198, 236]);
  expect(computeRailIndicatorY("slides")).toBe(160);
  expect(computeRailIndicatorY("squadron")).toBe(198);
  expect(computeRailIndicatorY("resources")).toBe(236);
  expect(computeRailIndicatorY("conversation")).toBeNull();
  expect(computeRailIndicatorY("settings")).toBeNull();
});

test("theme crossfade controller handles 10 rapid switches and 0ms reduceMotion direct switch", () => {
  expect(resolveThemeTransitionValue("light-glass", true, true)).toBe("light-glass");
  expect(resolveThemeTransitionValue("warm-alabaster", false, true)).toBe("static");
  expect(resolveThemeTransitionValue("warm-alabaster", true, false)).toBe("static");

  const ctrl = createThemeCrossfadeController("light-glass");
  expect(ctrl.current().active).toBe(false);

  const first = ctrl.onPresetChange("warm-alabaster", true);
  expect(first.active).toBe(true);
  expect(first.generation).toBe(1);
  expect(first.backdropColor).toBe(getPaletteForPreset("light-glass").shellBackdrop);

  let latest = first;
  for (let i = 0; i < 10; i++) {
    const nextPreset = i % 2 === 0 ? "light-glass" : "warm-alabaster";
    latest = ctrl.onPresetChange(nextPreset, true);
  }
  expect(latest.active).toBe(true);
  expect(latest.generation).toBe(11);

  const afterStale = ctrl.onFadeComplete(1);
  expect(afterStale.active).toBe(true);

  const afterDone = ctrl.onFadeComplete(latest.generation);
  expect(afterDone.active).toBe(false);
  expect(afterDone.backdropColor).toBeNull();

  const reduced = ctrl.onPresetChange("light-glass", false);
  expect(reduced.active).toBe(false);
  expect(reduced.backdropColor).toBeNull();
});

test("theme crossfade controller clears an active veil immediately when reduceMotion flips on mid-fade", () => {
  const ctrl = createThemeCrossfadeController("light-glass");
  const active = ctrl.onPresetChange("warm-alabaster", true);
  expect(active.active).toBe(true);
  expect(active.generation).toBe(1);

  const cleared = ctrl.onPresetChange("warm-alabaster", false);
  expect(cleared.active).toBe(false);
  expect(cleared.backdropColor).toBeNull();
  expect(cleared.generation).toBeGreaterThan(active.generation);

  const afterStale = ctrl.onFadeComplete(active.generation);
  expect(afterStale.active).toBe(false);
});
