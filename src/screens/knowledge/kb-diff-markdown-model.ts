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
  readonly hunkLabel?: string;
  readonly rawHeader?: string;
}

interface FenceState {
  readonly char: "`" | "~";
  readonly len: number;
  readonly info: string;
}

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/;
const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_RE = /^\s{0,3}(`{3,}|~{3,})\s*$/;
const META_PREFIXES = ["diff --git ", "index ", "--- ", "+++ ", "new file mode ", "old file mode ", "deleted file mode "];

const EMPTY_MODEL: MarkdownDiffModel = {
  blocks: [], hasChanges: false, isNewDocument: false, truncated: false,
  addedLines: 0, removedLines: 0, sourceKind: "empty",
};

function normalizeNewlines(raw: string): string {
  return raw.includes("\r") ? raw.replace(/\r\n?/g, "\n") : raw;
}

function isDiffMetaLine(line: string): boolean {
  return line === "\\ No newline at end of file" || META_PREFIXES.some((p) => line.startsWith(p));
}

function capUnifiedLines(rawDiff: string): { lines: string[]; truncated: boolean } {
  const normalized = normalizeNewlines(rawDiff);
  const byteTrunc = normalized.length > MAX_MD_DIFF_BYTES;
  const rawLines = (byteTrunc ? normalized.slice(0, MAX_MD_DIFF_BYTES) : normalized).split("\n");
  const truncated = byteTrunc || rawLines.length > MAX_MD_DIFF_LINES;
  return { lines: truncated ? rawLines.slice(0, MAX_MD_DIFF_LINES) : rawLines, truncated };
}

function matchFenceOpen(line: string): FenceState | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  const marker = m[1]!;
  const info = m[2] ?? "";
  const char = marker[0] as "`" | "~";
  if (char === "`" && info.includes("`")) return null;
  return { char, len: marker.length, info };
}

function isFenceClose(line: string, fence: FenceState): boolean {
  const m = FENCE_CLOSE_RE.exec(line);
  return Boolean(m && m[1]![0] === fence.char && m[1]!.length >= fence.len);
}

function formatHunkLabel(newStart: number, newCount: number, heading: string): string {
  const range = newCount > 1 ? `L${newStart}–L${newStart + newCount - 1}` : `L${newStart}`;
  const trimmed = heading.trim();
  return trimmed ? `${range} · ${trimmed}` : range;
}

/** Detect whether a raw string is a unified diff rather than plain Markdown content. */
export function looksLikeUnifiedDiff(raw: string): boolean {
  if (!raw) return false;
  const lines = normalizeNewlines(raw.length > 16_384 ? raw.slice(0, 16_384) : raw).split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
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
  const { lines, truncated } = capUnifiedLines(rawDiff);
  const rows: DiffLineRow[] = [];
  let oldLine = 1;
  let newLine = 1;
  let added = 0;
  let removed = 0;
  let seq = 0;

  for (const line of lines) {
    if (isDiffMetaLine(line)) continue;
    const hunk = HUNK_HEADER_RE.exec(line);
    if (hunk) {
      oldLine = Number.parseInt(hunk[1]!, 10) || 1;
      newLine = Number.parseInt(hunk[3]!, 10) || 1;
      rows.push({ id: `h-${seq++}`, kind: "context", oldLine: null, newLine: null, text: line });
    } else if (line.startsWith("+")) {
      rows.push({ id: `a-${seq++}`, kind: "add", oldLine: null, newLine: newLine++, text: line.slice(1) });
      added++;
    } else if (line.startsWith("-")) {
      rows.push({ id: `d-${seq++}`, kind: "del", oldLine: oldLine++, newLine: null, text: line.slice(1) });
      removed++;
    } else {
      const text = line.startsWith(" ") ? line.slice(1) : line;
      rows.push({ id: `c-${seq++}`, kind: "context", oldLine: oldLine++, newLine: newLine++, text });
    }
  }
  return { rows, added, removed, truncated };
}

function groupEntriesIntoBlocks(entries: readonly ParsedEntry[]): readonly MarkdownDiffBlock[] {
  const blocks: MarkdownDiffBlock[] = [];
  let seq = 0;
  let activeFence: FenceState | null = null;
  let runKind: "context" | "added" | "removed" | null = null;
  let runLines: string[] = [];
  let runStartFence: FenceState | null = null;

  const flushRun = () => {
    if (!runKind || runLines.length === 0) {
      runKind = null; runLines = []; runStartFence = null;
      return;
    }
    const startFence = runStartFence;
    const endFence = activeFence;
    const singleOpener = !startFence && endFence !== null && runLines.length === 1 && matchFenceOpen(runLines[0]!) !== null;
    const singleCloser = startFence !== null && !endFence && runLines.length === 1 && isFenceClose(runLines[0]!, startFence);
    const blankOnly = !startFence && !endFence && runLines.every((l) => l.trim().length === 0);

    if (!singleOpener && !singleCloser && !blankOnly) {
      const mdLines = [...runLines];
      if (startFence) mdLines.unshift(`${startFence.char.repeat(startFence.len)}${startFence.info}`);
      if (endFence) mdLines.push(endFence.char.repeat(endFence.len));
      blocks.push({ id: `${runKind}-${seq++}`, kind: runKind, markdown: mdLines.join("\n") });
    }
    runKind = null; runLines = []; runStartFence = null;
  };

  for (const entry of entries) {
    if (entry.kind === "hunk") {
      flushRun();
      activeFence = null;
      blocks.push({ id: `hunk-${seq++}`, kind: "hunk", markdown: "", hunkLabel: entry.hunkLabel, rawHeader: entry.rawHeader });
      continue;
    }
    if (runKind !== entry.kind) {
      flushRun();
      runKind = entry.kind;
      runStartFence = activeFence;
    }
    runLines.push(entry.text);
    if (activeFence === null) {
      activeFence = matchFenceOpen(entry.text);
    } else if (isFenceClose(entry.text, activeFence)) {
      activeFence = null;
    }
  }
  flushRun();
  return blocks;
}

/** Parse a unified diff string into fence-safe semantic Markdown blocks. */
export function parseUnifiedDiffToMarkdownBlocks(rawDiff: string): MarkdownDiffModel {
  if (!rawDiff || rawDiff.trim().length === 0) return EMPTY_MODEL;
  const { lines, truncated } = capUnifiedLines(rawDiff);
  const entries: ParsedEntry[] = [];
  let addedLines = 0;
  let removedLines = 0;

  for (const line of lines) {
    if (isDiffMetaLine(line)) continue;
    const hunk = HUNK_HEADER_RE.exec(line);
    if (hunk) {
      const newStart = Number.parseInt(hunk[3]!, 10) || 1;
      const newCount = hunk[4] !== undefined ? Number.parseInt(hunk[4], 10) : 1;
      entries.push({ kind: "hunk", text: "", hunkLabel: formatHunkLabel(newStart, newCount, hunk[5] ?? ""), rawHeader: line });
    } else if (line.startsWith("+")) {
      entries.push({ kind: "added", text: line.slice(1) });
      addedLines++;
    } else if (line.startsWith("-")) {
      entries.push({ kind: "removed", text: line.slice(1) });
      removedLines++;
    } else {
      entries.push({ kind: "context", text: line.startsWith(" ") ? line.slice(1) : line });
    }
  }

  const blocks = groupEntriesIntoBlocks(entries);
  return {
    blocks, hasChanges: truncated || addedLines > 0 || removedLines > 0 || blocks.length > 0,
    isNewDocument: false, truncated, addedLines, removedLines, sourceKind: "unified-diff",
  };
}

/** Build a semantic Markdown diff model from `(before, after)` text or a raw unified diff. */
export function buildMarkdownDiffModel(before: string, after: string): MarkdownDiffModel {
  if (before === after || (before.trim().length === 0 && after.trim().length === 0)) return EMPTY_MODEL;
  if (before.length + after.length > MAX_MD_DIFF_BYTES) {
    const isNew = before.trim().length === 0;
    return { blocks: [], hasChanges: true, isNewDocument: isNew, truncated: true, addedLines: 0, removedLines: 0, sourceKind: isNew ? "new-doc" : "line-diff" };
  }
  if (before.trim().length === 0 && after.trim().length > 0) {
    if (looksLikeUnifiedDiff(after)) return parseUnifiedDiffToMarkdownBlocks(after);
    const lines = normalizeNewlines(after).split("\n");
    const truncated = lines.length > MAX_MD_DIFF_LINES;
    const capped = truncated ? lines.slice(0, MAX_MD_DIFF_LINES) : lines;
    return {
      blocks: groupEntriesIntoBlocks(capped.map((text) => ({ kind: "added" as const, text }))),
      hasChanges: true, isNewDocument: true, truncated, addedLines: lines.length, removedLines: 0, sourceKind: "new-doc",
    };
  }
  const diff = computeLineDiff(before, after);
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
