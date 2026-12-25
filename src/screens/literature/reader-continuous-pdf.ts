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

function stripPatternLoop(
  input: string,
  patterns: readonly RegExp[],
): { readonly value: string; readonly converged: boolean } {
  let current = input;
  for (let pass = 0; pass < 8; pass += 1) {
    let next = current;
    for (const pattern of patterns) {
      next = next.replace(pattern, "");
    }
    if (next === current) return { value: current, converged: true };
    current = next;
  }
  let verify = current;
  for (const pattern of patterns) {
    verify = verify.replace(pattern, "");
  }
  if (verify !== current) {
    return { value: "", converged: false };
  }
  return { value: current, converged: true };
}

const SAFE_RASTER_DATA_URI_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function isSafeCssUrlTarget(rawTarget: string): boolean {
  const cleaned = decodeBasicEntities(rawTarget)
    .replace(/[\u0000-\u0020]+/g, "")
    .replace(/^['"]|['"]$/g, "");
  return cleaned.startsWith("#") || SAFE_RASTER_DATA_URI_RE.test(cleaned);
}

function hasUnsafeCssUrls(value: string): boolean {
  const re = /url\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value)) !== null) {
    if (!isSafeCssUrlTarget(match[1] ?? "")) return true;
  }
  return /url\s*\([^)]*$/i.test(value);
}

function sanitizeCssBlock(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "")
    .replace(/<\/style/gi, "")
    .replace(/[^{};]*\\[^;{}]*(?:;|(?=\})|$)/g, "")
    .replace(/\\/g, "")
    .replace(/</g, "")
    .replace(/@import\b[^;]*(?:;|$)/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(
      /url\s*\(\s*(['"]?)(?!data:image\/(?:png|jpeg|jpg|webp|gif);base64,|#)[^)]*\1\s*\)/gi,
      "none",
    )
    .replace(/url\s*\([^)]*$/gi, "none");
}

function isSafeSrcsetValue(rawVal: string): boolean {
  const candidates = rawVal.split(",").map((part) => part.trim()).filter(Boolean);
  for (const candidate of candidates) {
    const urlToken = candidate.split(/\s+/)[0] ?? "";
    const decodedCompact = decodeBasicEntities(urlToken).replace(/[\u0000-\u0020]+/g, "");
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(decodedCompact);
    const isProtocolRelative = decodedCompact.startsWith("//");
    if ((hasScheme || isProtocolRelative) && !SAFE_RASTER_DATA_URI_RE.test(decodedCompact)) {
      return false;
    }
  }
  return true;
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
        const local = lower.includes(":") ? lower.slice(lower.lastIndexOf(":") + 1) : lower;
        // Strip all inline event handlers (onclick, onerror, onload, ...) and srcdoc
        if (local.startsWith("on") || local === "srcdoc") continue;
        if (restrictExternalSrc && local === "ping") continue;
        const val = match[2] ?? match[3] ?? match[4];
        if (val !== undefined) {
          const decoded = decodeBasicEntities(val);
          const decodedCompact = decoded.replace(/[\u0000-\u0020]+/g, "");
          if (restrictExternalSrc && local === "srcset") {
            if (!isSafeSrcsetValue(val)) continue;
          }
          if (
            local === "href" ||
            local === "src" ||
            local === "action" ||
            local === "formaction" ||
            (restrictExternalSrc &&
              (local === "poster" || local === "background" || local === "data" || local === "codebase"))
          ) {
            const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(decodedCompact);
            const isProtocolRelative = decodedCompact.startsWith("//");
            if (hasScheme || isProtocolRelative) {
              const allowedData = SAFE_RASTER_DATA_URI_RE.test(decodedCompact);
              const allowExternalHttp =
                !restrictExternalSrc || (local === "href" && tagName.toLowerCase() === "a");
              const allowedHttp = allowExternalHttp && /^https?:/i.test(decodedCompact);
              if (!allowedData && !allowedHttp) continue;
            }
          }
          if (local === "style") {
            const noComments = decoded.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
            if (
              noComments.includes("\\") ||
              /javascript:|vbscript:|expression\s*\(|@import/i.test(noComments.replace(/[\u0000-\u0020]+/g, "")) ||
              hasUnsafeCssUrls(noComments)
            ) {
              continue;
            }
          } else if (
            /javascript:|vbscript:|data:text\/html|data:image\/svg\+xml|file:\/\//i.test(decodedCompact) ||
            (decoded.includes("\\") && /url/i.test(decodedCompact.replace(/\\/g, ""))) ||
            hasUnsafeCssUrls(decoded)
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
    /<(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?script\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>/gi,
  ]);
  if (!withoutScripts.converged) return `<meta charset="utf-8">`;
  const safeMetas = (withoutScripts.value.match(/<meta\b[^>]*>/gi) ?? []).filter(
    (tag) => !/\bhttp-equiv\s*=/i.test(tag) && !/\bon[a-z]+\s*=/i.test(tag),
  );
  const safeStyles = (withoutScripts.value.match(/<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi) ?? []).map(
    (block) => {
      const m = /<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/i.exec(block);
      if (!m) return "";
      const sanitized = sanitizeCssBlock(m[1]!);
      if (sanitized.includes("<") || /<\/style/i.test(sanitized)) return "";
      return `<style>${sanitized}</style>`;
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
    /<(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?script\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?style\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?style\s*>|$)/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?(iframe|object|applet|form|noscript)\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?\1\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?(?:iframe|object|embed|applet|base|link|meta|form|noscript)\b[^>]*\/?>/gi,
    /<\/?(?:html|head|body|section)\b[^>]*>/gi,
  ]);
  if (!stripped.converged) return "";
  return sanitizeHtmlTagAttributes(stripped.value.trim());
}

export function sanitizeHtmlPreviewFragment(raw: string): string {
  const stripped = stripPatternLoop(raw, [
    /<!--[\s\S]*?(?:-->|$)/g,
    /<!(?:doctype|entity)[^>]*>/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?script\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?(iframe|object|applet|form|foreignObject|animate\w*|set|handler)\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?\1\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?(?:iframe|object|embed|applet|base|link|meta|form|foreignObject|animate\w*|set|handler)\b[^>]*\/?>/gi,
  ]);
  if (!stripped.converged) return "";
  const withSanitizedStyles = stripped.value.replace(
    /<(?:[a-z][a-z0-9_.-]*:)?style\b[^>]*>([\s\S]*?)(?:<\/(?:[a-z][a-z0-9_.-]*:)?style\s*>|$)/gi,
    (_full, css: string) => {
      const sanitized = sanitizeCssBlock(css);
      return sanitized.includes("<") || /<\/style/i.test(sanitized) ? "" : `<style>${sanitized}</style>`;
    },
  );
  return sanitizeHtmlTagAttributes(withSanitizedStyles, true);
}

const PREVIEW_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">';

export function buildSandboxedHtmlPreview(
  rawContent: string,
  isSvg = false,
  options?: { readonly fitCanvas?: boolean },
): string {
  const safe = sanitizeHtmlPreviewFragment(rawContent);
  if (isSvg) {
    const svgCss = options?.fitCanvas
      ? "html,body{margin:0;padding:0;width:100%;height:100%;background:#ffffff;display:flex;justify-content:center;align-items:center;overflow:hidden;box-sizing:border-box;}svg{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;display:block;}"
      : "html,body{margin:0;padding:12px;background:#ffffff;display:flex;justify-content:center;align-items:flex-start;box-sizing:border-box;}svg{max-width:100%;height:auto;}";
    return `<!doctype html><html><head>${PREVIEW_CSP_META}<meta charset="utf-8"><style>${svgCss}</style></head><body>${safe}</body></html>`;
  }
  const safeStyles: string[] = [];
  const withoutStyles = safe.replace(/<style>([\s\S]*?)<\/style>/gi, (block) => {
    safeStyles.push(block);
    return "";
  });
  const safeBody = withoutStyles
    .replace(/<title\b[^>]*>[\s\S]*?(?:<\/title\s*>|$)/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "")
    .trim();
  return `<!doctype html><html><head>${PREVIEW_CSP_META}<meta charset="utf-8">${safeStyles.join("")}</head><body>${safeBody}</body></html>`;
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
