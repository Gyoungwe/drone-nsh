import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/shell/__merge_preview_harness__.tsx";

test("dragging a session into a pane's merge zone shows the merge preview, edges show the split preview", async () => {
  const app = await open(HARNESS, { width: 1200, height: 760, platform: "macos" });
  await app.press("id:h-start");
  await app.waitFor("id:session-split-dropzones");
  // Every pane offers a merge zone
  expect(app.shows("id:session-merge-zone-stage")).toBe(true);
  expect(app.shows("id:session-merge-zone-session:b")).toBe(true);

  // Merge zone: full-pane frame, lit tab bar with an insertion bar and the "合并到此窗格" badge
  await app.press("id:h-merge");
  await app.waitFor("id:session-merge-preview");
  expect(app.shows("id:session-merge-preview-tabbar")).toBe(true);
  expect(app.shows("id:session-merge-preview-insertion")).toBe(true);
  expect(app.shows("id:session-merge-preview-badge")).toBe(true);
  expect(app.texts()).toContain("合并到此窗格");
  expect(app.shows("id:session-split-half-preview")).toBe(false);
  const frame = app.layout("id:session-merge-preview-frame")!;
  expect(frame.x).toBeGreaterThan(500);

  // Moving onto a split edge switches instantly to the half-pane split preview
  await app.press("id:h-edge");
  await app.waitFor("id:session-split-half-preview");
  expect(app.shows("id:session-merge-preview")).toBe(false);
  expect(app.texts()).toContain("edge:right merge:-");
  expect(app.texts()).toContain("向右新建拆分");

  // And back to the merge zone
  await app.press("id:h-merge");
  await app.waitFor("id:session-merge-preview");
  expect(app.shows("id:session-split-half-preview")).toBe(false);
  expect(app.texts()).toContain("edge:- merge:session:b");
});
