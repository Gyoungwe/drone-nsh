import type { Edges, JSX, ViewProps, ViewRef, ViewStyle } from "nsh";
import { Button } from "nsh/base";
import { motionTransition } from "../motion";
import { focusRingStyle, palette, RADIUS } from "../theme";

export interface PressableRowProps {
  readonly onPress?: () => void;
  readonly onMouseEnter?: () => void;
  readonly onMouseLeave?: () => void;
  readonly disabled?: boolean;
  readonly selected?: boolean;
  /** Disable the +1px vertical press damping (use for popup/dropdown triggers). */
  readonly disablePressOffset?: boolean;
  /** Override the default warm hover background (`palette().surfaceHover`). */
  readonly hoverBackground?: string;
  /** Override the default pressed background (`palette().surfaceSubtle`). */
  readonly activeBackground?: string;
  /** Border radius in points; defaults to `RADIUS.control`. */
  readonly radius?: number;
  readonly hitSlop?: number | Partial<Edges>;
  readonly desktop?: ViewProps["desktop"];
  readonly tooltip?: JSX.Element;
  readonly accessibilityLabel?: string;
  readonly accessibilityState?: ViewProps["accessibilityState"];
  readonly testID?: string;
  readonly buttonRef?: (button: ViewRef) => void;
  readonly style?: ViewStyle;
  readonly hoverStyle?: ViewStyle;
  readonly activeStyle?: ViewStyle;
  readonly focusVisibleStyle?: ViewStyle;
  readonly children?: JSX.Element | JSX.Element[] | string;
}

/**
 * Resolve the active (pressed) style for `PressableRow`:
 * subtle warm press fill + optional +1px physical damping (skipped when disabled or popup trigger).
 */
export function resolvePressableRowActiveStyle(options: {
  readonly disabled?: boolean;
  readonly disablePressOffset?: boolean;
  readonly activeBackground?: string;
  readonly activeStyle?: ViewStyle;
}): ViewStyle | undefined {
  if (options.disabled) return undefined;
  const base: ViewStyle = {
    backgroundColor: options.activeBackground ?? palette().surfaceSubtle,
  };
  if (!options.disablePressOffset) {
    base.transform = [{ translateY: 1 }];
  }
  return options.activeStyle ? { ...base, ...options.activeStyle } : base;
}

/**
 * Unstyled interactive row / card hit-area primitive built on `nsh/base` `<Button>`.
 * Provides 120ms warm hover transition, optional +1px press damping, keyboard `focusRingStyle()`,
 * and `accessibilityLabel` pass-through without forcing chrome borders or padding.
 */
export function PressableRow(props: PressableRowProps) {
  const interactive = () => !props.disabled;
  const animatesTransform = () =>
    interactive() && (!props.disablePressOffset || Boolean(props.activeStyle?.transform));

  const baseStyle = (): ViewStyle => ({
    borderRadius: RADIUS.control,
    ...(props.disabled ? { opacity: 0.45 } : {}),
    ...(props.style ?? {}),
    ...(props.radius !== undefined ? { borderRadius: props.radius } : {}),
    ...(interactive()
      ? motionTransition(animatesTransform() ? "colors, transform" : "colors", "micro")
      : {}),
  });

  const resolvedHoverStyle = (): ViewStyle | undefined => {
    if (!interactive()) return undefined;
    const base: ViewStyle = {
      backgroundColor: props.hoverBackground ?? palette().surfaceHover,
    };
    return props.hoverStyle ? { ...base, ...props.hoverStyle } : base;
  };

  const resolvedActiveStyle = (): ViewStyle | undefined =>
    resolvePressableRowActiveStyle({
      disabled: props.disabled,
      disablePressOffset: props.disablePressOffset,
      activeBackground: props.activeBackground,
      activeStyle: props.activeStyle,
    });

  return (
    <Button
      disabled={props.disabled}
      selected={props.selected}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={props.accessibilityState}
      testID={props.testID}
      ref={props.buttonRef}
      desktop={props.desktop}
      tooltip={props.tooltip}
      hitSlop={props.hitSlop}
      onPress={
        props.onPress
          ? () => {
              if (!props.disabled) props.onPress?.();
            }
          : undefined
      }
      onMouseEnter={props.onMouseEnter}
      onMouseLeave={props.onMouseLeave}
      style={baseStyle()}
      hoverStyle={resolvedHoverStyle()}
      activeStyle={resolvedActiveStyle()}
      focusVisibleStyle={
        props.disabled ? undefined : (props.focusVisibleStyle ?? focusRingStyle())
      }
    >
      {props.children}
    </Button>
  );
}
