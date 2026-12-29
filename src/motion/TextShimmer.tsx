import { cleanup, effect, Text, View, type TextStyle, type ViewStyle } from "nsh";
import { palette, TYPOGRAPHY } from "../theme";
import { motionAllowed } from "./env";
import { createSpringMotion } from "./springs";
import { DURATION } from "./tokens";

export interface TextShimmerProps {
  /** Text displayed with a quiet warm-gray to warm-gold editorial shimmer. */
  readonly text: string;
  /** Animate shimmer while true; renders calm static text when false or under reduced motion. */
  readonly active?: boolean;
  /** Base text style (fontSize, fontWeight, numberOfLines, etc.). */
  readonly textStyle?: TextStyle;
  /** Optional container style (e.g. `{ flex: 1, minWidth: 0 }`). */
  readonly style?: ViewStyle;
  /** Optional warm highlight color override (defaults to `palette().stream.head`). */
  readonly shimmerColor?: string;
  readonly testID?: string;
}

const PEAK_OPACITY = 0.72;
const FRAME_RATE = 30;

/**
 * Quiet editorial thinking shimmer (`nsh-longbridge` Shimmer x `motion-primitives` style).
 * Softly breathes warm-gray text toward warm-gold on the GPU at 30Hz with zero overshoot.
 * Respects `reduceMotion()` / `motionAllowed()` (falls back to static text) and stops on unmount.
 */
export function TextShimmer(props: TextShimmerProps) {
  const m = createSpringMotion({ opacity: 0 });
  const isAnimating = () => (props.active ?? true) && motionAllowed();

  effect(() => {
    if (isAnimating()) {
      void m.play({
        keyframes: { opacity: [0, PEAK_OPACITY, 0] },
        duration: DURATION.loop,
        iterations: "infinite",
        easing: "easeInOut",
        frameRate: FRAME_RATE,
      });
      cleanup(() => m.stop());
      return;
    }
    m.stop();
    void m.play({ keyframes: { opacity: [0] }, duration: 0 });
  });
  cleanup(() => m.stop());

  const baseTextStyle = (): TextStyle => ({
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontWeight: "500",
    color: palette().inkMuted,
    ...props.textStyle,
  });

  return (
    <View style={{ position: "relative", minWidth: 0, ...props.style }}>
      <Text testID={props.testID} style={baseTextStyle()}>
        {props.text}
      </Text>
      <If when={isAnimating()}>
        <View
          accessibilityElementsHidden={true}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            pointerEvents: "none",
            opacity: m.opacity,
          }}
        >
          <Text
            accessibilityElementsHidden={true}
            style={{
              ...baseTextStyle(),
              color: props.shimmerColor ?? palette().stream.head,
            }}
          >
            {props.text}
          </Text>
        </View>
      </If>
    </View>
  );
}
