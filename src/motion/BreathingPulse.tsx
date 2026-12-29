import { cleanup, effect, View } from "nsh";
import { RADIUS } from "../theme";
import { motionAllowed, motionReduced } from "./env";
import { createSpringMotion, springTo } from "./springs";
import { DURATION } from "./tokens";

export interface BreathingPulseProps {
  /** Breathe while true; otherwise a steady solid dot. */
  active: boolean;
  /** Dot color (semantic palette token). */
  color: string;
  /** Diameter in points (default 6). */
  size?: number;
  testID?: string;
}

const LOW_OPACITY = 0.55;
const FRAME_RATE = 30;

/**
 * The one visible "running" dot: opacity 1 ↔ 0.55 over 1.6s, capped at
 * 30Hz (a slow breath needs no 120Hz). Inactive or reduced motion: a steady
 * solid dot; the loop is stopped on unmount. Opacity only — no scale, no glow.
 */
export function BreathingPulse(props: BreathingPulseProps) {
  const size = () => props.size ?? 6;
  const m = createSpringMotion({ opacity: 1 });

  effect(() => {
    if (props.active && motionAllowed()) {
      void m.play({
        keyframes: { opacity: [1, LOW_OPACITY, 1] },
        duration: DURATION.loop,
        iterations: "infinite",
        easing: "easeInOut",
        frameRate: FRAME_RATE,
      });
      cleanup(() => m.stop());
      return;
    }
    m.stop();
    void springTo(m, { opacity: 1 }, "snap", { instant: motionReduced() || !motionAllowed() });
  });
  cleanup(() => m.stop());

  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      style={{
        width: size(),
        height: size(),
        borderRadius: RADIUS.pill,
        backgroundColor: props.color,
        pointerEvents: "none",
        opacity: m.opacity,
      }}
    />
  );
}
