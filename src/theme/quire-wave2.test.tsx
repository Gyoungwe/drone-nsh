import { Storage } from "nsh";
import { expect, open, test } from "nsh/test";
import {
  hydrateMotionPreference,
  MOTION_PREF_STORAGE_KEY,
  motionAllowed,
  motionFadeAllowed,
  motionPreference,
  motionReduced,
  motionTransition,
  resetMotionPreferenceForTests,
  setMotionPreference,
} from "../motion";
import { DURATION } from "../motion/tokens";
import { popupEnd, popupStart, popupTransition } from "../motion/popup";
import {
  FONT_SCALE,
  fieldFocusStyle,
  focusRingStyle,
  getPaletteForPreset,
  resetThemeStateForTests,
  scaledFontSize,
  setDroneFontSize,
  setDroneThemePreset,
  TYPOGRAPHY,
  typeScale,
} from "./index";
import { fieldStyle } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { TREE_PITCH, treeBranches } from "../primitives/TreeConnector";

const RESEARCH_HARNESS = "../../tests/harnesses/screens/research-plan/__research_plan_harness__.tsx";
const SETTINGS_HARNESS = "../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx";

test("T01/T02: integer type scale reacts to the global 13/14/15/16 base size without restart", () => {
  resetThemeStateForTests("warm-alabaster", 14);
  for (const px of Object.values(FONT_SCALE)) expect(Number.isInteger(px)).toBe(true);
  expect(FONT_SCALE.xs).toBe(12);
  expect(FONT_SCALE.dense).toBe(11);
  expect(TYPOGRAPHY.fontSize.md).toBe(14);
  expect(typeScale("lg")).toBe(16);

  setDroneFontSize(16, { persist: false });
  expect(TYPOGRAPHY.fontSize.md).toBe(16);
  expect(TYPOGRAPHY.fontSize.lg).toBe(Math.round(16 * (16 / 14) * 10) / 10);
  expect(scaledFontSize(12)).toBeGreaterThan(12);

  setDroneFontSize(13, { persist: false });
  expect(TYPOGRAPHY.fontSize.md).toBe(13);
  expect(scaledFontSize(12)).toBeLessThan(12);
  // Monotonic across tiers at every base size
  for (const size of [13, 14, 15, 16] as const) {
    setDroneFontSize(size, { persist: false });
    const tiers = (["dense", "xs", "sm", "md", "lg", "xl", "title", "hero"] as const).map(typeScale);
    expect([...tiers].sort((a, b) => a - b)).toEqual(tiers);
  }
  resetThemeStateForTests("warm-alabaster", 14);
});

test("T15: unified focus ring follows the active theme primary and never shifts layout", () => {
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    setDroneThemePreset(preset, { persist: false });
    const primary = getPaletteForPreset(preset).primary;
    const ring = focusRingStyle();
    expect(ring.outlineColor).toBe(primary);
    expect(ring.outlineWidth).toBe(2);
    expect(ring.outlineOffset).toBe(2);
    expect((ring as Record<string, unknown>).borderWidth).toBeUndefined();
    expect(focusRingStyle({ offset: 0 }).outlineOffset).toBe(0);
    const field = fieldFocusStyle();
    expect(field.outlineColor).toBe(primary);
    expect(field.borderColor).toBe(primary);
    expect(field.outlineOffset).toBe(0);
  }
});

test("T38: three-tier motion preference gates springs, fades and popups", () => {
  resetMotionPreferenceForTests("full");
  expect(motionPreference()).toBe("full");
  expect(motionAllowed()).toBe(true);
  expect(motionFadeAllowed()).toBe(true);
  expect(String(motionTransition("opacity, transform", "standard").transitionProperty)).toContain("transform");
  expect(popupStart()?.transform).toBeDefined();

  setMotionPreference("reduced", { persist: false });
  expect(motionPreference()).toBe("reduced");
  expect(motionReduced()).toBe(true);
  expect(motionAllowed()).toBe(false);
  expect(motionFadeAllowed()).toBe(true);
  expect(motionTransition("opacity, transform").transitionProperty).toBe("opacity");
  expect(motionTransition("colors").transitionDuration).toBe(DURATION.micro);
  expect(motionTransition("transform")).toEqual({});
  expect(popupStart()).toEqual({ opacity: 0 });
  expect(popupTransition().transitionProperty).toBe("opacity");
  expect(popupEnd()?.transform).toBeUndefined();

  setMotionPreference("instant", { persist: false });
  expect(motionPreference()).toBe("instant");
  expect(motionFadeAllowed()).toBe(false);
  expect(motionAllowed()).toBe(false);
  expect(motionTransition("opacity")).toEqual({});
  expect(popupTransition()).toEqual({});
  expect(popupStart()).toBeUndefined();
  expect(popupEnd()).toBeUndefined();

  setMotionPreference("bogus" as never, { persist: false });
  expect(motionPreference()).toBe("instant");
  resetMotionPreferenceForTests(null);
});

test("T38 settings: appearance page exposes the three-tier motion segmented control and T01/T02 live reactivity", async () => {
  resetMotionPreferenceForTests(null);
  const app = await open(SETTINGS_HARNESS, { width: 1400, height: 900, platform: "macos" });
  await app.waitFor("id:settings-left-nav");
  await app.press("id:settings-nav-appearance");
  await app.waitFor("id:settings-motion-pref-seg");
  await app.waitFor("id:settings-font-size-seg");
  await app.waitFor("id:settings-theme-preset-seg");

  // Live JSX reactivity: TYPOGRAPHY.fontSize.xs updates mounted text when switching 14px -> 16px
  const beforeFont = app.spanStyle("text:完整动效").fontSize;
  expect(beforeFont).toBe(12);
  await app.press("text:大号 16px");
  await app.wait(30);
  const afterFont = app.spanStyle("text:完整动效").fontSize;
  expect(Math.abs(afterFont - 13.7)).toBeLessThan(0.05);

  // Clicking T38 segmented persists preference to Storage
  await app.press("text:减少动态（保留淡入淡出）");
  await app.wait(30);
  expect(app.storage()[MOTION_PREF_STORAGE_KEY]).toBe("reduced");
  await app.press("text:即时（无动画）");
  await app.wait(30);
  expect(app.storage()[MOTION_PREF_STORAGE_KEY]).toBe("instant");
});

test("T38 hydration and ToastHost preserve 120ms fades in reduced mode and exit instantly in instant mode", async () => {
  resetMotionPreferenceForTests(null);
  await Storage.setItem(MOTION_PREF_STORAGE_KEY, "bogus-tier");
  hydrateMotionPreference();
  await new Promise((r) => setTimeout(r, 15));
  expect(motionPreference()).toBe("full");

  await Storage.setItem(MOTION_PREF_STORAGE_KEY, "reduced");
  hydrateMotionPreference();
  await new Promise((r) => setTimeout(r, 15));
  expect(motionPreference()).toBe("reduced");

  droneToast.resetForTests();
  try {
    setMotionPreference("reduced", { persist: false });
    const reducedId = droneToast.push({ title: "Reduced fade", durationMs: null });
    expect(droneToast.dismiss(reducedId)).toBe(true);
    expect(droneToast.visible().some((e) => e.id === reducedId && e.status === "ending")).toBe(true);

    setMotionPreference("instant", { persist: false });
    const instantId = droneToast.push({ title: "Instant exit", durationMs: null });
    expect(droneToast.dismiss(instantId)).toBe(true);
    expect(droneToast.visible().length).toBe(0);
  } finally {
    droneToast.resetForTests();
    resetMotionPreferenceForTests(null);
    await Storage.removeItem(MOTION_PREF_STORAGE_KEY).catch(() => {});
  }
});

test("Swarm reuses the Style 2 TreeConnector for in-progress steps and stays aligned across narrow resize", async () => {
  expect(TREE_PITCH).toBe(34);
  expect(treeBranches([Number.NaN, -3, Number.POSITIVE_INFINITY, 1.9]).map((r) => r.depth)).toEqual([0, 0, 0, 1]);
  const app = await open(RESEARCH_HARNESS, { width: 1120, height: 820, platform: "macos" });
  await app.waitFor("id:swarm-overview-banner");
  await app.waitFor("id:swarm-step-branches");
  expect(app.shows("id:swarm-step-branches")).toBe(true);
  const wideBranches = app.layout("id:swarm-step-branches")!;
  const wideRow = app.layout("id:research-ticket-row-T5")!;
  expect(wideRow.height).toBe(66);
  expect(wideBranches.height).toBe(132);

  await app.setViewport(700, 820);
  await app.wait(30);
  const narrowBranches = app.layout("id:swarm-step-branches")!;
  const narrowRow = app.layout("id:research-ticket-row-T5")!;
  expect(narrowRow.height).toBe(82);
  expect(narrowBranches.height).toBe(164);
});

test("T07: single-line fields share the 36px control height (32px compact) with V2Button md/sm", () => {
  expect((fieldStyle() as { height?: number }).height).toBe(36);
  expect((fieldStyle({ density: "compact" }) as { height?: number }).height).toBe(32);
  expect((fieldStyle({ multiline: true }) as { height?: number }).height).toBeUndefined();
});
