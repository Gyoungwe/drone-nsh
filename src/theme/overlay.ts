import type { ViewStyle } from "nsh";
import { droneThemePreset, activeSemanticPalette } from "./presets";

/** Opt in only for top-layer surfaces. Composer paper and inline cards stay flat. */
export function overlayShadow(glass = droneThemePreset() === "light-glass"): ViewStyle {
  return {
    boxShadow: glass
      ? "0 2px 6px -1px rgba(58,42,28,0.05), 0 12px 28px -8px rgba(58,42,28,0.10)"
      : "0 2px 6px -1px rgba(58,42,28,0.07), 0 12px 28px -8px rgba(58,42,28,0.14)",
  };
}

export function popupPaper(): ViewStyle {
  return { backgroundColor: activeSemanticPalette().popover, ...overlayShadow() };
}
