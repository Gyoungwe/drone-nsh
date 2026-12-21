import { reduceMotion, signal, Storage, type ViewStyle } from "nsh";
import { DURATION, SPRING } from "./tokens";

/**
 * Three-tier reduced motion preference (Tone UI T38):
 * - `"full"`: full springs, spatial transitions, and popups.
 * - `"reduced"`: zero spatial movement / loops; retains calm 120ms opacity & color fades.
 * - `"instant"`: 0ms instant transitions everywhere (no fades, no springs).
 */
export type MotionPreference = "full" | "reduced" | "instant";
export const MOTION_PREFERENCES = ["full", "reduced", "instant"] as const;
export const MOTION_PREF_STORAGE_KEY = "drone.appearance.motionPreference";

const userMotionPref = signal<MotionPreference | null>(null);
const reducedOverride = signal<boolean | null>(null);
let userHasChosenMotionPref = false;

export function isValidMotionPreference(value: unknown): value is MotionPreference {
  return value === "full" || value === "reduced" || value === "instant";
}

/** Reactive effective motion tier (respects OS `reduceMotion()` when no explicit user choice). */
export function motionPreference(): MotionPreference {
  const chosen = userMotionPref();
  if (chosen !== null) return chosen;
  const forced = reducedOverride();
  if (forced !== null) return forced ? "instant" : "full";
  return reduceMotion() ? "reduced" : "full";
}

/** Update motion preference with 0-restart reactivity and Storage persistence. */
export function setMotionPreference(
  pref: MotionPreference,
  options?: { persist?: boolean },
): void {
  if (!isValidMotionPreference(pref)) return;
  userHasChosenMotionPref = true;
  userMotionPref.set(pref);
  if (options?.persist !== false) {
    try {
      void Storage.setItem(MOTION_PREF_STORAGE_KEY, pref).catch(() => {});
    } catch {
      // Ignore storage failures in restricted test environments
    }
  }
}

/** Hydrate persisted motion preference from Storage. */
export function hydrateMotionPreference(): void {
  try {
    void Storage.getItem(MOTION_PREF_STORAGE_KEY)
      .then((saved) => {
        if (userHasChosenMotionPref) return;
        if (isValidMotionPreference(saved)) userMotionPref.set(saved);
      })
      .catch(() => {});
  } catch {
    // Ignore storage unavailability
  }
}

/** Reset motion preference state for deterministic unit tests. */
export function resetMotionPreferenceForTests(pref: MotionPreference | null = null): void {
  userHasChosenMotionPref = pref !== null;
  userMotionPref.set(pref);
  reducedOverride.set(null);
}

/**
 * Reactive "should spatial/spring animations be skipped?".
 * True in both `"reduced"` and `"instant"` tiers (reads `reduceMotion()`).
 */
export function motionReduced(): boolean {
  return motionPreference() !== "full";
}

/** Reactive "may this surface run spatial/spring motion?" (`motionPreference() === "full"`). */
export function motionAllowed(): boolean {
  return motionPreference() === "full";
}

/** Reactive "may opacity/color fades run?" (true for `"full"` and `"reduced"`, false for `"instant"`). */
export function motionFadeAllowed(): boolean {
  return motionPreference() !== "instant";
}

/**
 * Tests only: flip reduced motion while an app runs (NSH's test harness
 * fixes the system flag at `open`). `null` restores the system value.
 */
export function setReducedMotionOverrideForTests(value: boolean | null): void {
  userMotionPref.set(null);
  userHasChosenMotionPref = false;
  reducedOverride.set(value);
}

/**
 * The ONLY style-transition properties Drone allows. `"all"` and `"filter"`
 * are excluded on purpose: either one makes the native transition engine
 * animate a `blur()` radius frame by frame (nsh types.d.ts:357).
 */
export type MotionTransitionProperty =
  | "colors, transform"
  | "colors"
  | "opacity"
  | "transform"
  | "opacity, transform"
  | "clip-path";

const ALLOWED_TRANSITIONS: ReadonlySet<string> = new Set<MotionTransitionProperty>([
  "colors, transform",
  "colors",
  "opacity",
  "transform",
  "opacity, transform",
  "clip-path",
]);

const MICRO_CURVE = `spring(${SPRING.snap.stiffness ?? 900}, ${SPRING.snap.damping ?? 60})` as const;

/**
 * Gated style transition (hover / press / color micro-interactions).
 * - `"full"`: full spring/ease-out transition.
 * - `"reduced"`: retains gentle 120ms opacity/color fades, drops `transform`/`clip-path`.
 * - `"instant"`: returns `{}` (0ms).
 * Throws on any property outside the allow-list (`"all"`, `"filter"`, ...).
 */
export function motionTransition(
  property: MotionTransitionProperty,
  tier: "micro" | "standard" = "micro",
): ViewStyle {
  if (!ALLOWED_TRANSITIONS.has(property)) {
    throw new Error(`motionTransition: "${String(property)}" is not an allowed transition property`);
  }
  const mode = motionPreference();
  if (mode === "instant") return {};
  if (mode === "reduced") {
    const fadeProp =
      property === "opacity" || property === "opacity, transform"
        ? "opacity"
        : property === "colors" || property === "colors, transform"
          ? "colors"
          : null;
    if (!fadeProp) return {};
    return {
      transitionProperty: fadeProp,
      transitionDuration: DURATION.micro,
      transitionTimingFunction: "ease-out",
    };
  }
  return {
    transitionProperty: property,
    transitionDuration: tier === "micro" ? DURATION.micro : DURATION.standard,
    transitionTimingFunction: tier === "micro" ? MICRO_CURVE : "ease-out",
  };
}

function monotonicNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/**
 * Keyboard cadence gate (Raycast rule): call once per trigger; returns `true`
 * when this trigger arrived within `windowMs` of the previous one, meaning the
 * change should land instantly instead of animating (key-repeat, ⌘1-9 bursts).
 * The first trigger after a quiet period animates.
 */
export function createCadenceGate(
  windowMs = 90,
  now: () => number = monotonicNow,
): () => boolean {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    const t = now();
    const rapid = t - last < windowMs;
    last = t;
    return rapid;
  };
}
