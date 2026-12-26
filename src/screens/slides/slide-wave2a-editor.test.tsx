import { describe, expect, open, test } from "nsh/test";
import { NATIVE_2D_CHART_TYPES, validateChartData, validateFormulaLatex, validateTableData } from "./SlideNativeDataModal";
import { isValidHexColor, SLIDE_INSERT_ITEMS } from "./SlideElementPropertyBar";

const HARNESS = "../../../tests/harnesses/screens/slides/__slide_wave2a_harness__.tsx";

describe("Slide Studio Wave 2A PropertyBar, NativeDataModal, ThumbnailRail & CanvasStage", () => {
  test("NATIVE_2D_CHART_TYPES has 22 native 2D charts (zero 3D) and formula validation enforces safety", () => {
    expect(NATIVE_2D_CHART_TYPES.length).toBe(22);
    expect(NATIVE_2D_CHART_TYPES.some((t) => t.toLowerCase().includes("3d"))).toBe(false);
    expect(SLIDE_INSERT_ITEMS.map((i) => i.kind)).toEqual(["text", "shape", "image", "table", "chart", "formula"]);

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
    expect(app.texts().join("\n")).toContain("ppt-master.semantic-table.v2");

    await app.press("id:w2a-switch-chart");
    await app.waitFor("id:slide-chart-title-input");
    await app.press("保存");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("submit:chart:");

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
});
