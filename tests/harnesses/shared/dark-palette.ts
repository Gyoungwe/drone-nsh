import { setColorScheme, setTheme } from "nsh";
import {
  applyDroneTheme,
  RADIUS,
  setDroneThemePreset,
  setPaletteOverrideForTests,
  WARM_ALABASTER_PALETTE,
  type SemanticPalette,
} from "../../../src/theme";

/** Authentic dark-mode SemanticPalette for harness dark-theme visual verification. */
export const TRUE_DARK_HARNESS_PALETTE: SemanticPalette = {
  ...WARM_ALABASTER_PALETTE,
  shellBackdrop: "#0E1117",
  shellBackdropGradient: undefined,
  chromeSurface: "#141821",
  canvas: "#12161E",
  stageCard: "#181D27",
  surface: "#1B212C",
  surfaceSubtle: "#222938",
  surfaceHover: "#2A3244",
  popover: "#1F2633",
  backdrop: "rgba(4, 6, 12, 0.68)",
  ink: "#ECEFF5",
  inkMuted: "#A8B2C5",
  inkSubtle: "#7A869E",
  border: "#2B3345",
  borderStrong: "#3C475E",
  treeLine: "#313B4F",
  treePreview: "#4A5873",
  accent: "#52B796",
  paperTint: "#202736",
  primary: "#43A887",
  primaryForeground: "#0D1512",
  secondary: "#262E3F",
  secondaryForeground: "#ECEFF5",
  destructive: "#F07178",
  destructiveForeground: "#1A0D0E",
  destructiveSurface: "#351C21",
  ok: "#57C59B",
  okSurface: "#193129",
  warn: "#E8B05B",
  warnSurface: "#332818",
  info: "#69A9F5",
  infoSurface: "#1A293F",
  idle: "#69758C",
};

/** Apply light or TRUE dark theme consistently across NSH native chrome + `palette()`. */
export function applyHarnessTheme(mode: "light" | "dark"): void {
  applyDroneTheme();
  if (mode === "dark") {
    setPaletteOverrideForTests(TRUE_DARK_HARNESS_PALETTE);
    const p = TRUE_DARK_HARNESS_PALETTE;
    const darkVars = {
      background: p.canvas,
      foreground: p.ink,
      card: p.surface,
      "card-foreground": p.ink,
      popover: p.popover,
      "popover-foreground": p.ink,
      primary: p.primary,
      "primary-foreground": p.primaryForeground,
      secondary: p.secondary,
      "secondary-foreground": p.secondaryForeground,
      muted: p.surfaceSubtle,
      "muted-foreground": p.inkMuted,
      accent: p.surfaceHover,
      "accent-foreground": p.ink,
      destructive: p.destructive,
      border: p.border,
      input: p.borderStrong,
      ring: p.primary,
      sidebar: p.chromeSurface,
      "sidebar-foreground": p.ink,
      "sidebar-border": p.border,
      "sidebar-accent": p.surfaceHover,
      "sidebar-accent-foreground": p.ink,
      "sidebar-primary": p.primary,
      "sidebar-primary-foreground": p.primaryForeground,
      "sidebar-ring": p.primary,
      "chart-1": p.chartSeries[0],
      "chart-2": p.chartSeries[1],
      "chart-3": p.chartSeries[2],
      "chart-4": p.chartSeries[3],
      "chart-5": p.chartSeries[4],
    };
    try {
      setTheme({ cssVars: { theme: { radius: `${RADIUS.control}px` }, light: darkVars, dark: darkVars } });
      setColorScheme("dark");
    } catch {
      // Headless unit tests without native theme runtime
    }
    return;
  }
  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster", { persist: false });
}
