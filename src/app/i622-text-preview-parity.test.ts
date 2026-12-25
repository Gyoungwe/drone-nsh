import { describe, expect, test } from "nsh/test";
import type { ArtifactComment } from "../client";
import { buildTextViewSearchMatches } from "./artifact-comments-store";
import {
  buildArtifactContextMenuItems,
  buildMarkdownTextViewContextMenu,
} from "./artifact-context-menu";
import {
  buildMarkdownQuoteAnchor,
  clampTextZoom,
  computeScaledFontSize,
  dispatchQuickAnnotateShortcut,
  isTextZoomablePreview,
  stepTextZoom,
  TEXT_ZOOM_MAX,
  TEXT_ZOOM_MIN,
} from "./artifact-preview-actions";
import {
  buildPlainTextDocument,
  buildPlainTextViewContextMenu,
  normalizePlainTextContent,
} from "./ArtifactTextPreview";

function labelsOf(items: ReturnType<typeof buildArtifactContextMenuItems>): string[] {
  return items.map((i) => ("type" in i ? "---" : (i.label ?? ""))).filter(Boolean);
}

describe("I622-B plain-text & source view selectable TextView document", () => {
  test("renders raw text as plain paragraph + break nodes without parsing Markdown or links", () => {
    const raw = "# Heading\r\n[click](javascript:alert(1))\n<script>x</script>";
    const doc = buildPlainTextDocument(raw, "(空文件)");
    expect(doc.blocks.length).toBe(1);
    const block = doc.blocks[0]!;
    expect(block.type).toBe("paragraph");
    if (block.type === "paragraph") {
      expect(block.content).toEqual([
        { type: "text", text: "# Heading" },
        { type: "break" },
        { type: "text", text: "[click](javascript:alert(1))" },
        { type: "break" },
        { type: "text", text: "<script>x</script>" },
      ]);
    }
    expect(buildPlainTextDocument("", "(Empty file)").blocks[0]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "(Empty file)" }],
    });
  });

  test("builds quote anchor and resolves searchMatches for plain-text selection comments", () => {
    const plain = normalizePlainTextContent("line1: alpha\nline2: beta gamma\nline3: delta", "(Empty)");
    const idx = plain.indexOf("beta gamma");
    const anchor = buildMarkdownQuoteAnchor({ text: "beta gamma", start: idx, end: idx + 10 }, plain);
    expect(anchor).toEqual({
      kind: "quote",
      exact: "beta gamma",
      startOffset: idx,
      endOffset: idx + 10,
      prefix: "line1: alpha\nline2: ",
      suffix: "\nline3: delta",
    });

    const cmt: ArtifactComment = {
      id: "t1", projectCwd: "/p", relativePath: "run.log", body: "check warning",
      status: "draft", anchor: anchor!, createdAt: 1, updatedAt: 1,
    };
    const matches = buildTextViewSearchMatches(plain, [cmt]);
    expect(matches.matches).toEqual([{ start: idx, end: idx + 10 }]);
    expect(matches.matchIndexById.get("t1")).toBe(0);
  });
});

describe("I622-B text zoom (80%-160%, 10% step) across all text-based formats", () => {
  test("clamps and steps text zoom cleanly and scales font sizes", () => {
    expect(clampTextZoom(0.2)).toBe(TEXT_ZOOM_MIN);
    expect(clampTextZoom(2.5)).toBe(TEXT_ZOOM_MAX);
    expect(clampTextZoom(Number.NaN)).toBe(1);
    expect(stepTextZoom(1, "in")).toBe(1.1);
    expect(stepTextZoom(1, "out")).toBe(0.9);
    expect(stepTextZoom(1.6, "in")).toBe(1.6);
    expect(stepTextZoom(0.8, "out")).toBe(0.8);
    expect(computeScaledFontSize(12, 1.5)).toBe(18);
    expect(computeScaledFontSize(12, 0.8)).toBe(10);
  });

  test("enables text zoom for markdown, text, source, code/json, and table; disables for image/pdf/html/binary", () => {
    expect(isTextZoomablePreview({ kind: "markdown", isCodeEditable: false, isTabularData: false, showSourceView: false })).toBe(true);
    expect(isTextZoomablePreview({ kind: "text", isCodeEditable: false, isTabularData: false, showSourceView: true })).toBe(true);
    expect(isTextZoomablePreview({ kind: "code", isCodeEditable: true, isTabularData: false, showSourceView: false })).toBe(true);
    expect(isTextZoomablePreview({ kind: "json", isCodeEditable: true, isTabularData: false, showSourceView: false })).toBe(true);
    expect(isTextZoomablePreview({ kind: "table", isCodeEditable: false, isTabularData: true, showSourceView: false })).toBe(true);
    expect(isTextZoomablePreview({ kind: "html", isCodeEditable: false, isTabularData: false, showSourceView: true })).toBe(true);
    expect(isTextZoomablePreview({ kind: "image", isCodeEditable: false, isTabularData: false, showSourceView: false })).toBe(false);
    expect(isTextZoomablePreview({ kind: "pdf", isCodeEditable: false, isTabularData: false, showSourceView: false })).toBe(false);
    expect(isTextZoomablePreview({ kind: "html", isCodeEditable: false, isTabularData: false, showSourceView: false })).toBe(false);
    expect(isTextZoomablePreview({ kind: "binary", isCodeEditable: false, isTabularData: false, showSourceView: false })).toBe(false);
  });
});

describe("I622-B unified press-C quick-annotate across all 7 artifact formats", () => {
  const runDispatch = (overrides: Partial<Parameters<typeof dispatchQuickAnnotateShortcut>[0]>) => {
    const calls: string[] = [];
    const handled = dispatchQuickAnnotateShortcut({
      kind: "text",
      viewMode: "rendered",
      showSourceView: false,
      isCodeEditable: false,
      isTabularData: false,
      hasSelection: false,
      pdfPage: 3,
      activeCodeLine: null,
      lastTableSelection: "",
      onToggleVisualAnnotate: () => calls.push("visual"),
      onCommentSelection: () => calls.push("selection"),
      onCommentFullDocument: () => calls.push("full"),
      onCommentCodeLine: (l) => calls.push(`code:${l}`),
      onCommentTableRow: (ex) => calls.push(`table:${ex ?? ""}`),
      onCommentPdfPage: (p) => calls.push(`pdf:${p}`),
      ...overrides,
    });
    return { handled, calls };
  };

  test("dispatches correct action for image, html, markdown, text/source, code/json, table, and pdf", () => {
    expect(runDispatch({ kind: "image" })).toEqual({ handled: true, calls: ["visual"] });
    expect(runDispatch({ kind: "html", viewMode: "rendered" })).toEqual({ handled: true, calls: ["visual"] });
    expect(runDispatch({ kind: "markdown", viewMode: "rendered", hasSelection: true })).toEqual({ handled: true, calls: ["selection"] });
    expect(runDispatch({ kind: "markdown", viewMode: "rendered", hasSelection: false })).toEqual({ handled: true, calls: ["full"] });
    expect(runDispatch({ kind: "text", showSourceView: true, hasSelection: true })).toEqual({ handled: true, calls: ["selection"] });
    expect(runDispatch({ kind: "text", showSourceView: true, hasSelection: false })).toEqual({ handled: true, calls: ["full"] });
    expect(runDispatch({ kind: "code", isCodeEditable: true, activeCodeLine: null })).toEqual({ handled: true, calls: ["code:1"] });
    expect(runDispatch({ kind: "json", isCodeEditable: true, activeCodeLine: 14 })).toEqual({ handled: true, calls: ["code:14"] });
    expect(runDispatch({ kind: "table", isTabularData: true, lastTableSelection: "| a | b |" })).toEqual({ handled: true, calls: ["table:| a | b |"] });
    expect(runDispatch({ kind: "pdf", pdfPage: 5 })).toEqual({ handled: true, calls: ["pdf:5"] });
    expect(runDispatch({ kind: "binary" })).toEqual({ handled: false, calls: [] });
  });
});

describe("I622-B context menu parity: text zoom & full-document comment across text formats", () => {
  test("includes font zoom controls for markdown, text, code, json, and table + full-doc comment for markdown/text", () => {
    const zoomFns = { onZoomIn: () => {}, onZoomOut: () => {}, onZoomReset: () => {} };
    for (const kind of ["markdown", "text", "code", "json", "table"] as const) {
      const labels = labelsOf(
        buildArtifactContextMenuItems({
          kind, path: "/p/sample.txt", zh: true, hasSelection: false,
          onAddFullComment: () => {}, onCopyContent: () => {}, ...zoomFns,
        }),
      );
      expect(labels).toContain("放大字号 (⌘+)");
      expect(labels).toContain("缩小字号 (⌘-)");
      expect(labels).toContain("重置字号 (⌘0)");
      if (kind === "markdown" || kind === "text") {
        expect(labels).toContain("对全文添加批注");
      }
    }

    const plainMenu = buildPlainTextViewContextMenu(true, true, true);
    expect(plainMenu.map((i) => i.id)).toEqual([
      "copy", "addComment", "addFullComment", "toggleViewMode",
      "zoomIn", "zoomOut", "zoomReset", "copyContent", "copyPath", "revealInFolder", "openExternal",
    ]);

    const mdMenu = buildMarkdownTextViewContextMenu(true, "rendered", true);
    expect(mdMenu.map((i) => i.id)).toEqual([
      "copy", "addComment", "addFullComment", "toggleViewMode",
      "zoomIn", "zoomOut", "zoomReset", "copyContent", "copyPath", "revealInFolder", "openExternal",
    ]);
  });
});
