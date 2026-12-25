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

const DEFAULT_MD_OPTIONS: MarkdownOptions = { math: true, alerts: true, links: true };

/** Strips common inline Markdown delimiters so source-captured quotes still match rendered plain text. */
export function stripInlineMarkdownMarkers(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__|~~)(.*?)\1/g, "$2")
    .replace(/(^|[^*_])([*_])([^\s*_](?:.*?[^\s*_])?)\2(?=[^*_]|$)/g, "$1$3");
}

function findWhitespaceFlexibleRange(haystack: string, needle: string): TextViewRange | null {
  const trimmed = needle.trim();
  if (!trimmed) return null;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const m = new RegExp(escaped).exec(haystack);
  return m && m.index >= 0 && m[0].length > 0 ? { start: m.index, end: m.index + m[0].length } : null;
}

/** Resolves a single active comment anchor into a continuous `[start, end)` range in rendered plain text. */
export function resolveCommentRangeInPlainText(
  plainText: string,
  comment: ArtifactComment,
): TextViewRange | null {
  if (!plainText || comment.status === "outdated") return null;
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

/** Extracts plain text from an inline AST array in reading order. */
export function extractInlinePlainText(nodes: readonly TextViewInline[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text" || node.type === "keyboard") out += node.text;
    else if (node.type === "code") out += node.code;
    else if (node.type === "break") out += "\n";
    else if (node.type === "math") out += node.tex;
    else if (node.type === "image") out += node.alt ?? "";
    else if (node.type !== "footnoteReference" && "content" in node && Array.isArray(node.content)) {
      out += extractInlinePlainText(node.content);
    }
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
    } else if (node.type !== "footnoteReference" && "content" in node && Array.isArray(node.content)) {
      const res = applySpansToInlines(node.content, cursor, spans);
      cursor = res.nextOffset;
      out.push({ ...node, content: res.nodes } as TextViewInline);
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
export function extractMarkdownPlainText(markdown: string, parseOptions = DEFAULT_MD_OPTIONS): string {
  try {
    if (typeof TextView.parse === "function" && typeof TextView.plainText === "function") {
      return TextView.plainText(TextView.parse(markdown, parseOptions));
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
    const parsed = TextView.parse(markdown, opts.parseOptions ?? DEFAULT_MD_OPTIONS);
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
