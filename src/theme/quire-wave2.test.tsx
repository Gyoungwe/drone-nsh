import { expect, open, test } from "nsh/test";
import { motionAllowed, motionFadeAllowed, motionPreference, motionReduced, motionTransition, resetMotionPreferenceForTests, setMotionPreference } from "../motion";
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
import { TREE_PITCH } from "../primitives/TreeConnector";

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

test("T38 settings: appearance page exposes the three-tier motion segmented control", async () => {
  resetMotionPreferenceForTests(null);
  const app = await open(SETTINGS_HARNESS, { width: 1400, height: 900, platform: "macos" });
  await app.waitFor("id:settings-left-nav");
  await app.press("id:settings-nav-appearance");
  await app.waitFor("id:settings-motion-pref-seg");
  await app.waitFor("id:settings-font-size-seg");
  await app.waitFor("id:settings-theme-preset-seg");
  setMotionPreference("instant", { persist: false });
  expect(motionPreference()).toBe("instant");
  resetMotionPreferenceForTests(null);
});

test("Swarm reuses the Style 2 TreeConnector for in-progress steps", async () => {
  expect(TREE_PITCH).toBe(34);
  const app = await open(RESEARCH_HARNESS, { width: 1120, height: 820, platform: "macos" });
  await app.waitFor("id:swarm-overview-banner");
  await app.waitFor("id:swarm-step-branches");
  expect(app.shows("id:swarm-step-branches")).toBe(true);
});

test("T07: single-line fields share the 36px control height (32px compact) with V2Button md/sm", () => {
  expect((fieldStyle() as { height?: number }).height).toBe(36);
  expect((fieldStyle({ density: "compact" }) as { height?: number }).height).toBe(32);
  expect((fieldStyle({ multiline: true }) as { height?: number }).height).toBeUndefined();
});
