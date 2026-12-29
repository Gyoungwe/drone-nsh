import { context, lifecycle, reduceMotion, signal, Storage, type ViewStyle } from "nsh";
import { isAvailable as isDesktopAvailable, windowState } from "nsh/desktop";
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
const windowActiveOverride = signal<boolean | null>(null);
let userHasChosenMotionPref = false;

/**
 * Reactive visibility context for keep-alive slots and inactive DockArea tabs.
 * Defaults to `() => true` outside a `MotionSurfaceScope` so top-level chrome
 * and standalone unit tests remain unaffected.
 */
export const MotionSurfaceActiveContext = context<() => boolean>(() => true);

/**
 * Reactive "is the enclosing keep-alive/dock surface currently visible?" check.
 * Safe outside component trees and in headless tests (returns `true`).
 */
export function isSurfaceActive(): boolean {
  try {
    const getter = MotionSurfaceActiveContext();
    return typeof getter === "function" ? Boolean(getter()) : true;
  } catch {
    return true;
  }
}

function readAppLifecycle(): "active" | "inactive" | "background" {
  try {
    return typeof lifecycle === "function" ? lifecycle() : "active";
  } catch {
    return "active";
  }
}

function readDesktopWindowVisible(): boolean {
  try {
    if (!isDesktopAvailable || typeof windowState !== "function") return true;
    const state = windowState();
    if (!state) return true;
    return state.visible && !state.minimized;
  } catch {
    return true;
  }
}

export function isValidMotionPreference(value: unknown): value is MotionPreference {
  return value === "full" || value === "reduced" || value === "instant";
}

/**
 * Reactive "is the app foregrounded and visible?" signal backed by NSH `lifecycle()`
 * and desktop `windowState()` (`visible && !minimized`).
 * Returns `false` on window blur (`"inactive"`), minimize/hide, or app backgrounding
 * (`"background"`), with safe `true` fallback in non-desktop/test environments.
 */
export function isWindowActive(): boolean {
  const forced = windowActiveOverride();
  if (forced !== null) return forced;
  if (readAppLifecycle() !== "active") return false;
  return readDesktopWindowVisible();
}

/** Reactive "should continuous motion loops be paused right now?" (`!isWindowActive() || !isSurfaceActive() || motionReduced()`). */
export function isMotionPaused(): boolean {
  return !isWindowActive() || !isSurfaceActive() || motionReduced();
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
  windowActiveOverride.set(null);
}

/**
 * Reactive "should spatial/spring animations be skipped?".
 * True in both `"reduced"` and `"instant"` tiers (reads `reduceMotion()`).
 */
export function motionReduced(): boolean {
  return motionPreference() !== "full";
}

/**
 * Reactive "may this surface run spatial/spring motion?"
 * True only when user/OS motion preference is `"full"`, the app window is active/visible,
 * AND any enclosing `MotionSurfaceScope` (`KeepAliveSlot` / `DockArea` panel) is active.
 */
export function motionAllowed(): boolean {
  return motionPreference() === "full" && isWindowActive() && isSurfaceActive();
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
 * Tests only: force window/app active state (`false` simulates window blur or
 * backgrounding, `true` forces foreground, `null` restores live `lifecycle()`).
 */
export function setWindowActiveOverrideForTests(value: boolean | null): void {
  windowActiveOverride.set(value);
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
