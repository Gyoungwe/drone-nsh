import {
  Animated,
  Canvas,
  cleanup,
  computed,
  createAnimatedValue,
  effect,
  View,
  type JSX,
} from "nsh";
import type { CanonicalInsectId } from "../assets/insects/registry";
import { BLOUB_EYE_COLORS } from "../theme/bot-avatar-prefs";
import {
  resolveEyeMoodSpec,
  resolveHappyArcGeometry,
  resolveInsectEyesLayout,
  type BloubEyeMood,
  type EyePixelAnchor,
} from "./bloub-eye-math";
import { motionAllowed } from "./env";
import { createSpringMotion, springTo } from "./springs";

const BLINK_CLOSE_MS = 90;
const BLINK_OPEN_MS = 130;
const BLINK_CLOSED_SCALE = 0.06;
const AMBIENT_BREATH_MS = 3600;
const AMBIENT_BREATH_FPS = 30;

export interface BloubLiveEyesProps {
  readonly insect: CanonicalInsectId;
  readonly size: number;
  readonly mood: BloubEyeMood;
  readonly testID?: string;
}

export interface BloubAmbientBreathProps {
  readonly active?: boolean;
  readonly testID?: string;
  readonly children?: JSX.Element;
}

/**
 * Pure UI-thread `<Canvas>` zero-WebGL live eyes for Bloub plush insects.
 * Driven exclusively by `Animated.loop` / `Animated.sequence` / `Animated.delay` / `Animated.timing`
 * with `motionAllowed()` gating (zero `setInterval`, zero `requestAnimationFrame`, zero blur).
 */
export function BloubLiveEyes(props: BloubLiveEyesProps) {
  const size = computed(() => props.size);
  const mood = computed(() => props.mood);
  const insect = computed(() => props.insect);
  const allowed = computed(() => motionAllowed());
  const blinkCycleMs = computed(() =>
    !allowed() || mood() === "done" ? 0 : resolveEyeMoodSpec(mood()).blinkCycleMs,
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
        }),
        Animated.timing(blinkOpen, {
          toValue: 1,
          duration: BLINK_OPEN_MS,
          easing: "easeOut",
        }),
      ]),
    );
    blinkLoop.start();
    cleanup(() => {
      blinkLoop.stop();
      void blinkOpen.stop();
    });
  });

  effect(() => {
    const layout = resolveInsectEyesLayout(insect(), size(), mood());
    const minP = layout.projectionAtMinYaw;
    const maxP = layout.projectionAtMaxYaw;
    const avgScaleX = (minP.sx + maxP.sx) / 2;

    if (!allowed()) {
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
        }),
        Animated.timing(gazeX, {
          toValue: minP.dx,
          duration: halfCycleMs,
          easing: "easeInOut",
        }),
      ]),
    );
    gazeLoop.start();
    cleanup(() => {
      pitchAnim.stop();
      gazeLoop.stop();
      void gazeX.stop();
      void gazeY.stop();
    });
  });

  return (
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
        const layout = resolveInsectEyesLayout(insect(), s, mood());
        const arcGeom = layout.happyArc ? resolveHappyArcGeometry(layout, s) : null;
        cx.clearRect(0, 0, s, s);

        const drawEye = (eye: EyePixelAnchor, side: "left" | "right") => {
          const tilt = side === "left" ? layout.spec.tiltOffsetRad : -layout.spec.tiltOffsetRad;
          cx.save();
          cx.translate(Animated.add(gazeX, eye.bx), Animated.add(gazeY, eye.by));
          cx.rotate(eye.angleRad + tilt);

          if (arcGeom) {
            const rx = side === "left" ? arcGeom.leftRx : arcGeom.rightRx;
            const ry = side === "left" ? arcGeom.leftRy : arcGeom.rightRy;
            const baseY = ry * 0.45;
            const ctrlY = -ry * 1.05;
            cx.scale(scaleX, blinkOpen);
            cx.beginPath();
            cx.moveTo(-rx, baseY);
            cx.quadraticCurveTo(0, ctrlY, rx, baseY);
            cx.strokeStyle = BLOUB_EYE_COLORS.fill;
            cx.lineWidth = arcGeom.strokeWidth;
            cx.lineCap = "round";
            cx.stroke();
          } else {
            const pitchScaleY = Math.cos(layout.spec.pitch) * layout.spec.squintY;
            cx.scale(
              Animated.multiply(scaleX, eye.rxPx),
              Animated.multiply(blinkOpen, eye.ryPx * pitchScaleY),
            );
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
  );
}

/**
 * Subtle ambient floating breath wrapper for the HomeScreen companion insect
 * (`translateY: 0 <-> -2px`, `scale: 1 <-> 1.015`, 3600ms, strictly `motionAllowed()` gated).
 */
export function BloubAmbientBreath(props: BloubAmbientBreathProps) {
  const breathing = computed(() => Boolean(props.active) && motionAllowed());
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
    void springTo(motion, { translateY: 0, scale: 1 }, "snap", { instant: !motionAllowed() });
  });

  cleanup(() => motion.stop());

  return (
    <View testID={props.testID} style={motion.style}>
      {props.children}
    </View>
  );
}
