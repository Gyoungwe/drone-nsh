import { signal } from "nsh";
import type {
  UiAccentPalette,
  UiReadingLineHeight,
  UiTableDensity,
} from "../client/protocol.generated";
import type { SemanticPalette } from "./tokens";

export interface BotanicalAccentSpec {
  readonly id: UiAccentPalette;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly primary: string;
  readonly accentSoft: string;
  readonly streamMid: string;
  readonly selectionRgba: string;
}

/**
 * 4 curated low-glare botanical-mineral accent palettes (DESIGN.md §2.1 & Item #711 L1).
 * Every accent clears WCAG AA (>= 4.5:1) against Warm Alabaster / Soft Light Glass paper canvas
 * (#FAF8F3) and primaryForeground (#FAF8F3), with zero cold SaaS blues or neon hues.
 */
export const BOTANICAL_ACCENT_PALETTES: readonly BotanicalAccentSpec[] = [
  {
    id: "pine",
    labelZh: "墨松石青",
    labelEn: "Botanical Pine",
    descZh: "低眩光深松绿，适合长时间阅读与代码核对",
    descEn: "Calm deep pine for long-form reading and review",
    primary: "#2F6655",
    accentSoft: "#E2EDE8",
    streamMid: "#3B7E6C",
    selectionRgba: "rgba(47, 102, 85, 0.16)",
  },
  {
    id: "terracotta",
    labelZh: "赭陶暖红",
    labelEn: "Editorial Terracotta",
    descZh: "温润学术赭陶，兼具编辑感与清晰层级",
    descEn: "Warm editorial terracotta with crisp hierarchy",
    primary: "#A65438",
    accentSoft: "#F6E6DC",
    streamMid: "#B05B3D",
    selectionRgba: "rgba(166, 84, 56, 0.16)",
  },
  {
    id: "slate-sage",
    labelZh: "鼠尾草绿",
    labelEn: "Slate Mineral",
    descZh: "克制橄榄鼠尾草绿，与墨松明显区隔且零蓝调干扰图表",
    descEn: "Soft mineral olive-sage that keeps plots distraction-free",
    primary: "#5D7052",
    accentSoft: "#EAF0E6",
    streamMid: "#6D8362",
    selectionRgba: "rgba(93, 112, 82, 0.16)",
  },
  {
    id: "ochre-ink",
    labelZh: "暖赭琥珀",
    labelEn: "Warm Amber Ink",
    descZh: "古籍手稿暖赭，柔和提亮焦点与标注",
    descEn: "Warm manuscript ochre for gentle focus cues",
    primary: "#8C5828",
    accentSoft: "#F4E9DC",
    streamMid: "#A46C35",
    selectionRgba: "rgba(140, 88, 40, 0.16)",
  },
] as const;

const ACCENT_BY_ID: Readonly<Record<UiAccentPalette, BotanicalAccentSpec>> = {
  pine: BOTANICAL_ACCENT_PALETTES[0]!,
  terracotta: BOTANICAL_ACCENT_PALETTES[1]!,
  "slate-sage": BOTANICAL_ACCENT_PALETTES[2]!,
  "ochre-ink": BOTANICAL_ACCENT_PALETTES[3]!,
};

export function isValidAccentPalette(value: unknown): value is UiAccentPalette {
  return value === "pine" || value === "terracotta" || value === "slate-sage" || value === "ochre-ink";
}

export function getBotanicalAccentSpec(id: UiAccentPalette): BotanicalAccentSpec {
  return ACCENT_BY_ID[id] ?? ACCENT_BY_ID.pine;
}

const activeAccentOverride = signal<UiAccentPalette | null>(null);
const activeReadingLineHeight = signal<UiReadingLineHeight>("standard");
const activeTableDensity = signal<UiTableDensity>("normal");

/** Active botanical accent override (`null` preserves preset native default). */
export function droneAccentPaletteOverride(): UiAccentPalette | null {
  return activeAccentOverride();
}

export function setDroneAccentPaletteOverride(next: UiAccentPalette | null): void {
  activeAccentOverride.set(next && isValidAccentPalette(next) ? next : null);
}

/** Reactive reading line-height tier (`compact` | `standard` | `relaxed`). */
export function droneReadingLineHeight(): UiReadingLineHeight {
  return activeReadingLineHeight();
}

export function setDroneReadingLineHeight(next: UiReadingLineHeight): void {
  if (next === "compact" || next === "standard" || next === "relaxed") {
    activeReadingLineHeight.set(next);
  }
}

/** Reactive numeric multiplier for long-form reading measure. */
export function readingLineHeightMultiplier(): number {
  const mode = activeReadingLineHeight();
  return mode === "compact" ? 1.45 : mode === "relaxed" ? 1.75 : 1.6;
}

/** Reactive scientific table density preference (`compact` | `normal`). */
export function droneTableDensity(): UiTableDensity {
  return activeTableDensity();
}

export function setDroneTableDensity(next: UiTableDensity): void {
  if (next === "compact" || next === "normal") {
    activeTableDensity.set(next);
  }
}

/** Derive a low-glare SemanticPalette with the chosen botanical-mineral accent applied. */
export function applyAccentToPalette(
  base: SemanticPalette,
  accentId: UiAccentPalette | null,
): SemanticPalette {
  if (!accentId) return base;
  const spec = getBotanicalAccentSpec(accentId);
  if (base.primary === spec.primary && base.accent === spec.primary) return base;
  return {
    ...base,
    primary: spec.primary,
    accent: spec.primary,
    stream: {
      ...base.stream,
      mid: spec.streamMid,
    },
    terminalTheme: {
      ...base.terminalTheme,
      cursor: spec.primary,
      selection: spec.selectionRgba,
    },
  };
}

/** Reset L1 visual overrides (used in tests and Safe Mode). */
export function resetAccentAndDensityForTests(): void {
  activeAccentOverride.set(null);
  activeReadingLineHeight.set("standard");
  activeTableDensity.set("normal");
}
