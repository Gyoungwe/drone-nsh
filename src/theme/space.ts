/**
 * Fluent 2 4px spacing scale, predictable 4px control heights, and IBM Carbon
 * scientific data density tiers.
 *
 * Source of truth: `DESIGN.md` §3.3 & §3.4.
 */

/**
 * Global spacing scale anchored on a 4px grid.
 * Only `xxs` (2), `smOptical` (6), and `mdOptical` (10) are permitted optical
 * micro-adjustments; odd/off-grid literals (1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19)
 * are banned by `scripts/check-structure.mjs`.
 */
export const SPACE = {
  none: 0,
  /** Optical micro-offset (2px): hairline inset, pill-track inner padding, swatch gap. */
  xxs: 2,
  xs: 4,
  /** Optical tight gap (6px): icon-to-label gap inside buttons/chips, dense metadata. */
  smOptical: 6,
  sm: 8,
  /** Optical compact inset (10px): input horizontal padding, compact panel inset. */
  mdOptical: 10,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  section: 40,
} as const;

export type SpaceToken = keyof typeof SPACE;

/** Predictable 4px control height ladder (Fluent 2 desktop + Apple HIG 44pt touch floor). */
export const CONTROL_HEIGHT = {
  xs: 28,
  sm: 32,
  md: 36,
  lg: 40,
  touch: 44,
} as const;

export type ControlHeightToken = keyof typeof CONTROL_HEIGHT;

export interface CarbonDensitySpec {
  readonly row: number;
  readonly header: number;
  readonly toolbar: number;
}

/** IBM Carbon 4-tier high-density scientific table & toolbar dimensions (all 4px multiples). */
export const CARBON_DENSITY = {
  compact: { row: 28, header: 28, toolbar: 32 },
  short: { row: 36, header: 32, toolbar: 36 },
  medium: { row: 48, header: 36, toolbar: 40 },
  tall: { row: 64, header: 36, toolbar: 40 },
} as const satisfies Record<string, CarbonDensitySpec>;

export type CarbonDensityTier = keyof typeof CARBON_DENSITY;
