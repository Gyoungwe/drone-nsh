import { Animated, Canvas, cleanup, createAnimatedValue, effect, View } from "nsh";
import { motionAllowed } from "./env";

export const BUSY_DELAY_MS = 150;
export const BUSY_CYCLE_MS = 650;
export const BUSY_SPINNER_FPS = 30;

export function BusySpinner(props: { color: string }) {
  const angle = createAnimatedValue(0);
  effect(() => {
    if (!motionAllowed()) {
      void angle.stop();
      angle.set(0);
      return;
    }
    angle.set(0);
    const spin = Animated.loop(
      Animated.timing(angle, {
        toValue: Math.PI * 2,
        duration: BUSY_CYCLE_MS,
        easing: "linear",
        frameRate: BUSY_SPINNER_FPS,
      }),
    );
    spin.start();
    cleanup(() => {
      spin.stop();
      void angle.stop();
    });
  });
  return (
    <View role="progressbar" style={{ width: 16, height: 16, pointerEvents: "none" }}>
      <Canvas style={{ width: 16, height: 16 }} draw={(cx) => {
        cx.clearRect(0, 0, 16, 16);
        cx.beginPath();
        cx.strokeStyle = props.color;
        cx.lineWidth = 1.6;
        if (motionAllowed()) cx.arc(8, 8, 6, angle, Animated.add(angle, Math.PI * 1.5));
        else cx.arc(8, 8, 6, 0, Math.PI * 1.5);
        cx.stroke();
      }} />
    </View>
  );
}
