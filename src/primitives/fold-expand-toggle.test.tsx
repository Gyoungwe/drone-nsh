import { expect, open, test } from "nsh/test";

const SKILLS_HARNESS = "../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx";

test("Fold renders 22x22 ExpandToggleBadge with vector chevron-right/down and zero plain-text triangles", async () => {
  const app = await open(SKILLS_HARNESS, {
    width: 1120,
    height: 800,
    platform: "macos",
    host: { params: { mode: "skills" } },
  });

  const triggerId = "id:settings-repo-toggle-Gyoungwe/drone-plugins";
  const caretId = "id:settings-repo-toggle-Gyoungwe/drone-plugins-caret";

  await app.waitFor(triggerId);
  expect(app.shows(caretId)).toBe(true);

  const caretLayout = app.layout(caretId);
  expect(caretLayout).toBeDefined();
  expect(caretLayout!.width).toBe(22);
  expect(caretLayout!.height).toBe(22);

  // Single-repo group starts expanded with chevron-down vector icon and zero legacy triangle text
  expect(app.shows("id:ui-icon-chevron-down")).toBe(true);
  expect(app.shows("id:ui-icon-chevron-right")).toBe(false);
  const texts = app.texts();
  expect(texts).not.toContain("▸");
  expect(texts).not.toContain("▾");

  // Collapse repo fold -> switches to chevron-right vector icon
  await app.press(triggerId);
  await app.waitFor("id:ui-icon-chevron-right");
  expect(app.shows("id:ui-icon-chevron-right")).toBe(true);
  expect(app.shows("id:ui-icon-chevron-down")).toBe(false);

  // Expand again -> returns to high-contrast chevron-down vector icon
  await app.press(triggerId);
  await app.waitFor("id:ui-icon-chevron-down");
  expect(app.shows("id:ui-icon-chevron-down")).toBe(true);
  expect(app.shows("id:ui-icon-chevron-right")).toBe(false);
});
