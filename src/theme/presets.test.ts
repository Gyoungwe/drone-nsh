import { Storage } from "nsh";
import { expect, test } from "nsh/test";
import { modalStyle } from "../primitives/EditorialModal";
import {
  buildDroneNshTheme,
  CHART_SERIES,
  droneFontSize,
  droneThemePreset,
  FONT_SIZE_STORAGE_KEY,
  floatingSolid,
  fontScale,
  HEATMAP_SCALE,
  MOTION_SURFACE_KEYS,
  motionSurface,
  pillTrack,
  isMacOsLiquidGlassSupported,
  LIGHT_GLASS_PALETTE,
  palette,
  resetThemeStateForTests,
  resolveDefaultThemePreset,
  scaledFontSize,
  setDroneFontSize,
  setDroneThemePreset,
  panelCardStyle,
  shellBackdropStyle,
  stepDroneFontSize,
  surfaceProps,
  terminalTheme,
  THEME_PRESET_STORAGE_KEY,
  WARM_ALABASTER_PALETTE,
} from "./index";

test("resolveDefaultThemePreset selects light-glass on macOS 26+ and warm-alabaster elsewhere", () => {
  expect(isMacOsLiquidGlassSupported("macos", "27.2")).toBe(true);
  expect(isMacOsLiquidGlassSupported("macos", "26.0")).toBe(true);
  expect(isMacOsLiquidGlassSupported("macos", "15.4")).toBe(false);
  expect(isMacOsLiquidGlassSupported("windows", "11.0")).toBe(false);
  expect(isMacOsLiquidGlassSupported("linux", "6.8")).toBe(false);

  expect(resolveDefaultThemePreset("macos", "27.2")).toBe("light-glass");
  expect(resolveDefaultThemePreset("macos", "15.6")).toBe("warm-alabaster");
  expect(resolveDefaultThemePreset("windows", "11.0")).toBe("warm-alabaster");
});

test("setDroneThemePreset switches palette reactively with 0 restart and persists to Storage", async () => {
  resetThemeStateForTests("warm-alabaster");
  expect(droneThemePreset()).toBe("warm-alabaster");
  expect(palette().primary).toBe("#2F6655");
  expect(palette().shellBackdrop).toBe("#EAE7DF");

  setDroneThemePreset("light-glass");
  expect(droneThemePreset()).toBe("light-glass");
  expect(palette().primary).toBe("#A65438");
  expect(palette().stageCard).toBe("rgba(250, 248, 243, 0.88)");

  // Persisted asynchronously to Storage
  await new Promise((r) => setTimeout(r, 10));
  const stored = await Storage.getItem(THEME_PRESET_STORAGE_KEY);
  expect(stored).toBe("light-glass");

  // Switch back to warm-alabaster
  setDroneThemePreset("warm-alabaster");
  expect(droneThemePreset()).toBe("warm-alabaster");
  expect(palette().stageCard).toBe("#FAF8F3");
});

test("surfaceProps applies Liquid Glass to chrome/floating/pill but keeps reading stage matte", () => {
  const glassChrome = surfaceProps("chrome", "light-glass");
  expect(glassChrome.glassEffect).toBe("regular");
  expect(glassChrome.glassTintColor).toBe("rgba(250, 248, 243, 0.44)");
  expect(glassChrome.backdropFilter).toBe("blur(20px)");

  const glassFloating = surfaceProps("floating", "light-glass");
  expect(glassFloating.glassEffect).toBe("regular");
  expect(glassFloating.glassTintColor).toBe("rgba(251, 250, 247, 0.80)");
  expect(glassFloating.backdropFilter).toBe("blur(22px)");

  resetThemeStateForTests("light-glass");
  const lightGlassModal = modalStyle(520);
  expect(lightGlassModal.glassEffect).toBe("regular");
  expect(lightGlassModal.glassTintColor).toBe("rgba(251, 250, 247, 0.80)");
  expect(lightGlassModal.backgroundColor).toBe(LIGHT_GLASS_PALETTE.popover);

  resetThemeStateForTests("warm-alabaster");
  const matteModal = modalStyle(520);
  expect(matteModal.glassEffect).toBeUndefined();
  expect(matteModal.backgroundColor).toBe(WARM_ALABASTER_PALETTE.popover);

  const glassPill = surfaceProps("pill", "light-glass");
  expect(glassPill.glassEffect).toBe("regular interactive");
  expect(glassPill.glassTintColor).toBe("rgba(252, 250, 246, 0.56)");
  expect(glassPill.backdropFilter).toBe("blur(18px)");

  // Redline: stage and unified panel cards NEVER use transparent Liquid Glass
  const glassStage = surfaceProps("stage", "light-glass");
  expect(glassStage.glassEffect).toBeUndefined();
  expect(glassStage.backgroundColor).toBe("rgba(250, 248, 243, 0.88)");
  const glassPanelCard = panelCardStyle("light-glass");
  expect(glassPanelCard.borderRadius).toBe(14);
  expect(glassPanelCard.borderWidth).toBe(1);
  expect(glassPanelCard.backgroundColor).toBe(LIGHT_GLASS_PALETTE.stageCard);

  // Warm Alabaster uses pure matte surfaces with zero glassEffect
  for (const role of ["chrome", "floating", "pill", "stage", "card", "panel"] as const) {
    const matte = surfaceProps(role, "warm-alabaster");
    expect(matte.glassEffect).toBeUndefined();
    expect(typeof matte.backgroundColor).toBe("string");
  }
});

test("palette tokens match Warm Alabaster and Soft Light Glass specification", () => {
  expect(WARM_ALABASTER_PALETTE.canvas).toBe("#FAF8F3");
  expect(WARM_ALABASTER_PALETTE.ink).toBe("#1F1E1A");
  expect(HEATMAP_SCALE).toEqual(["#E8E5DC", "#C7DFD7", "#8EC0B2", "#529686", "#2F6655"]);
  expect(CHART_SERIES).toEqual(["#3B7E6C", "#B86646", "#BC863E", "#866882", "#757068"]);
  expect(LIGHT_GLASS_PALETTE.heatmapScale).toEqual(["#EAE5DC", "#EAD6C9", "#DBA98F", "#C27A5A", "#9A4A2E"]);
  expect(LIGHT_GLASS_PALETTE.chartSeries).toEqual(["#B05B3D", "#4A7C65", "#BE893F", "#89677D", "#7A736B"]);
  expect(LIGHT_GLASS_PALETTE.chips.note).toEqual({ bg: "#E6F0EE", fg: "#1F5C54" });
  expect(LIGHT_GLASS_PALETTE.chips.paper).toEqual({ bg: "#F4EAE2", fg: "#8C4A30" });
  expect(LIGHT_GLASS_PALETTE.chips.script).toEqual({ bg: "#F4ECE1", fg: "#855A2A" });

  const glassBackdrop = shellBackdropStyle("light-glass");
  expect(glassBackdrop.backgroundImage).toContain("linear-gradient");
  const matteBackdrop = shellBackdropStyle("warm-alabaster");
  expect(matteBackdrop.backgroundColor).toBe("#EAE7DF");

  const nshTheme = buildDroneNshTheme("warm-alabaster");
  expect(nshTheme.cssVars?.light?.primary).toBe("#2F6655");
});

test("global font size supports 13/14/15/16px, Cmd+/-/0 stepping, scaling, and Storage persistence", async () => {
  resetThemeStateForTests("light-glass", 14);
  expect(droneFontSize()).toBe(14);
  expect(fontScale()).toBe(1);
  expect(scaledFontSize(14)).toBe(14);

  // Step up via Cmd+ (14 -> 15 -> 16 -> clamped 16)
  expect(stepDroneFontSize(1)).toBe(15);
  expect(droneFontSize()).toBe(15);
  expect(scaledFontSize(14)).toBe(15);
  expect(stepDroneFontSize(1)).toBe(16);
  expect(stepDroneFontSize(1)).toBe(16);

  // Step down via Cmd- (16 -> 15 -> 14 -> 13 -> clamped 13)
  expect(stepDroneFontSize(-1)).toBe(15);
  expect(stepDroneFontSize(-1)).toBe(14);
  expect(stepDroneFontSize(-1)).toBe(13);
  expect(stepDroneFontSize(-1)).toBe(13);

  await new Promise((r) => setTimeout(r, 10));
  expect(await Storage.getItem(FONT_SIZE_STORAGE_KEY)).toBe("13");

  // Reset via Cmd+0
  expect(stepDroneFontSize(0)).toBe(14);
  expect(droneFontSize()).toBe(14);

  // Direct set persists
  setDroneFontSize(16);
  expect(droneFontSize()).toBe(16);
  await new Promise((r) => setTimeout(r, 10));
  expect(await Storage.getItem(FONT_SIZE_STORAGE_KEY)).toBe("16");
});

test("terminalTheme provides low-glare soft-mist warm-paper palettes with 16 ANSI colors", () => {
  const warmTerm = terminalTheme("warm-alabaster");
  expect(warmTerm.background).toBe("#F3F0E7");
  expect(warmTerm.background).not.toBe("#000000");
  expect(warmTerm.ansi.length).toBe(16);

  const glassTerm = terminalTheme("light-glass");
  expect(glassTerm.background).toContain("rgba(244, 243, 238");
  expect(glassTerm.ansi.length).toBe(16);
});

test("moving surfaces are solid: floatingSolid / motionSurface carry only allow-listed colors", () => {
  for (const preset of ["light-glass", "warm-alabaster"] as const) {
    const solids = [
      floatingSolid(preset),
      surfaceProps("floatingSolid", preset),
      motionSurface("floating", preset),
      motionSurface("pill", preset),
      motionSurface("card", preset),
      motionSurface("chip", preset),
    ];
    for (const style of solids) {
      expect(style.backdropFilter).toBeUndefined();
      expect(style.glassEffect).toBeUndefined();
      expect(style.glassTintColor).toBeUndefined();
      expect(typeof style.backgroundColor).toBe("string");
      for (const key of Object.keys(style)) expect(MOTION_SURFACE_KEYS).toContain(key);
    }
  }
  expect(floatingSolid("light-glass").backgroundColor).toBe(LIGHT_GLASS_PALETTE.popover);
  expect(floatingSolid("warm-alabaster").backgroundColor).toBe(WARM_ALABASTER_PALETTE.popover);
});

test("pillTrack is the single static glass rail: no interactive glass, matte twin of pill", () => {
  const glassTrack = pillTrack("light-glass");
  expect(glassTrack.glassEffect).toBe("regular");
  expect(glassTrack.backgroundColor).toBe(surfaceProps("pill", "light-glass").backgroundColor);
  expect(surfaceProps("pillTrack", "warm-alabaster")).toEqual(surfaceProps("pill", "warm-alabaster"));
  expect(pillTrack("warm-alabaster").glassEffect).toBeUndefined();
});
