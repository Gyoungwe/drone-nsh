import { createMotion, untracked, type Motion, type MotionChannel, type ViewRef } from "nsh";
import { motionReduced } from "./env";
import { SPRING, type MotionTarget, type SpringKind } from "./tokens";

/**
 * Last target each motion was sent to. `Motion.play` interrupts whatever is
 * playing on the instance, so a retarget that names only some channels would
 * freeze the others mid-flight. Merging with the previous target keeps every
 * channel heading where it was going (from where it is, velocity kept).
 */
const lastTargets = new WeakMap<Motion, MotionTarget>();

function keyframesOf(target: MotionTarget): { [C in MotionChannel]?: number[] } {
  const out: { [C in MotionChannel]?: number[] } = {};
  for (const key of Object.keys(target) as MotionChannel[]) {
    const v = target[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = [v];
  }
  return out;
}

/** One stable motion per animated element; channels start at `initial`. */
export function createSpringMotion(initial?: MotionTarget): Motion {
  const m = initial ? createMotion({ initial }) : createMotion();
  if (initial) lastTargets.set(m, { ...initial });
  return m;
}

export interface SpringToOptions {
  /** Land now (cadence gate hit, first frame, re-measure). */
  instant?: boolean;
  delay?: number;
}

/**
 * Retarget `m` to `to` on a named spring. This is the only velocity-keeping
 * path NSH 0.9 documents: `Motion.play({ keyframes, spring })` springs each
 * channel from where it is, keeping its velocity when it interrupts. NSH also
 * lands it at once while the user asks for reduced motion (no opt-out here).
 *
 * Never call `.set()` on a channel in flight; call this again instead.
 */
export function springTo(
  m: Motion,
  to: MotionTarget,
  kind: SpringKind = "glide",
  options: SpringToOptions = {},
): Promise<{ finished: boolean }> {
  const merged: MotionTarget = { ...lastTargets.get(m), ...to };
  lastTargets.set(m, merged);
  const keyframes = keyframesOf(merged);
  if (options.instant || untracked(motionReduced)) {
    return m.play({ keyframes, duration: 0 });
  }
  return m.play({ keyframes, spring: SPRING[kind], delay: options.delay });
}

/** The target `m` was last sent to via `springTo` / `createSpringMotion`. */
export function lastTargetOf(m: Motion): MotionTarget | undefined {
  return lastTargets.get(m);
}

/**
 * Local, audited `ViewRef.animateLayout`. No-op under reduced motion.
 * Call in the same synchronous turn as the state change, never alongside
 * the global layout-animation API (that would promote it to every frame, nsh issue 2066).
 * Each call site must carry `// motion-audit: local-layout <container> <=N`
 * (N ≤ 12) and must not sit above List / Scroll / DataTable / Tree /
 * DockArea / ResizablePanelGroup.
 */
export function animateLocalLayout(ref: ViewRef | null | undefined, kind: SpringKind = "glide"): void {
  if (!ref || untracked(motionReduced)) return;
  const s = SPRING[kind];
  ref.animateLayout({ type: "spring", stiffness: s.stiffness, damping: s.damping, mass: s.mass });
}
