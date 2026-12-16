/**
 * Pure odometer model for `RollingNumber` (no NSH imports: unit-testable).
 *
 * Slot keys are stable across values so a digit keeps its column (and its
 * motion) while the number changes: integer digits are keyed from the units
 * place leftward, fraction digits from the decimal point rightward, and
 * separators / signs / units sit in static slots keyed the same way.
 */
export type RollSlot =
  | { readonly key: string; readonly kind: "digit"; readonly digit: number }
  | { readonly key: string; readonly kind: "static"; readonly text: string };

const isDigit = (c: string) => c >= "0" && c <= "9";

/** Index of the decimal point: a `.` with a digit right after it. */
function decimalIndex(text: string): number {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "." && i + 1 < text.length && isDigit(text[i + 1]!)) return i;
  }
  return -1;
}

export function buildSlots(text: string): RollSlot[] {
  let first = -1;
  let last = -1;
  for (let i = 0; i < text.length; i++) {
    if (isDigit(text[i]!)) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return text ? [{ key: "pre", kind: "static", text }] : [];

  const slots: RollSlot[] = [];
  if (first > 0) slots.push({ key: "pre", kind: "static", text: text.slice(0, first) });

  const dot = decimalIndex(text);
  const intEnd = dot >= 0 ? dot : last + 1;
  let intDigitsRight = 0;
  for (let i = first; i < intEnd; i++) if (isDigit(text[i]!)) intDigitsRight++;

  for (let i = first; i < intEnd; i++) {
    const c = text[i]!;
    if (isDigit(c)) {
      intDigitsRight--;
      slots.push({ key: `i${intDigitsRight}`, kind: "digit", digit: c.charCodeAt(0) - 48 });
    } else {
      slots.push({ key: `is${intDigitsRight}`, kind: "static", text: c });
    }
  }
  if (dot >= 0) {
    slots.push({ key: "dp", kind: "static", text: "." });
    let f = 0;
    for (let i = dot + 1; i <= last; i++) {
      const c = text[i]!;
      if (isDigit(c)) slots.push({ key: `f${f++}`, kind: "digit", digit: c.charCodeAt(0) - 48 });
      else slots.push({ key: `fs${f}`, kind: "static", text: c });
    }
  }
  if (last + 1 < text.length) slots.push({ key: "suf", kind: "static", text: text.slice(last + 1) });
  return slots;
}

/**
 * The text minus digits and grouping commas: when it changes (unit tier
 * K→M, a sign appears, a format switch) the whole string lands at once
 * instead of inventing intermediate amounts.
 */
export function skeletonOf(text: string): string {
  let out = "";
  for (const c of text) if (!isDigit(c) && c !== ",") out += c;
  return out;
}

/** Each column holds three bands of 0–9 (30 rows); at rest it sits in 10..19. */
export const BAND_ROWS = 30;
export const REST_BASE = 10;

const mod10 = (n: number) => ((n % 10) + 10) % 10;

/**
 * Next row for a column at `pos` showing `digit`, rolling with the value:
 * `dir > 0` rolls up (9→0 continues to the next band), `dir < 0` rolls down,
 * `0` takes the shortest way. Stays inside the 30 rows.
 */
export function rollTarget(pos: number, digit: number, dir: number): number {
  const cur = mod10(pos);
  let next: number;
  if (dir > 0) next = pos + mod10(digit - cur);
  else if (dir < 0) next = pos - mod10(cur - digit);
  else {
    const up = mod10(digit - cur);
    next = up <= 5 ? pos + up : pos - (10 - up);
  }
  if (next >= 0 && next < BAND_ROWS) return next;
  let best = digit;
  for (const candidate of [digit, digit + 10, digit + 20]) {
    if (Math.abs(candidate - pos) < Math.abs(best - pos)) best = candidate;
  }
  return best;
}

/** The resting row (10..19) showing the same digit as `pos`. */
export function restRow(pos: number): number {
  return REST_BASE + mod10(pos);
}

/** `"0\n1\n…\n9"` three times: one native text per column (nsh issue 2066). */
export const DIGIT_STRIP = Array.from({ length: BAND_ROWS }, (_, i) => String(i % 10)).join("\n");

export function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Placeholder shown for null / undefined / non-finite values. */
export const EMPTY_VALUE_TEXT = "—";

export function formatRollingValue(
  value: number | null | undefined,
  format: ((n: number) => string) | undefined,
  grouped: boolean,
): string {
  const n = finiteOrNull(value);
  if (n === null) return EMPTY_VALUE_TEXT;
  if (format) return format(n);
  const rounded = Math.round(n);
  return grouped ? rounded.toLocaleString("en-US") : String(rounded);
}

export interface RollStep {
  readonly text: string;
  readonly value: number | null;
  readonly skeleton: string;
  readonly slots: RollSlot[];
  /** Magnitude trend of this change: +1 grows, -1 shrinks, 0 unknown. */
  readonly dir: number;
  /** Land at once (first value, empty, sign or format change). */
  readonly instant: boolean;
}

/** Fold the next display text into the roll model (pure; latest target only). */
export function nextRollStep(prev: RollStep | undefined, text: string, value: number | null): RollStep {
  const skeleton = skeletonOf(text);
  const slots = buildSlots(text);
  if (!prev) return { text, value, skeleton, slots, dir: 0, instant: true };
  const pv = prev.value;
  const signFlip = value !== null && pv !== null && value < 0 !== pv < 0;
  const instant = value === null || pv === null || signFlip || skeleton !== prev.skeleton;
  const dir = value !== null && pv !== null ? Math.sign(Math.abs(value) - Math.abs(pv)) : 0;
  return { text, value, skeleton, slots, dir, instant };
}
