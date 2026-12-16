import { cleanup, effect, Text, untracked, View, type TextStyle } from "nsh";
import { DIGIT_STRIP, REST_BASE, restRow, rollTarget } from "./digit-slots";
import { motionReduced } from "./env";
import { createSpringMotion, springTo } from "./springs";

export interface DigitColumnProps {
  /** The digit this column shows now (0–9). */
  digit: number;
  /** Magnitude trend of the latest change (+1 up, -1 down, 0 shortest). */
  dir: number;
  /** Land at once instead of rolling. */
  instant: boolean;
  /** Fade in (the column appeared after the number was first shown). */
  entering?: boolean;
  lineHeight: number;
  textStyle: TextStyle;
}

/**
 * One odometer column: a fixed `lineHeight` window over a SINGLE `<Text>`
 * holding `"0\n1\n…\n9"` three times, so each digit costs one native view
 * (nsh issue 2066). It rolls by retargeting one `createMotion` on the `snap` spring:
 * a new value mid-roll continues from where the strip is, keeping velocity;
 * nothing is `.set()` while in flight. After the roll settles outside the
 * middle band it snaps to the identical glyph in 10..19 (invisible).
 */
export function DigitColumn(props: DigitColumnProps) {
  const lh = props.lineHeight;
  let pos = REST_BASE + untracked(() => props.digit);
  const entering = untracked(() => props.entering === true);
  const m = createSpringMotion({ translateY: -pos * lh, opacity: entering ? 0 : 1 });
  let generation = 0;
  let first = true;

  effect(() => {
    const digit = props.digit;
    const dir = props.dir;
    const instant = props.instant;
    const reduced = motionReduced();

    if (first) {
      first = false;
      if (entering) void springTo(m, { opacity: 1 }, "snap", { instant: reduced || instant });
      return;
    }
    if (reduced || instant) {
      generation++;
      pos = REST_BASE + digit;
      void springTo(m, { translateY: -pos * lh, opacity: 1 }, "snap", { instant: true });
      return;
    }
    const next = rollTarget(pos, digit, dir);
    if (next === pos) return;
    pos = next;
    const g = ++generation;
    void springTo(m, { translateY: -pos * lh }, "snap").then(({ finished }) => {
      if (!finished || g !== generation) return;
      const rest = restRow(pos);
      if (rest === pos) return;
      pos = rest;
      void springTo(m, { translateY: -pos * lh }, "snap", { instant: true });
    });
  });
  cleanup(() => {
    generation++;
    m.stop();
  });

  return (
    <View style={{ height: lh, overflow: "hidden" }}>
      <View style={m.style}>
        <Text style={{ ...props.textStyle, lineHeight: lh }}>{DIGIT_STRIP}</Text>
      </View>
    </View>
  );
}
