import type { LiteratureRecord } from "../../client";
import { cleanLiteratureAbstract, cleanLiteratureTitle, decodeHtmlEntities } from "./text-clean";

export type RefinedBlockKind =
  | "heading"
  | "subheading"
  | "paragraph"
  | "code"
  | "list"
  | "caption"
  | "figure";

export interface StructuredRefinedBlockInput {
  readonly id?: string;
  readonly kind: RefinedBlockKind;
  readonly level?: number;
  readonly text?: string;
  readonly items?: readonly string[];
  readonly src?: string;
  readonly imageUrl?: string;
  readonly width?: number;
  readonly height?: number;
  readonly caption?: string;
  readonly label?: string;
}

const SAFE_FIGURE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeRefinedFigureUrl(url: string | undefined): url is string {
  return typeof url === "string" && SAFE_FIGURE_DATA_IMAGE_RE.test(url.trim());
}

function clampHeadingLevel(level: number | undefined): 1 | 2 | 3 | undefined {
  if (typeof level !== "number" || !Number.isFinite(level)) return undefined;
  const rounded = Math.round(level);
  if (rounded <= 1) return 1;
  if (rounded === 2) return 2;
  return 3;
}

export interface PageFigureInput {
  readonly id?: string;
  readonly src: string;
  readonly caption?: string;
  readonly label?: string;
}

export interface RefinedRenderBlock {
  readonly id: string;
  readonly kind: RefinedBlockKind;
  readonly level?: 1 | 2 | 3;
  readonly text: string;
  readonly items?: readonly string[];
  readonly src?: string;
  readonly caption?: string;
  readonly label?: string;
}

export interface ReaderPdfPageData {
  readonly number: number;
  readonly pages: number;
  readonly html: string;
  readonly text?: string;
  readonly blocks?: readonly StructuredRefinedBlockInput[];
  readonly figures?: readonly PageFigureInput[];
}

const HEADING_RE =
  /^(?:abstract|introduction|results|methods|materials\s+and\s+methods|discussion|conclusions?|references|acknowledgements?|background|summary|supplementary|funding|data\s+availability|摘要|引言|方法|结果|讨论|结论|参考文献)\b/i;
const NUMBERED_H1_RE = /^(?:section\s+\d+|\d+\.\s+\S|[一二三四五六七八九十]+、)/i;
const NUMBERED_H2_RE = /^\d+\.\d+(?:\.\d+)?\s+\S/;
const CAPTION_RE = /^(?:fig(?:ure)?\.?\s*\d+[a-z]?|table\s*\d+[a-z]?|图\s*\d+|表\s*\d+)\s*[:.—–-]?/i;
const CODE_LINE_RE = /^(?:>\s|\$\s|#{2,}\s|```|\s{2,}(?:def |function |import |library\(|SELECT |for |if |return )|R>\s)/;
const LIST_LINE_RE = /^(?:[•●▪◦\-*]\s+|\(\d+\)\s+|\d+\)\s+)/;

function extractSafeImagesFromHtml(rawHtml: string | undefined): string[] {
  if (!rawHtml) return [];
  const matches: string[] = [];
  const imgRe = /<img\b[^>]*\bsrc=["'](data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRe.exec(rawHtml)) !== null) {
    if (m[1] && !matches.includes(m[1])) {
      matches.push(m[1]);
    }
  }
  return matches;
}

function stripHtmlPreservingLines(html: string | undefined): string {
  if (!html) return "";
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const raw = (bodyMatch ? bodyMatch[1]! : html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<\/(?:p|div|h[1-6]|li|section|pre|blockquote|figcaption)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(raw).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Splits an overly long wall of plain text (no paragraph breaks) at sentence boundaries
 * so Refined Text mode never degenerates into a giant unreadable brick.
 */
function splitLongParagraph(text: string, maxChars = 520): string[] {
  if (text.length <= maxChars) return [text];
  const sentences = text.split(/(?<=[.!?。！？])\s+(?=[A-Z0-9\u4e00-\u9fff])/);
  if (sentences.length <= 1) return [text];
  const out: string[] = [];
  let buf = "";
  for (const s of sentences) {
    if (buf && buf.length + s.length + 1 > maxChars) {
      out.push(buf.trim());
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function classifySingleBlock(text: string, index: number): RefinedBlockKind {
  const trimmed = text.trim();
  if (CAPTION_RE.test(trimmed)) return "caption";
  if (trimmed.length <= 110) {
    if (HEADING_RE.test(trimmed) || NUMBERED_H1_RE.test(trimmed)) return "heading";
    if (NUMBERED_H2_RE.test(trimmed)) return "subheading";
    if (index === 0 && trimmed.length >= 10 && !/[.。!?]$/.test(trimmed)) return "heading";
  }
  return "paragraph";
}

function segmentPlainTextToBlocks(source: string, page: number): RefinedRenderBlock[] {
  const normalized = source.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const blocks: RefinedRenderBlock[] = [];
  const rawChunks = normalized.split(/\n{2,}/);
  let seq = 0;

  for (const rawChunk of rawChunks) {
    const lines = rawChunk.split("\n").map((l) => l.replace(/\s+$/g, "")).filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    // Group consecutive lines by structural cue (code / list / caption / heading / paragraph)
    let i = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      const trimmed = line.trim();

      if (CODE_LINE_RE.test(line)) {
        const codeLines: string[] = [];
        while (i < lines.length && (CODE_LINE_RE.test(lines[i]!) || /^\s{2,}\S/.test(lines[i]!))) {
          codeLines.push(lines[i]!.replace(/^```\w*$/, ""));
          i += 1;
        }
        const codeText = codeLines.join("\n").trim();
        if (codeText) {
          blocks.push({ id: `p${page}-b${seq++}`, kind: "code", text: codeText });
        }
        continue;
      }

      if (LIST_LINE_RE.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && LIST_LINE_RE.test(lines[i]!.trim())) {
          items.push(lines[i]!.trim().replace(LIST_LINE_RE, "").trim());
          i += 1;
        }
        if (items.length > 0) {
          blocks.push({
            id: `p${page}-b${seq++}`,
            kind: "list",
            items,
            text: items.map((it) => `• ${it}`).join("\n"),
          });
        }
        continue;
      }

      if (CAPTION_RE.test(trimmed)) {
        const capLines: string[] = [trimmed];
        i += 1;
        while (
          i < lines.length &&
          !CODE_LINE_RE.test(lines[i]!) &&
          !LIST_LINE_RE.test(lines[i]!.trim()) &&
          !HEADING_RE.test(lines[i]!.trim()) &&
          !CAPTION_RE.test(lines[i]!.trim()) &&
          capLines.join(" ").length < 360
        ) {
          capLines.push(lines[i]!.trim());
          i += 1;
        }
        blocks.push({
          id: `p${page}-b${seq++}`,
          kind: "caption",
          text: cleanLiteratureAbstract(capLines.join("\n")),
        });
        continue;
      }

      if (trimmed.length <= 100 && (HEADING_RE.test(trimmed) || NUMBERED_H1_RE.test(trimmed) || NUMBERED_H2_RE.test(trimmed))) {
        const kind = NUMBERED_H2_RE.test(trimmed) ? "subheading" : "heading";
        blocks.push({
          id: `p${page}-b${seq++}`,
          kind,
          level: kind === "heading" ? 1 : 2,
          text: cleanLiteratureTitle(trimmed),
        });
        i += 1;
        continue;
      }

      const paraLines: string[] = [trimmed];
      i += 1;
      while (
        i < lines.length &&
        !CODE_LINE_RE.test(lines[i]!) &&
        !LIST_LINE_RE.test(lines[i]!.trim()) &&
        !CAPTION_RE.test(lines[i]!.trim()) &&
        !(lines[i]!.trim().length <= 100 && (HEADING_RE.test(lines[i]!.trim()) || NUMBERED_H1_RE.test(lines[i]!.trim()) || NUMBERED_H2_RE.test(lines[i]!.trim())))
      ) {
        paraLines.push(lines[i]!.trim());
        i += 1;
      }
      const cleaned = cleanLiteratureAbstract(paraLines.join("\n"));
      for (const part of splitLongParagraph(cleaned)) {
        const kind = classifySingleBlock(part, seq);
        blocks.push({
          id: `p${page}-b${seq++}`,
          kind,
          ...(kind === "heading" ? { level: 1 as const } : kind === "subheading" ? { level: 2 as const } : {}),
          text: part,
        });
      }
    }
  }

  return blocks;
}

/**
 * Builds structured renderable blocks for Refined Text mode:
 * 1. Uses backend-supplied structured `blocks` when available.
 * 2. Otherwise intelligently segments extracted page text / HTML into headings, subheadings,
 *    paragraphs, code blocks, lists, and captions.
 * 3. Attaches inline figure cards from backend `figures` or extracted HTML page images
 *    so charts/figures are never lost in Refined Text mode.
 */
export function buildStructuredRefinedBlocks(params: {
  blocks?: readonly StructuredRefinedBlockInput[];
  figures?: readonly PageFigureInput[];
  text?: string;
  html?: string;
  paper: LiteratureRecord;
  page: number;
}): RefinedRenderBlock[] {
  const { paper, page } = params;
  const out: RefinedRenderBlock[] = [];
  let hasInlineFigure = false;

  if (params.blocks && params.blocks.length > 0) {
    params.blocks.forEach((b, idx) => {
      const id = b.id || `p${page}-sb${idx}`;
      if (b.kind === "figure") {
        const rawSrc = b.src ?? b.imageUrl;
        if (!isSafeRefinedFigureUrl(rawSrc)) return;
        const captionSource = b.caption ?? b.text;
        const cleanedCaption = captionSource ? cleanLiteratureAbstract(captionSource) : undefined;
        hasInlineFigure = true;
        out.push({
          id,
          kind: "figure",
          src: rawSrc.trim(),
          caption: cleanedCaption || undefined,
          label: b.label || `Figure · p.${page}`,
          text: cleanedCaption || b.label || `Figure (p.${page})`,
        });
        return;
      }
      if (b.kind === "list" && b.items && b.items.length > 0) {
        out.push({
          id,
          kind: "list",
          items: b.items,
          text: b.text || b.items.map((it) => `• ${it}`).join("\n"),
        });
        return;
      }
      const txt = b.kind === "code" ? (b.text ?? "").trim() : cleanLiteratureAbstract(b.text);
      if (!txt) return;
      out.push({ id, kind: b.kind, level: clampHeadingLevel(b.level), text: txt });
    });
  } else {
    const primary = params.text?.trim() || stripHtmlPreservingLines(params.html);
    const fallback =
      primary ||
      [
        page === 1 ? cleanLiteratureTitle(paper.title) : "",
        paper.abstractEn?.trim() ? `Abstract\n\n${cleanLiteratureAbstract(paper.abstractEn)}` : "",
        paper.abstractZh?.trim() ? `中文摘要\n\n${cleanLiteratureAbstract(paper.abstractZh)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    out.push(...segmentPlainTextToBlocks(fallback, page));
  }

  // Append explicit backend figures if not already inlined in blocks
  if (!hasInlineFigure && params.figures && params.figures.length > 0) {
    params.figures.forEach((fig, idx) => {
      if (!isSafeRefinedFigureUrl(fig.src)) return;
      hasInlineFigure = true;
      out.push({
        id: fig.id || `p${page}-fig${idx}`,
        kind: "figure",
        src: fig.src.trim(),
        caption: fig.caption ? cleanLiteratureAbstract(fig.caption) : undefined,
        label: fig.label || `Figure ${idx + 1}`,
        text: fig.caption || fig.label || `Figure ${idx + 1}`,
      });
    });
  }

  // Fallback: extract inline images from page HTML when no explicit figure blocks exist
  if (!hasInlineFigure) {
    const htmlImages = extractSafeImagesFromHtml(params.html);
    if (htmlImages.length > 0) {
      const captionBlock = out.find((b) => b.kind === "caption");
      const mentionsFigure =
        Boolean(captionBlock) ||
        out.some((b) => /\b(?:fig(?:ure)?\.?\s*\d+|table\s*\d+)\b|图\s*\d+/i.test(b.text));
      // Show extracted figures when page references a figure/table or has multiple embedded images
      if (mentionsFigure || htmlImages.length > 1) {
        htmlImages.slice(0, 3).forEach((src, idx) => {
          out.push({
            id: `p${page}-htmlfig-${idx}`,
            kind: "figure",
            src,
            label: htmlImages.length === 1 ? `p.${page} 原图对照` : `Figure ${idx + 1} · p.${page}`,
            caption: idx === 0 ? captionBlock?.text : undefined,
            text: captionBlock?.text || `Page ${page} figure`,
          });
        });
      }
    }
  }

  return out;
}
