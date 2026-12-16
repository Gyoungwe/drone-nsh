import { expect, test } from "nsh/test";
import {
  activeLiteratureDrag,
  decodeLiteratureDragData,
  decodeLiteratureFromDragEvent,
  encodeLiteratureDragData,
  endLiteratureDrag,
  extractEncodedLiteratureFromText,
  formatComposerDropHint,
  hasLiteratureDrag,
  isValidLocalPdfPath,
  LITERATURE_DRAG_MIME,
  literatureToMentionReference,
  startLiteratureDrag,
  type LiteratureDragPayload,
} from "./literature-drag";

const SAMPLE_PAPER: LiteratureDragPayload = {
  id: "lit-single-cell-2025",
  title: "Spatial Multi-Omics Atlas of Murine Lung Regeneration",
  authors: "Li, Chen & Zhang",
  year: 2025,
  doi: "10.1038/s41586-025-00123-4",
  pdfPath: "/Users/researcher/papers/lung-atlas-2025.pdf",
};

test("startLiteratureDrag / endLiteratureDrag manage activeLiteratureDrag signal safely", () => {
  endLiteratureDrag();
  expect(activeLiteratureDrag()).toBeNull();

  startLiteratureDrag(SAMPLE_PAPER);
  expect(activeLiteratureDrag()).toEqual(SAMPLE_PAPER);

  // Empty id or title is ignored without clobbering state
  startLiteratureDrag({ id: "   ", title: "Invalid" });
  expect(activeLiteratureDrag()?.id).toBe(SAMPLE_PAPER.id);

  endLiteratureDrag();
  expect(activeLiteratureDrag()).toBeNull();
});

test("encodeLiteratureDragData / decodeLiteratureDragData round-trip and reject malformed data", () => {
  const encoded = encodeLiteratureDragData(SAMPLE_PAPER);
  expect(encoded.startsWith("drone-lit-drag:v1:")).toBe(true);
  expect(decodeLiteratureDragData(encoded)).toEqual(SAMPLE_PAPER);

  // Also accepts raw JSON string
  const rawJson = JSON.stringify({ id: "lit-2", title: "Virome Evolution", year: 2024 });
  expect(decodeLiteratureDragData(rawJson)).toEqual({
    id: "lit-2",
    title: "Virome Evolution",
    year: 2024,
  });

  // Malformed inputs return null without throwing
  expect(decodeLiteratureDragData("")).toBeNull();
  expect(decodeLiteratureDragData(null)).toBeNull();
  expect(decodeLiteratureDragData("not-json")).toBeNull();
  expect(decodeLiteratureDragData("drone-lit-drag:v1:{broken")).toBeNull();
  expect(decodeLiteratureDragData(JSON.stringify({ id: "", title: "Missing ID" }))).toBeNull();
});

test("extractEncodedLiteratureFromText extracts payload and cleans surrounding text", () => {
  const encoded = encodeLiteratureDragData(SAMPLE_PAPER);
  const res = extractEncodedLiteratureFromText(`请总结 ${encoded} 的核心方法`);
  expect(res.payload).toEqual(SAMPLE_PAPER);
  expect(res.cleanedText).toBe("请总结 的核心方法");

  const plain = extractEncodedLiteratureFromText("普通文本提问");
  expect(plain.payload).toBeNull();
  expect(plain.cleanedText).toBe("普通文本提问");
});

test("literatureToMentionReference maps payload to standard @paper MentionReference", () => {
  const ref = literatureToMentionReference(SAMPLE_PAPER);
  expect(ref).toEqual({
    id: "paper:lit-single-cell-2025",
    kind: "paper",
    label: SAMPLE_PAPER.title,
    subtitle: "Li, Chen & Zhang · 2025 · 10.1038/s41586-025-00123-4",
    path: SAMPLE_PAPER.pdfPath,
    badge: "2025",
    meta: {
      authors: "Li, Chen & Zhang",
      year: 2025,
      doi: "10.1038/s41586-025-00123-4",
    },
  });
});

test("decodeLiteratureFromDragEvent & hasLiteratureDrag support DataTransfer and signal fallback", () => {
  endLiteratureDrag();
  const encoded = encodeLiteratureDragData(SAMPLE_PAPER);

  const mimeEvent = {
    dataTransfer: {
      types: [LITERATURE_DRAG_MIME],
      getData: (type: string) => (type === LITERATURE_DRAG_MIME ? encoded : ""),
    },
  };
  expect(hasLiteratureDrag(mimeEvent)).toBe(true);
  expect(decodeLiteratureFromDragEvent(mimeEvent)).toEqual(SAMPLE_PAPER);

  const textEvent = {
    dataTransfer: {
      types: ["text/plain"],
      getData: (type: string) => (type === "text/plain" ? encoded : ""),
    },
  };
  expect(decodeLiteratureFromDragEvent(textEvent)).toEqual(SAMPLE_PAPER);

  startLiteratureDrag(SAMPLE_PAPER);
  expect(hasLiteratureDrag(null)).toBe(true);
  expect(decodeLiteratureFromDragEvent(null)).toEqual(SAMPLE_PAPER);
  endLiteratureDrag();
});

test("formatComposerDropHint & isValidLocalPdfPath handle ZH/EN copy and local paths", () => {
  expect(formatComposerDropHint(SAMPLE_PAPER, true)).toContain("松手将论文《");
  expect(formatComposerDropHint(SAMPLE_PAPER, true)).toContain("添加到当前对话");
  expect(formatComposerDropHint(SAMPLE_PAPER, false)).toContain('Drop to add paper "');
  expect(formatComposerDropHint(null, true)).toBe("松手将文件添加到当前对话");
  expect(formatComposerDropHint(null, false)).toBe("Drop files to attach to this conversation");

  expect(isValidLocalPdfPath("/Users/a/paper.pdf")).toBe(true);
  expect(isValidLocalPdfPath("file:///Users/a/paper.pdf")).toBe(true);
  expect(isValidLocalPdfPath("~/papers/p.pdf")).toBe(true);
  expect(isValidLocalPdfPath("https://example.com/p.pdf")).toBe(false);
  expect(isValidLocalPdfPath("/Users/a/../../etc/passwd")).toBe(false);
  expect(isValidLocalPdfPath("file:///Users/a/../secret.pdf")).toBe(false);
  expect(isValidLocalPdfPath("/Users/a/bad\0.pdf")).toBe(false);
  expect(isValidLocalPdfPath("")).toBe(false);
  expect(isValidLocalPdfPath(undefined)).toBe(false);
});
