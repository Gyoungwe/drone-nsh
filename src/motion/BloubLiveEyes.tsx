import {
  Animated,
  Canvas,
  cleanup,
  computed,
  createAnimatedValue,
  effect,
  signal,
  untracked,
  View,
  type JSX,
} from "nsh";
import type { CanonicalInsectId } from "../assets/insects/registry";
import { BLOUB_EYE_COLORS } from "../theme/bot-avatar-prefs";
import {
  isActiveEyeMood,
  resolveEyeMoodSpec,
  resolveHappyArcGeometry,
  resolveInsectEyesLayout,
  type BloubEyeMood,
  type EyePixelAnchor,
} from "./bloub-eye-math";
import { motionAllowed } from "./env";
import { createSpringMotion, springTo } from "./springs";

export const BLOUB_LIVE_EYES_FPS = 24;
const BLINK_CLOSE_MS = 90;
const BLINK_OPEN_MS = 130;
const BLINK_CLOSED_SCALE = 0.06;
const AMBIENT_BREATH_MS = 3600;
const AMBIENT_BREATH_FPS = 24;

const activeEyeLoops = signal(0);

/** Reactive count of currently running `BloubLiveEyes` `Animated.loop` instances (0 when idle/hidden/backgrounded). */
export function activeBloubEyeLoopCount(): number {
  return activeEyeLoops();
}

export interface BloubEyeLoopPlan {
  readonly mountCanvas: boolean;
  readonly runBlinkLoop: boolean;
  readonly runGazeLoop: boolean;
  readonly frameRate: number;
}

/** Pure planner for `<BloubLiveEyes>` canvas mount and loop gating across moods & visibility. */
export function resolveBloubEyeLoopPlan(
  mood: BloubEyeMood,
  active: boolean,
  allowed: boolean,
): BloubEyeLoopPlan {
  const mountCanvas = active && allowed;
  const animated = mountCanvas && isActiveEyeMood(mood);
  const spec = resolveEyeMoodSpec(mood);
  const hasGazeSweep = Math.abs(spec.yawRange[1] - spec.yawRange[0]) >= 0.001;
  return {
    mountCanvas,
    runBlinkLoop: animated && spec.blinkCycleMs > 0,
    runGazeLoop: animated && hasGazeSweep,
    frameRate: BLOUB_LIVE_EYES_FPS,
  };
}

export interface BloubLiveEyesProps {
  readonly insect: CanonicalInsectId;
  readonly size: number;
  readonly mood: BloubEyeMood;
  /** Keep-alive/visibility gate; `false` stops all loops and unmounts `<Canvas>`. */
  readonly active?: boolean;
  readonly testID?: string;
}

export interface BloubAmbientBreathProps {
  readonly active?: boolean;
  /** Opt in to continuous looping breath; default `false` stays calmly at rest (0Hz idle). */
  readonly continuous?: boolean;
  readonly testID?: string;
  readonly children?: JSX.Element;
}

/**
 * Pure UI-thread `<Canvas>` zero-WebGL live eyes for Bloub plush insects.
 * - Idle & done moods paint static resting/smiling eyes with 0 `Animated.loop` instances (0Hz).
 * - Active moods (`thinking`/`searching`/`working`/`reviewing`) run gaze & blink loops capped at 24Hz.
 * - `active === false` or `!motionAllowed()` (reduced motion / window blur / background) stops all loops
 *   and unmounts `<Canvas>` so `CVDisplayLink` is completely disengaged.
 */
export function BloubLiveEyes(props: BloubLiveEyesProps) {
  const size = computed(() => props.size);
  const mood = computed(() => props.mood);
  const insect = computed(() => props.insect);
  const isMounted = computed(() => props.active !== false && motionAllowed());
  const animateMood = computed(() => isMounted() && isActiveEyeMood(mood()));
  const blinkCycleMs = computed(() =>
    !animateMood() ? 0 : resolveEyeMoodSpec(mood()).blinkCycleMs,
  );

  const blinkOpen = createAnimatedValue(1);
  const gazeX = createAnimatedValue(0);
  const gazeY = createAnimatedValue(0);
  const scaleX = createAnimatedValue(1);

  effect(() => {
    const cycleMs = blinkCycleMs();
    if (cycleMs <= 0) {
      void blinkOpen.stop();
      blinkOpen.set(1);
      return;
    }
    blinkOpen.set(1);
    const holdMs = Math.max(400, cycleMs - BLINK_CLOSE_MS - BLINK_OPEN_MS);
    const blinkLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(holdMs),
        Animated.timing(blinkOpen, {
          toValue: BLINK_CLOSED_SCALE,
          duration: BLINK_CLOSE_MS,
          easing: "easeIn",
          frameRate: BLOUB_LIVE_EYES_FPS,
        }),
        Animated.timing(blinkOpen, {
          toValue: 1,
          duration: BLINK_OPEN_MS,
          easing: "easeOut",
          frameRate: BLOUB_LIVE_EYES_FPS,
        }),
      ]),
    );
    blinkLoop.start();
    untracked(() => activeEyeLoops.update((n) => n + 1));
    cleanup(() => {
      blinkLoop.stop();
      void blinkOpen.stop();
      untracked(() => activeEyeLoops.update((n) => Math.max(0, n - 1)));
    });
  });

  effect(() => {
    const layout = resolveInsectEyesLayout(insect(), size(), mood());
    const minP = layout.projectionAtMinYaw;
    const maxP = layout.projectionAtMaxYaw;
    const avgScaleX = (minP.sx + maxP.sx) / 2;

    if (!animateMood()) {
      void gazeX.stop();
      void gazeY.stop();
      void scaleX.stop();
      gazeX.set(0);
      gazeY.set(0);
      scaleX.set(1);
      return;
    }

    scaleX.set(avgScaleX);
    const pitchAnim = Animated.timing(gazeY, {
      toValue: minP.dy,
      duration: 180,
      easing: "easeOut",
      frameRate: BLOUB_LIVE_EYES_FPS,
    });
    pitchAnim.start();

    if (Math.abs(maxP.dx - minP.dx) < 0.01) {
      void gazeX.stop();
      gazeX.set(minP.dx);
      cleanup(() => {
        pitchAnim.stop();
        void gazeY.stop();
      });
      return;
    }

    gazeX.set(minP.dx);
    const halfCycleMs = Math.max(240, Math.round(layout.spec.gazeCycleMs / 2));
    const gazeLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(gazeX, {
          toValue: maxP.dx,
          duration: halfCycleMs,
          easing: "easeInOut",
          frameRate: BLOUB_LIVE_EYES_FPS,
        }),
        Animated.timing(gazeX, {
          toValue: minP.dx,
          duration: halfCycleMs,
          easing: "easeInOut",
          frameRate: BLOUB_LIVE_EYES_FPS,
        }),
      ]),
    );
    gazeLoop.start();
    untracked(() => activeEyeLoops.update((n) => n + 1));
    cleanup(() => {
      pitchAnim.stop();
      gazeLoop.stop();
      void gazeX.stop();
      void gazeY.stop();
      untracked(() => activeEyeLoops.update((n) => Math.max(0, n - 1)));
    });
  });

  return (
    <If when={isMounted()}>
      <Canvas
        testID={props.testID}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: size(),
          height: size(),
          pointerEvents: "none",
        }}
        draw={(cx) => {
          const s = size();
          const animated = animateMood();
          const layout = resolveInsectEyesLayout(insect(), s, mood());
          const arcGeom = layout.happyArc ? resolveHappyArcGeometry(layout, s) : null;
          cx.clearRect(0, 0, s, s);

          const drawEye = (eye: EyePixelAnchor, side: "left" | "right") => {
            const tilt = side === "left" ? layout.spec.tiltOffsetRad : -layout.spec.tiltOffsetRad;
            cx.save();
            if (animated) cx.translate(Animated.add(gazeX, eye.bx), Animated.add(gazeY, eye.by));
            else cx.translate(eye.bx, eye.by);
            cx.rotate(eye.angleRad + tilt);

            if (arcGeom) {
              const rx = side === "left" ? arcGeom.leftRx : arcGeom.rightRx;
              const ry = side === "left" ? arcGeom.leftRy : arcGeom.rightRy;
              const baseY = ry * 0.45;
              const ctrlY = -ry * 1.05;
              if (animated) cx.scale(scaleX, blinkOpen);
              cx.beginPath();
              cx.moveTo(-rx, baseY);
              cx.quadraticCurveTo(0, ctrlY, rx, baseY);
              cx.strokeStyle = BLOUB_EYE_COLORS.fill;
              cx.lineWidth = arcGeom.strokeWidth;
              cx.lineCap = "round";
              cx.stroke();
            } else {
              const pitchScaleY = Math.cos(layout.spec.pitch) * layout.spec.squintY;
              if (animated) {
                cx.scale(
                  Animated.multiply(scaleX, eye.rxPx),
                  Animated.multiply(blinkOpen, eye.ryPx * pitchScaleY),
                );
              } else {
                cx.scale(eye.rxPx, eye.ryPx * pitchScaleY);
              }
              cx.beginPath();
              cx.arc(0, 0, 1, 0, Math.PI * 2);
              cx.fillStyle = BLOUB_EYE_COLORS.fill;
              cx.fill();
              cx.strokeStyle = BLOUB_EYE_COLORS.rimStroke;
              cx.lineWidth = Math.max(0.08, 0.7 / Math.max(1, Math.min(eye.rxPx, eye.ryPx)));
              cx.stroke();
            }
            cx.restore();
          };

          drawEye(layout.left, "left");
          drawEye(layout.right, "right");
        }}
      />
    </If>
  );
}

/**
 * Subtle ambient floating breath wrapper for the HomeScreen companion insect.
 * Strictly gated by `props.active && props.continuous && motionAllowed()` (stays calmly at rest
 * at 0Hz while idle, and pauses immediately on hidden KeepAliveSlot or window blur/background).
 */
export function BloubAmbientBreath(props: BloubAmbientBreathProps) {
  const breathing = computed(() => Boolean(props.active) && Boolean(props.continuous) && motionAllowed());
  const motion = createSpringMotion({ translateY: 0, scale: 1 });

  effect(() => {
    if (breathing()) {
      void motion.play({
        keyframes: {
          translateY: [0, -2, 0],
          scale: [1, 1.015, 1],
        },
        duration: AMBIENT_BREATH_MS,
        iterations: "infinite",
        easing: "easeInOut",
        frameRate: AMBIENT_BREATH_FPS,
      });
      cleanup(() => motion.stop());
      return;
    }
    motion.stop();
    void springTo(motion, { translateY: 0, scale: 1 }, "snap", { instant: true });
  });

  cleanup(() => motion.stop());

  return (
    <View testID={props.testID} style={motion.style}>
      {props.children}
    </View>
  );
}
