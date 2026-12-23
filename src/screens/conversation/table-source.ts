export type Alignment = "left" | "right" | "center" | undefined;

export interface TableSource {
  kind: "table";
  key: string;
  rawMarkdown: string;
  start: number;
  end: number;
  head: string[];
  rows: string[][];
  align: Alignment[];
  pending: boolean;
}

export interface MarkdownSegment {
  kind: "markdown";
  key: string;
  rawMarkdown: string;
}

export type MarkdownBlock = TableSource | MarkdownSegment;

/**
 * Split a single GFM table row into trimmed cell strings.
 * Only paired backtick code spans and backslash escapes protect `|`.
 * An unmatched backtick opener is treated as literal text.
 */
export function cellsOf(line: string): string[] | null {
  const s = line.trim();
  if (!s.includes("|")) return null;
  const cells: string[] = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") {
      i++;
    } else if (s[i] === "`") {
      const first = i;
      while (s[i + 1] === "`") i++;
      const ticks = s.slice(first, i + 1);
      let end = i + 1;
      while ((end = s.indexOf(ticks, end)) !== -1) {
        if (s[end + ticks.length] !== "`") {
          i = end + ticks.length - 1;
          break;
        }
        while (s[end] === "`") end++;
      }
    } else if (s[i] === "|") {
      if (i > 0) cells.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (!start) return null;
  if (start < s.length) cells.push(s.slice(start).trim());
  return cells;
}

function parseAlignment(cell: string): Alignment {
  if (cell.endsWith(":")) return cell.startsWith(":") ? "center" : "right";
  return cell.startsWith(":") ? "left" : undefined;
}

const OTHER_BLOCK = /^(?: {4}|\t| {0,3}(?:>|#{1,6}\s|(?:[-+*]|\d+[.)])\s|\[.*?\]:|~~~|```|\$\$))/;

/**
 * Split Markdown into alternating native prose blocks and top-level GFM tables.
 * Preserves verbatim source slices so `blocks.map(b => b.rawMarkdown).join("") === markdown`.
 * Skips fenced code blocks, `$$` math blocks, indented code, blockquotes, lists, and footnotes.
 */
export function splitTables(markdown: string, streaming = false): MarkdownBlock[] {
  const lines = markdown.split("\n");
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length + 1;
  }

  const blocks: MarkdownBlock[] = [];
  let from = 0;

  function pushProse(end: number) {
    if (end > from) {
      blocks.push({
        kind: "markdown",
        key: `md-${from}`,
        rawMarkdown: markdown.slice(from, end),
      });
    }
  }

  let fence: RegExp | undefined;
  let math = false;
  let nested = false;

  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (fence) {
      if (fence.test(line)) fence = undefined;
      continue;
    }
    if (math) {
      if (trimmed.endsWith("$$")) math = false;
      continue;
    }

    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch && (fenceMatch[1]![0] === "~" || !fenceMatch[2]!.includes("`"))) {
      const fenceRun = fenceMatch[1]!;
      fence = new RegExp(`^ {0,3}${fenceRun[0]}{${fenceRun.length},}\\s*$`);
      continue;
    }
    if (trimmed.startsWith("$$")) {
      math = !trimmed.slice(2).includes("$$");
      continue;
    }

    if (trimmed && !/^\s/.test(line)) nested = false;
    if (/^ {0,3}(?:[-+*]|\d+[.)]|\[\^.+?\]:)\s/.test(line)) nested = true;
    if (nested || OTHER_BLOCK.test(line) || !line.includes("|")) continue;

    const divider = lines[i + 1]!;
    if (!/^ {0,3}[:|\-][\s:|\-]*$/.test(divider)) continue;

    const head = cellsOf(line);
    const rules = cellsOf(divider);
    if (
      !head?.length ||
      !rules ||
      head.length !== rules.length ||
      !rules.every((cell) => /^:?-+:?$/.test(cell))
    ) {
      continue;
    }

    const rows: string[][] = [];
    let j = i + 2;
    for (; j < lines.length; j++) {
      const row = lines[j]!;
      if (OTHER_BLOCK.test(row)) break;
      const values = cellsOf(row);
      if (!values) break;
      rows.push(head.map((_, col) => values[col] ?? ""));
    }

    const start = offsets[i]!;
    const nextOffset = offsets[j] ?? markdown.length;
    const rawEnd =
      j < lines.length
        ? nextOffset - (lines[j - 1]!.endsWith("\r") ? 2 : 1)
        : markdown.length;

    pushProse(start);
    blocks.push({
      kind: "table",
      key: `table-${start}`,
      rawMarkdown: markdown.slice(start, rawEnd),
      start,
      end: rawEnd,
      head,
      rows,
      align: rules.map(parseAlignment),
      pending:
        streaming &&
        (j === lines.length || (j === lines.length - 1 && !lines[j]!.trim())),
    });
    from = rawEnd;
    i = j - 1;
  }

  pushProse(markdown.length);
  return blocks;
}
