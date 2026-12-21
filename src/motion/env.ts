import { reduceMotion, signal, type ViewStyle } from "nsh";
import { DURATION, SPRING } from "./tokens";

const reducedOverride = signal<boolean | null>(null);

/**
 * Reactive "does the user ask for less motion?". Reads `reduceMotion()` so any
 * effect / computed that calls it re-runs when the system preference flips.
 */
export function motionReduced(): boolean {
  const forced = reducedOverride();
  return forced ?? reduceMotion();
}

/** Reactive "may this surface move?" gate (`!motionReduced()`). */
export function motionAllowed(): boolean {
  return !motionReduced();
}

/**
 * Tests only: flip reduced motion while an app runs (NSH's test harness
 * fixes the system flag at `open`). `null` restores the system value.
 */
export function setReducedMotionOverrideForTests(value: boolean | null): void {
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
 * Returns `{}` while reduced motion is on, so the change lands at once.
 * Throws on any property outside the allow-list (`"all"`, `"filter"`, ...).
 */
export function motionTransition(
  property: MotionTransitionProperty,
  tier: "micro" | "standard" = "micro",
): ViewStyle {
  if (!ALLOWED_TRANSITIONS.has(property)) {
    throw new Error(`motionTransition: "${String(property)}" is not an allowed transition property`);
  }
  if (motionReduced()) return {};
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
