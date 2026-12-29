import type { Edges, ViewProps, ViewRef } from "nsh";
import { BusySpinner, BUSY_DELAY_MS } from "../motion/BusySpinner";
import { cleanup, effect, platform, signal, Text, type JSX, type ViewStyle } from "nsh";
import { Button } from "nsh/base";
import { motionTransition } from "../motion";
import { accentSoft, CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, scaledFontSize, SPACE, TYPOGRAPHY } from "../theme";
import { UiIcon, type UiIconName } from "./UiIcon";

export type V2ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "link";
export type V2ButtonSize = "xs" | "sm" | "md" | "touch";
export type V2ButtonHitSlop = number | Partial<Edges>;

export interface V2ButtonProps {
  variant?: V2ButtonVariant;
  size?: V2ButtonSize;
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  iconOnly?: boolean;
  /** Optional leading 13px thin-stroke Lucide icon (clarifies ghost actions vs static labels). */
  icon?: UiIconName;
  /** Optional subtle resting fill for `ghost` buttons so wrapped buttons keep clear left-edge alignment. */
  subtleFill?: boolean;
  height?: number;
  maxWidth?: number;
  /** Explicit hit-area expansion; overrides default desktop hitSlop and touchSlop. */
  hitSlop?: V2ButtonHitSlop;
  /** Desktop window chrome flags (e.g. `{ windowDrag: false }` for titlebar controls). */
  desktop?: ViewProps["desktop"];
  tooltip?: JSX.Element;
  /** Pads the hit area vertically to the 44pt touch minimum without changing layout (mobile dense headers). */
  touchSlop?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  buttonRef?: (button: ViewRef) => void;
  onPress?: () => void;
  children?: JSX.Element | string;
}

const SIZE_METRICS: Record<V2ButtonSize, { minHeight: number; px: number; fontSize: number }> = {
  xs: { minHeight: CONTROL_HEIGHT.xs, px: SPACE.sm, fontSize: 12 },
  sm: { minHeight: CONTROL_HEIGHT.sm, px: SPACE.md, fontSize: 12 },
  md: { minHeight: CONTROL_HEIGHT.md, px: SPACE.lg, fontSize: 13 },
  touch: { minHeight: CONTROL_HEIGHT.touch, px: SPACE.lg, fontSize: 14 },
};

const ICON_ONLY_MIN_TARGET = 28;
export const DESKTOP_COMPACT_HIT_SLOP = 4;

export function isDesktopButtonPlatform(os: string | undefined = platform?.os): boolean {
  return os === "macos" || os === "windows" || os === "linux";
}

function touchSlopFor(height: number): { top: number; bottom: number } | undefined {
  const pad = Math.ceil((TYPOGRAPHY.touchMinHeight - height) / 2);
  return pad > 0 ? { top: pad, bottom: pad } : undefined;
}

export function resolveV2ButtonMinHeight(
  size: V2ButtonSize,
  iconOnly?: boolean,
  height?: number,
): number {
  if (height !== undefined) return height;
  const base = SIZE_METRICS[size].minHeight;
  return iconOnly ? Math.max(ICON_ONLY_MIN_TARGET, base) : base;
}

export function resolveV2ButtonHitSlop(input: {
  readonly size: V2ButtonSize;
  readonly iconOnly?: boolean;
  readonly height?: number;
  readonly hitSlop?: V2ButtonHitSlop;
  readonly touchSlop?: boolean;
  readonly isDesktop?: boolean;
}): V2ButtonHitSlop | undefined {
  if (input.hitSlop !== undefined) return input.hitSlop;
  const minH = resolveV2ButtonMinHeight(input.size, input.iconOnly, input.height);
  if (input.touchSlop) return touchSlopFor(minH);
  const desktop = input.isDesktop ?? isDesktopButtonPlatform();
  if (desktop && (input.size === "xs" || input.iconOnly)) {
    return DESKTOP_COMPACT_HIT_SLOP;
  }
  return undefined;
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
    const minH = resolveV2ButtonMinHeight(size, props.iconOnly, props.height);
    const base: ViewStyle = {
      minHeight: minH,
      minWidth: props.iconOnly ? minH : undefined,
      height: props.height,
      maxWidth: props.maxWidth,
      width: locked ? (spinning() ? Math.max(idleWidth!, 16) : idleWidth) : undefined,
      paddingHorizontal:
        spinning() && locked ? 0 : props.iconOnly ? Math.round(metrics.px * 0.5) : metrics.px,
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
          backgroundColor: props.selected ? accentSoft() : p.surface,
          borderWidth: 1,
          borderColor: props.selected ? p.primary : p.borderStrong,
        };
      case "ghost":
        return {
          ...base,
          backgroundColor: props.selected ? accentSoft() : props.subtleFill ? p.surfaceSubtle : "transparent",
          ...(props.selected ? { borderWidth: 1, borderColor: p.primary } : {}),
        };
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
          paddingHorizontal: spinning() && locked ? 0 : SPACE.xxs,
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
      case "ghost":
        return props.selected ? p.ink : p.inkMuted;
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
      desktop={props.desktop}
      tooltip={props.tooltip}
      hitSlop={resolveV2ButtonHitSlop({
        size,
        iconOnly: props.iconOnly,
        height: props.height,
        hitSlop: props.hitSlop,
        touchSlop: props.touchSlop,
      })}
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
        props.disabled || props.busy
          ? undefined
          : variant() === "primary"
            ? { opacity: 0.92 }
            : variant() === "destructive"
              ? { opacity: 0.9 }
              : variant() === "ghost" || variant() === "secondary"
                ? { backgroundColor: props.selected ? accentSoft() : palette().surfaceHover }
                : undefined
      }
    >
      <If when={spinning()}><BusySpinner color={textColor()} /></If>
      <If when={!spinning()}>
      <If when={Boolean(props.icon)}>
        <UiIcon
          name={props.icon!}
          size={13}
          color={textColor()}
          strokeWidth={1.65}
        />
      </If>
      {typeof props.children === "string" ? (
        <Text
          style={{
            fontSize: scaledFontSize(metrics.fontSize),
            fontWeight: variant() === "primary" || props.selected ? "600" : "500",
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
