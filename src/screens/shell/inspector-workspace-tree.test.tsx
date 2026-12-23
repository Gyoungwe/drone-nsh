import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";

test("InspectorWorkspaceTree renders high-contrast vector toggle badges, inline header hidden-files toggle, and toggles collapsed/expanded states", async () => {
  const app = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", withHiddenFiles: true },
    },
  });

  // Collapsed state: prominent 22x22 toggle badge + chevron-right + closed folder icon
  expect(app.shows("id:inspector-file-scripts")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-scripts")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-collapsed")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-expanded")).toBe(false);
  expect(app.shows("id:inspector-file-icon-scripts-closed")).toBe(true);
  expect(app.shows("id:inspector-file-icon-scripts-open")).toBe(false);

  const toggleLayout = app.layout("id:inspector-file-toggle-scripts");
  expect(toggleLayout).toBeDefined();
  expect(toggleLayout!.width).toBe(22);
  expect(toggleLayout!.height).toBe(22);

  // File rows render vector file-text icon without a directory toggle badge
  expect(app.shows("id:inspector-file-icon-scvi_eval.py-file")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-scvi_eval.py")).toBe(false);

  // Hidden files toggle moved inline to header row; old bottom isolated row is gone
  expect(app.shows("id:inspector-hidden-files-row")).toBe(false);
  expect(app.shows("id:inspector-hidden-files-inline")).toBe(true);
  expect(app.shows("id:inspector-hidden-files-count")).toBe(true);
  expect(app.shows("id:inspector-toggle-hidden-files")).toBe(true);

  const headerLayout = app.layout("id:inspector-files-panel-header")!;
  const hiddenSwitchLayout = app.layout("id:inspector-toggle-hidden-files")!;
  const firstRowLayout = app.layout("id:inspector-file-scripts")!;
  expect(hiddenSwitchLayout.y).toBeGreaterThanOrEqual(headerLayout.y - 2);
  expect(hiddenSwitchLayout.y + hiddenSwitchLayout.height).toBeLessThanOrEqual(firstRowLayout.y + 2);

  // Zero legacy plain-text triangle/dot glyphs inside the workspace files section
  const fileTreeTexts = app.texts("id:inspector-files-panel");
  const joined = fileTreeTexts.join(" ");
  expect(joined).toContain("工作区文件与产物");
  expect(joined).toContain("隐藏");
  expect(joined).toContain("(3)");
  expect(joined).not.toContain("▸");
  expect(joined).not.toContain("▾");
  expect(joined).not.toContain("·");

  // Click the toggle badge to expand directory & lazy-load children (hidden count updates 3 -> 5)
  await app.press("id:inspector-file-toggle-scripts");
  await app.waitFor("id:inspector-file-run_scvi.py");

  expect(app.shows("id:inspector-file-toggle-icon-scripts-expanded")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-collapsed")).toBe(false);
  expect(app.shows("id:inspector-file-icon-scripts-open")).toBe(true);
  expect(app.shows("id:inspector-file-icon-scripts-closed")).toBe(false);
  expect(app.shows("id:inspector-file-icon-run_scvi.py-file")).toBe(true);
  expect(app.texts("id:inspector-hidden-files-count").join("")).toBe("(5)");

  // Inline header Switch toggles hidden files visibility on & off
  expect(app.shows("id:inspector-file-.git")).toBe(false);
  await app.press("id:inspector-toggle-hidden-files");
  expect(app.shows("id:inspector-file-.git")).toBe(true);
  expect(app.shows("id:inspector-file-.env")).toBe(true);
  await app.press("id:inspector-toggle-hidden-files");
  expect(app.shows("id:inspector-file-.git")).toBe(false);
  expect(app.shows("id:inspector-file-.env")).toBe(false);

  // Collapse again via row press
  await app.press("id:inspector-file-scripts");
  expect(app.shows("id:inspector-file-run_scvi.py")).toBe(false);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-collapsed")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-expanded")).toBe(false);
  expect(app.shows("id:inspector-file-icon-scripts-closed")).toBe(true);
  expect(app.shows("id:inspector-file-icon-scripts-open")).toBe(false);
});
