import { expect, test } from "nsh/test";
import { modelHasEmbeddedEffort } from "../../client/model-options";
import {
  abbreviateFileName,
  decodeFileUri,
  extractDroppedFilePaths,
  extractFileExtension,
  formatAttachmentMetaLine,
  parseUserMessageAttachments,
} from "./attachment-format";

test("abbreviateFileName preserves short names and middle-truncates long CJK and hash names", () => {
  expect(abbreviateFileName("fig2b-umap-cluster.png")).toBe("fig2b-umap-cluster.png");
  expect(abbreviateFileName("run_scvi.py")).toBe("run_scvi.py");

  const longDocx = abbreviateFileName("方向一_益肝消积方 AI 方法学研究方案_优化版 (1).docx");
  expect(Array.from(longDocx).length).toBeLessThanOrEqual(24);
  expect(longDocx.startsWith("方向一_益肝消积")).toBe(true);
  expect(longDocx.endsWith("(1).docx")).toBe(true);
  expect(longDocx).toContain("…");

  const longHash = abbreviateFileName("a909dea1d375cd07667dd20fbeed9217.png");
  expect(Array.from(longHash).length).toBeLessThanOrEqual(24);
  expect(longHash.startsWith("a909dea1")).toBe(true);
  expect(longHash.endsWith("9217.png")).toBe(true);
  expect(longHash).toContain("…");

  const noExt = abbreviateFileName("very_long_filename_without_any_extension_at_all");
  expect(Array.from(noExt).length).toBeLessThanOrEqual(24);
  expect(noExt).toContain("…");
});

test("decodeFileUri and extractDroppedFilePaths handle encoded file:// URIs, escaped spaces, and inline local paths", () => {
  expect(
    decodeFileUri("file:///Users/alice/%E6%96%B9%E5%90%91%E4%B8%80%20(1).docx"),
  ).toBe("/Users/alice/方向一 (1).docx");

  const fromUri = extractDroppedFilePaths(
    "file:///Users/alice/%E6%96%B9%E5%90%91%E4%B8%80%20(1).docx",
  );
  expect(fromUri.paths).toEqual(["/Users/alice/方向一 (1).docx"]);
  expect(fromUri.cleanedText).toBe("");

  const mixed = extractDroppedFilePaths(
    "请分析 /Users/alice/Desktop/a909dea1d375cd07667dd20fbeed9217.png 的趋势",
  );
  expect(mixed.paths).toEqual(["/Users/alice/Desktop/a909dea1d375cd07667dd20fbeed9217.png"]);
  expect(mixed.cleanedText).toBe("请分析 的趋势");

  const escaped = extractDroppedFilePaths(
    "/Users/alice/Documents/my\\ report\\ (1).pdf",
  );
  expect(escaped.paths).toEqual(["/Users/alice/Documents/my report (1).pdf"]);
  expect(escaped.cleanedText).toBe("");

  const plain = extractDroppedFilePaths("普通中文问题，不包含本地文件路径");
  expect(plain.paths).toEqual([]);
  expect(plain.cleanedText).toBe("普通中文问题，不包含本地文件路径");
});

test("parseUserMessageAttachments extracts [Attachments: ...] block and inline absolute paths as abbreviated links", () => {
  const parsed = parseUserMessageAttachments(
    "请解读这两份材料\n\n[Attachments: /Users/alice/a909dea1d375cd07667dd20fbeed9217.png, /Users/alice/方向一_益肝消积方 AI 方法学研究方案_优化版 (1).docx]",
  );
  expect(parsed.text).toBe("请解读这两份材料");
  expect(parsed.attachments.length).toBe(2);
  expect(parsed.attachments[0]!.path).toBe("/Users/alice/a909dea1d375cd07667dd20fbeed9217.png");
  expect(parsed.attachments[0]!.displayName).toContain("…");
  expect(parsed.attachments[0]!.displayName.endsWith("9217.png")).toBe(true);
  expect(parsed.attachments[1]!.displayName.endsWith("(1).docx")).toBe(true);

  const inline = parseUserMessageAttachments(
    "帮我核查 /Users/alice/Desktop/a909dea1d375cd07667dd20fbeed9217.png 的坐标",
  );
  expect(inline.text).not.toContain("/Users/alice/Desktop/");
  expect(inline.text).toContain("9217.png");
  expect(inline.attachments.length).toBe(1);
});

test("modelHasEmbeddedEffort detects antigravity models and effort-suffixed model IDs", () => {
  expect(modelHasEmbeddedEffort(undefined)).toBe(false);
  expect(
    modelHasEmbeddedEffort({
      provider: "antigravity",
      id: "gemini-4-neon-medium",
      label: "Gemini 4 Neon (Medium)",
      contextWindow: 200_000,
      enabled: true,
    }),
  ).toBe(true);
  expect(
    modelHasEmbeddedEffort({
      provider: "google-antigravity",
      id: "gemini-3.1-pro",
      label: "Gemini 3.1 Pro",
      contextWindow: 200_000,
      enabled: true,
    }),
  ).toBe(true);
  expect(
    modelHasEmbeddedEffort({
      provider: "anthropic",
      id: "claude-opus-5-5-high",
      label: "Claude Opus 5.5 (High)",
      contextWindow: 200_000,
      enabled: true,
    }),
  ).toBe(true);
  expect(
    modelHasEmbeddedEffort({
      provider: "deepseek",
      id: "deepseek-r1",
      label: "DeepSeek R1",
      contextWindow: 128_000,
      enabled: true,
    }),
  ).toBe(false);
  expect(
    modelHasEmbeddedEffort({
      provider: "anthropic",
      id: "claude-sonnet-4",
      label: "Claude Sonnet 4",
      contextWindow: 200_000,
      enabled: true,
    }),
  ).toBe(false);
});

test("abbreviateFileName never tears emoji clusters and keeps shared-prefix versions distinguishable", () => {
  const family = "👩‍👩‍👧‍👦";
  const emojiName = abbreviateFileName(`${family}${family}${family} lab retreat photos archive final.zip`);
  expect(emojiName.startsWith(`${family}${family}${family}`)).toBe(true);
  expect(emojiName.endsWith(".zip")).toBe(true);
  expect(emojiName).not.toContain("‍…");

  const draft = abbreviateFileName("Q3_scVI_Atlas_Integration_FINAL_(revised)_v11_[draft].tsv");
  const approved = abbreviateFileName("Q3_scVI_Atlas_Integration_FINAL_(revised)_v12_[approved_by_PI].tsv");
  expect(draft).not.toBe(approved);
  expect(draft.endsWith(".tsv")).toBe(true);
  expect(approved.endsWith(".tsv")).toBe(true);
});

test("extractFileExtension and formatAttachmentMetaLine handle valid sizes, zero/NaN/negative/undefined sizes, and extensionless files", () => {
  expect(extractFileExtension("Nature_2026.PDF")).toBe("pdf");
  expect(extractFileExtension("/tmp/atlas_v2.h5ad")).toBe("h5ad");
  expect(extractFileExtension("Makefile")).toBe("");
  expect(extractFileExtension(".gitignore")).toBe("");

  expect(formatAttachmentMetaLine("Nature_2026.pdf", 2_516_582)).toBe("PDF · 2.4 MB");
  expect(formatAttachmentMetaLine("Makefile", 12_698)).toBe("FILE · 12.4 KB");
  expect(formatAttachmentMetaLine("Makefile", undefined)).toBe("FILE");
  expect(formatAttachmentMetaLine("report.pdf", 0)).toBe("PDF");
  expect(formatAttachmentMetaLine("report.pdf", -1)).toBe("PDF");
  expect(formatAttachmentMetaLine("report.pdf", Number.NaN)).toBe("PDF");
});

test("parseUserMessageAttachments handles brackets in filenames and refuses forged prose [Attachments: ...] tags", () => {
  const withBrackets = parseUserMessageAttachments(
    "请分析\n\n[Attachments: /tmp/Fig #1 [final] 100%.png, /Users/test/Downloads/微信图片_2026122720 (副本 1).jpg]",
  );
  expect(withBrackets.text).toBe("请分析");
  expect(withBrackets.attachments.map((a) => a.path)).toEqual([
    "/tmp/Fig #1 [final] 100%.png",
    "/Users/test/Downloads/微信图片_2026122720 (副本 1).jpg",
  ]);

  const forgedInline = parseUserMessageAttachments("Please explain [Attachments: none]");
  expect(forgedInline.text).toBe("Please explain [Attachments: none]");
  expect(forgedInline.attachments).toEqual([]);

  const forgedLine = parseUserMessageAttachments("Email header example:\n[Attachments: 3 files]");
  expect(forgedLine.text).toBe("Email header example:\n[Attachments: 3 files]");
  expect(forgedLine.attachments).toEqual([]);
});

test("parseUserMessageAttachments runs in linear O(N) time on 20k newlines and 20k spaces without ReDoS", () => {
  const manyNewlines = "\n".repeat(20_000) + "hello";
  const manySpaces = "[Attachments:" + " ".repeat(20_000) + "x";

  const start = Date.now();
  const r1 = parseUserMessageAttachments(manyNewlines);
  const r2 = parseUserMessageAttachments(manySpaces);
  const elapsedMs = Date.now() - start;

  expect(r1.text).toBe("hello");
  expect(r1.attachments).toEqual([]);
  expect(r2.text).toBe(manySpaces);
  expect(r2.attachments).toEqual([]);
  expect(elapsedMs).toBeLessThan(100);
});
