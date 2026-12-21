import type { ViewStyle } from "nsh";
import { motionAllowed } from "./env";
import { DURATION, EASING } from "./tokens";

export function popupTransition(exit = false): ViewStyle {
  if (!motionAllowed()) return {};
  return {
    transitionProperty: "opacity, transform",
    transitionDuration: exit ? DURATION.micro : DURATION.standard,
    transitionTimingFunction: `cubic-bezier(${(exit ? EASING.exit : EASING.out).join(", ")})`,
  };
}

export function popupStart(dy = -4): ViewStyle | undefined {
  return motionAllowed() ? { opacity: 0, transform: [{ translateY: dy }, { scale: 0.96 }] } : undefined;
}

export function popupEnd(): ViewStyle | undefined {
  return motionAllowed()
    ? { opacity: 0, transform: [{ translateY: 0 }, { scale: 0.98 }], ...popupTransition(true) }
    : undefined;
}
