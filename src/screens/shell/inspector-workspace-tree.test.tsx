import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";

test("InspectorWorkspaceTree renders high-contrast vector toggle badges, folder/file icons, and toggles collapsed/expanded states", async () => {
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

  // Zero legacy plain-text triangle/dot glyphs inside the workspace files section
  const initialTexts = app.texts();
  const filesStart = initialTexts.indexOf("工作区文件与产物");
  const filesEnd = initialTexts.indexOf("显示隐藏文件");
  expect(filesStart).toBeGreaterThanOrEqual(0);
  expect(filesEnd).toBeGreaterThan(filesStart);
  const fileTreeTexts = initialTexts.slice(filesStart, filesEnd);
  expect(fileTreeTexts).not.toContain("▸");
  expect(fileTreeTexts).not.toContain("▾");
  expect(fileTreeTexts).not.toContain("·");

  // Click the toggle badge to expand directory & lazy-load children
  await app.press("id:inspector-file-toggle-scripts");
  await app.waitFor("id:inspector-file-run_scvi.py");

  expect(app.shows("id:inspector-file-toggle-icon-scripts-expanded")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-collapsed")).toBe(false);
  expect(app.shows("id:inspector-file-icon-scripts-open")).toBe(true);
  expect(app.shows("id:inspector-file-icon-scripts-closed")).toBe(false);
  expect(app.shows("id:inspector-file-icon-run_scvi.py-file")).toBe(true);

  // Collapse again via row press
  await app.press("id:inspector-file-scripts");
  expect(app.shows("id:inspector-file-run_scvi.py")).toBe(false);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-collapsed")).toBe(true);
  expect(app.shows("id:inspector-file-toggle-icon-scripts-expanded")).toBe(false);
  expect(app.shows("id:inspector-file-icon-scripts-closed")).toBe(true);
  expect(app.shows("id:inspector-file-icon-scripts-open")).toBe(false);
});
