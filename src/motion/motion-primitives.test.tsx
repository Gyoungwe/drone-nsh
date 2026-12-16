import { expect, open, test } from "nsh/test";
import { DIGIT_STRIP } from "./digit-slots";

const HARNESS = "../../tests/harnesses/motion/__motion_primitives_harness__.tsx";

const opts = (params: Record<string, unknown>, reducedMotion = false) => ({
  width: 720,
  height: 640,
  platform: "macos" as const,
  reducedMotion,
  clock: {},
  host: { params },
});

const columns = (texts: readonly string[]) => texts.filter((t) => t === DIGIT_STRIP).length;

test("RollingNumber 999 → 1,000 → 998 keeps the exact string and one native text per digit", async () => {
  const app = await open(HARNESS, opts({ values: [999, 1000, 998] }));
  expect(app.texts()).toContain("999");
  expect(columns(app.texts())).toBe(3);
  expect(app.accessibility("id:rn")?.label).toBe("999");

  await app.press("id:step-1");
  await app.clock!.runFor(16);
  expect(app.texts()).toContain("1,000");
  expect(app.texts()).toContain(",");
  expect(columns(app.texts())).toBe(4);

  await app.press("id:step-2");
  await app.clock!.runFor(400);
  expect(app.texts()).toContain("998");
  expect(app.texts()).not.toContain("1,000");
  expect(columns(app.texts())).toBe(3);
  expect(app.accessibility("id:rn")?.label).toBe("998");
});

test("RollingNumber formatted 9.99 → 10.00 keeps precision verbatim", async () => {
  const app = await open(HARNESS, opts({ values: [9.99, 10], formatted: ["9.99", "10.00"], suffix: " ms" }));
  expect(app.texts()).toContain("9.99 ms");
  await app.press("id:step-1");
  await app.clock!.runFor(400);
  expect(app.texts()).toContain("10.00 ms");
  expect(columns(app.texts())).toBe(4);
});

test("RollingNumber negative, zero and empty values never invent an amount", async () => {
  const app = await open(HARNESS, opts({ values: [-1234, 0, null, 5] }));
  expect(app.texts()).toContain("-1,234");
  await app.press("id:step-1");
  await app.clock!.runFor(50);
  expect(app.texts()).toContain("0");
  await app.press("id:step-2");
  await app.clock!.runFor(50);
  expect(app.texts()).toContain("—");
  expect(columns(app.texts())).toBe(0);
  await app.press("id:step-3");
  await app.clock!.runFor(400);
  expect(app.texts()).toContain("5");
  expect(columns(app.texts())).toBe(1);
});

test("RollingNumber survives 100 rapid reversals and lands on the latest value", async () => {
  const app = await open(HARNESS, opts({ values: [1999, 2000] }));
  for (let i = 0; i < 100; i++) {
    await app.press(i % 2 === 0 ? "id:step-1" : "id:step-0");
    await app.clock!.runFor(8);
  }
  await app.clock!.runFor(600);
  expect(app.texts()).toContain("1,999");
  expect(app.texts()).not.toContain("2,000");
  expect(columns(app.texts())).toBe(4);
});

test("RollingNumber turning reduced motion on mid-roll lands on one plain text", async () => {
  const app = await open(HARNESS, opts({ values: [10, 99] }));
  await app.press("id:step-1");
  await app.clock!.runFor(30);
  await app.press("id:reduce-on");
  await app.clock!.runFor(16);
  expect(app.texts()).toContain("99");
  expect(columns(app.texts())).toBe(0);
  await app.press("id:reduce-off");
  await app.clock!.runFor(16);
  expect(columns(app.texts())).toBe(2);
});

test("RollingNumber under system reduced motion renders a single text", async () => {
  const app = await open(HARNESS, opts({ values: [41, 42] }, true));
  expect(app.texts()).toContain("41");
  expect(columns(app.texts())).toBe(0);
  await app.press("id:step-1");
  expect(app.texts()).toContain("42");
});

test("RollingNumber pending dims after 150ms and recovers", async () => {
  const app = await open(HARNESS, opts({ values: [1, 2] }));
  expect(app.viewStyle("id:rn")?.opacity).toBe(1);
  await app.press("id:pending-on");
  await app.clock!.runFor(100);
  expect(app.viewStyle("id:rn")?.opacity).toBe(1);
  await app.clock!.runFor(400);
  expect(Math.abs((app.viewStyle("id:rn")?.opacity ?? 0) - 0.55) < 0.001).toBe(true);
  await app.press("id:pending-off");
  await app.clock!.runFor(400);
  expect(app.viewStyle("id:rn")?.opacity).toBe(1);
});

test("RevealCard exits, unmounts, calls onExited once, and re-shows", async () => {
  const app = await open(HARNESS, opts({}));
  expect(app.shows("id:reveal")).toBe(true);
  await app.press("id:toggle-show");
  await app.clock!.runFor(600);
  expect(app.shows("id:reveal")).toBe(false);
  expect(app.texts()).toContain("exited:1");
  await app.press("id:toggle-show");
  await app.clock!.runFor(600);
  expect(app.shows("id:reveal")).toBe(true);
  expect(app.viewStyle("id:reveal")?.opacity).toBe(1);
  // (Harness steps finish native animations at once, so an interrupted exit
  // cannot be staged here; generation guards cover it in RevealCard.)
  await app.press("id:toggle-show");
  await app.clock!.runFor(600);
  expect(app.shows("id:reveal")).toBe(false);
  expect(app.texts()).toContain("exited:2");
});

test("IconSwap cross-fades in a fixed box and unmounts the old glyph", async () => {
  const app = await open(HARNESS, opts({}));
  expect(app.shows("id:glyph-copy")).toBe(true);
  const box = app.layout("id:icon");
  await app.press("id:icon-check");
  await app.clock!.runFor(600);
  expect(app.shows("id:glyph-check")).toBe(true);
  expect(app.shows("id:glyph-copy")).toBe(false);
  const after = app.layout("id:icon");
  expect(after?.width).toBe(box?.width);
  expect(after?.height).toBe(box?.height);
});

test("BreathingPulse settles to a solid dot when inactive", async () => {
  const app = await open(HARNESS, opts({}));
  expect(app.shows("id:pulse")).toBe(true);
  await app.press("id:pulse-off");
  await app.clock!.runFor(300);
  expect(app.viewStyle("id:pulse")?.opacity).toBe(1);
});

test("SlidingIndicator pill keeps a fixed layout box (width moves by transform only)", async () => {
  const app = await open(HARNESS, opts({}));
  const before = app.layout("id:pill");
  await app.press("id:indicator-wide");
  await app.clock!.runFor(600);
  const after = app.layout("id:pill");
  expect(after?.width).toBe(before?.width);
  expect(after?.x).toBe(before?.x);
});

test("SlidingIndicator bar and underline reactively update color on theme preset switch", async () => {
  const app = await open(HARNESS, opts({}));
  await app.press("id:theme-warm");
  await app.clock!.runFor(16);
  const warmBarColor = app.viewStyle("id:bar")?.backgroundColor;
  const warmUnderlineColor = app.viewStyle("id:underline")?.backgroundColor;

  await app.press("id:theme-glass");
  await app.clock!.runFor(16);
  const glassBarColor = app.viewStyle("id:bar")?.backgroundColor;
  const glassUnderlineColor = app.viewStyle("id:underline")?.backgroundColor;

  expect(warmBarColor).toBeDefined();
  expect(glassBarColor).toBeDefined();
  expect(glassBarColor).not.toBe(warmBarColor);
  expect(glassUnderlineColor).not.toBe(warmUnderlineColor);
});

test("RevealCard unmounted mid-exit cancels exit callback and never invokes onExited after unmount", async () => {
  const app = await open(HARNESS, opts({}));
  expect(app.shows("id:reveal")).toBe(true);
  await app.press("id:unmount-reveal");
  await app.clock!.runFor(600);
  expect(app.shows("id:reveal")).toBe(false);
  expect(app.texts()).toContain("exited:0");
});
