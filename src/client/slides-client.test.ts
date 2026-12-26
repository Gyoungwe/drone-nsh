import { describe, expect, test } from "nsh/test";
import { createSlidesRpcApi, extractSlideErrorCode, sanitizeSlideError, type SlideRpcError } from "./slides-client";

describe("slides-client Wave 2A 11 new RPCs & structured error codes", () => {
  test("wires all 11 new slides.* RPCs with validated arguments", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const api = createSlidesRpcApi(async <T,>(method: string, args: unknown[]) => {
      calls.push({ method, args });
      return { ok: true } as unknown as T;
    });

    await api.inspectSlide({ deckId: "d1", slideIndex: 2 });
    await api.listHistory({ deckId: "d1", limit: 20, slideId: "slide_02" });
    await api.diffRevisions({ deckId: "d1", fromRev: "r0001", toRev: "r0002" });
    await api.patchElements({
      deckId: "d1",
      slideIndex: 1,
      ops: [{ op: "update_text", elementId: "el_t01", text: "Hello" }],
      expectedHeadRev: "r0001",
      summary: "Edit title",
      actor: "user",
      source: "canvas_edit",
    });
    await api.manageSlides({ deckId: "d1", action: { op: "duplicate", slideIndex: 1 }, expectedHeadRev: "r0002" });
    await api.undo({ deckId: "d1", expectedHeadRev: "r0003" });
    await api.redo({ deckId: "d1", expectedHeadRev: "r0002" });
    await api.rollback({ deckId: "d1", targetRev: "r0001", scope: "slide", slideIndex: 1 });
    await api.checkpoint({ deckId: "d1", label: "Before Lab Meeting" });
    await api.setSlideLock({ deckId: "d1", slideIndex: 1, locked: true });
    await api.exportPptx({ deckId: "d1", mode: "native", nativeChartsAndTables: true });

    expect(calls.map((c) => c.method)).toEqual([
      "slides.inspectSlide",
      "slides.listHistory",
      "slides.diffRevisions",
      "slides.patchElements",
      "slides.manageSlides",
      "slides.undo",
      "slides.redo",
      "slides.rollback",
      "slides.checkpoint",
      "slides.setSlideLock",
      "slides.exportPptx",
    ]);
    expect(calls[0]!.args[0]).toEqual({ deckId: "d1", slideIndex: 2 });
    expect(calls[9]!.args[0]).toEqual({ deckId: "d1", slideIndex: 1, locked: true });
  });

  test("preserves structured conflict/lock codes while sanitizing internal jargon", async () => {
    const api = createSlidesRpcApi(async () => {
      throw new Error("REVISION_CONFLICT: nsh rpc head mismatch in venv");
    });
    let caught: SlideRpcError | undefined;
    try {
      await api.undo({ deckId: "d1" });
    } catch (err) {
      caught = err as SlideRpcError;
    }
    expect(caught).toBeDefined();
    expect(caught?.code).toBe("REVISION_CONFLICT");
    expect(extractSlideErrorCode(caught)).toBe("REVISION_CONFLICT");
    expect(caught?.message).not.toMatch(/\b(?:nsh|rpc|venv)\b/i);

    expect(extractSlideErrorCode(new Error("USER_EDIT_PROTECTED: touched by user"))).toBe("USER_EDIT_PROTECTED");
    expect(extractSlideErrorCode(new Error("SLIDE_LOCKED_BY_USER: locked"))).toBe("SLIDE_LOCKED_BY_USER");
  });

  test("P2-1: sanitizeSlideError prioritizes Error:/SvgNativeConversionError lines over leading Warning: lines", () => {
    const multiLine = new Error(
      "Warning: font Noto Sans SC not found, falling back\n" +
      "Warning: minor layout overlap\n" +
      "SvgNativeConversionError: Native PPTX chart payload contains unsupported field(s): chartType",
    );
    const cleaned = sanitizeSlideError(multiLine);
    expect(cleaned).toContain("SvgNativeConversionError");
    expect(cleaned).toContain("chartType");
    expect(cleaned).not.toContain("Warning:");

    const withErrorPrefix = sanitizeSlideError(
      "Warning: deprecated option\nError: Invalid table schema in venv",
    );
    expect(withErrorPrefix).toBe("Error: Invalid table schema in");
  });
});
