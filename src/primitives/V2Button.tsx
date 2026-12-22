import type { ViewRef } from "nsh";
import { BusySpinner, BUSY_DELAY_MS } from "../motion/BusySpinner";
import { cleanup, effect, signal, Text, type JSX, type ViewStyle } from "nsh";
import { Button } from "nsh/base";
import { motionTransition } from "../motion";
import { focusRingStyle, palette, RADIUS, scaledFontSize, TYPOGRAPHY } from "../theme";

export type V2ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "link";
export type V2ButtonSize = "xs" | "sm" | "md" | "touch";

export interface V2ButtonProps {
  variant?: V2ButtonVariant;
  size?: V2ButtonSize;
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  iconOnly?: boolean;
  height?: number;
  maxWidth?: number;
  /** Pads the hit area vertically to the 44pt touch minimum without changing layout (mobile dense headers). */
  touchSlop?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  buttonRef?: (button: ViewRef) => void;
  onPress?: () => void;
  children?: JSX.Element | string;
}

const SIZE_METRICS: Record<V2ButtonSize, { minHeight: number; px: number; fontSize: number }> = {
  xs: { minHeight: 26, px: 8, fontSize: 12 },
  sm: { minHeight: 32, px: 12, fontSize: 12 },
  md: { minHeight: 36, px: 14, fontSize: 13 },
  touch: { minHeight: TYPOGRAPHY.touchMinHeight, px: 16, fontSize: 14 },
};

function touchSlopFor(height: number): { top: number; bottom: number } | undefined {
  const pad = Math.ceil((TYPOGRAPHY.touchMinHeight - height) / 2);
  return pad > 0 ? { top: pad, bottom: pad } : undefined;
}

/**
 * Standard Drone V2 action button built on `nsh/base` `<Button>`.
 * Strict geometric grammar: ALWAYS `RADIUS.control` (8px), NEVER 999px pill.
 * Mobile touch targets use `size="touch"` (>= 44pt).
 */
export function V2Button(props: V2ButtonProps) {
  const variant = () => props.variant ?? "secondary";
  const size = props.size ?? "md";
  const metrics = SIZE_METRICS[size];
  const spinning = signal(false);
  let isSpinning = false;
  let idleWidth: number | undefined;
  effect(() => {
    if (!props.busy) {
      if (isSpinning) {
        isSpinning = false;
        queueMicrotask(() => {
          if (!isSpinning) spinning.set(false);
        });
      }
      return;
    }
    const timer = setTimeout(() => {
      isSpinning = true;
      spinning.set(true);
    }, BUSY_DELAY_MS);
    cleanup(() => clearTimeout(timer));
  });

  const containerStyle = (): ViewStyle => {
    const p = palette();
    const locked = props.busy && idleWidth !== undefined;
    const base: ViewStyle = {
      minHeight: props.height ?? metrics.minHeight,
      height: props.height,
      maxWidth: props.maxWidth,
      width: locked ? (spinning() ? Math.max(idleWidth!, 16) : idleWidth) : undefined,
      paddingHorizontal:
        spinning() && locked ? 0 : props.iconOnly ? Math.round(metrics.px * 0.65) : metrics.px,
      borderRadius: RADIUS.control,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      opacity: props.disabled ? 0.45 : 1,
    };

    switch (variant()) {
      case "primary":
        return { ...base, backgroundColor: p.primary };
      case "secondary":
        return {
          ...base,
          backgroundColor: p.surface,
          borderWidth: 1,
          borderColor: p.borderStrong,
        };
      case "ghost":
        return { ...base, backgroundColor: "transparent" };
      case "destructive":
        return {
          ...base,
          backgroundColor: p.destructiveSurface,
          borderWidth: 1,
          borderColor: p.destructive,
        };
      case "link":
        return {
          ...base,
          minHeight: undefined,
          height: undefined,
          paddingHorizontal: spinning() && locked ? 0 : 2,
          backgroundColor: "transparent",
        };
    }
  };

  // Press feedback: a native 0.97 scale on the `snap` style spring, zero JS per
  // instance. Never for links, disabled or busy buttons; reduced motion → none.
  const pressScales = () => variant() !== "link" && !props.disabled && !props.busy;
  const pressStyle = (): ViewStyle | undefined =>
    pressScales() ? { transform: [{ scale: 0.97 }] } : undefined;
  const pressTransition = (): ViewStyle => (pressScales() ? motionTransition("colors, transform", "micro") : {});

  const textColor = (): string => {
    const p = palette();
    switch (variant()) {
      case "primary":
        return p.primaryForeground;
      case "destructive":
        return p.destructive;
      case "link":
        return p.ink;
      default:
        return p.ink;
    }
  };

  return (
    <Button
      disabled={props.disabled}
      busy={props.busy}
      selected={props.selected}
      accessibilityLabel={
        props.accessibilityLabel ??
        (spinning() && typeof props.children === "string" ? props.children : undefined)
      }
      testID={props.testID}
      ref={props.buttonRef}
      onLayout={(e) => {
        if (!props.busy && e.bounds.size.width > 0) idleWidth = e.bounds.size.width;
      }}
      hitSlop={props.touchSlop ? touchSlopFor(props.height ?? metrics.minHeight) : undefined}
      onPress={
        props.onPress
          ? () => {
              if (!props.busy && !props.disabled) props.onPress?.();
            }
          : undefined
      }
      style={{ ...containerStyle(), ...pressTransition() }}
      activeStyle={pressStyle()}
      focusVisibleStyle={props.disabled ? undefined : focusRingStyle()}
      hoverStyle={
        (variant() === "ghost" || variant() === "secondary") && !props.disabled && !props.busy
          ? { backgroundColor: palette().surfaceHover }
          : undefined
      }
    >
      <If when={spinning()}><BusySpinner color={textColor()} /></If>
      <If when={!spinning()}>
      {typeof props.children === "string" ? (
        <Text
          style={{
            fontSize: scaledFontSize(metrics.fontSize),
            fontWeight: variant() === "primary" ? "600" : "500",
            color: textColor(),
            textDecorationLine: variant() === "link" ? "underline" : "none",
            ...(props.busy ? { numberOfLines: 1, textOverflow: "ellipsis" as const } : {}),
          }}
        >
          {props.children}
        </Text>
      ) : (
        props.children
      )}
      </If>
    </Button>
  );
}
