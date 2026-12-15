import { expect, test } from "nsh/test";
import {
  createEditorialMarkdownStyles,
  EDITORIAL_MONO_FONT,
  EDITORIAL_SANS_FONT_DEFAULT,
  EDITORIAL_SANS_FONT_MACOS,
  EDITORIAL_SANS_FONT_WINDOWS,
  EDITORIAL_SERIF_FONT_DEFAULT,
  EDITORIAL_SERIF_FONT_MACOS,
  EDITORIAL_SERIF_FONT_WINDOWS,
  editorialSansFont,
  editorialSerifFont,
  LIGHT_PALETTE,
} from "./index";

test("editorialSansFont and editorialSerifFont select platform-tuned stacks", () => {
  expect(editorialSansFont("macos")).toBe(EDITORIAL_SANS_FONT_MACOS);
  expect(editorialSansFont("ios")).toBe(EDITORIAL_SANS_FONT_MACOS);
  expect(editorialSansFont("windows")).toBe(EDITORIAL_SANS_FONT_WINDOWS);
  expect(editorialSansFont("linux")).toBe(EDITORIAL_SANS_FONT_DEFAULT);
  expect(editorialSansFont("macos")).toContain("PingFang SC");
  expect(editorialSansFont("macos")).not.toContain('"-apple-system"');
  expect(editorialSansFont("windows")).toContain("Microsoft YaHei UI");

  expect(editorialSerifFont("macos")).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(editorialSerifFont("ios")).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(editorialSerifFont("windows")).toBe(EDITORIAL_SERIF_FONT_WINDOWS);
  expect(editorialSerifFont("linux")).toBe(EDITORIAL_SERIF_FONT_DEFAULT);
  expect(editorialSerifFont("macos")).toBe('"Georgia", "PingFang SC", serif');
  expect(editorialSerifFont("macos")).not.toContain("New York");
  expect(editorialSerifFont("macos")).not.toContain("Songti SC");
  expect(editorialSerifFont("windows")).toBe(
    '"Georgia", "Noto Serif SC", "Microsoft YaHei UI", serif',
  );
  expect(editorialSerifFont("windows")).not.toContain("SimSun");
});

test("createEditorialMarkdownStyles returns aligned Claude-style serif hierarchy wired to palette tokens", () => {
  const styles = createEditorialMarkdownStyles(LIGHT_PALETTE, "macos");

  // Headings H1-H4 strictly non-inverted descending scale without heavy underlines
  const h1 = styles.heading1 as Record<string, unknown>;
  const h2 = styles.heading2 as Record<string, unknown>;
  const h3 = styles.heading3 as Record<string, unknown>;
  const h4 = styles.heading4 as Record<string, unknown>;
  expect(h1.fontSize).toBe(19.5);
  expect(h2.fontSize).toBe(17);
  expect(h3.fontSize).toBe(15.5);
  expect(h4.fontSize).toBe(15);
  expect(h1.fontWeight).toBe("700");
  expect(h1.borderBottomWidth).toBeUndefined();
  expect(h1.borderBottomColor).toBeUndefined();
  expect(h2.borderBottomWidth).toBeUndefined();
  expect(h2.borderBottomColor).toBeUndefined();

  // Root, body prose, listItemContent, listMarker, blockquote strictly aligned at 15/25
  const root = styles.root as Record<string, unknown>;
  const p = styles.paragraph as Record<string, unknown>;
  const listContent = styles.listItemContent as Record<string, unknown>;
  const listMarker = styles.listMarker as Record<string, unknown>;
  const quote = styles.blockquote as Record<string, unknown>;
  expect(root.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(root.fontSize).toBe(15);
  expect(root.lineHeight).toBe(25);
  expect(root.color).toBe(LIGHT_PALETTE.ink);
  expect(p.fontSize).toBe(15);
  expect(p.lineHeight).toBe(25);
  expect(p.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(p.color).toBe(LIGHT_PALETTE.ink);
  expect(Number(h1.fontSize)).toBeGreaterThan(Number(h2.fontSize));
  expect(Number(h2.fontSize)).toBeGreaterThan(Number(h3.fontSize));
  expect(Number(h3.fontSize)).toBeGreaterThan(Number(h4.fontSize));
  expect(Number(h4.fontSize)).toBeGreaterThanOrEqual(Number(p.fontSize));
  expect(listContent.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(listContent.fontSize).toBe(15);
  expect(listContent.lineHeight).toBe(25);
  expect(listMarker.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(listMarker.fontSize).toBe(15);
  expect(listMarker.lineHeight).toBe(25);
  expect(quote.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(quote.fontSize).toBe(15);
  expect(quote.lineHeight).toBe(25);
  expect((styles.strong as Record<string, unknown>).fontWeight).toBe("700");
  expect((styles.emphasis as Record<string, unknown>).fontStyle).toBe("italic");

  // Inline code (numeric 13, soft pill without harsh border) & code blocks
  const inlineCode = styles.code as Record<string, unknown>;
  const codeBlock = styles.codeBlock as Record<string, unknown>;
  const codeBlockCode = styles.codeBlockCode as Record<string, unknown>;
  expect(inlineCode.fontFamily).toBe(EDITORIAL_MONO_FONT);
  expect(inlineCode.fontSize).toBe(13);
  expect(inlineCode.borderWidth).toBeUndefined();
  expect(inlineCode.borderColor).toBeUndefined();
  expect(inlineCode.backgroundColor).toBe(LIGHT_PALETTE.surfaceSubtle);
  expect(codeBlock.borderWidth).toBe(1);
  expect(codeBlockCode.fontSize).toBe(13);
  expect(codeBlockCode.lineHeight).toBe(20);
  expect(codeBlockCode.fontVariant).toEqual(["tabular-nums"]);

  // Table cells unified to aligned serif + tabular-nums at 13.5/20
  const th = styles.tableHeaderCell as Record<string, unknown>;
  const td = styles.tableCell as Record<string, unknown>;
  expect(th.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(th.fontSize).toBe(13.5);
  expect(th.lineHeight).toBe(20);
  expect(th.fontVariant).toEqual(["tabular-nums"]);
  expect(td.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(td.fontSize).toBe(13.5);
  expect(td.lineHeight).toBe(20);
  expect(td.fontVariant).toEqual(["tabular-nums"]);

  // Alerts & math
  expect((styles.blockquote as Record<string, unknown>).borderLeftWidth).toBe(3);
  expect((styles.alertNote as Record<string, unknown>).borderLeftColor).toBe(LIGHT_PALETTE.info);
  expect((styles.tableHead as Record<string, unknown>).backgroundColor).toBe(LIGHT_PALETTE.surfaceSubtle);
  expect((styles.math as Record<string, unknown>).fontFamily).toBe(EDITORIAL_MONO_FONT);
  expect((styles.mathBlock as Record<string, unknown>).borderWidth).toBe(1);
});

test("createEditorialMarkdownStyles wires Windows serif stack without SimSun across all prose and table slots", () => {
  const styles = createEditorialMarkdownStyles(LIGHT_PALETTE, "windows");
  const expected = EDITORIAL_SERIF_FONT_WINDOWS;
  for (const key of [
    "root",
    "paragraph",
    "heading",
    "heading1",
    "heading2",
    "heading3",
    "heading4",
    "blockquote",
    "listMarker",
    "listItemContent",
    "tableHeaderCell",
    "tableCell",
  ] as const) {
    const slot = styles[key] as Record<string, unknown>;
    expect(slot.fontFamily).toBe(expected);
    expect(String(slot.fontFamily)).not.toContain("SimSun");
  }
});
