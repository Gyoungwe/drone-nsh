import { describe, expect, test } from "nsh/test";
import {
  buildSlideDirectEditorRestoreJs,
  buildSlideDirectEditorScript,
  createSlideEditorBridgeToken,
  parseSlideDirectEditorMessage,
  resolveSlidePptxTierBadge,
} from "./slide-direct-editor-script";

describe("slide-direct-editor-script bridge security, parsing & tier badges", () => {
  test("rejects missing, forged, oversized, and prototype-polluting bridge messages", () => {
    const token = createSlideEditorBridgeToken();
    expect(token.startsWith("se_")).toBe(true);

    // Missing or wrong token rejected
    expect(parseSlideDirectEditorMessage({ type: "slide_deselect" }, token)).toBeNull();
    expect(parseSlideDirectEditorMessage({ token: "wrong", type: "slide_deselect" }, token)).toBeNull();
    expect(parseSlideDirectEditorMessage(JSON.stringify({ token: "wrong", type: "slide_deselect" }), token)).toBeNull();

    // Prototype pollution rejected
    const polluted = `{"token":"${token}","type":"slide_deselect","__proto__":{"admin":true}}`;
    expect(parseSlideDirectEditorMessage(polluted, token)).toBeNull();

    // Oversized pre-parsed object rejected (P3-3)
    expect(parseSlideDirectEditorMessage({ token, type: "slide_edit_commit", op: "update_text", elementId: "el_1", text: "x".repeat(70_000) }, token)).toBeNull();

    // slide_inline_editing message parsing (P3-3)
    expect(parseSlideDirectEditorMessage({ token, type: "slide_inline_editing", editing: true }, token)).toEqual({ type: "slide_inline_editing", editing: true });
    expect(parseSlideDirectEditorMessage({ token, type: "slide_inline_editing", editing: "yes" }, token)).toBeNull();

    // Invalid numbers / ops rejected
    expect(parseSlideDirectEditorMessage({ token, type: "slide_edit_commit", op: "transform", elementId: "el_1", dx: Number.NaN, dy: 0, width: 100, height: 50 }, token)).toBeNull();
    expect(parseSlideDirectEditorMessage({ token, type: "slide_edit_commit", op: "eval_js", elementId: "el_1" }, token)).toBeNull();
  });

  test("parses valid select, update_text, transform, and open_native_data payloads", () => {
    const token = "se_test_token_123";

    const sel = parseSlideDirectEditorMessage(
      {
        token,
        type: "slide_select",
        elementId: "el_t01",
        tag: "text",
        kind: "text",
        pptxTier: 1,
        style: { fontSize: 28, fill: "#1F1E1A", fontWeight: "700", textAnchor: "middle" },
        bbox: { x: 80, y: 120, w: 420, h: 48 },
        text: "Single-Cell Atlas",
      },
      token,
    );
    expect(sel?.type).toBe("slide_select");
    if (sel?.type === "slide_select") {
      expect(sel.elementId).toBe("el_t01");
      expect(sel.style.fontSize).toBe(28);
      expect(sel.style.textAnchor).toBe("middle");
      expect(sel.bbox.w).toBe(420);
    }

    const txt = parseSlideDirectEditorMessage(
      JSON.stringify({ token, type: "slide_edit_commit", op: "update_text", elementId: "el_t01", text: "Updated Title" }),
      token,
    );
    expect(txt).toEqual({ type: "slide_edit_commit", op: "update_text", elementId: "el_t01", text: "Updated Title" });

    const tf = parseSlideDirectEditorMessage(
      { token, type: "slide_edit_commit", op: "transform", elementId: "el_r01", dx: 12.345, dy: -8.5, width: 320, height: 180 },
      token,
    );
    expect(tf).toEqual({ type: "slide_edit_commit", op: "transform", elementId: "el_r01", dx: 12.35, dy: -8.5, width: 320, height: 180 });

    const native = parseSlideDirectEditorMessage(
      { token, type: "slide_open_native_data", elementId: "el_tbl01", kind: "table", nativeJson: { schema: "ppt-master.semantic-table.v2", headers: ["A"], rows: [["1"]] } },
      token,
    );
    expect(native?.type).toBe("slide_open_native_data");
  });

  test("maps PPTX Tier 1/2/3 badges and builds safe CSP-compliant host script", () => {
    expect(resolveSlidePptxTierBadge("text", 1, "zh")).toBe("文本 · 原生可编辑");
    expect(resolveSlidePptxTierBadge("table", 1, "zh")).toBe("表格 · 原生 Excel");
    expect(resolveSlidePptxTierBadge("formula", 1, "zh")).toBe("公式 · 原生 OMML");
    expect(resolveSlidePptxTierBadge("path", 2, "zh")).toBe("路径 · 仅移缩");
    expect(resolveSlidePptxTierBadge("group", 3, "zh")).toBe("不支持 · 导出降级");
    expect(resolveSlidePptxTierBadge("chart", 1, "en")).toBe("Chart · Native");

    const script = buildSlideDirectEditorScript({
      active: true,
      token: "se_tok_99",
      accentColor: "#2F6655",
      surfaceColor: "#FAF8F3",
      inkColor: "#1F1E1A",
      borderColor: "#C9C4B6",
      lang: "zh",
      selectedElementId: "el_t01",
    });
    expect(script).toContain("se_tok_99");
    expect(script).toContain("getScreenCTM");
    expect(script).toContain("plaintext-only");
    expect(script).toContain('if(h.indexOf("w")>=0)ox=drag.box.w-nw;if(h.indexOf("n")>=0)oy=drag.box.h-nh;');
    expect(script).toContain('post({type:"slide_inline_editing",editing:true})');
    expect(script).not.toContain("innerHTML");
    expect(script).not.toContain("eval(");

    const restoreJs = buildSlideDirectEditorRestoreJs("el_t01");
    expect(restoreJs).toContain('"el_t01"');
    expect(buildSlideDirectEditorRestoreJs("bad<script>")).toContain("null");
  });
});
