import { signal, Storage, type TextStyle } from "nsh";
import { editorialSerifFont } from "./editorial-markdown";

export const DRONE_FONT_SIZES = [13, 14, 15, 16] as const;
export type DroneFontSize = (typeof DRONE_FONT_SIZES)[number];
export const DEFAULT_DRONE_FONT_SIZE: DroneFontSize = 14;
export const FONT_SIZE_STORAGE_KEY = "drone.appearance.fontSize";

/**
 * Formal Quire + Tone UI T01 (Scheme A) integer typography scale (at 14px base):
 * - `dense` (11px): reserved for dense chrome (tabs, sidebar rows, status bar, terminal strip).
 * - `xs` (12px) and above: minimum baseline for all primary body, controls, badges, and metadata.
 * Half-pixel literals (10.5 / 11.5 / 12.5) are eliminated.
 */
export const FONT_SCALE = {
  dense: 11,
  xs: 12,
  sm: 13,
  md: 14,
  lg: 16,
  xl: 20,
  title: 22,
  hero: 28,
} as const;

export type FontSizeTier = keyof typeof FONT_SCALE;

const activeFontSize = signal<DroneFontSize>(DEFAULT_DRONE_FONT_SIZE);
let userHasChosenFontSize = false;

export function isValidDroneFontSize(value: unknown): value is DroneFontSize {
  return value === 13 || value === 14 || value === 15 || value === 16;
}

export function parseStoredFontSize(raw: string | null | undefined): DroneFontSize | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  return isValidDroneFontSize(parsed) ? parsed : null;
}

/** Reactive accessor for the global Drone base font size (13 | 14 | 15 | 16 px). */
export function droneFontSize(): DroneFontSize {
  return activeFontSize();
}

/** Reactive scale factor relative to the 14px standard size (0-restart live scaling). */
export function fontScale(): number {
  return activeFontSize() / DEFAULT_DRONE_FONT_SIZE;
}

/** Scale any base font size in points according to the active global font scale. */
export function scaledFontSize(basePx: number): number {
  return Math.round(basePx * fontScale() * 10) / 10;
}

/** Reactive semantic type scale driven by `droneFontSize()` (T01 + T02). */
export function typeScale(tier: FontSizeTier): number {
  return scaledFontSize(FONT_SCALE[tier]);
}

/** Typography conventions: tabular numerals and reactive T01/T02 type scale. */
export const TYPOGRAPHY = {
  tabularNums: ["tabular-nums"] as const,
  fontSize: {
    get dense() {
      return typeScale("dense");
    },
    get xs() {
      return typeScale("xs");
    },
    get sm() {
      return typeScale("sm");
    },
    get md() {
      return typeScale("md");
    },
    get lg() {
      return typeScale("lg");
    },
    get xl() {
      return typeScale("xl");
    },
    get title() {
      return typeScale("title");
    },
    get hero() {
      return typeScale("hero");
    },
  },
  touchMinHeight: 44,
} as const;

/** Shared Quire editorial serif page title style. */
export function editorialTitleStyle(tier: "lg" | "xl" | "title" = "title"): TextStyle {
  return {
    fontFamily: editorialSerifFont(),
    fontSize: typeScale(tier),
    fontWeight: "600",
    letterSpacing: -0.3,
  };
}

/** Update global base font size (13/14/15/16px) with 0-restart reactivity and Storage persistence. */
export function setDroneFontSize(
  size: DroneFontSize,
  options?: { persist?: boolean },
): void {
  if (!isValidDroneFontSize(size)) return;
  userHasChosenFontSize = true;
  activeFontSize.set(size);
  if (options?.persist !== false) {
    try {
      void Storage.setItem(FONT_SIZE_STORAGE_KEY, String(size)).catch(() => {});
    } catch {
      // Ignore storage failures in restricted test environments
    }
  }
}

/**
 * Step global font size via Cmd+/Cmd-/Cmd+0:
 * - `delta === 0`: reset to standard 14px
 * - `delta === 1`: step up one tier (clamped at 16px)
 * - `delta === -1`: step down one tier (clamped at 13px)
 */
export function stepDroneFontSize(
  delta: -1 | 1 | 0,
  options?: { persist?: boolean },
): DroneFontSize {
  if (delta === 0) {
    setDroneFontSize(DEFAULT_DRONE_FONT_SIZE, options);
    return DEFAULT_DRONE_FONT_SIZE;
  }
  const idx = DRONE_FONT_SIZES.indexOf(activeFontSize());
  const nextIdx = Math.max(0, Math.min(DRONE_FONT_SIZES.length - 1, idx + delta));
  const nextSize = DRONE_FONT_SIZES[nextIdx] ?? DEFAULT_DRONE_FONT_SIZE;
  setDroneFontSize(nextSize, options);
  return nextSize;
}

/** Hydrate persisted font size preference from Storage. */
export function hydrateFontSize(): void {
  try {
    void Storage.getItem(FONT_SIZE_STORAGE_KEY)
      .then((savedSize) => {
        if (userHasChosenFontSize) return;
        const parsed = parseStoredFontSize(savedSize);
        if (parsed !== null && parsed !== activeFontSize()) {
          activeFontSize.set(parsed);
        }
      })
      .catch(() => {});
  } catch {
    // Ignore storage unavailability
  }
}

/** Reset font size state for deterministic unit tests. */
export function resetFontSizeForTests(fontSize: DroneFontSize = DEFAULT_DRONE_FONT_SIZE): void {
  userHasChosenFontSize = false;
  activeFontSize.set(fontSize);
}
