import {
  TextView,
  type MarkdownOptions,
  type TextViewBlock,
  type TextViewDocument,
  type TextViewInline,
  type TextViewRange,
} from "nsh/base";
import type { ArtifactComment } from "../client";

export interface HighlightSpan {
  readonly start: number;
  readonly end: number;
  readonly color: string;
}

const DEFAULT_MD_OPTIONS: MarkdownOptions = { math: true, alerts: true, links: true, html: false, images: false };

/**
 * Linear-time (O(N), ReDoS-free) inline Markdown delimiter stripper so source-captured
 * quotes still match rendered plain text without regex backtracking.
 */
export function stripInlineMarkdownMarkers(raw: string, depth = 0): string {
  if (!raw || depth > 4) return raw;
  let out = "", i = 0, noLink = false, noParen = false;
  const n = raw.length;
  const noSingle: Record<string, boolean> = { "*": false, _: false };
  const noDouble: Record<string, boolean> = { "**": false, __: false, "~~": false };
  const noTicks = new Set<number>();

  while (i < n) {
    const ch = raw[i]!;
    if (!noLink && !noParen && ((ch === "!" && raw[i + 1] === "[") || ch === "[")) {
      const start = ch === "!" ? i + 1 : i;
      const closeLink = raw.indexOf("](", start + 1);
      if (closeLink < 0) noLink = true;
      else {
        const closeParen = raw.indexOf(")", closeLink + 2);
        if (closeParen < 0) noParen = true;
        else { out += stripInlineMarkdownMarkers(raw.slice(start + 1, closeLink), depth + 1); i = closeParen + 1; continue; }
      }
      out += ch; i += 1; continue;
    }
    if (ch === "`") {
      let run = 1;
      while (i + run < n && raw[i + run] === "`") run += 1;
      const delim = raw.slice(i, i + run);
      if (!noTicks.has(run)) {
        const close = raw.indexOf(delim, i + run);
        if (close > i + run) { out += raw.slice(i + run, close); i = close + run; continue; }
        noTicks.add(run);
      }
      out += delim; i += run; continue;
    }
    if ((ch === "*" || ch === "_" || ch === "~") && raw[i + 1] === ch) {
      const delim = ch + ch;
      if (!noDouble[delim]) {
        const close = raw.indexOf(delim, i + 2);
        if (close > i + 2) { out += stripInlineMarkdownMarkers(raw.slice(i + 2, close), depth + 1); i = close + 2; continue; }
        noDouble[delim] = true;
      }
      out += delim; i += 2; continue;
    }
    if ((ch === "*" || ch === "_") && !noSingle[ch]) {
      const prev = i > 0 ? raw[i - 1]! : "", next = raw[i + 1] ?? "";
      const prevOk = !prev || (prev !== "*" && prev !== "_" && (ch === "*" || !/[A-Za-z0-9]/.test(prev)));
      if (prevOk && next && !/\s/.test(next) && next !== ch) {
        let close = raw.indexOf(ch, i + 1), found = -1;
        while (close > i + 1) {
          const before = raw[close - 1]!, after = raw[close + 1] ?? "";
          if (!/\s/.test(before) && after !== ch && (ch === "*" || !/[A-Za-z0-9]/.test(after))) { found = close; break; }
          close = raw.indexOf(ch, close + 1);
        }
        if (found > i + 1) { out += stripInlineMarkdownMarkers(raw.slice(i + 1, found), depth + 1); i = found + 1; continue; }
        noSingle[ch] = true;
      }
      out += ch; i += 1; continue;
    }
    out += ch; i += 1;
  }
  return out;
}

function collapseWhitespaceWithMap(text: string): { readonly norm: string; readonly toOrig: number[] } {
  let norm = "", inWs = false;
  const toOrig: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v" || ch === "\u00a0") {
      if (norm.length > 0 && !inWs) { norm += " "; toOrig.push(i); }
      inWs = true;
    } else { norm += ch; toOrig.push(i); inWs = false; }
  }
  if (norm.endsWith(" ")) { norm = norm.slice(0, -1); toOrig.pop(); }
  return { norm, toOrig };
}

function findWhitespaceFlexibleRange(haystack: string, needle: string): TextViewRange | null {
  const normNeedle = needle.trim().replace(/\s+/g, " ");
  if (!normNeedle) return null;
  const { norm, toOrig } = collapseWhitespaceWithMap(haystack);
  const idx = norm.indexOf(normNeedle);
  if (idx < 0) return null;
  const start = toOrig[idx], endPrev = toOrig[idx + normNeedle.length - 1];
  return start !== undefined && endPrev !== undefined ? { start, end: endPrev + 1 } : null;
}

/** Resolves a single active comment anchor into a continuous `[start, end)` range in rendered plain text. */
export function resolveCommentRangeInPlainText(
  plainText: string,
  comment: ArtifactComment,
): TextViewRange | null {
  if (!plainText || comment.status === "outdated" || comment.archivedHistory) return null;
  const { startOffset, endOffset, exact, prefix, suffix } = comment.anchor;

  if (
    Number.isInteger(startOffset) && Number.isInteger(endOffset) &&
    startOffset! >= 0 && endOffset! > startOffset! && endOffset! <= plainText.length
  ) {
    const span = plainText.slice(startOffset, endOffset);
    if (!exact || span === exact || (span.length > exact.length && span.replace(/\0/g, "").startsWith(exact))) {
      return { start: startOffset!, end: endOffset! };
    }
  }
  if (!exact || exact.length === 0) return null;

  const tryMatch = (candidate: string, pfx?: string, sfx?: string): TextViewRange | null => {
    if (!candidate) return null;
    if (pfx || sfx) {
      const contextual = `${pfx ?? ""}${candidate}${sfx ?? ""}`;
      if (contextual.length > candidate.length) {
        const ctxIdx = plainText.indexOf(contextual);
        if (ctxIdx >= 0) return { start: ctxIdx + (pfx?.length ?? 0), end: ctxIdx + (pfx?.length ?? 0) + candidate.length };
      }
    }
    const idx = plainText.indexOf(candidate);
    return idx >= 0 ? { start: idx, end: idx + candidate.length } : findWhitespaceFlexibleRange(plainText, candidate);
  };

  const direct = tryMatch(exact, prefix, suffix);
  if (direct) return direct;

  const stripped = stripInlineMarkdownMarkers(exact);
  if (stripped && stripped !== exact) {
    return tryMatch(
      stripped,
      prefix ? stripInlineMarkdownMarkers(prefix) : undefined,
      suffix ? stripInlineMarkdownMarkers(suffix) : undefined,
    );
  }
  return null;
}

/** Extracts plain text from an inline AST array in reading order (matching `TextView.plainText`). */
export function extractInlinePlainText(nodes: readonly TextViewInline[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text" || node.type === "keyboard") out += node.text;
    else if (node.type === "code") out += node.code;
    else if (node.type === "break") out += "\n";
    else if (node.type === "math") out += node.tex;
    else if (node.type === "image") out += node.alt ?? "";
    else if (node.type === "footnoteReference") out += `[${node.index}]`;
    else if ("content" in node && Array.isArray(node.content)) out += extractInlinePlainText(node.content);
    else if (node.type === "custom" && typeof node.text === "string") out += node.text;
  }
  return out;
}

function splitLeafBySpans(
  text: string,
  baseOffset: number,
  spans: readonly HighlightSpan[],
  makeLeaf: (slice: string) => TextViewInline,
): TextViewInline[] {
  const endOffset = baseOffset + text.length;
  const overlapping = spans.filter((s) => s.end > baseOffset && s.start < endOffset);
  if (overlapping.length === 0) return [makeLeaf(text)];

  const cuts = new Set<number>([baseOffset, endOffset]);
  for (const s of overlapping) {
    cuts.add(Math.max(baseOffset, s.start));
    cuts.add(Math.min(endOffset, s.end));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: TextViewInline[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (b <= a) continue;
    let color: string | null = null;
    for (const s of overlapping) if (s.start <= a && s.end >= b) color = s.color;
    const leaf = makeLeaf(text.slice(a - baseOffset, b - baseOffset));
    out.push(color ? { type: "highlight", color, content: [leaf] } : leaf);
  }
  return out;
}

function applySpansToInlines(
  nodes: readonly TextViewInline[],
  startOffset: number,
  spans: readonly HighlightSpan[],
): { readonly nodes: TextViewInline[]; readonly nextOffset: number } {
  let cursor = startOffset;
  const out: TextViewInline[] = [];
  for (const node of nodes) {
    if (node.type === "text") {
      out.push(...splitLeafBySpans(node.text, cursor, spans, (t) => ({ type: "text", text: t })));
      cursor += node.text.length;
    } else if (node.type === "code") {
      out.push(...splitLeafBySpans(node.code, cursor, spans, (c) => ({ type: "code", code: c })));
      cursor += node.code.length;
    } else if (node.type === "keyboard") {
      out.push(...splitLeafBySpans(node.text, cursor, spans, (t) => ({ type: "keyboard", text: t })));
      cursor += node.text.length;
    } else if (node.type === "break") {
      out.push(node);
      cursor += 1;
    } else if (node.type === "math") {
      out.push(node);
      cursor += node.tex.length;
    } else if (node.type === "image") {
      out.push(node);
      cursor += (node.alt ?? "").length;
    } else if (node.type === "footnoteReference") {
      out.push(node);
      cursor += `[${node.index}]`.length;
    } else if ("content" in node && Array.isArray(node.content)) {
      const res = applySpansToInlines(node.content, cursor, spans);
      cursor = res.nextOffset;
      out.push({ ...node, content: res.nodes } as TextViewInline);
    } else if (node.type === "custom" && typeof node.text === "string") {
      out.push(node);
      cursor += node.text.length;
    } else {
      out.push(node);
    }
  }
  return { nodes: out, nextOffset: cursor };
}

/**
 * Applies character-offset highlight spans directly onto a parsed `TextViewDocument` AST,
 * splitting cleanly across inline boundaries (`<strong>`, `<em>`, `<code>`, `<a>`, etc.)
 * while preserving `TextView.plainText(doc)` character-for-character.
 */
export function applyHighlightRangesToDocument(
  doc: TextViewDocument,
  plainText: string,
  spans: readonly HighlightSpan[],
): TextViewDocument {
  if (spans.length === 0 || !plainText) return doc;
  let cursor = 0;

  const transformInlines = (inlines: readonly TextViewInline[]): TextViewInline[] => {
    const seg = extractInlinePlainText(inlines);
    if (!seg) return [...inlines];
    const idx = plainText.indexOf(seg, cursor);
    if (idx < 0) return [...inlines];
    cursor = idx + seg.length;
    const relevant = spans.filter((s) => s.end > idx && s.start < cursor);
    return relevant.length === 0 ? [...inlines] : applySpansToInlines(inlines, idx, relevant).nodes;
  };

  const transformBlocks = (blocks: readonly TextViewBlock[]): TextViewBlock[] =>
    blocks.map((block): TextViewBlock => {
      if (block.type === "paragraph" || block.type === "heading") return { ...block, content: transformInlines(block.content) };
      if (block.type === "blockquote") return { ...block, children: transformBlocks(block.children) };
      if (block.type === "list") return { ...block, items: block.items.map((item) => ({ ...item, children: transformBlocks(item.children) })) };
      if (block.type === "table") {
        return {
          ...block,
          head: block.head.map((cell) => ({ ...cell, content: transformInlines(cell.content) })),
          rows: block.rows?.map((row) => row.map((cell) => ({ ...cell, content: transformInlines(cell.content) }))),
        };
      }
      if (block.type === "details") return { ...block, summary: transformInlines(block.summary), children: transformBlocks(block.children) };
      if (block.type === "codeBlock") { const idx = plainText.indexOf(block.code, cursor); if (idx >= 0) cursor = idx + block.code.length; }
      else if (block.type === "math") { const idx = plainText.indexOf(block.tex, cursor); if (idx >= 0) cursor = idx + block.tex.length; }
      return block;
    });

  return {
    ...doc,
    blocks: transformBlocks(doc.blocks),
    ...(doc.footnotes ? { footnotes: doc.footnotes.map((fn) => ({ ...fn, children: transformBlocks(fn.children) })) } : {}),
  };
}

/** Extracts rendered plain text from Markdown via `TextView.parse` / `TextView.plainText`. */
export function extractMarkdownPlainText(markdown: string, parseOptions?: MarkdownOptions): string {
  try {
    if (typeof TextView.parse === "function" && typeof TextView.plainText === "function") {
      return TextView.plainText(TextView.parse(markdown, { ...DEFAULT_MD_OPTIONS, ...parseOptions }));
    }
  } catch { /* fallback */ }
  return markdown;
}

/** Parses Markdown and injects persistent comment highlight spans across inline tags. */
export function buildHighlightedMarkdownDocument(
  markdown: string,
  comments: readonly ArtifactComment[],
  opts: {
    readonly activeCommentId?: string | null;
    readonly highlightColor: string;
    readonly activeHighlightColor: string;
    readonly parseOptions?: MarkdownOptions;
  },
): { readonly doc: TextViewDocument | null; readonly plainText: string } {
  try {
    if (typeof TextView.parse !== "function" || typeof TextView.plainText !== "function") {
      return { doc: null, plainText: markdown };
    }
    const parsed = TextView.parse(markdown, { ...DEFAULT_MD_OPTIONS, ...opts.parseOptions });
    const plainText = TextView.plainText(parsed);
    const normalSpans: HighlightSpan[] = [];
    const activeSpans: HighlightSpan[] = [];
    for (const c of comments) {
      const range = resolveCommentRangeInPlainText(plainText, c);
      if (!range) continue;
      const isActive = Boolean(opts.activeCommentId && c.id === opts.activeCommentId);
      (isActive ? activeSpans : normalSpans).push({
        start: range.start,
        end: range.end,
        color: isActive ? opts.activeHighlightColor : opts.highlightColor,
      });
    }
    return { doc: applyHighlightRangesToDocument(parsed, plainText, [...normalSpans, ...activeSpans]), plainText };
  } catch {
    return { doc: null, plainText: markdown };
  }
}
