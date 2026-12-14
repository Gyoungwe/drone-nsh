import type { LiteratureAnnotation } from "../../client";
import { palette } from "../../theme";
import { buildAnnotationsScript } from "./annotations";

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    });
}

function sanitizeHtmlTagAttributes(html: string): string {
  return html.replace(
    /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[\s/][^>]*)?)>/g,
    (_full, tagName: string, rawAttrs: string) => {
      if (!rawAttrs) return `<${tagName}>`;
      const kept: string[] = [];
      const attrPattern =
        /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let match: RegExpExecArray | null;
      while ((match = attrPattern.exec(rawAttrs)) !== null) {
        const name = match[1]!;
        const lower = name.toLowerCase();
        // Strip all inline event handlers (onclick, onerror, onload, ...)
        if (lower.startsWith("on")) continue;
        const val = match[2] ?? match[3] ?? match[4];
        if (val !== undefined) {
          const decodedCompact = decodeBasicEntities(val).replace(/[\u0000-\u0020]+/g, "");
          if (
            lower === "href" ||
            lower === "src" ||
            lower === "xlink:href" ||
            lower === "action" ||
            lower === "formaction"
          ) {
            if (/^(?:javascript|vbscript):/i.test(decodedCompact)) continue;
            if (
              /^data:/i.test(decodedCompact) &&
              !/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(decodedCompact)
            ) {
              continue;
            }
          }
          if (lower === "style" && /javascript:|expression\s*\(|@import/i.test(decodedCompact)) {
            continue;
          }
          kept.push(`${name}="${val.replace(/"/g, "&quot;")}"`);
        } else {
          kept.push(name);
        }
      }
      return kept.length > 0 ? `<${tagName} ${kept.join(" ")}>` : `<${tagName}>`;
    },
  );
}

function sanitizeStitchedHead(headSource: string): string {
  const headMatch = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(headSource);
  const rawHead = headMatch ? headMatch[1]! : headSource;
  const withoutScripts = rawHead.replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, "");
  const safeMetas = (withoutScripts.match(/<meta\b[^>]*>/gi) ?? []).filter(
    (tag) => !/\bhttp-equiv\s*=/i.test(tag) && !/\bon[a-z]+\s*=/i.test(tag),
  );
  const safeStyles = (withoutScripts.match(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi) ?? []).map(
    (block) => {
      const m = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/i.exec(block);
      return m ? `<style>${m[1]!}</style>` : "";
    },
  );
  const joined = [...safeMetas, ...safeStyles].filter(Boolean).join("\n");
  return joined || `<meta charset="utf-8">`;
}

function sanitizeStitchedPageBody(html: string): string {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const base = bodyMatch ? bodyMatch[1]! : html;
  const stripped = base
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, "")
    .replace(
      /<(iframe|object|applet|form|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/<\/?(?:iframe|object|embed|applet|base|link|meta|form|noscript)\b[^>]*\/?>/gi, "")
    .replace(/<\/?(?:html|head|body|section)\b[^>]*>/gi, "")
    .trim();
  return sanitizeHtmlTagAttributes(stripped);
}

export interface ContinuousPdfPage {
  readonly page: number;
  readonly html: string;
}

/**
 * Computes the continuous-scroll page window centered around `targetPage`:
 * - Documents with <= 12 pages load all pages [1, totalPages].
 * - Larger documents load [max(1, targetPage - 2), min(totalPages, targetPage + 5)].
 */
export function computeContinuousWindow(
  targetPage: number,
  totalPages: number,
): { readonly start: number; readonly end: number; readonly hasPrev: boolean; readonly hasNext: boolean } {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safeTarget = Math.max(1, Math.min(safeTotal, Math.floor(targetPage)));
  if (safeTotal <= 12) {
    return { start: 1, end: safeTotal, hasPrev: false, hasNext: false };
  }
  const start = Math.max(1, safeTarget - 2);
  const end = Math.min(safeTotal, safeTarget + 5);
  return { start, end, hasPrev: start > 1, hasNext: end < safeTotal };
}

/**
 * Stitches multiple single-page PDF HTML documents (supporting both real-host headless HTML
 * and mock `<head>`/`<body>` HTML) into a single continuous-scroll document with per-page
 * relative positioning, page header labels, focusPage scroll anchor, saved annotations,
 * strict script/event-handler sanitization, and a unified text-layer align + selection handler.
 */
export function stitchContinuousPdfHtml(
  pages: readonly (string | ContinuousPdfPage)[],
  headSource: string,
  focusPage?: number,
  annotations?: readonly LiteratureAnnotation[],
  totalPages?: number,
): string {
  const extractedHead = sanitizeStitchedHead(headSource);
  const normalized: ContinuousPdfPage[] = pages.map((entry, idx) =>
    typeof entry === "string" ? { page: idx + 1, html: entry } : entry,
  );
  const resolvedTotal = Math.max(
    totalPages ?? 0,
    normalized.reduce((acc, item) => Math.max(acc, item.page), 0),
    1,
  );

  const sections = normalized
    .map(({ page, html }) => {
      if (!html) return "";
      const inner = sanitizeStitchedPageBody(html);
      if (!inner) return "";
      const safePage = Math.max(1, Math.floor(page));
      const badge = `<div class="drone-page-badge" data-drone-page-badge="1">第 ${safePage} / ${resolvedTotal} 页</div>`;
      return `<section id="page-${safePage}" data-page="${safePage}">${badge}${inner}</section>`;
    })
    .filter(Boolean)
    .join("\n");

  const sectionStyle = `<style>section[data-page]{position:relative;margin-bottom:16px;}.drone-page-badge{font:500 11px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;color:${palette().inkSubtle};padding:4px 10px;margin:0 0 6px;border-bottom:1px solid ${palette().border};user-select:none;}</style>`;
  const safeFocus =
    typeof focusPage === "number" && Number.isFinite(focusPage) && focusPage >= 1
      ? Math.floor(focusPage)
      : null;
  const focusScript =
    safeFocus !== null
      ? `<script>(function(){function scrollFocus(){var el=document.getElementById("page-${safeFocus}");if(el&&el.scrollIntoView){el.scrollIntoView({behavior:"instant",block:"start"});}}scrollFocus();if(typeof requestAnimationFrame==="function"){requestAnimationFrame(scrollFocus);}})();</script>`
      : "";
  const annotationsScript =
    annotations && annotations.length > 0 ? buildAnnotationsScript(annotations) : "";
  const script = `<script>function align(){document.querySelectorAll("section[data-page]").forEach(function(sec){var w=sec.clientWidth,s=Array.from(sec.querySelectorAll("span[data-width]")),k=s.map(function(e){return w*Number(e.dataset.width)/e.offsetWidth});s.forEach(function(e,i){if(Number.isFinite(k[i])&&k[i]>0)e.style.transform="scaleX("+k[i]+")"})})}window.onresize=align;align();document.onmouseup=function(){var t=String(getSelection()).trim();if(t&&window.nsh&&window.nsh.postMessage)window.nsh.postMessage(t.slice(0,4000))};</script>`;
  return `<!doctype html><html><head>${extractedHead}${sectionStyle}</head><body>${sections}${annotationsScript}${script}${focusScript}</body></html>`;
}
