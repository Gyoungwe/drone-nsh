import { expect, test } from "nsh/test";
import {
  createEditorialMarkdownStyles,
  LIGHT_GLASS_PALETTE,
  tableFade,
  WARM_ALABASTER_PALETTE,
} from "../../theme";
import { copyText, isNumericCell, readableCell, safeCell } from "./table-copy";
import { cellsOf, splitTables, type TableSource } from "./table-source";
import { columnWidths, overflow } from "./WideTable";

function firstTable(markdown: string, streaming = false): TableSource {
  const table = splitTables(markdown, streaming).find(
    (block): block is TableSource => block.kind === "table",
  );
  if (!table) throw new Error("Expected a table block");
  return table;
}

test("splitTables parses 5-column and 12-column wide tables with CJK, alignment, and verbatim slices", () => {
  const md5 = [
    "前言说明 $E = mc^2$",
    "",
    "| 基因 | 组织类型 | log2FC | adj.P | 结论 |",
    "| :--- | :---: | ---: | ---: | --- |",
    "| `TP53` | 肺上皮 | -1.5 | 1.2e-4 | **显著下调** |",
    "| `EGFR` | 结肠 | 2.34 | 0.003 | [参考](https://example.com) |",
    "| `MYC` | 肝脏 |  | 0.05 | 边缘 |",
    "",
    "结论段。",
  ].join("\n");

  const blocks5 = splitTables(md5);
  expect(blocks5.map((b) => b.kind)).toEqual(["markdown", "table", "markdown"]);
  expect(blocks5.map((b) => b.rawMarkdown).join("")).toBe(md5);

  const t5 = blocks5[1] as TableSource;
  expect(t5.head.length).toBe(5);
  expect(t5.rows.length).toBe(3);
  expect(t5.align).toEqual(["left", "center", "right", "right", undefined]);
  expect(t5.rows[2]![2]).toBe("");
  expect(t5.pending).toBe(false);
  expect(t5.rawMarkdown.endsWith("\n")).toBe(false);

  const headers12 = Array.from({ length: 12 }, (_, i) => `Col_${i + 1}`);
  const rule12 = headers12.map(() => "---");
  const row12 = headers12.map((_, i) => (i === 0 ? "长时间序列样本对照描述文本需要合理限制列宽" : String(-i * 0.5)));
  const md12 = [
    `| ${headers12.join(" | ")} |`,
    `| ${rule12.join(" | ")} |`,
    `| ${row12.join(" | ")} |`,
  ].join("\n");

  const t12 = firstTable(md12);
  expect(t12.head.length).toBe(12);
  const widths12 = columnWidths(t12);
  expect(widths12.length).toBe(12);
  expect(widths12[0]).toBe(288);
  expect(widths12[1]).toBe(76);
  const totalWidth12 = widths12.reduce((sum, w) => sum + w, 0);
  expect(totalWidth12).toBeGreaterThan(360);
  expect(overflow(totalWidth12, 360, 0, 280).right).toBe(true);
});

test("cellsOf and splitTables handle escaped pipes, inline code spans, and single-column tables", () => {
  expect(cellsOf(String.raw`| a \| b | ` + "`x | y`" + " | ``m | n`` | c \\\\| d |")).toEqual([
    String.raw`a \| b`,
    "`x | y`",
    "``m | n``",
    "c \\\\",
    "d",
  ]);
  expect(cellsOf("A | B | C")).toEqual(["A", "B", "C"]);
  expect(cellsOf("not a table row")).toBeNull();
  expect(cellsOf("| A |  | C |")).toEqual(["A", "", "C"]);

  const single = firstTable("| Solo |\n| --- |\n| value |");
  expect(single.head).toEqual(["Solo"]);
  expect(single.rows).toEqual([["value"]]);

  const unclosedTick = cellsOf("| `unclosed | still splits |");
  expect(unclosedTick).toEqual(["`unclosed", "still splits"]);
});

test("duplicate identical tables receive distinct stable keys and exact slices", () => {
  const tableText = "| A | B |\n| - | - |\n| 1 | 2 |";
  const md = `${tableText}\n\n中间段落\n\n${tableText}`;
  const blocks = splitTables(md);
  const tables = blocks.filter((b): b is TableSource => b.kind === "table");
  expect(tables.length).toBe(2);
  expect(tables[0]!.key).not.toBe(tables[1]!.key);
  expect(tables[0]!.rawMarkdown).toBe(tableText);
  expect(tables[1]!.rawMarkdown).toBe(tableText);
  expect(tables[0]!.start).toBe(0);
  expect(tables[1]!.start).toBeGreaterThan(tables[0]!.end);
  expect(blocks.map((b) => b.rawMarkdown).join("")).toBe(md);
});

test("splitTables ignores fake tables inside fences, math blocks, blockquotes, lists, and footnotes", () => {
  const md = [
    "```markdown",
    "| Fake1 | Fake2 |",
    "| --- | --- |",
    "| 1 | 2 |",
    "```",
    "",
    "~~~text",
    "| FakeTilde | B |",
    "| --- | --- |",
    "| 3 | 4 |",
    "~~~",
    "",
    "$$",
    "| a | b |",
    "| - | - |",
    "| c | d |",
    "$$",
    "",
    "> | Quote | Table |",
    "> | --- | --- |",
    "> | x | y |",
    "",
    "- 列表项",
    "  | Indented | Table |",
    "  | --- | --- |",
    "  | 1 | 2 |",
    "",
    "| Real | Value |",
    "| --- | ---: |",
    "| OK | -1.5 |",
    "",
    "[^1]: 脚注说明",
  ].join("\n");

  const blocks = splitTables(md);
  const tables = blocks.filter((b): b is TableSource => b.kind === "table");
  expect(tables.length).toBe(1);
  expect(tables[0]!.head).toEqual(["Real", "Value"]);
  expect(tables[0]!.rows).toEqual([["OK", "-1.5"]]);
  expect(blocks.map((b) => b.rawMarkdown).join("")).toBe(md);
});

test("streaming unclosed tables set pending and block incomplete copy until closed", () => {
  const headerOnly = "| A | B |\n| - | - |";
  const tOpenHeader = firstTable(headerOnly, true);
  expect(tOpenHeader.pending).toBe(true);
  expect(copyText(tOpenHeader, "Markdown")).toBeNull();
  expect(copyText(tOpenHeader, "TSV")).toBeNull();

  const trailingNewline = "| A | B |\n| - | - |\n| 1 | 2 |\n";
  const tOpenTrailing = firstTable(trailingNewline, true);
  expect(tOpenTrailing.pending).toBe(true);

  const closedByBlank = "| A | B |\n| - | - |\n| 1 | 2 |\n\n";
  const tClosed = firstTable(closedByBlank, true);
  expect(tClosed.pending).toBe(false);
  expect(copyText(tClosed, "Markdown")).toBe("| A | B |\n| - | - |\n| 1 | 2 |");
  expect(copyText(tClosed, "TSV")).toBe("A\tB\n1\t2");

  const noDivider = "| A | B |";
  expect(splitTables(noDivider, true).map((b) => b.kind)).toEqual(["markdown"]);
});

test("CRLF line endings round-trip verbatim without dangling CR/LF in rawMarkdown", () => {
  const md = "Intro\r\n\r\n| K | V |\r\n| - | - |\r\n| a | 1 |\r\n\r\nOutro";
  const blocks = splitTables(md);
  expect(blocks.map((b) => b.rawMarkdown).join("")).toBe(md);
  const table = blocks.find((b): b is TableSource => b.kind === "table")!;
  expect(table.rawMarkdown).toBe("| K | V |\r\n| - | - |\r\n| a | 1 |");
});

test("table-copy produces Excel-safe TSV preserving negative numbers and empty cells", () => {
  expect(readableCell("**粗体** ***兼斜*** [论文](https://example.com) `a \\| b` foo<br/>bar")).toBe(
    "粗体 兼斜 论文 a | b foo bar",
  );

  // Negative numeric literals remain unquoted for spreadsheet math
  expect(safeCell("-1.5")).toBe("-1.5");
  expect(safeCell("-0.001")).toBe("-0.001");
  expect(safeCell("-1e-4")).toBe("-1e-4");
  expect(safeCell("-1,234.56")).toBe("-1,234.56");
  expect(safeCell("-.5")).toBe("-.5");
  expect(safeCell("")).toBe("");

  // Formula-like prefixes are neutralized with leading apostrophe
  expect(safeCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
  expect(safeCell("+1+1")).toBe("'+1+1");
  expect(safeCell("@import")).toBe("'@import");
  expect(safeCell("-1+1")).toBe("'-1+1");
  expect(safeCell("-SUM(A1)")).toBe("'-SUM(A1)");
  expect(safeCell("  =HYPERLINK(\"https://x\")")).toBe("'  =HYPERLINK(\"https://x\")");
  expect(safeCell("\u200b=CMD()")).toBe("'\u200b=CMD()");

  // Tabs and newlines are flattened so columns never shift in Excel/Sheets
  expect(safeCell("a\tb\nc\rd")).toBe("a b c d");

  const table = firstTable(
    [
      "| Gene | Fold | Note | Empty |",
      "| --- | ---: | --- | --- |",
      "| `TP53` | -1.5 | =CMD() |  |",
      "| `BRCA1` | 2.4 | [link](https://x) | OK |",
    ].join("\n"),
  );
  expect(copyText(table, "TSV")).toBe(
    [
      "Gene\tFold\tNote\tEmpty",
      "TP53\t-1.5\t'=CMD()\t",
      "BRCA1\t2.4\tlink\tOK",
    ].join("\n"),
  );
});

test("isNumericCell detects tabular numeric values accurately", () => {
  expect(isNumericCell("-1.5")).toBe(true);
  expect(isNumericCell("1.2e-4")).toBe(true);
  expect(isNumericCell("1,234.56")).toBe(true);
  expect(isNumericCell("-12.5%")).toBe(true);
  expect(isNumericCell("log2FC")).toBe(false);
  expect(isNumericCell("=SUM(A1)")).toBe(false);
  expect(isNumericCell("")).toBe(false);
});

test("overflow computes 360px narrow-split edge fades and thumb geometry cleanly", () => {
  const noOverflow = overflow(300, 360, 0, 280);
  expect(noOverflow.maxX).toBe(0);
  expect(noOverflow.left).toBe(false);
  expect(noOverflow.right).toBe(false);

  const atStart = overflow(860, 360, 0, 300);
  expect(atStart.maxX).toBe(500);
  expect(atStart.left).toBe(false);
  expect(atStart.right).toBe(true);
  expect(atStart.start).toBe(0);

  const atMid = overflow(860, 360, 250, 300);
  expect(atMid.left).toBe(true);
  expect(atMid.right).toBe(true);
  expect(atMid.start).toBeCloseTo((300 - atMid.thumb) / 2, 5);

  const atEnd = overflow(860, 360, 500, 300);
  expect(atEnd.left).toBe(true);
  expect(atEnd.right).toBe(false);
  expect(atEnd.start + atEnd.thumb).toBeCloseTo(300, 5);

  const tinyThumb = overflow(8000, 360, 0, 200);
  expect(tinyThumb.thumb).toBe(24);
  expect(tinyThumb.scale).toBeGreaterThan(0);

  const zeroTrack = overflow(860, 360, 100, 0);
  expect(zeroTrack.thumb).toBe(0);
  expect(zeroTrack.scale).toBe(0);
});

test("editorial markdown table styles do not clip scroll hints and fade supports theme presets", () => {
  for (const palette of [WARM_ALABASTER_PALETTE, LIGHT_GLASS_PALETTE]) {
    const styles = createEditorialMarkdownStyles(palette);
    expect((styles.table as { overflow?: string }).overflow).toBeUndefined();
    expect((styles.table as { minWidth?: number }).minWidth).toBe(0);
    expect(tableFade(palette, "left").backgroundImage).toContain("linear-gradient(90deg");
    expect(tableFade(palette, "right").backgroundImage).toContain("linear-gradient(270deg");
  }
});

test("security & CommonMark regressions: double-quoted TSV formulas, invisible prefixes, negative %, and inline triple-backtick spans", () => {
  // Double-quoted formula payloads and unbalanced leading quotes must be neutralized
  expect(safeCell('"=SUM(A1:A2)"')).toBe('\'"=SUM(A1:A2)"');
  expect(safeCell('"+1+1"')).toBe('\'"+1+1"');
  expect(safeCell('"-1+cmd|\' /C calc\'!A0"')).toBe('\'"-1+cmd|\' /C calc\'!A0"');
  expect(safeCell(' "=1+1"')).toBe('\' "=1+1"');
  expect(safeCell('"Note')).toBe('\'"Note');

  // Invisible Unicode format prefixes must be neutralized
  expect(safeCell("\u2060=1+1")).toBe("'\u2060=1+1");
  expect(safeCell("\u200c=CMD()")).toBe("'\u200c=CMD()");

  // Negative percentage stays numeric while invalid double-decimal is neutralized
  expect(safeCell("-50%")).toBe("-50%");
  expect(isNumericCell("-.5")).toBe(true);
  expect(isNumericCell("-.5.5")).toBe(false);
  expect(safeCell("-.5.5")).toBe("'-.5.5");

  // Single-line inline triple-backtick code span must NOT swallow subsequent tables
  const mdWithInlineTicks = [
    "```inline_code```",
    "",
    "| Col1 | Col2 |",
    "| --- | --- |",
    "| A | B |",
  ].join("\n");
  const blocks = splitTables(mdWithInlineTicks);
  const tables = blocks.filter((b): b is TableSource => b.kind === "table");
  expect(tables.length).toBe(1);
  expect(tables[0]!.head).toEqual(["Col1", "Col2"]);
  expect(blocks.map((b) => b.rawMarkdown).join("")).toBe(mdWithInlineTicks);
});
