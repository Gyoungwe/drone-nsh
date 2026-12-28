import { cellsOf } from "../conversation/table-source";
import { computeLineDiff, type DiffLineRow } from "./DiffPreviewCard";

export const MAX_MD_DIFF_LINES = 2000;
export const MAX_MD_DIFF_BYTES = 256 * 1024;

export type MarkdownDiffBlockKind = "context" | "added" | "removed" | "hunk";

export interface MarkdownDiffBlock {
  readonly id: string;
  readonly kind: MarkdownDiffBlockKind;
  readonly markdown: string;
  readonly hunkLabel?: string;
  readonly rawHeader?: string;
}

export interface MarkdownDiffModel {
  readonly blocks: readonly MarkdownDiffBlock[];
  readonly hasChanges: boolean;
  readonly isNewDocument: boolean;
  readonly truncated: boolean;
  readonly addedLines: number;
  readonly removedLines: number;
  readonly sourceKind: "empty" | "new-doc" | "unified-diff" | "line-diff";
}

interface ParsedEntry {
  readonly kind: MarkdownDiffBlockKind;
  readonly text: string;
  readonly oldLine?: number | null;
  readonly newLine?: number | null;
  readonly hunkLabel?: string;
  readonly rawHeader?: string;
}

interface FenceState { readonly char: "`" | "~"; readonly len: number; readonly info: string; }
interface TableHeaderState { readonly header: string; readonly separator: string; readonly cols: number; }
interface TableStreamState { table: TableHeaderState | null; pendingHeader: string | null; }

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const TABLE_SEP_RE = /^ {0,3}[:|\-][\s:|\-]*$/;
const OTHER_MD_BLOCK_RE = /^(?: {4}|\t| {0,3}(?:>|#{1,6}\s|(?:[-+*]|\d+[.)])\s|~~~|```|\$\$))/;
const NESTED_LIST_RE = /^( {4,})(?:[-*+]|\d+[.)])\s/;
const PREAMBLE_META_PREFIXES = [
  "diff --git ", "index ", "--- ", "+++ ", "new file mode ", "old file mode ",
  "deleted file mode ", "new mode ", "old mode ", "similarity index ",
  "dissimilarity index ", "rename from ", "rename to ", "copy from ", "copy to ",
  "Binary files ", "GIT binary patch",
];

const EMPTY_MODEL: MarkdownDiffModel = {
  blocks: [], hasChanges: false, isNewDocument: false, truncated: false,
  addedLines: 0, removedLines: 0, sourceKind: "empty",
};

function normalizeNewlines(raw: string): string {
  return raw.includes("\r") ? raw.replace(/\r\n?/g, "\n") : raw;
}

function capUnifiedLines(rawDiff: string): { lines: string[]; truncated: boolean } {
  const byteTrunc = rawDiff.length > MAX_MD_DIFF_BYTES;
  const rawLines = normalizeNewlines(byteTrunc ? rawDiff.slice(0, MAX_MD_DIFF_BYTES) : rawDiff).split("\n");
  if (!byteTrunc && rawLines.length > 0 && rawLines[rawLines.length - 1] === "") rawLines.pop();
  const truncated = byteTrunc || rawLines.length > MAX_MD_DIFF_LINES;
  return { lines: truncated ? rawLines.slice(0, MAX_MD_DIFF_LINES) : rawLines, truncated };
}

function matchFenceOpen(line: string): FenceState | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  const marker = m[1]!;
  const info = m[2] ?? "";
  const char = marker[0] as "`" | "~";
  return char === "`" && info.includes("`") ? null : { char, len: marker.length, info };
}

function isFenceClose(line: string, fence: FenceState): boolean {
  const m = FENCE_CLOSE_RE.exec(line);
  return Boolean(m && m[1]![0] === fence.char && m[1]!.length >= fence.len);
}

function stepFence(current: FenceState | null, line: string): FenceState | null {
  return current === null ? matchFenceOpen(line) : isFenceClose(line, current) ? null : current;
}

function isTableRowLine(line: string): boolean {
  return Boolean(line.trim()) && !OTHER_MD_BLOCK_RE.test(line) && cellsOf(line) !== null;
}

function matchTableHeader(headerLine: string, sepLine: string): TableHeaderState | null {
  if (!isTableRowLine(headerLine) || !TABLE_SEP_RE.test(sepLine)) return null;
  const head = cellsOf(headerLine);
  const sep = cellsOf(sepLine);
  if (!head || !sep || head.length !== sep.length || !sep.every((c) => /^:?-+:?$/.test(c))) return null;
  return { header: headerLine, separator: sepLine, cols: head.length };
}

function formatHunkLabel(newStart: number, newCount: number, heading: string): string {
  const range = newCount > 1 ? `L${newStart}–L${newStart + newCount - 1}` : `L${newStart}`;
  const trimmed = heading.trim();
  return trimmed ? `${range} · ${trimmed}` : range;
}

function isPreambleMetaLine(line: string): boolean {
  return PREAMBLE_META_PREFIXES.some((p) => line.startsWith(p));
}

function isMultiFileHeaderAt(lines: readonly string[], idx: number): boolean {
  return Boolean(lines[idx]?.startsWith("--- ") && lines[idx + 1]?.startsWith("+++ ") && idx + 2 < lines.length && HUNK_HEADER_RE.test(lines[idx + 2]!));
}

function scanUnifiedDiff(rawDiff: string) {
  const { lines, truncated } = capUnifiedLines(rawDiff);
  const entries: ParsedEntry[] = [];
  let oldLine = 1, newLine = 1, added = 0, removed = 0, inHunk = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line === "\\ No newline at end of file") continue;
    if (line.startsWith("diff --git ") || line.startsWith("Binary files ")) { inHunk = false; continue; }
    if (!inHunk && isPreambleMetaLine(line)) continue;
    if (inHunk && isMultiFileHeaderAt(lines, i)) { inHunk = false; i += 1; continue; }
    const hunk = HUNK_HEADER_RE.exec(line);
    if (hunk) {
      inHunk = true;
      oldLine = Number.parseInt(hunk[1]!, 10) || 1;
      newLine = Number.parseInt(hunk[3]!, 10) || 1;
      const newCount = hunk[4] !== undefined ? Number.parseInt(hunk[4], 10) : 1;
      entries.push({ kind: "hunk", text: line, oldLine: null, newLine: null, hunkLabel: formatHunkLabel(newLine, newCount, hunk[5] ?? ""), rawHeader: line });
    } else if (line.startsWith("+")) {
      entries.push({ kind: "added", text: line.slice(1), oldLine: null, newLine: newLine++ });
      added++;
    } else if (line.startsWith("-")) {
      entries.push({ kind: "removed", text: line.slice(1), oldLine: oldLine++, newLine: null });
      removed++;
    } else if (inHunk || line.startsWith(" ")) {
      entries.push({ kind: "context", text: line.startsWith(" ") ? line.slice(1) : line, oldLine: oldLine++, newLine: newLine++ });
    }
  }
  return { entries, added, removed, truncated };
}

/** Detect whether a raw string is a unified diff rather than plain Markdown content. */
export function looksLikeUnifiedDiff(raw: string): boolean {
  if (!raw) return false;
  const lines = normalizeNewlines(raw.length > 16_384 ? raw.slice(0, 16_384) : raw).split("\n");
  let fence: FenceState | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (fence !== null) {
      if (isFenceClose(line, fence)) fence = null;
      continue;
    }
    const opened = matchFenceOpen(line);
    if (opened) { fence = opened; continue; }
    if (line.startsWith("diff --git ") || HUNK_HEADER_RE.test(line)) return true;
    if (line.startsWith("--- ") && i + 1 < lines.length && lines[i + 1]!.startsWith("+++ ")) return true;
  }
  return false;
}

/** Convert a raw unified diff string into line rows for the Raw Diff view. */
export function parseUnifiedDiffRows(rawDiff: string): {
  readonly rows: readonly DiffLineRow[];
  readonly added: number;
  readonly removed: number;
  readonly truncated: boolean;
} {
  const { entries, added, removed, truncated } = scanUnifiedDiff(rawDiff);
  const rows: DiffLineRow[] = entries.map((e, seq) => ({
    id: `${e.kind[0]}-${seq}`,
    kind: e.kind === "added" ? "add" : e.kind === "removed" ? "del" : "context",
    oldLine: e.oldLine ?? null,
    newLine: e.newLine ?? null,
    text: e.text,
  }));
  return { rows, added, removed, truncated };
}

function dedentNestedListBlock(lines: string[]): string[] {
  const firstNonEmpty = lines.find((l) => l.trim().length > 0);
  if (!firstNonEmpty || !NESTED_LIST_RE.test(firstNonEmpty)) return lines;
  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const indent = line.length - line.trimStart().length;
    if (indent < minIndent) minIndent = indent;
  }
  if (!Number.isFinite(minIndent) || minIndent < 4) return lines;
  return lines.map((l) => (l.trim().length === 0 ? l : l.slice(minIndent)));
}

function updateTableStream(state: TableStreamState, line: string, inFence: boolean): void {
  if (inFence) { state.table = null; state.pendingHeader = null; return; }
  if (state.pendingHeader !== null) {
    const matched = matchTableHeader(state.pendingHeader, line);
    if (matched) { state.table = matched; state.pendingHeader = null; return; }
    state.pendingHeader = null;
  }
  if (state.table !== null) {
    if (isTableRowLine(line)) return;
    state.table = null;
  }
  if (isTableRowLine(line)) state.pendingHeader = line;
}

function groupEntriesIntoBlocks(entries: readonly ParsedEntry[]): readonly MarkdownDiffBlock[] {
  const blocks: MarkdownDiffBlock[] = [];
  let seq = 0, oldFence: FenceState | null = null, newFence: FenceState | null = null;
  const oldTable: TableStreamState = { table: null, pendingHeader: null };
  const newTable: TableStreamState = { table: null, pendingHeader: null };
  let runKind: "context" | "added" | "removed" | null = null;
  let runLines: string[] = [];
  let runStartFence: FenceState | null = null, runStartTable: TableHeaderState | null = null;
  let runClosedAtStart = false, runOpenedAtEnd = false;

  const fenceOf = (k: "context" | "added" | "removed") => (k === "removed" ? oldFence : newFence);
  const tableOf = (k: "context" | "added" | "removed") => (k === "removed" ? oldTable.table : newTable.table);

  const flushRun = (nextEntry?: ParsedEntry) => {
    if (!runKind || runLines.length === 0) {
      runKind = null; runLines = []; runStartFence = null; runStartTable = null;
      runClosedAtStart = false; runOpenedAtEnd = false;
      return;
    }
    const kind = runKind;
    let startFence = runStartFence;
    let endFence = fenceOf(kind);
    let mdLines = [...runLines];

    if (runClosedAtStart && mdLines.length > 0) { mdLines.shift(); startFence = null; }
    if (runOpenedAtEnd && mdLines.length > 0) { mdLines.pop(); endFence = null; }
    if (
      kind === "context" && !startFence && !endFence && mdLines.length >= 2 &&
      nextEntry && (nextEntry.kind === "added" || nextEntry.kind === "removed") &&
      isTableRowLine(nextEntry.text) &&
      matchTableHeader(mdLines[mdLines.length - 2]!, mdLines[mdLines.length - 1]!) !== null
    ) {
      mdLines = mdLines.slice(0, -2);
    }

    const blankOnly = !startFence && !endFence && mdLines.every((l) => l.trim().length === 0);
    if (mdLines.length > 0 && !blankOnly) {
      if (startFence) mdLines.unshift(`${startFence.char.repeat(startFence.len)}${startFence.info}`);
      if (endFence) mdLines.push(endFence.char.repeat(endFence.len));
      if (!startFence && !endFence) {
        const startsWithOwnTable = mdLines.length >= 2 && matchTableHeader(mdLines[0]!, mdLines[1]!) !== null;
        if (runStartTable && isTableRowLine(mdLines[0]!) && !startsWithOwnTable) {
          mdLines.unshift(runStartTable.header, runStartTable.separator);
        } else {
          mdLines = dedentNestedListBlock(mdLines);
        }
      }
      blocks.push({ id: `${kind}-${seq++}`, kind, markdown: mdLines.join("\n") });
    }
    runKind = null; runLines = []; runStartFence = null; runStartTable = null;
    runClosedAtStart = false; runOpenedAtEnd = false;
  };

  for (const entry of entries) {
    if (entry.kind === "hunk") {
      flushRun(entry);
      oldFence = null; newFence = null;
      oldTable.table = null; oldTable.pendingHeader = null;
      newTable.table = null; newTable.pendingHeader = null;
      blocks.push({ id: `hunk-${seq++}`, kind: "hunk", markdown: "", hunkLabel: entry.hunkLabel, rawHeader: entry.rawHeader });
      continue;
    }
    if (runKind !== entry.kind) {
      flushRun(entry);
      runKind = entry.kind;
      runStartFence = fenceOf(entry.kind);
      runStartTable = runStartFence === null ? tableOf(entry.kind) : null;
    }
    const prevFence = fenceOf(entry.kind);
    runLines.push(entry.text);
    if (entry.kind === "removed") {
      oldFence = stepFence(oldFence, entry.text);
      updateTableStream(oldTable, entry.text, oldFence !== null);
    } else if (entry.kind === "added") {
      newFence = stepFence(newFence, entry.text);
      updateTableStream(newTable, entry.text, newFence !== null);
    } else {
      oldFence = stepFence(oldFence, entry.text);
      newFence = stepFence(newFence, entry.text);
      updateTableStream(oldTable, entry.text, oldFence !== null);
      updateTableStream(newTable, entry.text, newFence !== null);
    }
    const nextFence = fenceOf(entry.kind);
    if (runLines.length === 1) runClosedAtStart = prevFence !== null && nextFence === null;
    runOpenedAtEnd = prevFence === null && nextFence !== null;
  }
  flushRun();
  return blocks;
}

/** Parse a unified diff string into fence-safe semantic Markdown blocks. */
export function parseUnifiedDiffToMarkdownBlocks(rawDiff: string): MarkdownDiffModel {
  if (!rawDiff || rawDiff.trim().length === 0) return EMPTY_MODEL;
  const { entries, added, removed, truncated } = scanUnifiedDiff(rawDiff);
  const blocks = groupEntriesIntoBlocks(entries);
  return {
    blocks, hasChanges: truncated || added > 0 || removed > 0 || blocks.length > 0,
    isNewDocument: false, truncated, addedLines: added, removedLines: removed, sourceKind: "unified-diff",
  };
}

/** Build a semantic Markdown diff model from `(before, after)` text or a raw unified diff. */
export function buildMarkdownDiffModel(before: string, after: string): MarkdownDiffModel {
  if (before === after) return EMPTY_MODEL;
  if (before.length + after.length > MAX_MD_DIFF_BYTES) {
    const isNew = before.trim().length === 0;
    return { blocks: [], hasChanges: true, isNewDocument: isNew, truncated: true, addedLines: 0, removedLines: 0, sourceKind: isNew ? "new-doc" : "line-diff" };
  }
  const normBefore = normalizeNewlines(before);
  const normAfter = normalizeNewlines(after);
  if (normBefore === normAfter) return EMPTY_MODEL;
  if (normBefore.trim().length === 0 && normAfter.trim().length === 0) {
    const diff = computeLineDiff(normBefore, normAfter);
    return { blocks: [], hasChanges: true, isNewDocument: false, truncated: Boolean(diff.truncated), addedLines: diff.added, removedLines: diff.removed, sourceKind: "line-diff" };
  }
  if (normBefore.trim().length === 0 && normAfter.trim().length > 0) {
    if (looksLikeUnifiedDiff(normAfter)) return parseUnifiedDiffToMarkdownBlocks(normAfter);
    const lines = normAfter.split("\n");
    const truncated = lines.length > MAX_MD_DIFF_LINES;
    const capped = truncated ? lines.slice(0, MAX_MD_DIFF_LINES) : lines;
    return {
      blocks: groupEntriesIntoBlocks(capped.map((text) => ({ kind: "added" as const, text }))),
      hasChanges: true, isNewDocument: true, truncated, addedLines: lines.length, removedLines: 0, sourceKind: "new-doc",
    };
  }
  const diff = computeLineDiff(normBefore, normAfter);
  if (diff.truncated) {
    return { blocks: [], hasChanges: true, isNewDocument: false, truncated: true, addedLines: diff.added, removedLines: diff.removed, sourceKind: "line-diff" };
  }
  const entries: ParsedEntry[] = diff.rows.map((r) => ({
    kind: r.kind === "add" ? "added" : r.kind === "del" ? "removed" : "context",
    text: r.text,
  }));
  return {
    blocks: groupEntriesIntoBlocks(entries),
    hasChanges: diff.added > 0 || diff.removed > 0,
    isNewDocument: false, truncated: false, addedLines: diff.added, removedLines: diff.removed, sourceKind: "line-diff",
  };
}
