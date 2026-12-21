import { expect, open, test } from "nsh/test";
import { BUSY_CYCLE_MS, BUSY_DELAY_MS } from "../motion/BusySpinner";
import { setReducedMotionOverrideForTests } from "../motion/env";
import { popupEnd, popupStart, popupTransition } from "../motion/popup";
import { DRONE_TOAST_MOTION, DURATION, EASING } from "../motion/tokens";
import { sessionAge } from "../screens/shell/SidebarSessionRow";
import { getPaletteForPreset, setDroneThemePreset } from "../theme";
import { overlayShadow, popupPaper } from "../theme/overlay";
import { toastDuration } from "./ToastHost";
import { treeBranches } from "./index";
import { UI_ICON_PATHS } from "./UiIcon";

test("tree branches share a parent trunk, clamp negative depths, and handle large flat lists", () => {
  expect(treeBranches([])).toEqual([]);
  expect(treeBranches([0, 1, 2, 1, 0, 1]).map(row => row.parent)).toEqual([-1, 0, 1, 0, -1, 4]);
  expect(treeBranches([-2, 0, 1]).map(row => ({ parent: row.parent, depth: row.depth }))).toEqual([
    { parent: -1, depth: 0 },
    { parent: -1, depth: 0 },
    { parent: 1, depth: 1 },
  ]);
  const big = new Array<number>(70000).fill(0);
  expect(treeBranches(big).length).toBe(70000);
});

test("sidebar shows compact age, chevrons-up-down settings row, and aligns search with collapse above a full-width CTA", async () => {
  expect([12, 180, 1440].map(minutes => sessionAge(0, minutes * 60000))).toEqual(["12m", "3h", "1d"]);
  expect(UI_ICON_PATHS["chevrons-up-down"].length).toBe(2);
  const app = await open("../../__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:sidebar-session-open-sess-lung-gut-01");
  const search = app.layout("id:sidebar-cmdk")!;
  const toggle = app.layout("id:topbar-toggle-sidebar")!;
  expect(search.y).toBe(toggle.y);
  expect(search.height).toBe(toggle.height);
  expect(app.layout("id:sidebar-new-session")!.width).toBeGreaterThan(180);
  expect(app.shows("id:sidebar-branches-0")).toBe(true);
  expect(app.shows("id:ui-icon-chevrons-up-down")).toBe(true);
  expect(app.texts().includes("⌘N")).toBe(true);
  // T12: home composer paper stays flat (popover paper, no shadow token)
  const composerStyle = app.viewStyle("id:research-composer-card");
  expect(composerStyle).not.toBeNull();
  expect((composerStyle as unknown as Record<string, unknown>).boxShadow).toBeUndefined();
});

test("Tone UI T12/T25/T29/T36 tokens: warm dual-theme shadows, opaque popovers, 160ms curves, and spinner timing", () => {
  expect(DURATION.short).toBe(160);
  expect(EASING.out).toEqual([0.23, 1, 0.32, 1]);
  expect(EASING.exit).toEqual([0.4, 0, 1, 1]);
  expect(BUSY_DELAY_MS).toBe(150);
  expect(BUSY_CYCLE_MS).toBe(650);

  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    setDroneThemePreset(preset, { persist: false });
    const paper = popupPaper();
    expect(String(paper.backgroundColor)).toBe(getPaletteForPreset(preset).popover);
    expect(String(paper.backgroundColor).startsWith("#")).toBe(true);
    expect(String(overlayShadow(preset === "light-glass").boxShadow)).toContain(
      preset === "light-glass" ? "0.10)" : "0.14)",
    );
  }
});

test("popup timings are asymmetric and reduce motion skips both transforms", () => {
  try {
    setReducedMotionOverrideForTests(false);
    expect(popupTransition().transitionDuration).toBe(200);
    expect(popupStart(4)?.transform).toEqual([{ translateY: 4 }, { scale: 0.96 }]);
    expect(popupEnd()?.transitionDuration).toBe(120);
    setReducedMotionOverrideForTests(true);
    expect(popupStart()).toBe(undefined);
    expect(popupEnd()).toBe(undefined);
    expect(popupTransition()).toEqual({});
  } finally {
    setReducedMotionOverrideForTests(null);
  }
});

test("toast tiers preserve persistent notifications", () => {
  expect([2000, undefined, 6000, null].map(toastDuration)).toEqual([2400, 4200, 7000, null]);
  expect(DRONE_TOAST_MOTION.exitDuration).toBe(120);
});
