import {
  Animated,
  Canvas,
  computed,
  createAnimatedValue,
  effect,
  View,
} from "nsh";
import { palette } from "../theme";
import { motionAllowed } from "./env";
import { MOTION_TOKENS } from "./tokens";

export const HORIZON_STREAM_FPS = 30;

export interface HorizonStreamBarColors {
  readonly mid: string;
  readonly head: string;
  readonly core: string;
}

export interface HorizonStreamBarProps {
  /** Whether the luminous stream is actively running. */
  active?: boolean;
  /** Determinate progress 0..1; omit for indeterminate sweeping stream. */
  progress?: number;
  /** Bar thickness in points (default 2). */
  height?: number;
  /** Optional phase-specific stream colors derived from `palette()`. */
  colors?: HorizonStreamBarColors;
  /** Optional baseline track color (defaults to `palette().border`). */
  trackColor?: string;
  testID?: string;
}

/**
 * 2px restrained luminous stream bar replacing spinners in Quiet Monochrome v2.
 * Paper Light only: emerald -> amber gradient from `palette().stream` tokens.
 * Driven natively on the UI thread via `<Canvas>` + `AnimatedValue`.
 */
export function HorizonStreamBar(props: HorizonStreamBarProps) {
  const height = props.height ?? MOTION_TOKENS.stream.height;
  const sweep = createAnimatedValue(0);
  const isActive = computed(() => props.active ?? true);
  const isIndeterminate = computed(() => props.progress === undefined);

  effect(() => {
    if (!isActive() || !isIndeterminate() || !motionAllowed()) {
      void sweep.stop();
      sweep.set(0.35);
      return;
    }
    sweep.set(0);
    const loop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: MOTION_TOKENS.stream.cycleMs,
        easing: "easeInOut",
        frameRate: HORIZON_STREAM_FPS,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      void sweep.stop();
    };
  });

  return (
    <View
      testID={props.testID}
      role="progressbar"
      style={{
        width: "100%",
        height,
        overflow: "hidden",
      }}
    >
      <Canvas
        style={{ width: "100%", height }}
        draw={(cx, size) => {
          const p = palette();
          const w = size.width;
          const h = size.height;
          cx.clearRect(0, 0, w, h);

          // Subtle 1px horizon baseline
          cx.fillStyle = props.trackColor ?? p.border;
          cx.fillRect(0, Math.max(0, h - 1), w, 1);

          if (!(props.active ?? true)) return;

          const c = props.colors ?? p.stream;
          if (props.progress !== undefined) {
            const clamped = Math.max(0, Math.min(1, props.progress));
            const fillW = w * clamped;
            if (fillW <= 0) return;
            const grad = cx.createLinearGradient(0, 0, fillW, 0);
            grad.addColorStop(0, c.mid);
            grad.addColorStop(0.82, c.head);
            grad.addColorStop(1, c.core);
            cx.fillStyle = grad;
            cx.fillRect(0, 0, fillW, h);
            return;
          }

          // Indeterminate UI-thread animated luminous comet (static fallback when motion paused)
          const segW = Math.max(56, w * 0.34);
          const travel = w + segW;
          const midW = segW * 0.65;
          const headW = segW * 0.28;
          const coreW = Math.max(6, segW * 0.07);

          if (motionAllowed()) {
            const startX = Animated.subtract(Animated.multiply(sweep, travel), segW);
            cx.fillStyle = c.mid;
            cx.fillRect(startX, 0, midW, h);
            cx.fillStyle = c.head;
            cx.fillRect(Animated.add(startX, midW), 0, headW, h);
            cx.fillStyle = c.core;
            cx.fillRect(Animated.add(startX, midW + headW), 0, coreW, h);
          } else {
            const startX = 0.35 * travel - segW;
            cx.fillStyle = c.mid;
            cx.fillRect(startX, 0, midW, h);
            cx.fillStyle = c.head;
            cx.fillRect(startX + midW, 0, headW, h);
            cx.fillStyle = c.core;
            cx.fillRect(startX + midW + headW, 0, coreW, h);
          }
        }}
      />
    </View>
  );
}
