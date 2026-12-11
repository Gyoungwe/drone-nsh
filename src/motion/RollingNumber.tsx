import {
  Animated,
  createAnimatedValue,
  effect,
  reduceMotion,
  signal,
  Text,
  View,
} from "nsh";
import { palette, TYPOGRAPHY } from "../theme";
import { MOTION_TOKENS } from "./tokens";

export interface RollingNumberProps {
  /** Numeric value to display with smooth vertical roll on change. */
  value: number;
  /** Optional suffix (e.g., " tok", "%", " ms"). */
  suffix?: string;
  /** Optional prefix (e.g., "$", "+"). */
  prefix?: string;
  /** Font size in points (default 12). */
  fontSize?: number;
  /** Custom text color (defaults to semantic inkMuted). */
  color?: string;
  /** Format with thousands separators (default true). */
  grouped?: boolean;
  testID?: string;
}

function formatNumber(n: number, grouped: boolean): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n);
  return grouped ? rounded.toLocaleString("en-US") : String(rounded);
}

/**
 * UI-thread rolling numeric counter with strict `tabular-nums` alignment.
 * Rolls vertically inside an `overflow: "hidden"` mask when `value` changes.
 */
export function RollingNumber(props: RollingNumberProps) {
  const fontSize = props.fontSize ?? 12;
  const lineHeight = Math.round(fontSize * 1.35);
  const displayed = signal(props.value);
  const translateY = createAnimatedValue(0);
  const opacity = createAnimatedValue(1);
  let prev = props.value;

  effect(() => {
    const next = props.value;
    if (next === prev) return;
    const direction = next > prev ? -1 : 1;
    prev = next;

    if (reduceMotion()) {
      displayed.set(next);
      translateY.set(0);
      opacity.set(1);
      return;
    }

    displayed.set(next);
    translateY.set(-direction * Math.round(lineHeight * 0.55));
    opacity.set(0.35);

    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        ...MOTION_TOKENS.editorial,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: MOTION_TOKENS.rolling.durationMs,
        easing: "easeOut",
      }),
    ]).start();
  });

  const text = () =>
    `${props.prefix ?? ""}${formatNumber(displayed(), props.grouped ?? true)}${props.suffix ?? ""}`;

  return (
    <View
      testID={props.testID}
      style={{
        height: lineHeight,
        overflow: "hidden",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          opacity,
          transform: [{ translateY }],
        }}
      >
        <Text
          style={{
            fontSize,
            lineHeight,
            color: props.color ?? palette().inkMuted,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {text()}
        </Text>
      </View>
    </View>
  );
}
