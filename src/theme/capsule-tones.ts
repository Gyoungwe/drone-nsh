import { droneAccentPaletteOverride, getBotanicalAccentSpec } from "./accent-palettes";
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
  const accent = droneAccentPaletteOverride();
  return accent ? getBotanicalAccentSpec(accent).accentSoft : ACCENT_SOFT[preset];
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

/** Two-tone insect glyph colors: a solid body and a pale wing fill outlined by the body. */
export interface InsectTone {
  readonly body: string;
  readonly wing: string;
}

/** Minimum body-on-canvas contrast; also keeps the wing outline legible against its pale fill. */
export const INSECT_BODY_MIN_CONTRAST = 4.5;
const INSECT_WING_CANVAS_MIX = 0.72;
const INSECT_COORDINATOR_IDS = new Set(["scheduler", "coordinator"]);

function hexChannels(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function channelsToHex(channels: readonly number[]): string {
  return `#${channels.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Linear blend of two `#RRGGBB` colors: `t = 0` is `from`, `t = 1` is `to`. */
export function mixHex(from: string, to: string, t: number): string {
  const a = hexChannels(from);
  const b = hexChannels(to);
  return channelsToHex(a.map((v, i) => v + (b[i]! - v) * t));
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexChannels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio of two `#RRGGBB` colors. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function memberKey(memberId: string): string {
  return memberId.trim().replace(/^@/, "").trim().toLowerCase() || "scheduler";
}

/**
 * Insect tone for a member, derived from the preset's own tokens (zero literal colors): the
 * coordinator wears the theme accent, every other member a stable chart series picked by id hash.
 * The body is deepened toward `ink` until it clears {@link INSECT_BODY_MIN_CONTRAST} on `canvas`;
 * the wing is the series tint washed into `canvas`.
 */
export function insectTone(memberId: string, preset: DroneThemePreset = droneThemePreset()): InsectTone {
  const p = getPaletteForPreset(preset);
  const key = memberKey(memberId);
  let base: string;
  if (INSECT_COORDINATOR_IDS.has(key)) {
    base = p.primary;
  } else {
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    base = p.chartSeries[hash % p.chartSeries.length]!;
  }
  let body = base;
  for (let step = 1; step <= 10 && contrastRatio(body, p.canvas) < INSECT_BODY_MIN_CONTRAST; step += 1) {
    body = mixHex(base, p.ink, step / 10);
  }
  return { body, wing: mixHex(base, p.canvas, INSECT_WING_CANVAS_MIX) };
}

const INSECT_SVG_CACHE = new Map<string, string>();

/** Build and cache a tinted two-wing insect SVG data URI compatible with `nsh-icon` (`<UiIcon iconUri={...} />`). */
export function buildInsectIconUri(memberId: string, preset: DroneThemePreset = droneThemePreset()): string {
  const cacheKey = `${preset}:${memberKey(memberId)}`;
  const cached = INSECT_SVG_CACHE.get(cacheKey);
  if (cached) return cached;
  const tone = insectTone(memberId, preset);
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none'>" +
    `<ellipse cx='5.2' cy='7.2' rx='3.2' ry='2.1' transform='rotate(-22 5.2 7.2)' fill='${tone.wing}' stroke='${tone.body}' stroke-width='1'/>` +
    `<ellipse cx='10.8' cy='7.2' rx='3.2' ry='2.1' transform='rotate(22 10.8 7.2)' fill='${tone.wing}' stroke='${tone.body}' stroke-width='1'/>` +
    `<ellipse cx='8' cy='9.2' rx='2.3' ry='3.7' fill='${tone.body}'/>` +
    `<circle cx='8' cy='4.3' r='1.5' fill='${tone.body}'/>` +
    "</svg>";
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  INSECT_SVG_CACHE.set(cacheKey, uri);
  return uri;
}
