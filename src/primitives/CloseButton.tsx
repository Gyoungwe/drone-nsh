import type { Edges } from "nsh";
import { Button } from "nsh/base";
import { motionTransition } from "../motion";
import { focusRingStyle, palette, RADIUS } from "../theme";
import { LabelTooltip } from "./Overlays";
import { UiIcon } from "./UiIcon";

export const CLOSE_BUTTON_MIN_SIZE = 28;
export const CLOSE_BUTTON_DEFAULT_HIT_SLOP = 4;

export interface CloseButtonProps {
  readonly onPress?: () => void;
  readonly onPressDown?: () => void;
  readonly onPressUp?: () => void;
  readonly onFocusIn?: () => void;
  readonly onFocusOut?: () => void;
  readonly accessibilityLabel?: string;
  readonly title?: string;
  readonly testID?: string;
  readonly disabled?: boolean;
  /** Minimum square hit-target dimension in points (default 28, floored at 28). */
  readonly size?: number;
  /** Icon stroke size in points (default 12). */
  readonly iconSize?: number;
  readonly strokeWidth?: number;
  readonly color?: string;
  readonly hitSlop?: number | Partial<Edges>;
  readonly borderRadius?: number;
}

/**
 * Unified close/dismiss icon button primitive (`×`) with guaranteed 28×28 minimum layout target,
 * `hitSlop={4}` (effective >= 36×36), and built-in `desktop={{ windowDrag: false }}` isolation.
 */
export function CloseButton(props: CloseButtonProps) {
  const boxSize = () => Math.max(CLOSE_BUTTON_MIN_SIZE, props.size ?? CLOSE_BUTTON_MIN_SIZE);
  const label = () => props.accessibilityLabel ?? props.title ?? "Close";
  const hitSlop = () => props.hitSlop ?? CLOSE_BUTTON_DEFAULT_HIT_SLOP;

  return (
    <Button
      testID={props.testID}
      disabled={props.disabled}
      accessibilityLabel={label()}
      tooltip={props.title ? <LabelTooltip label={props.title} /> : undefined}
      desktop={{ windowDrag: false }}
      hitSlop={hitSlop()}
      onPressDown={props.onPressDown}
      onPressUp={props.onPressUp}
      onFocusIn={props.onFocusIn}
      onFocusOut={props.onFocusOut}
      onPress={
        props.onPress
          ? () => {
              if (!props.disabled) props.onPress?.();
            }
          : undefined
      }
      focusVisibleStyle={props.disabled ? undefined : focusRingStyle({ offset: 1 })}
      hoverStyle={props.disabled ? undefined : { backgroundColor: palette().surfaceHover }}
      activeStyle={props.disabled ? undefined : { transform: [{ scale: 0.94 }] }}
      style={{
        minWidth: boxSize(),
        minHeight: boxSize(),
        width: boxSize(),
        height: boxSize(),
        borderRadius: props.borderRadius ?? RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "transparent",
        flexShrink: 0,
        opacity: props.disabled ? 0.45 : 1,
        ...motionTransition("colors, transform", "micro"),
      }}
    >
      <UiIcon
        name="x"
        size={props.iconSize ?? 12}
        color={props.color ?? palette().inkSubtle}
        strokeWidth={props.strokeWidth ?? 1.8}
      />
    </Button>
  );
}
