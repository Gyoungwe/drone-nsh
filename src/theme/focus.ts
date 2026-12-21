import type { ViewStyle } from "nsh";
import { activeSemanticPalette } from "./presets";

/**
 * Unified, restrained keyboard focus ring (Tone UI T15).
 * Drawn outside the border (`outline*`) so it never shifts layout and follows
 * the active theme primary accent (`#2F6655` Warm Alabaster / `#A65438` Soft Light Glass).
 */
export function focusRingStyle(options?: { offset?: number }): ViewStyle {
  return {
    outlineWidth: 2,
    outlineStyle: "solid",
    outlineColor: activeSemanticPalette().primary,
    outlineOffset: options?.offset ?? 2,
  };
}

/** Keyboard focus style for single-line / multiline form inputs (tight 0pt ring + accent border). */
export function fieldFocusStyle(): ViewStyle {
  const primary = activeSemanticPalette().primary;
  return {
    outlineWidth: 2,
    outlineStyle: "solid",
    outlineColor: primary,
    outlineOffset: 0,
    borderColor: primary,
  };
}
