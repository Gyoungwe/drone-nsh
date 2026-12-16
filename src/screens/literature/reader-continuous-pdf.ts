import type { LiteratureAnnotation } from "../../client";
import { palette } from "../../theme";
import { buildAnnotationsScript } from "./annotations";
import {
  buildContinuousViewportScript,
  computeViewportRenderWindow,
  DEFAULT_VIEWPORT_RADIUS,
} from "./reader-pdf-perf";

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  colon: ":",
  tab: "\t",
  newline: "\n",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function isValidUnicodeScalar(cp: number): boolean {
  return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff);
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return isValidUnicodeScalar(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return isValidUnicodeScalar(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&([a-z]+);?/gi, (full, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? full);
}

function stripPatternLoop(input: string, patterns: readonly RegExp[]): string {
  let current = input;
  for (let pass = 0; pass < 8; pass += 1) {
    let next = current;
    for (const pattern of patterns) {
      next = next.replace(pattern, "");
    }
    if (next === current) break;
    current = next;
  }
  return current;
}

function sanitizeCssBlock(css: string): string {
  return css
    .replace(/@import\b[^;]*(?:;|$)/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/url\s*\(\s*(['"]?)(?!data:image\/(?:png|jpeg|jpg|webp|gif);base64,)[^)]*\1\s*\)/gi, "none");
}

function sanitizeHtmlTagAttributes(html: string, restrictExternalSrc = false): string {
  return html.replace(
    /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[\s/](?:"[^"]*"|'[^']*'|[^>"'])*)?)>/g,
    (_full, tagName: string, rawAttrs: string) => {
      if (!rawAttrs) return `<${tagName}>`;
      const selfClose = /\/\s*$/.test(rawAttrs) ? "/" : "";
      const attrSource = selfClose ? rawAttrs.replace(/\/\s*$/, "") : rawAttrs;
      const kept: string[] = [];
      const attrPattern =
        /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let match: RegExpExecArray | null;
      while ((match = attrPattern.exec(attrSource)) !== null) {
        const name = match[1]!;
        const lower = name.toLowerCase();
        // Strip all inline event handlers (onclick, onerror, onload, ...) and srcdoc
        if (lower.startsWith("on") || lower === "srcdoc") continue;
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
            const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(decodedCompact);
            const isProtocolRelative = decodedCompact.startsWith("//");
            if (hasScheme || isProtocolRelative) {
              const allowedData =
                /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(decodedCompact);
              const allowExternalHttp =
                !restrictExternalSrc || (lower === "href" && tagName.toLowerCase() === "a");
              const allowedHttp = allowExternalHttp && /^https?:/i.test(decodedCompact);
              if (!allowedData && !allowedHttp) continue;
            }
          }
          if (
            lower === "style" &&
            /javascript:|vbscript:|expression\s*\(|@import|url\s*\(/i.test(decodedCompact)
          ) {
            continue;
          }
          const safeVal = val.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          kept.push(`${name}="${safeVal}"`);
        } else {
          kept.push(name);
        }
      }
      return kept.length > 0 ? `<${tagName} ${kept.join(" ")}${selfClose}>` : `<${tagName}${selfClose}>`;
    },
  );
}

function sanitizeStitchedHead(headSource: string): string {
  const headMatch = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(headSource);
  const rawHead = headMatch ? headMatch[1]! : headSource;
  const withoutScripts = stripPatternLoop(rawHead, [
    /<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi,
    /<\/?script\b[^>]*>/gi,
  ]);
  const safeMetas = (withoutScripts.match(/<meta\b[^>]*>/gi) ?? []).filter(
    (tag) => !/\bhttp-equiv\s*=/i.test(tag) && !/\bon[a-z]+\s*=/i.test(tag),
  );
  const safeStyles = (withoutScripts.match(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi) ?? []).map(
    (block) => {
      const m = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/i.exec(block);
      return m ? `<style>${sanitizeCssBlock(m[1]!)}</style>` : "";
    },
  );
  const joined = [...safeMetas, ...safeStyles].filter(Boolean).join("\n");
  return joined || `<meta charset="utf-8">`;
}

function sanitizeStitchedPageBody(html: string): string {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const base = bodyMatch ? bodyMatch[1]! : html;
  const stripped = stripPatternLoop(base, [
    /<!doctype[^>]*>/gi,
    /<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi,
    /<\/?script\b[^>]*>/gi,
    /<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi,
    /<(iframe|object|applet|form|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
    /<\/?(?:iframe|object|embed|applet|base|link|meta|form|noscript)\b[^>]*\/?>/gi,
    /<\/?(?:html|head|body|section)\b[^>]*>/gi,
  ]).trim();
  return sanitizeHtmlTagAttributes(stripped);
}

export function sanitizeHtmlPreviewFragment(raw: string): string {
  const stripped = stripPatternLoop(raw, [
    /<!--[\s\S]*?(?:-->|$)/g,
    /<!(?:doctype|entity)[^>]*>/gi,
    /<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi,
    /<\/?script\b[^>]*>/gi,
    /<(iframe|object|applet|form|foreignObject|animate\w*|set)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
    /<\/?(?:iframe|object|embed|applet|base|link|meta|form|foreignObject|animate\w*|set)\b[^>]*\/?>/gi,
  ]).replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_full, css: string) => `<style>${sanitizeCssBlock(css)}</style>`);
  return sanitizeHtmlTagAttributes(stripped, true);
}

const PREVIEW_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">';

export function buildSandboxedHtmlPreview(rawContent: string, isSvg = false): string {
  const safe = sanitizeHtmlPreviewFragment(rawContent);
  if (isSvg) {
    return `<!doctype html><html><head><meta charset="utf-8">${PREVIEW_CSP_META}<style>html,body{margin:0;padding:12px;background:#ffffff;display:flex;justify-content:center;align-items:flex-start;box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${safe}</body></html>`;
  }
  const headMatch = /<head\b[^>]*>/i.exec(safe);
  if (headMatch && headMatch.index !== undefined) {
    const insertPos = headMatch.index + headMatch[0].length;
    return `${safe.slice(0, insertPos)}${PREVIEW_CSP_META}${safe.slice(insertPos)}`;
  }
  return `<!doctype html><html><head><meta charset="utf-8">${PREVIEW_CSP_META}</head><body>${safe}</body></html>`;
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

  const safeFocus =
    typeof focusPage === "number" && Number.isFinite(focusPage) && focusPage >= 1
      ? Math.floor(focusPage)
      : normalized[0]?.page ?? 1;
  const activeRange = computeViewportRenderWindow(safeFocus, resolvedTotal, DEFAULT_VIEWPORT_RADIUS);

  const sections = normalized
    .map(({ page, html }) => {
      if (!html) return "";
      const inner = sanitizeStitchedPageBody(html);
      if (!inner) return "";
      const safePage = Math.max(1, Math.floor(page));
      const badge = `<div class="drone-page-badge" data-drone-page-badge="1">第 ${safePage} / ${resolvedTotal} 页</div>`;
      const isInitialActive = safePage >= activeRange.start && safePage <= activeRange.end;
      const bodyMarkup = isInitialActive
        ? `<div class="drone-page-frame" data-hydrated="1" data-est-height="920">${inner}</div><template class="drone-page-tpl">${inner}</template>`
        : `<div class="drone-page-frame" data-hydrated="0" data-est-height="920"><div class="drone-page-placeholder" style="min-height:900px"></div></div><template class="drone-page-tpl">${inner}</template>`;
      return `<section id="page-${safePage}" data-page="${safePage}">${badge}${bodyMarkup}</section>`;
    })
    .filter(Boolean)
    .join("\n");

  const sectionStyle = `<style>section[data-page]{position:relative;margin-bottom:16px;contain:layout style;}.drone-page-badge{font:500 11px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;color:${palette().inkSubtle};padding:4px 10px;margin:0 0 6px;border-bottom:1px solid ${palette().border};user-select:none;}.drone-page-placeholder{width:100%;background:${palette().surfaceSubtle};border-radius:6px;}</style>`;
  const focusScript =
    typeof focusPage === "number" && Number.isFinite(focusPage) && focusPage >= 1
      ? `<script>(function(){function scrollFocus(){var el=document.getElementById("page-${safeFocus}");if(el&&el.scrollIntoView){el.scrollIntoView({behavior:"instant",block:"start"});}}scrollFocus();if(typeof requestAnimationFrame==="function"){requestAnimationFrame(scrollFocus);}})();</script>`
      : "";
  const annotationsScript =
    annotations && annotations.length > 0 ? buildAnnotationsScript(annotations) : "";
  const script = buildContinuousViewportScript(safeFocus, DEFAULT_VIEWPORT_RADIUS);
  return `<!doctype html><html><head>${extractedHead}${sectionStyle}</head><body>${sections}${annotationsScript}${script}${focusScript}</body></html>`;
}
