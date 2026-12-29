import { cleanup, effect, signal, Text, untracked, View, type JSX } from "nsh";
import { IconSwap } from "../motion";
import { palette, scaledFontSize, SPACE } from "../theme";
import { UiIcon } from "./UiIcon";
import { V2Button, type V2ButtonSize, type V2ButtonVariant } from "./V2Button";

export const COPY_FEEDBACK_MS = 1200;

export interface CopyActionButtonProps {
  /** Invoked on press. Returning `false` or rejecting cancels the check morph. */
  readonly onCopy: () => boolean | void | Promise<boolean | void>;
  /** Mandatory accessible label (spoken by screen readers & enforced by a11y guard). */
  readonly accessibilityLabel: string;
  readonly copiedAccessibilityLabel?: string;
  readonly label?: string;
  readonly copiedLabel?: string;
  readonly errorLabel?: string;
  readonly copied?: boolean;
  readonly iconOnly?: boolean;
  readonly variant?: V2ButtonVariant;
  readonly size?: V2ButtonSize;
  readonly iconSize?: number;
  readonly disabled?: boolean;
  readonly feedbackMs?: number;
  readonly resetKey?: string;
  readonly tooltip?: JSX.Element;
  readonly testID?: string;
  readonly copiedTestID?: string;
}

/**
 * High-frequency copy button with in-place `copy -> check` icon morph (`pqoqubbw/icons` style).
 * Morphs to pine-green (`palette().ok`) `check` via `IconSwap` and auto-reverts after 1200ms,
 * safely resetting timers on rapid re-clicks and cleaning up on unmount.
 */
export function CopyActionButton(props: CopyActionButtonProps) {
  const localState = signal<"idle" | "copied" | "error">("idle");
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  let seq = 0;

  const clearResetTimer = () => {
    if (resetTimer !== null) { clearTimeout(resetTimer); resetTimer = null; }
  };

  effect(() => {
    void props.resetKey;
    seq += 1;
    clearResetTimer();
    untracked(() => localState.set("idle"));
    cleanup(() => { seq += 1; clearResetTimer(); });
  });

  const scheduleReset = (callSeq: number, ms: number) => {
    clearResetTimer();
    resetTimer = setTimeout(() => {
      resetTimer = null;
      if (callSeq === seq) localState.set("idle");
    }, ms);
  };

  const handlePress = () => {
    const callSeq = ++seq;
    const ms = props.feedbackMs ?? COPY_FEEDBACK_MS;
    const apply = (ok: boolean) => {
      if (callSeq !== seq) return;
      if (ok) { localState.set("copied"); scheduleReset(callSeq, ms); }
      else if (props.errorLabel) { localState.set("error"); scheduleReset(callSeq, Math.max(ms, 1800)); }
      else { clearResetTimer(); localState.set("idle"); }
    };
    try {
      const res = props.onCopy();
      if (res && typeof (res as Promise<unknown>).then === "function") {
        void (res as Promise<boolean | void>).then((v) => apply(v !== false), () => apply(false));
      } else apply(res !== false);
    } catch { apply(false); }
  };

  const isCopied = () => Boolean(props.copied) || localState() === "copied";
  const isError = () => !isCopied() && localState() === "error";
  const iconSize = () => props.iconSize ?? 13;
  const size = () => props.size ?? "xs";
  const displayLabel = () => (isCopied() ? props.copiedLabel ?? props.label ?? "" : isError() && props.errorLabel ? props.errorLabel : props.label ?? "");

  return (
    <V2Button
      testID={props.testID}
      variant={props.variant ?? "ghost"}
      size={size()}
      iconOnly={props.iconOnly}
      disabled={props.disabled}
      tooltip={props.tooltip}
      accessibilityLabel={isCopied() ? (props.copiedAccessibilityLabel ?? props.copiedLabel ?? props.accessibilityLabel) : isError() && props.errorLabel ? props.errorLabel : props.accessibilityLabel}
      onPress={handlePress}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
        <IconSwap
          size={iconSize()}
          swapKey={isCopied() ? "check" : "copy"}
          render={(k) => (
            <View testID={k === "check" && isCopied() ? props.copiedTestID : undefined}>
              <UiIcon
                name={k === "check" ? "check" : "copy"}
                size={iconSize()}
                color={k === "check" ? palette().ok : isError() ? palette().destructive : palette().inkMuted}
                strokeWidth={1.75}
              />
            </View>
          )}
        />
        <If when={!props.iconOnly && displayLabel().length > 0}>
          <Text style={{ fontSize: scaledFontSize(size() === "md" ? 13 : 12), fontWeight: "500", color: isCopied() ? palette().ok : isError() ? palette().destructive : palette().ink }}>
            {displayLabel()}
          </Text>
        </If>
      </View>
    </V2Button>
  );
}
