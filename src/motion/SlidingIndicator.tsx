import { Animated, cleanup, effect, View, type ViewStyle } from "nsh";
import { RADIUS } from "../theme";
import { motionAllowed } from "./env";
import { createSpringMotion, springTo } from "./springs";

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
  /** Optional corner radius override for `variant === "pill"` (defaults to `height / 2` full pill). */
  radius?: number;
  /** Optional vertical offset from bottom (underline) or top (pill). */
  insetY?: number;
  testID?: string;
}

/**
 * Sliding selection indicator on ONE `createMotion` per instance (`glide`
 * spring): retargets keep velocity, reduced motion lands natively, and the
 * first mount lands in place (never flies in).
 *
 * Only transforms move — never `width`/`left`:
 * - `underline`: 1pt line, `translateX` + `scaleX` (width).
 * - `pill`: left half-cap + 1pt middle (`scaleX` = width − height) + right
 *   half-cap riding `translateX + scaleX`. One motion drives all three, so
 *   width and position travel together and the rounded ends never stretch.
 * - `bar`: vertical ink bar on `translateY`.
 */
export function SlidingIndicator(props: SlidingIndicatorProps) {
  const variant = props.variant ?? "underline";
  const height = props.height ?? (variant === "underline" ? 1.5 : variant === "bar" ? 18 : 26);
  const cap = Math.min(height / 2, props.radius ?? height / 2);

  const target = () => {
    const w = Math.max(1, props.width);
    if (variant === "pill") return { translateX: props.x, scaleX: Math.max(0, w - cap * 2) };
    if (variant === "bar") return { translateY: props.y ?? 0 };
    return { translateX: props.x, scaleX: w };
  };

  const m = createSpringMotion(target());
  let first = true;
  effect(() => {
    const next = target();
    if (first) {
      first = false;
      return;
    }
    void springTo(m, next, "glide", { instant: !motionAllowed() });
  });
  cleanup(() => m.stop());

  if (variant === "bar") {
    return (
      <View
        testID={props.testID}
        style={{
          position: "absolute",
          left: props.x,
          top: 0,
          width: Math.max(2, props.width),
          height,
          backgroundColor: props.color,
          borderRadius: RADIUS.pill,
          pointerEvents: "none",
          transform: [{ translateY: m.translateY }],
        }}
      />
    );
  }

  if (variant === "underline") {
    return (
      <View
        testID={props.testID}
        style={{
          position: "absolute",
          left: 0,
          bottom: props.insetY ?? 0,
          height,
          width: 1,
          backgroundColor: props.color,
          borderRadius: RADIUS.none,
          pointerEvents: "none",
          transformOrigin: "left",
          transform: [{ translateX: m.translateX }, { scaleX: m.scaleX }],
        }}
      />
    );
  }

  const piece = (extra: ViewStyle): ViewStyle => ({
    position: "absolute",
    top: 0,
    height,
    backgroundColor: props.color,
    ...extra,
  });
  return (
    <View
      testID={props.testID}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: props.insetY ?? 2,
        height,
        pointerEvents: "none",
      }}
    >
      <View
        style={piece({
          left: 0,
          width: cap,
          borderTopLeftRadius: cap,
          borderBottomLeftRadius: cap,
          transform: [{ translateX: m.translateX }],
        })}
      />
      <View
        style={piece({
          left: cap,
          width: 1,
          transformOrigin: "left",
          transform: [{ translateX: m.translateX }, { scaleX: m.scaleX }],
        })}
      />
      <View
        style={piece({
          left: cap,
          width: cap,
          borderTopRightRadius: cap,
          borderBottomRightRadius: cap,
          transform: [{ translateX: Animated.add(m.translateX, m.scaleX) }],
        })}
      />
    </View>
  );
}
