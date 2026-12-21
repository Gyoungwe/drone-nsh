import type { ViewStyle } from "nsh";
import { motionPreference } from "./env";
import { DURATION, EASING } from "./tokens";

export function popupTransition(exit = false): ViewStyle {
  const mode = motionPreference();
  if (mode === "instant") return {};
  if (mode === "reduced") {
    return {
      transitionProperty: "opacity",
      transitionDuration: DURATION.micro,
      transitionTimingFunction: "ease-out",
    };
  }
  return {
    transitionProperty: "opacity, transform",
    transitionDuration: exit ? DURATION.micro : DURATION.standard,
    transitionTimingFunction: `cubic-bezier(${(exit ? EASING.exit : EASING.out).join(", ")})`,
  };
}

export function popupStart(dy = -4): ViewStyle | undefined {
  const mode = motionPreference();
  if (mode === "instant") return undefined;
  if (mode === "reduced") return { opacity: 0 };
  return { opacity: 0, transform: [{ translateY: dy }, { scale: 0.96 }] };
}

export function popupEnd(): ViewStyle | undefined {
  const mode = motionPreference();
  if (mode === "instant") return undefined;
  if (mode === "reduced") return { opacity: 0, ...popupTransition(true) };
  return { opacity: 0, transform: [{ translateY: 0 }, { scale: 0.98 }], ...popupTransition(true) };
}
