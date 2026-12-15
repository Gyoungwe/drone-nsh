import { expect, test } from "nsh/test";
import {
  createEditorialMarkdownStyles,
  EDITORIAL_MONO_FONT,
  EDITORIAL_SERIF_FONT_MACOS,
  EDITORIAL_SERIF_FONT_WINDOWS,
  editorialSerifFont,
  LIGHT_PALETTE,
} from "./index";

test("editorialSerifFont selects platform-tuned serif stacks", () => {
  expect(editorialSerifFont("macos")).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(editorialSerifFont("windows")).toBe(EDITORIAL_SERIF_FONT_WINDOWS);
  expect(editorialSerifFont("macos")).toContain("New York");
  expect(editorialSerifFont("windows")).toContain("Noto Serif SC");
});

test("createEditorialMarkdownStyles returns full academic editorial hierarchy wired to palette tokens", () => {
  const styles = createEditorialMarkdownStyles(LIGHT_PALETTE, "macos");

  // Headings H1-H4 descending scale + H1/H2 bottom hairline
  const h1 = styles.heading1 as Record<string, unknown>;
  const h2 = styles.heading2 as Record<string, unknown>;
  const h3 = styles.heading3 as Record<string, unknown>;
  const h4 = styles.heading4 as Record<string, unknown>;
  expect(h1.fontSize).toBe(20);
  expect(h2.fontSize).toBe(17);
  expect(h3.fontSize).toBe(15);
  expect(h4.fontSize).toBe(13.5);
  expect(h1.fontWeight).toBe("700");
  expect(h1.borderBottomWidth).toBe(1);
  expect(h1.borderBottomColor).toBe(LIGHT_PALETTE.border);
  expect(h2.borderBottomWidth).toBe(1);

  // Body prose, strong, emphasis
  const p = styles.paragraph as Record<string, unknown>;
  expect(p.fontSize).toBe(15);
  expect(p.lineHeight).toBe(25);
  expect(p.fontFamily).toBe(EDITORIAL_SERIF_FONT_MACOS);
  expect(p.color).toBe(LIGHT_PALETTE.ink);
  expect((styles.strong as Record<string, unknown>).fontWeight).toBe("700");
  expect((styles.emphasis as Record<string, unknown>).fontStyle).toBe("italic");

  // Inline code & code blocks
  const inlineCode = styles.code as Record<string, unknown>;
  const codeBlock = styles.codeBlock as Record<string, unknown>;
  const codeBlockCode = styles.codeBlockCode as Record<string, unknown>;
  expect(inlineCode.fontFamily).toBe(EDITORIAL_MONO_FONT);
  expect(inlineCode.backgroundColor).toBe(LIGHT_PALETTE.surfaceSubtle);
  expect(codeBlock.borderWidth).toBe(1);
  expect(codeBlockCode.fontSize).toBe(12.5);
  expect(codeBlockCode.fontVariant).toEqual(["tabular-nums"]);

  // Blockquote, alerts, table, listMarker, math
  expect((styles.blockquote as Record<string, unknown>).borderLeftWidth).toBe(3);
  expect((styles.alertNote as Record<string, unknown>).borderLeftColor).toBe(LIGHT_PALETTE.info);
  expect((styles.tableHead as Record<string, unknown>).backgroundColor).toBe(LIGHT_PALETTE.surfaceSubtle);
  expect((styles.tableCell as Record<string, unknown>).fontVariant).toEqual(["tabular-nums"]);
  expect((styles.listMarker as Record<string, unknown>).fontFamily).toBe(EDITORIAL_MONO_FONT);
  expect((styles.math as Record<string, unknown>).fontFamily).toBe(EDITORIAL_MONO_FONT);
  expect((styles.mathBlock as Record<string, unknown>).borderWidth).toBe(1);
});
