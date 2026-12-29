import { expect, open, test } from "nsh/test";
import { setMotionPreference } from "../motion";
import {
  getPaletteForPreset,
  RADIUS,
  resetThemeStateForTests,
  setDroneThemePreset,
  setPaletteOverrideForTests,
  SPACE,
} from "../theme";
import { TRUE_DARK_HARNESS_PALETTE } from "../../tests/harnesses/shared/dark-palette";
import {
  computeDotMatrix,
  computeDotMatrixGeometry,
  computeScrollFadeVisibility,
  formatInlineCount,
  MENU_ITEM_PADDING_X,
  menuItemStyle,
  menuPopupStyle,
  menuSeparatorStyle,
  resolveDotMatrixColors,
  resolveScrollFadeGradient,
  SCROLL_FADE_HEIGHT,
  SCROLL_FADE_RIGHT_INSET,
  SCROLL_FADE_THRESHOLD,
  TRAY_CARD_GEOMETRY,
  trayCardInnerStyle,
  trayCardOuterStyle,
} from "./index";

const UNSLOP_HARNESS = "../../tests/harnesses/screens/primitives/__unslop_wave0_harness__.tsx";

test("TrayCard preserves exact concentric geometry (14 = 8 + 6) and zero shadows across presets", () => {
  expect(TRAY_CARD_GEOMETRY).toEqual({
    outerRadius: RADIUS.panel,
    padding: SPACE.smOptical,
    innerRadius: RADIUS.control,
  });
  expect(TRAY_CARD_GEOMETRY.outerRadius).toBe(
    TRAY_CARD_GEOMETRY.innerRadius + TRAY_CARD_GEOMETRY.padding,
  );

  try {
    for (const preset of ["warm-alabaster", "light-glass"] as const) {
      setDroneThemePreset(preset, { persist: false });
      const p = getPaletteForPreset(preset);
      const outer = trayCardOuterStyle();
      const inner = trayCardInnerStyle();
      const compactInner = trayCardInnerStyle({ density: "compact" });

      expect(outer.borderRadius).toBe(14);
      expect(outer.padding).toBe(6);
      expect(outer.backgroundColor).toBe(p.surfaceSubtle);
      expect((outer as Record<string, unknown>).boxShadow).toBeUndefined();

      expect(inner.borderRadius).toBe(8);
      expect(inner.backgroundColor).toBe(p.canvas);
      expect(inner.padding).toBe(SPACE.lg);
      expect(compactInner.padding).toBe(SPACE.md);
      expect((inner as Record<string, unknown>).boxShadow).toBeUndefined();
    }

    expect(trayCardOuterStyle({ bordered: false }).borderWidth).toBe(0);
  } finally {
    resetThemeStateForTests();
  }
});

test("DotMatrixSparkline normalizes empty, zero, negative, NaN, and highlight modes cleanly", () => {
  expect(computeDotMatrix([])).toEqual({
    rows: 5,
    maxValue: 0,
    columns: [],
    highlightedIndices: [],
  });

  const zeros = computeDotMatrix([0, 0, 0]);
  expect(zeros.maxValue).toBe(0);
  expect(zeros.columns.every((c) => c.litDots === 0 && !c.highlighted)).toBe(true);

  const dirty = computeDotMatrix([-4, Number.NaN, Number.POSITIVE_INFINITY, 2, 10, 10]);
  expect(dirty.maxValue).toBe(10);
  // Rightmost peak wins ties in default "peak" mode
  expect(dirty.highlightedIndices).toEqual([5]);
  expect(dirty.columns.map((c) => c.litDots)).toEqual([0, 0, 0, 1, 5, 5]);

  const lastMode = computeDotMatrix([10, 4, 2], { highlightMode: "last" });
  expect(lastMode.highlightedIndices).toEqual([2]);

  const bothMode = computeDotMatrix([10, 4, 2], { highlightMode: "both" });
  expect(bothMode.highlightedIndices).toEqual([0, 2]);

  const explicit = computeDotMatrix([1, 5, 3], { highlightIndex: 0, rows: 4 });
  expect(explicit.rows).toBe(4);
  expect(explicit.highlightedIndices).toEqual([0]);

  // Single element, extreme floats, and out-of-range/NaN/non-integer explicit highlightIndex
  const single = computeDotMatrix([42]);
  expect(single.columns).toEqual([{ index: 0, value: 42, litDots: 5, highlighted: true }]);
  const extreme = computeDotMatrix([Number.MIN_VALUE, Number.MAX_VALUE, Number.NEGATIVE_INFINITY]);
  expect(extreme.columns.map((c) => c.litDots)).toEqual([1, 5, 0]);
  for (const badIdx of [-1, 3, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
    expect(computeDotMatrix([1, 5, 3], { highlightIndex: badIdx }).highlightedIndices).toEqual([]);
  }

  // Canvas geometry safety: 0 / NaN / Infinity / tiny viewports never produce NaN, negative radius, or clipping
  expect(computeDotMatrixGeometry(dirty, 0, 28)).toBeNull();
  expect(computeDotMatrixGeometry(dirty, 100, 0)).toBeNull();
  expect(computeDotMatrixGeometry(dirty, Number.NaN, 28)).toBeNull();
  expect(computeDotMatrixGeometry(dirty, 100, Number.POSITIVE_INFINITY)).toBeNull();
  expect(computeDotMatrixGeometry(computeDotMatrix([]), 100, 28)).toBeNull();

  for (const [w, h] of [[2, 2], [8, 8], [120, 28], [20, 6]] as const) {
    const geom = computeDotMatrixGeometry(dirty, w, h, 4, 2)!;
    expect(geom).not.toBeNull();
    expect(Number.isFinite(geom.radius) && geom.radius > 0 && geom.radius <= Math.min(w, h) / 2).toBe(true);
    const topY = geom.bottomBaseY - (dirty.rows - 1) * geom.rowStep;
    expect(topY - geom.radius >= -1e-6 && geom.bottomBaseY + geom.radius <= h + 1e-6).toBe(true);
    const lastX = geom.startX + (dirty.columns.length - 1) * geom.colStep;
    expect(geom.startX - geom.radius >= -1e-6 && lastX + geom.radius <= w + 1e-6).toBe(true);
  }

  try {
    setDroneThemePreset("warm-alabaster", { persist: false });
    expect(resolveDotMatrixColors().highlight).toBe("#2F6655");

    setDroneThemePreset("light-glass", { persist: false });
    expect(resolveDotMatrixColors().highlight).toBe("#A65438");

    setPaletteOverrideForTests(TRUE_DARK_HARNESS_PALETTE);
    const darkColors = resolveDotMatrixColors();
    expect(darkColors.empty).toBe(TRUE_DARK_HARNESS_PALETTE.border);
    expect(darkColors.active).toBe(TRUE_DARK_HARNESS_PALETTE.inkSubtle);
    expect(darkColors.highlight).toBe(TRUE_DARK_HARNESS_PALETTE.accent);
  } finally {
    resetThemeStateForTests();
  }
});

test("InlineCount formats numbers, caps, negatives, and string counts without pills", () => {
  expect(formatInlineCount(0)).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(-5)).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(3.9)).toEqual({ display: "3", full: "3" });
  expect(formatInlineCount(0.5)).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(Number.NaN)).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(Number.POSITIVE_INFINITY)).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(Number.NEGATIVE_INFINITY)).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(42)).toEqual({ display: "42", full: "42" });
  expect(formatInlineCount(1284)).toEqual({ display: "999+", full: "1,284" });
  expect(formatInlineCount(1284, 99)).toEqual({ display: "99+", full: "1,284" });
  expect(formatInlineCount(5, 0.5)).toEqual({ display: "5", full: "5" });
  expect(formatInlineCount("")).toEqual({ display: "0", full: "0" });
  expect(formatInlineCount(" 12/20 ")).toEqual({ display: "12/20", full: "12/20" });
  expect(formatInlineCount("   ")).toEqual({ display: "0", full: "0" });
});

test("menu-style enforces concentric 10 = 6 + 4 radii and 4px grid spacing", () => {
  const popup = menuPopupStyle();
  const item = menuItemStyle();
  const sep = menuSeparatorStyle();

  expect(popup.borderRadius).toBe(RADIUS.overlay);
  expect(popup.padding).toBe(SPACE.xs);
  expect(item.borderRadius).toBe(RADIUS.tag);
  expect(Number(popup.borderRadius)).toBe(Number(item.borderRadius) + Number(popup.padding));
  expect(item.paddingVertical).toBe(SPACE.xs);
  expect(item.paddingHorizontal).toBe(MENU_ITEM_PADDING_X);
  expect(item.gap).toBe(SPACE.md);
  expect(sep.marginVertical).toBe(SPACE.xs);
  expect(sep.marginHorizontal).toBe(SPACE.smOptical);
});

test("TrayCard, DotMatrixSparkline, InlineCount, and icon-capable SlidingTabBar / Segmented render and switch cleanly", async () => {
  setMotionPreference("instant", { persist: false });
  const app = await open(UNSLOP_HARNESS, {
    width: 720,
    height: 540,
    platform: "macos",
    host: { params: { theme: "warm-alabaster" } },
  });
  await app.waitFor("id:demo-tray-card");

  const outerStyle = app.viewStyle("id:demo-tray-card") as Record<string, unknown> | null;
  const innerStyle = app.viewStyle("id:demo-tray-card-inner") as Record<string, unknown> | null;
  expect(outerStyle).not.toBeNull();
  expect(innerStyle).not.toBeNull();
  expect(outerStyle?.boxShadow).toBeUndefined();
  expect(innerStyle?.boxShadow).toBeUndefined();
  expect(outerStyle?.backgroundColor).not.toBe(innerStyle?.backgroundColor);

  const outerLayout = app.layout("id:demo-tray-card")!;
  const innerLayout = app.layout("id:demo-tray-card-inner")!;
  // Outer 1px border + SPACE.smOptical (6px) concentric inset on left/right edges
  expect(innerLayout.x - outerLayout.x).toBe(SPACE.smOptical + 1);
  expect(outerLayout.width - innerLayout.width).toBe((SPACE.smOptical + 1) * 2);

  expect(app.shows("id:demo-sparkline")).toBe(true);
  expect(app.shows("id:ui-icon-home")).toBe(true);
  expect(app.shows("id:ui-icon-folder")).toBe(true);
  expect(app.shows("id:ui-icon-layers")).toBe(true);
  expect(app.shows("id:ui-icon-book-open")).toBe(true);

  const texts = app.texts();
  expect(texts).toContain("Active studies");
  expect(texts).toContain("12");
  expect(texts).toContain("999+");
  expect(texts).toContain("99+");
  expect(texts).toContain("overview:list:t1:s1");

  // Narrow fullWidth 6-tab SlidingTabBar (md) & Segmented (sm) stay single-line inside 360px container
  const narrowTabsLayout = app.layout("id:demo-narrow-tabs")!;
  const narrowSegLayout = app.layout("id:demo-narrow-seg")!;
  expect(narrowTabsLayout.width).toBeLessThanOrEqual(360);
  expect(narrowTabsLayout.height).toBeLessThanOrEqual(36);
  expect(narrowSegLayout.width).toBeLessThanOrEqual(360);
  expect(narrowSegLayout.height).toBeLessThanOrEqual(32);

  await app.press("id:demo-tab-files");
  await app.press("id:demo-seg-grid");
  await app.press("id:demo-ntab-4");
  await app.press("id:demo-nseg-5");
  expect(app.texts()).toContain("files:grid:t4:s5");
});

test("ScrollFadeMask derives dual-theme gradients dynamically and toggles visibility cleanly at scroll edges", () => {
  expect(SCROLL_FADE_HEIGHT).toEqual({ viewportBottom: 28, listBottom: 20, top: 14 });
  expect(SCROLL_FADE_THRESHOLD).toBe(4);
  expect(SCROLL_FADE_RIGHT_INSET).toBe(6);

  expect(computeScrollFadeVisibility(500, 200, 0, "none")).toEqual({ showTop: false, showBottom: false });
  expect(computeScrollFadeVisibility(180, 200, 0, "both")).toEqual({ showTop: false, showBottom: false });
  expect(computeScrollFadeVisibility(500, 200, 0, "bottom")).toEqual({ showTop: false, showBottom: true });
  expect(computeScrollFadeVisibility(500, 200, 0, "both")).toEqual({ showTop: false, showBottom: true });
  expect(computeScrollFadeVisibility(500, 200, 20, "both")).toEqual({ showTop: true, showBottom: true });
  expect(computeScrollFadeVisibility(500, 200, 297, "both")).toEqual({ showTop: true, showBottom: false });
  expect(computeScrollFadeVisibility(500, 200, 300, "bottom")).toEqual({ showTop: false, showBottom: false });
  expect(computeScrollFadeVisibility(500, 200, Number.NaN, "both")).toEqual({ showTop: false, showBottom: true });
  // Dynamically shrunk / non-overflowing content with stale offsetY or rubber-band must hide both masks
  expect(computeScrollFadeVisibility(150, 200, 120, "both")).toEqual({ showTop: false, showBottom: false });
  expect(computeScrollFadeVisibility(204, 200, 10, "both")).toEqual({ showTop: false, showBottom: false });

  try {
    setDroneThemePreset("warm-alabaster", { persist: false });
    expect(resolveScrollFadeGradient("bottom", "chrome")).toBe(
      "linear-gradient(180deg, rgba(241, 239, 232, 0) 0%, rgba(241, 239, 232, 1) 100%)",
    );
    expect(resolveScrollFadeGradient("top", "chrome")).toBe(
      "linear-gradient(180deg, rgba(241, 239, 232, 1) 0%, rgba(241, 239, 232, 0) 100%)",
    );
    expect(resolveScrollFadeGradient("bottom", "canvas")).toBe(
      "linear-gradient(180deg, rgba(250, 248, 243, 0) 0%, rgba(250, 248, 243, 1) 100%)",
    );

    setDroneThemePreset("light-glass", { persist: false });
    expect(resolveScrollFadeGradient("bottom", "chrome")).toBe(
      "linear-gradient(180deg, rgba(244, 243, 238, 0) 0%, rgba(244, 243, 238, 0.92) 100%)",
    );
    expect(resolveScrollFadeGradient("bottom", "surface")).toBe(
      "linear-gradient(180deg, rgba(253, 252, 249, 0) 0%, rgba(253, 252, 249, 0.82) 100%)",
    );
  } finally {
    resetThemeStateForTests();
  }
});
