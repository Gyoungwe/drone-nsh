import { expect, open, test } from "nsh/test";

const LAYA_HARNESS = "../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx";

test("Fold renders 22x22 ExpandToggleBadge with vector chevron-right/down and zero plain-text triangles", async () => {
  const app = await open(LAYA_HARNESS, {
    width: 1120,
    height: 800,
    platform: "macos",
    host: { params: { mode: "laya" } },
  });

  const triggerId = "id:fastbrain-advanced-fold-trigger";
  const caretId = "id:fastbrain-advanced-fold-trigger-caret";

  await app.waitFor(triggerId);
  expect(app.shows(caretId)).toBe(true);

  const caretLayout = app.layout(caretId);
  expect(caretLayout).toBeDefined();
  expect(caretLayout!.width).toBe(22);
  expect(caretLayout!.height).toBe(22);

  // Repo groups start folded (#544 round 12): chevron-right vector icon, zero legacy triangle text
  expect(app.shows(`${caretId} >> id:ui-icon-chevron-right`)).toBe(true);
  expect(app.shows(`${caretId} >> id:ui-icon-chevron-down`)).toBe(false);
  const texts = app.texts();
  expect(texts).not.toContain("▸");
  expect(texts).not.toContain("▾");

  // Expand repo fold -> switches to chevron-down vector icon
  await app.press(triggerId);
  await app.waitFor(`${caretId} >> id:ui-icon-chevron-down`);
  expect(app.shows(`${caretId} >> id:ui-icon-chevron-down`)).toBe(true);
  expect(app.shows(`${caretId} >> id:ui-icon-chevron-right`)).toBe(false);

  // Collapse again -> back to chevron-right
  await app.press(triggerId);
  await app.waitFor(`${caretId} >> id:ui-icon-chevron-right`);
  expect(app.shows(`${caretId} >> id:ui-icon-chevron-right`)).toBe(true);
  expect(app.shows(`${caretId} >> id:ui-icon-chevron-down`)).toBe(false);
});
