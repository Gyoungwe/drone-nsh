import { Animated } from "nsh";
import { expect, test } from "nsh/test";
import {
  buildSlots,
  EMPTY_VALUE_TEXT,
  formatRollingValue,
  nextRollStep,
  restRow,
  rollTarget,
  skeletonOf,
  type RollStep,
} from "./digit-slots";
import { createCadenceGate, motionTransition, type MotionTransitionProperty } from "./env";
import { DRONE_TOAST_MOTION, MOTION_TOKENS, SPRING } from "./tokens";

const keys = (text: string) => buildSlots(text).map((s) => s.key);
const digitKeys = (text: string) => buildSlots(text).filter((s) => s.kind === "digit").map((s) => s.key);

test("integer digits keep identity from the units place: 999 → 1,000 → 998", () => {
  expect(keys("999")).toEqual(["i2", "i1", "i0"]);
  expect(keys("1,000")).toEqual(["i3", "is3", "i2", "i1", "i0"]);
  expect(keys("998")).toEqual(["i2", "i1", "i0"]);
  // The three columns of 999 survive into 1,000 (only i3 and the comma are new).
  for (const k of digitKeys("999")) expect(digitKeys("1,000")).toContain(k);
});

test("fraction digits keep identity from the decimal point: 9.99 → 10.00", () => {
  expect(keys("9.99")).toEqual(["i0", "dp", "f0", "f1"]);
  expect(keys("10.00")).toEqual(["i1", "i0", "dp", "f0", "f1"]);
  const ten = buildSlots("10.00");
  expect(ten.map((s) => (s.kind === "digit" ? s.digit : s.text))).toEqual([1, 0, ".", 0, 0]);
});

test("signs, prefixes, units and empty values sit in static slots", () => {
  expect(keys("-1,234")).toEqual(["pre", "i3", "is3", "i2", "i1", "i0"]);
  expect(buildSlots("-1,234")[0]).toEqual({ key: "pre", kind: "static", text: "-" });
  expect(keys("$12.5K tok")).toEqual(["pre", "i1", "i0", "dp", "f0", "suf"]);
  expect(buildSlots("42%").at(-1)).toEqual({ key: "suf", kind: "static", text: "%" });
  expect(buildSlots(EMPTY_VALUE_TEXT)).toEqual([{ key: "pre", kind: "static", text: EMPTY_VALUE_TEXT }]);
  expect(buildSlots("")).toEqual([]);
});

test("skeleton ignores digits and grouping, so only unit/format/sign changes land at once", () => {
  expect(skeletonOf("999")).toBe(skeletonOf("1,000"));
  expect(skeletonOf("9.99")).toBe(skeletonOf("10.00"));
  expect(skeletonOf("1.2K")).not.toBe(skeletonOf("3.4M"));
  expect(skeletonOf("5")).not.toBe(skeletonOf("-5"));
});

test("rollTarget rolls with the value and stays inside the 30-row strip", () => {
  expect(rollTarget(19, 0, 1)).toBe(20); // 9 → 0 growing continues upward
  expect(rollTarget(10, 8, -1)).toBe(8); // 0 → 8 shrinking rolls down two rows
  expect(rollTarget(13, 3, 1)).toBe(13); // same digit: no move
  expect(rollTarget(12, 9, 0)).toBe(9); // shortest way: 2 → 9 is 3 down
  expect(rollTarget(12, 4, 0)).toBe(14);
  expect(rollTarget(28, 7, 1)).toBe(27); // would leave the strip: nearest same glyph
  expect(rollTarget(1, 2, -1)).toBe(2);
  expect(restRow(23)).toBe(13);
  expect(restRow(7)).toBe(17);
});

test("100 rapid reversals never leave the strip and always show the target digit", () => {
  let pos = 19;
  for (let i = 0; i < 100; i++) {
    const growing = i % 2 === 0;
    const digit = growing ? 0 : 9;
    pos = rollTarget(pos, digit, growing ? 1 : -1);
    expect(pos >= 0 && pos < 30).toBe(true);
    expect(pos % 10).toBe(digit);
  }
});

test("nextRollStep: first/empty/sign/unit changes are instant, magnitude decides direction", () => {
  const s0 = nextRollStep(undefined, "999", 999);
  expect(s0.instant).toBe(true);
  const s1 = nextRollStep(s0, "1,000", 1000);
  expect(s1.instant).toBe(false);
  expect(s1.dir).toBe(1);
  const s2 = nextRollStep(s1, "998", 998);
  expect(s2.instant).toBe(false);
  expect(s2.dir).toBe(-1);
  expect(nextRollStep(s2, "-998", -998).instant).toBe(true);
  expect(nextRollStep(s2, EMPTY_VALUE_TEXT, null).instant).toBe(true);
  const k: RollStep = nextRollStep(undefined, "1.2K", 1200);
  expect(nextRollStep(k, "3.4M", 3_400_000).instant).toBe(true);
  // Negative magnitudes: -5 → -6 grows the digit.
  const n = nextRollStep(nextRollStep(undefined, "-5", -5), "-6", -6);
  expect(n.dir).toBe(1);
  expect(n.instant).toBe(false);
});

test("formatRollingValue never invents amounts for empty or non-finite values", () => {
  expect(formatRollingValue(null, undefined, true)).toBe(EMPTY_VALUE_TEXT);
  expect(formatRollingValue(undefined, undefined, true)).toBe(EMPTY_VALUE_TEXT);
  expect(formatRollingValue(Number.NaN, undefined, true)).toBe(EMPTY_VALUE_TEXT);
  expect(formatRollingValue(Number.POSITIVE_INFINITY, undefined, true)).toBe(EMPTY_VALUE_TEXT);
  expect(formatRollingValue(42680, undefined, true)).toBe("42,680");
  expect(formatRollingValue(42680, undefined, false)).toBe("42680");
  expect(formatRollingValue(0, undefined, true)).toBe("0");
  expect(formatRollingValue(9.99, (n) => n.toFixed(2), true)).toBe("9.99");
});

test("motionTransition allows only transform/opacity/colors/clip-path and rejects all/filter", () => {
  const t = motionTransition("transform", "micro");
  expect(t.transitionProperty).toBe("transform");
  expect(t.transitionTimingFunction).toBe("spring(900, 60)");
  expect(motionTransition("opacity", "standard").transitionTimingFunction).toBe("ease-out");
  for (const bad of ["all", "filter", "width"]) {
    expect(() => motionTransition(bad as MotionTransitionProperty)).toThrow();
  }
});

test("cadence gate: triggers closer than 90ms go instant, a quiet gap animates again", () => {
  let now = 1000;
  const rapid = createCadenceGate(90, () => now);
  expect(rapid()).toBe(false);
  now += 40;
  expect(rapid()).toBe(true);
  now += 89;
  expect(rapid()).toBe(true);
  now += 200;
  expect(rapid()).toBe(false);
});

const overshoot = (k: number, c: number) => {
  const samples = Animated.sampleSpring({ toValue: 1, from: 0, stiffness: k, damping: c, mass: 1 }, 120);
  return Math.max(0, Math.max(...samples) - 1);
};

test("spring tokens are calm: damping ratio ≥ 0.75 and overshoot within the table", () => {
  for (const s of Object.values(SPRING)) {
    const zeta = (s.damping ?? 26) / (2 * Math.sqrt((s.stiffness ?? 170) * (s.mass ?? 1)));
    expect(zeta >= 0.74).toBe(true);
  }
  expect(overshoot(SPRING.snap.stiffness!, SPRING.snap.damping!) < 0.005).toBe(true);
  expect(overshoot(SPRING.spatial.stiffness!, SPRING.spatial.damping!) < 0.005).toBe(true);
  expect(overshoot(SPRING.glide.stiffness!, SPRING.glide.damping!) < 0.01).toBe(true);
  expect(overshoot(SPRING.settle.stiffness!, SPRING.settle.damping!) < 0.05).toBe(true);
  // Legacy aliases still compile for `Fold revealSpring` and friends.
  expect(MOTION_TOKENS.editorial).toEqual(SPRING.glide);
  expect(MOTION_TOKENS.growth).toEqual(SPRING.settle);
  expect(DRONE_TOAST_MOTION.collapsedVisible).toBe(3);
});
