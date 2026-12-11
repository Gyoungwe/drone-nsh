import {
  Animated,
  createAnimatedValue,
  effect,
  reduceMotion,
  View,
  type ViewStyle,
} from "nsh";
import { RADIUS } from "../theme";
import { MOTION_TOKENS } from "./tokens";

export interface SlidingIndicatorProps {
  /** Target X offset in points along the horizontal axis. */
  x: number;
  /** Target Y offset in points (used when `variant === "bar"`). */
  y?: number;
  /** Target indicator width in points. */
  width: number;
  /** Visual variant: 1px bottom line (UnderlineTabs), full pill (Segmented), or vertical ink bar (Sidebar nav). */
  variant?: "underline" | "pill" | "bar";
  /** Indicator color (semantic token from palette). */
  color: string;
  /** Height in points (default: 1.5 for underline, 26 for pill, 18 for bar). */
  height?: number;
  /** Optional vertical offset from bottom (underline) or top (pill). */
  insetY?: number;
  testID?: string;
}

/**
 * 120fps native UI-thread sliding indicator driven by `Animated.spring(editorial)`.
 * Uses GPU-only `translateX` + `scaleX` (zero layout reflow, zero overshoot).
 */
export function SlidingIndicator(props: SlidingIndicatorProps) {
  const animX = createAnimatedValue(props.x);
  const animY = createAnimatedValue(props.y ?? 0);
  const animW = createAnimatedValue(Math.max(1, props.width));
  let initialized = false;

  effect(() => {
    const targetX = props.x;
    const targetY = props.y ?? 0;
    const targetW = Math.max(1, props.width);
    if (!initialized || reduceMotion()) {
      animX.set(targetX);
      animY.set(targetY);
      animW.set(targetW);
      initialized = true;
      return;
    }
    Animated.parallel([
      Animated.spring(animX, {
        toValue: targetX,
        ...MOTION_TOKENS.editorial,
      }),
      Animated.spring(animY, {
        toValue: targetY,
        ...MOTION_TOKENS.editorial,
      }),
      Animated.spring(animW, {
        toValue: targetW,
        ...MOTION_TOKENS.editorial,
      }),
    ]).start();
  });

  const variant = props.variant ?? "underline";
  const height = props.height ?? (variant === "underline" ? 1.5 : variant === "bar" ? 18 : 26);

  if (variant === "bar") {
    const barStyle: ViewStyle = {
      position: "absolute",
      left: props.x,
      top: 0,
      width: Math.max(2, props.width),
      height,
      backgroundColor: props.color,
      borderRadius: RADIUS.pill,
      pointerEvents: "none",
      transform: [{ translateY: animY }],
    };
    return <View testID={props.testID} style={barStyle} />;
  }

  if (variant === "underline") {
    const style: ViewStyle = {
      position: "absolute",
      left: 0,
      bottom: props.insetY ?? 0,
      height,
      width: 1,
      backgroundColor: props.color,
      borderRadius: RADIUS.none,
      pointerEvents: "none",
      transformOrigin: "left",
      transform: [{ translateX: animX }, { scaleX: animW }],
    };
    return <View testID={props.testID} style={style} />;
  }

  const pillStyle: ViewStyle = {
    position: "absolute",
    left: 0,
    top: props.insetY ?? 2,
    height,
    width: Math.max(0, props.width),
    backgroundColor: props.color,
    borderRadius: RADIUS.pill,
    pointerEvents: "none",
    transform: [{ translateX: animX }],
  };
  return <View testID={props.testID} style={pillStyle} />;
}
