import { activeSemanticPalette } from "./presets";
import { RADIUS } from "./tokens";

/** Canonical project swatch geometry shared across Sidebar and Projects panes. */
export const PROJECT_SWATCH_SIZE = 8;
export const PROJECT_SWATCH_RADIUS = RADIUS.swatch;

/**
 * Normalize a project identity key (preferring workspace `cwd` so Sidebar groups and
 * Projects screen records always resolve to the exact same botanical-mineral color).
 */
export function normalizeProjectSwatchKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed === "/" || /^[A-Za-z]:[\\/]?$/.test(trimmed)) return trimmed;
  return trimmed.replace(/[\\/]+$/, "");
}

/**
 * Single canonical project entity color resolver (dual-theme low-glare `chartSeries`,
 * zero cold/neon blue). Daily Space uses quiet neutral `inkSubtle`.
 */
export function resolveProjectEntityColor(
  key: string,
  options?: { readonly daily?: boolean },
): string {
  const p = activeSemanticPalette();
  if (options?.daily) return p.inkSubtle;
  const norm = normalizeProjectSwatchKey(key);
  const series = p.chartSeries;
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i += 1) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % series.length;
  return series[index] ?? p.accent;
}
