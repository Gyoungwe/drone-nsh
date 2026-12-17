import { droneThemePreset, getPaletteForPreset, type DroneThemePreset } from "./presets";

/**
 * Session capsule tones (Item #544 round 9): the top session tabs and the pane tab capsules share
 * one three-state look that lifts them off the white canvas in both presets.
 *
 * - rest: a warm sand fill with a hairline frame and soft ink;
 * - hover: a step deeper (fill and frame);
 * - selected: the theme accent's soft tint, a 1px accent frame, bold ink and an accent dot.
 */
export interface CapsuleTone {
  readonly background: string;
  readonly border: string;
  readonly ink: string;
}

export interface CapsuleTones {
  readonly rest: CapsuleTone;
  readonly hover: CapsuleTone;
  readonly selected: CapsuleTone & { readonly dot: string };
}

/**
 * The accent's soft tint per preset: pale pine jade under Warm Alabaster (pine accent), pale
 * terracotta apricot under Soft Light Glass (terracotta accent).
 */
export const ACCENT_SOFT: Readonly<Record<DroneThemePreset, string>> = {
  "warm-alabaster": "#E2EDE8",
  "light-glass": "#F6E6DC",
};

export function accentSoft(preset: DroneThemePreset = droneThemePreset()): string {
  return ACCENT_SOFT[preset];
}

export function capsuleTones(preset: DroneThemePreset = droneThemePreset()): CapsuleTones {
  const p = getPaletteForPreset(preset);
  return {
    rest: { background: p.surfaceSubtle, border: p.border, ink: p.inkMuted },
    hover: { background: p.surfaceHover, border: p.borderStrong, ink: p.ink },
    selected: { background: accentSoft(preset), border: p.primary, ink: p.ink, dot: p.primary },
  };
}

/** The tone of a capsule in its state (selected wins over hover). */
export function capsuleTone(selected: boolean, hovered: boolean): CapsuleTone {
  const tones = capsuleTones();
  return selected ? tones.selected : hovered ? tones.hover : tones.rest;
}
