import { cleanup, computed, effect, signal, Text, untracked, View, type TextStyle } from "nsh";
import { palette, TYPOGRAPHY } from "../theme";
import { DigitColumn } from "./DigitColumn";
import { finiteOrNull, formatRollingValue, nextRollStep, type RollSlot, type RollStep } from "./digit-slots";
import { motionAllowed, motionTransition } from "./env";

export interface RollingNumberProps {
  /** Value to show; `null` / `undefined` / non-finite render as "—" (never a made-up amount). */
  value: number | null | undefined;
  /** Exact display text (precision, currency, K/M units kept verbatim); `value` still decides roll direction. */
  formatted?: string;
  /** Formatter used when `formatted` is absent (default: rounded, grouped en-US). */
  format?: (n: number) => string;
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
  /** A newer value is on its way: after 150ms the figure quietly dims to 0.55. */
  pending?: boolean;
  testID?: string;
}

const PENDING_DELAY_MS = 150;
const PENDING_OPACITY = 0.55;

/**
 * Per-digit odometer (NumberFlow-style, zero dependencies).
 *
 * - Only digits that change roll; separators, signs and units stay anchored.
 * - Integer digits are keyed from the units place, fraction digits from the
 *   decimal point, so 999 → 1,000 → 998 and 9.99 → 10.00 keep identity.
 * - Rapid updates retarget the same per-column motion (velocity kept) and
 *   only the latest target counts; nothing queues or counts through values.
 * - First value, empty value, sign flip or unit/format change land at once.
 * - An invisible full-string `<Text>` sizes the box and carries the exact
 *   text (screen readers, `app.texts()`); the columns are presentation only.
 * - Reduced motion: a single plain `<Text>`.
 */
export function RollingNumber(props: RollingNumberProps) {
  const fontSize = () => props.fontSize ?? 12;
  const lineHeight = () => Math.round(fontSize() * 1.35);

  const fullText = () =>
    `${props.prefix ?? ""}${
      props.formatted ?? formatRollingValue(props.value, props.format, props.grouped ?? true)
    }${props.suffix ?? ""}`;

  const step = computed<RollStep>((prev) => {
    const text = fullText();
    const value = finiteOrNull(props.value);
    if (prev && prev.text === text && prev.value === value) return prev;
    return nextRollStep(prev, text, value);
  });

  const textStyle = (): TextStyle => ({
    fontSize: fontSize(),
    lineHeight: lineHeight(),
    color: props.color ?? palette().inkMuted,
    fontVariant: [...TYPOGRAPHY.tabularNums],
  });

  // Columns created after the first render fade in; first paint never animates.
  let painted = false;
  effect(() => {
    painted = true;
  });

  // Pending dim: a gated opacity style transition (micro), not a motion, so
  // the value change itself stays the only thing that moves.
  const dimmed = signal(false);
  effect(() => {
    if (!props.pending) {
      dimmed.set(false);
      return;
    }
    const timer = setTimeout(() => dimmed.set(true), PENDING_DELAY_MS);
    cleanup(() => clearTimeout(timer));
  });

  const renderSlot = (slot: () => RollSlot) => {
    const initial = untracked(slot);
    if (initial.kind === "static") {
      const text = () => {
        const s = slot();
        return s.kind === "static" ? s.text : "";
      };
      return <Text style={textStyle()}>{text()}</Text>;
    }
    const entering = untracked(() => painted && !step().instant);
    return (
      <DigitColumn
        digit={(() => {
          const s = slot();
          return s.kind === "digit" ? s.digit : 0;
        })()}
        dir={step().dir}
        instant={step().instant}
        entering={entering}
        lineHeight={lineHeight()}
        textStyle={textStyle()}
      />
    );
  };

  return (
    <View
      testID={props.testID}
      accessible
      accessibilityLabel={fullText()}
      style={{
        height: lineHeight(),
        overflow: "hidden",
        justifyContent: "center",
        opacity: dimmed() ? PENDING_OPACITY : 1,
        ...motionTransition("opacity", "micro"),
      }}
    >
      <If when={motionAllowed()} else={<Text style={textStyle()}>{fullText()}</Text>}>
        <View>
          <Text style={{ ...textStyle(), opacity: 0 }}>{fullText()}</Text>
          <View
            accessibilityElementsHidden
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              height: lineHeight(),
              flexDirection: "row",
              pointerEvents: "none",
            }}
          >
            <Each of={step().slots} key={(s) => s.key}>
              {(slot) => renderSlot(slot)}
            </Each>
          </View>
        </View>
      </If>
    </View>
  );
}
