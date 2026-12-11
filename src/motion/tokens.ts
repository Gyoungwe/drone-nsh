import type { KeyframeValue, MotionSpring } from "nsh";

/**
 * Quiet Monochrome v2 native UI-thread motion tokens.
 * Strict rules:
 * - `editorial`: critically damped, zero overshoot (<=200ms) for modals, sheets, drawers, tabs.
 * - `growth`: subtle spring settle, reserved ONLY for completed/verified states.
 * - `shake`: damped horizontal rejection feedback, reserved ONLY for validation failure / denial.
 */
export const MOTION_TOKENS = {
  editorial: {
    stiffness: 420,
    damping: 36,
    mass: 1,
  } satisfies MotionSpring,
  growth: {
    stiffness: 520,
    damping: 28,
    mass: 1,
  } satisfies MotionSpring,
  shake: {
    duration: 280,
    keyframes: [0, -7, 6, -4, 2, 0] satisfies KeyframeValue[],
  },
  stream: {
    cycleMs: 1800,
    height: 2,
  },
  rolling: {
    durationMs: 240,
  },
} as const;
