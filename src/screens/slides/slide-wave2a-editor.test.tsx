import { describe, expect, open, test } from "nsh/test";
import {
  buildChartNativeJson,
  buildTableNativeJson,
  NATIVE_2D_CHART_TYPES,
  parseChartInitial,
  parseTableInitial,
  validateChartData,
  validateFormulaLatex,
  validateTableData,
} from "./SlideNativeDataModal";
import { formatSlideChartTypeLabel, SLIDE_2D_CHART_LABELS } from "./slide-chart-labels";
import { isValidHexColor, pickSlideImagePath, SLIDE_INSERT_ITEMS } from "./SlideElementPropertyBar";
import { staggerInsertBBox } from "./SlideCanvasStage";
import { createMockFixtureDriver } from "../../../tests/mocks";

const HARNESS = "../../../tests/harnesses/screens/slides/__slide_wave2a_harness__.tsx";

describe("Slide Studio Wave 2A PropertyBar, NativeDataModal, ThumbnailRail & CanvasStage", () => {
  test("P0-1 & P0-2: chart/table nativeJson contracts align strictly with ppt-master v8.2.0 and round-trip cleanly", () => {
    // Only valid 2D category-series chart presets (zero 3D, zero specialized incompatible schemas)
    expect(NATIVE_2D_CHART_TYPES.length).toBeGreaterThanOrEqual(10);
    expect(NATIVE_2D_CHART_TYPES.some((t) => t.toLowerCase().includes("3d"))).toBe(false);
    for (const bad of ["stock", "bubble", "scatter", "box_whisker", "histogram", "combo"]) {
      expect((NATIVE_2D_CHART_TYPES as readonly string[]).includes(bad)).toBe(false);
    }
    expect(SLIDE_INSERT_ITEMS.map((i) => i.kind)).toEqual(["text", "shape", "image", "table", "chart", "formula"]);

    // P0-1: chart payload uses type + grouping (never chartType) and round-trips through parseChartInitial
    const clustered = buildChartNativeJson("clustered_column", "Expr", ["Ctrl", "KO"], [{ name: "TPM", values: ["1.5", "3.2"] }]);
    expect(clustered).toEqual({
      type: "column",
      grouping: "clustered",
      title: "Expr",
      categories: ["Ctrl", "KO"],
      series: [{ name: "TPM", values: [1.5, 3.2] }],
    });
    expect("chartType" in clustered).toBe(false);
    expect(parseChartInitial(clustered).chartType).toBe("clustered_column");

    const stackedCol = buildChartNativeJson("stacked_column", "Stack", ["A"], [{ name: "S", values: ["4"] }]);
    expect(stackedCol.type).toBe("column");
    expect(stackedCol.grouping).toBe("stacked");
    expect(parseChartInitial(stackedCol).chartType).toBe("stacked_column");

    const stackedBar = buildChartNativeJson("stacked_bar", "Bar", ["A"], [{ name: "S", values: ["4"] }]);
    expect(stackedBar.type).toBe("bar");
    expect(stackedBar.grouping).toBe("stacked");
    expect(parseChartInitial(stackedBar).chartType).toBe("stacked_bar");

    const pieChart = buildChartNativeJson("pie", "Pie", ["A", "B"], [{ name: "Share", values: ["40", "60"] }]);
    expect(pieChart.type).toBe("pie");
    expect("grouping" in pieChart).toBe(false);
    expect(parseChartInitial(pieChart).chartType).toBe("pie");
    // Legacy chartType graceful fallback
    expect(parseChartInitial({ chartType: "stacked_bar", categories: ["A"], series: [{ name: "S", values: [1] }] }).chartType).toBe("stacked_bar");

    // P0-2: table payload uses columns / header_rows: 0 (never hasHeader / headers) and preserves header on round-trip
    const withHeader = buildTableNativeJson([["Gene", "TPM"], ["TP53", "12.4"]], true);
    expect(withHeader).toEqual({
      schema: "ppt-master.semantic-table.v2",
      columns: ["Gene", "TPM"],
      rows: [["TP53", "12.4"]],
    });
    expect("hasHeader" in withHeader).toBe(false);
    expect("headers" in withHeader).toBe(false);
    expect(parseTableInitial(withHeader)).toEqual({ rows: [["Gene", "TPM"], ["TP53", "12.4"]], hasHeader: true });

    const noHeader = buildTableNativeJson([["TP53", "12.4"], ["BRCA1", "8.9"]], false);
    expect(noHeader).toEqual({
      schema: "ppt-master.semantic-table.v2",
      header_rows: 0,
      rows: [["TP53", "12.4"], ["BRCA1", "8.9"]],
    });
    expect("hasHeader" in noHeader).toBe(false);
    expect("headers" in noHeader).toBe(false);
    expect(parseTableInitial(noHeader)).toEqual({ rows: [["TP53", "12.4"], ["BRCA1", "8.9"]], hasHeader: false });

    expect(isValidHexColor("#2F6655")).toBe(true);
    expect(isValidHexColor("#fff")).toBe(false);

    expect(validateFormulaLatex("\\Delta G = \\Delta H - T\\Delta S").ok).toBe(true);
    expect(validateFormulaLatex("   ").errorKey).toBe("native.formula.errEmpty");
    expect(validateFormulaLatex("\\frac{a}{b").errorKey).toBe("native.formula.errBraces");
    expect(validateFormulaLatex("<script>alert(1)</script>").errorKey).toBe("native.formula.errUnsafe");

    // P2-1: table & chart fail-closed validation (blocks empty, NaN, Infinity, -Infinity)
    expect(validateTableData([["H1", "H2"], ["1", "2"]], true).ok).toBe(true);
    expect(validateTableData([["H1", "H2"]], true).errorKey).toBe("native.table.errEmpty");
    expect(validateTableData([["H1", "H2"], [" ", ""]], true).errorKey).toBe("native.table.errEmpty");
    expect(validateChartData(["A", "B"], [{ name: "S1", values: ["0", "-3.5"] }]).ok).toBe(true);
    expect(validateChartData(["A", ""], [{ name: "S1", values: ["1", "2"] }]).errorKey).toBe("native.chart.errInvalid");
    expect(validateChartData(["A"], [{ name: " ", values: ["1"] }]).errorKey).toBe("native.chart.errInvalid");
    expect(validateChartData(["A"], [{ name: "S1", values: ["abc"] }]).errorKey).toBe("native.chart.errInvalid");
    expect(validateChartData(["A"], [{ name: "S1", values: ["NaN"] }]).errorKey).toBe("native.chart.errInvalid");
    expect(validateChartData(["A"], [{ name: "S1", values: ["Infinity"] }]).errorKey).toBe("native.chart.errInvalid");
    expect(validateChartData(["A"], [{ name: "S1", values: ["-Infinity"] }]).errorKey).toBe("native.chart.errInvalid");
  });

  test("P2-2: pickSlideImagePath resolves valid image extensions and cancels cleanly", async () => {
    const client = createMockFixtureDriver();
    client.workspace.pickAttachment = async () => null;
    expect(await pickSlideImagePath(client)).toEqual({ cancelled: true });

    client.workspace.pickAttachment = async () => ({ id: "1", name: "fig.png", path: "/tmp/fig.png", kind: "image" });
    expect(await pickSlideImagePath(client)).toEqual({ path: "/tmp/fig.png" });

    client.workspace.pickAttachment = async () => ({ id: "2", name: "notes.txt", path: "/tmp/notes.txt", kind: "file" });
    expect(await pickSlideImagePath(client)).toEqual({ invalidExt: true });
  });

  test("SlideElementPropertyBar updates style, applies HEX color, deletes, and inserts elements", async () => {
    const app = await open(HARNESS, { width: 1120, height: 640, host: { params: { mode: "propbar" } } });
    await app.waitFor("id:slide-element-property-bar");

    await app.press("id:slide-prop-font-inc");
    await app.press("id:slide-prop-bold");
    await app.press("id:slide-prop-align-center");
    await app.type("id:slide-prop-hex-input", "#2F6655");
    await app.press("id:slide-prop-hex-apply");
    await app.press("id:slide-prop-insert-toggle");
    await app.waitFor("id:slide-prop-insert-menu");
    await app.press("id:slide-insert-table");
    await app.press("id:slide-prop-delete-btn");
    await app.wait(30);

    const text = app.texts().join("\n");
    expect(text).toContain('style:{"fontSize":26}');
    expect(text).toContain('style:{"fontWeight":"700"}');
    expect(text).toContain('style:{"textAnchor":"middle"}');
    expect(text).toContain('style:{"fill":"#2F6655"}');
    expect(text).toContain("insert:table");
    expect(text).toContain("delete:el_t01");
  });

  test("SlideNativeDataModal submits semantic-table.v2, 2D chart, and LaTeX formula", async () => {
    const app = await open(HARNESS, { width: 1120, height: 760, host: { params: { mode: "modal" } } });
    await app.waitFor("id:slide-native-data-modal");
    await app.press("id:slide-table-add-row");
    await app.press("保存");
    await app.wait(30);
    const tableLog = app.texts().join("\n");
    expect(tableLog).toContain("ppt-master.semantic-table.v2");
    expect(tableLog).toContain('"columns":');
    expect(tableLog).not.toContain('"hasHeader"');
    expect(tableLog).not.toContain('"headers"');

    await app.press("id:w2a-switch-chart");
    await app.waitFor("id:slide-chart-title-input");
    const chartModalText = app.texts().join("\n");
    expect(chartModalText).toContain("簇状柱形图");
    expect(chartModalText).not.toContain("clustered_column");
    await app.press("保存");
    await app.wait(30);
    const chartLog = app.texts().join("\n");
    expect(chartLog).toContain("submit:chart:");
    expect(chartLog).toContain('"type":"column"');
    expect(chartLog).toContain('"grouping":"clustered"');
    expect(chartLog).not.toContain('"chartType"');

    await app.press("id:w2a-switch-formula");
    await app.waitFor("id:slide-formula-input");
    await app.press("保存");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("submit:formula:");
  });

  test("SlideThumbnailRail supports reorder, duplicate, delete, blank insert, and lock badge", async () => {
    const app = await open(HARNESS, { width: 960, height: 720, host: { params: { mode: "rail" } } });
    await app.waitFor("id:slide-thumbnail-rail");
    await app.waitFor("id:slide-thumb-actions-1");

    await app.press("id:slide-move-down-1");
    await app.press("id:slide-duplicate-1");
    await app.press("id:slide-lock-toggle-1");
    await app.waitFor("id:slide-thumb-lock-badge-1");
    await app.press("id:slide-delete-2");
    await app.press("id:slide-rail-insert-blank");
    await app.wait(30);

    const text = app.texts().join("\n");
    expect(text).toContain("move:1:down");
    expect(text).toContain("dup:1");
    expect(text).toContain("lock:1:true");
    expect(text).toContain("del:2");
    expect(text).toContain("insert_blank");
  });

  test("SlideCanvasStage enforces Preview / Direct Edit (E) / Annotate (C) mutual exclusion", async () => {
    const app = await open(HARNESS, { width: 1120, height: 760, host: { params: { mode: "stage" } } });
    await app.waitFor("id:slide-canvas-stage");
    await app.waitFor("id:slide-canvas-webview");

    // Enter annotate mode -> shows annotate submode, no property bar
    await app.press("id:slide-annotate-toggle-btn");
    await app.waitFor("id:slide-annotate-mode-element");
    expect(app.shows("id:slide-element-property-bar")).toBe(false);

    // Enter direct edit mode -> auto-exits annotate mode and mounts property bar
    await app.press("id:slide-edit-toggle-btn");
    await app.waitFor("id:slide-element-property-bar");
    expect(app.shows("id:slide-annotate-mode-element")).toBe(false);

    // Re-entering annotate mode -> auto-exits direct edit mode
    await app.press("id:slide-annotate-toggle-btn");
    await app.waitFor("id:slide-annotate-mode-element");
    expect(app.shows("id:slide-element-property-bar")).toBe(false);

    // P1-1: external editMode flip (e.g. E key from SlideStudioScreen) MUST also clear annotateMode
    await app.press("id:w2a-ext-toggle-edit");
    await app.waitFor("id:slide-element-property-bar");
    await app.wait(20);
    expect(app.shows("id:slide-annotate-mode-element")).toBe(false);
  });

  test("P1-3 & P3-2: stale slide patch ignores cross-slide return and compact rail exposes edit controls", async () => {
    const railApp = await open(HARNESS, { width: 820, height: 640, host: { params: { mode: "rail-compact" } } });
    await railApp.waitFor("id:slide-compact-actions");
    await railApp.press("id:slide-compact-move-down");
    await railApp.press("id:slide-compact-lock-toggle");
    await railApp.press("id:slide-compact-insert-blank");
    await railApp.wait(20);
    const rText = railApp.texts().join("\n");
    expect(rText).toContain("move:1:down");
    expect(rText).toContain("lock:1:true");
    expect(rText).toContain("insert_blank");

    const raceApp = await open(HARNESS, { width: 1080, height: 720, host: { params: { mode: "stage-race" } } });
    await raceApp.waitFor("id:slide-prop-insert-toggle");
    await raceApp.press("id:slide-prop-insert-toggle");
    await raceApp.waitFor("id:slide-insert-text");
    await raceApp.press("id:slide-insert-text");
    await raceApp.press("id:w2a-goto-slide2");
    await raceApp.press("id:w2a-resolve-patch");
    await raceApp.wait(30);
    expect(raceApp.texts().join("\n")).not.toContain("STALE_SLIDE_1");
  });

  test("P2-1: SlideNoticeBanner collapses export warnings by default and expands on toggle", async () => {
    const app = await open(HARNESS, { width: 1080, height: 640, host: { params: { mode: "notice" } } });
    await app.waitFor("id:slide-history-notice-banner");
    await app.waitFor("id:slide-notice-warnings-toggle");
    await app.waitFor("id:slide-notice-open-pptx-btn");
    await app.waitFor("id:slide-notice-reveal-pptx-btn");

    // Collapsed by default so the 16:9 canvas is never crushed
    expect(app.shows("id:slide-notice-warnings-list")).toBe(false);
    await app.press("id:slide-notice-warnings-toggle");
    await app.waitFor("id:slide-notice-warnings-list");
    expect(app.texts().join("\n")).toContain("Warning: fallback font Arial");

    await app.press("id:slide-notice-reveal-pptx-btn");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("open:reveal");
  });

  test("P1-1: self-initiated patchElements preserves selectedElement across optimistic and delayed fs.watch echo revisions, while external svgContent change clears it", async () => {
    const app = await open(HARNESS, { width: 1120, height: 760, host: { params: { mode: "stage-self-patch" } } });
    await app.waitFor("id:slide-prop-font-size");
    expect(app.texts().join("\n")).toContain("24px");

    // Rapid A+ -> A+ -> color sequence keeps selectedElement and SlideElementPropertyBar alive
    await app.press("id:slide-prop-font-inc");
    await app.wait(40);
    expect(app.shows("id:slide-prop-font-size")).toBe(true);
    expect(app.texts().join("\n")).toContain("26px");

    await app.press("id:slide-prop-font-inc");
    await app.wait(40);
    expect(app.shows("id:slide-prop-font-size")).toBe(true);
    expect(app.texts().join("\n")).toContain("28px");

    await app.type("id:slide-prop-hex-input", "#2F6655");
    await app.press("id:slide-prop-hex-apply");
    await app.wait(40);
    expect(app.shows("id:slide-prop-font-size")).toBe(true);

    // Delayed fs.watch echo on SAME slide with DIFFERENT revision (N+7) but IDENTICAL svgContent MUST preserve selectedElement
    await app.press("id:w2a-echo-ext-rev");
    await app.wait(40);
    expect(app.shows("id:slide-prop-font-size")).toBe(true);
    expect(app.texts().join("\n")).toContain("28px");

    // Genuine external svgContent change (e.g. undo/redo/AI) clears selectedElement back to empty hint
    await app.press("id:w2a-bump-ext-rev");
    await app.waitFor("id:slide-prop-empty-hint");
    expect(app.shows("id:slide-prop-font-size")).toBe(false);
  });

  test("UX polish: sequential inserts stagger deterministically by +36/+36 (mod 4) clamped inside 1280x720 viewBox", async () => {
    const base = { x: 140, y: 160, w: 680, h: 360 };
    expect(staggerInsertBBox(base, 0)).toEqual({ x: 140, y: 160, w: 680, h: 360 });
    expect(staggerInsertBBox(base, 1)).toEqual({ x: 176, y: 196, w: 680, h: 360 });
    expect(staggerInsertBBox(base, 2)).toEqual({ x: 212, y: 232, w: 680, h: 360 });
    expect(staggerInsertBBox(base, 3)).toEqual({ x: 248, y: 268, w: 680, h: 360 });
    expect(staggerInsertBBox(base, 4)).toEqual({ x: 140, y: 160, w: 680, h: 360 });
    // Clamped inside 1280x720 viewBox
    expect(staggerInsertBBox({ x: 1000, y: 500, w: 320, h: 240 }, 3)).toEqual({ x: 960, y: 480, w: 320, h: 240 });

    // Verify sequential inserts through SlideCanvasStage emit staggered bboxes
    const app = await open(HARNESS, { width: 1120, height: 760, host: { params: { mode: "stage-self-patch" } } });
    await app.waitFor("id:slide-prop-insert-toggle");
    await app.press("id:slide-prop-insert-toggle");
    await app.waitFor("id:slide-insert-table");
    await app.press("id:slide-insert-table");
    await app.waitFor("id:slide-native-data-modal");
    await app.press("保存");
    await app.wait(40);

    await app.press("id:slide-prop-insert-toggle");
    await app.waitFor("id:slide-insert-chart");
    await app.press("id:slide-insert-chart");
    await app.waitFor("id:slide-native-data-modal");
    await app.press("保存");
    await app.wait(40);

    const logText = app.texts().join("\n");
    expect(logText).toContain('"bbox":{"x":140,"y":160,"w":680,"h":360}');
    expect(logText).toContain('"bbox":{"x":176,"y":196,"w":680,"h":360}');
  });

  test("S3-C: all 16 2D chart types expose localized zh/en scientific labels without raw snake_case keys", () => {
    expect(NATIVE_2D_CHART_TYPES.length).toBe(16);
    expect(Object.keys(SLIDE_2D_CHART_LABELS).length).toBe(16);
    for (const chartType of NATIVE_2D_CHART_TYPES) {
      const zhLabel = formatSlideChartTypeLabel(chartType, "zh");
      const enLabel = formatSlideChartTypeLabel(chartType, "en");
      expect(zhLabel.length).toBeGreaterThan(0);
      expect(enLabel.length).toBeGreaterThan(0);
      expect(zhLabel).not.toContain("_");
      expect(enLabel).not.toContain("_");
    }
    expect(formatSlideChartTypeLabel("clustered_column", "zh")).toBe("簇状柱形图");
    expect(formatSlideChartTypeLabel("clustered_column", "en")).toBe("Clustered Column");
    expect(formatSlideChartTypeLabel("of_pie", "zh")).toBe("复合饼图");
    expect(formatSlideChartTypeLabel("of_pie", "en")).toBe("Pie of Pie");
  });
});
