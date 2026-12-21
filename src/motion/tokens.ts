import type { KeyframeValue, MotionChannel, MotionSpring } from "nsh";
import type { ToastMotion } from "nsh/base";
import type { PlotMotion } from "nsh/base/plot";

/**
 * Drone motion vocabulary (Item 509 joint consensus).
 *
 * Axioms: input is instant, identity is continuous, visuals follow quietly.
 * Only `transform` + `opacity` move; every user-driven motion retargets a
 * single `createMotion` instance (velocity preserved) and never queues.
 *
 * Damping ratio ζ = c / (2√(k·m)); every token is ζ ≥ 0.75, three of four
 * are effectively critical so nothing in a research workbench "bounces".
 */
export type SpringKind = "snap" | "glide" | "spatial" | "settle";
export type MotionTier = "instant" | "micro" | "short" | "standard" | "spatial";
export type MotionTarget = Partial<Record<MotionChannel, number>>;

export const SPRING: Readonly<Record<SpringKind, MotionSpring>> = Object.freeze({
  /** ζ 1.00 · ~190ms · press release, IconSwap, digit columns, exits, hover follow. */
  snap: { stiffness: 900, damping: 60, mass: 1 },
  /** ζ 0.88 · ~220ms · indicators, segmented, toasts, RevealCard enter. */
  glide: { stiffness: 420, damping: 36, mass: 1 },
  /** ζ 0.99 · ~360ms · containers travelling > 120pt (compact drawers, panels). */
  spatial: { stiffness: 260, damping: 32, mass: 1 },
  /** ζ 0.75 · ~240ms · ONLY completed / verified confirmations. */
  settle: { stiffness: 520, damping: 34, mass: 1 },
});

export const EASING = { out: [0.23, 1, 0.32, 1], exit: [0.4, 0, 1, 1] } as const;

export const DURATION = {
  instant: 0,
  micro: 120,
  short: 160,
  standard: 200,
  spatial: 240,
  loop: 1600,
} as const;

/** Rejection keyframes (validation failure / denial only). */
export const SHAKE_KEYFRAMES: KeyframeValue[] = [0, -7, 6, -4, 2, 0];

/** Legacy token bag kept for source compatibility (`Fold revealSpring`, etc.). */
export const MOTION_TOKENS = {
  editorial: SPRING.glide,
  growth: SPRING.settle,
  shake: {
    duration: 280,
    keyframes: SHAKE_KEYFRAMES,
  },
  stream: {
    cycleMs: 1800,
    height: 2,
    frameRate: 60,
  },
  rolling: {
    durationMs: 240,
  },
} as const;

/** Shared by `ToastManager` and `ToastStack` so presence deadline and spring agree. */
export const DRONE_TOAST_MOTION: ToastMotion = Object.freeze<ToastMotion>({
  duration: 360,
  exitDuration: DURATION.micro,
  collapsedPeek: 10,
  expandedGap: 8,
  collapsedScaleStep: 0.04,
  collapsedVisible: 3,
});

/** Plot range/domain tween; pointer follows the hand in-frame (never trails). */
export const DRONE_PLOT_MOTION: PlotMotion = Object.freeze<PlotMotion>({
  update: { duration: 220, easing: [0.2, 0, 0, 1] },
  enter: { duration: 90 },
  exit: { duration: 120 },
  pointer: null,
  appear: null,
});
