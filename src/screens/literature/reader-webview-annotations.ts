import type {
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureAnnotationRect,
} from "../../client";
import { LITERATURE_ANNOTATION_STYLES } from "../../theme";
import { repairPdfSelectionSpacing } from "./reader-pdf-perf";

export type ReaderAnnotationTool = "select" | "area" | "note";

export interface ReaderAnchorPoint {
  readonly clientX: number;
  readonly clientY: number;
}

export type ReaderBridgeMessage =
  | { readonly type: "reader_ready" }
  | { readonly type: "viewport"; readonly visiblePage: number; readonly windowStart: number; readonly windowEnd: number }
  | { readonly type: "page"; readonly page: number }
  | { readonly type: "selection_ready"; readonly page: number; readonly quote: string; readonly rects: readonly LiteratureAnnotationRect[]; readonly anchor: ReaderAnchorPoint }
  | { readonly type: "area_ready"; readonly page: number; readonly rects: readonly LiteratureAnnotationRect[]; readonly anchor: ReaderAnchorPoint }
  | { readonly type: "pin_ready"; readonly page: number; readonly rects: readonly LiteratureAnnotationRect[]; readonly anchor: ReaderAnchorPoint }
  | { readonly type: "annotation_click"; readonly id: string; readonly page: number; readonly anchor: ReaderAnchorPoint }
  | { readonly type: "selection"; readonly text: string };

const MAX_RECTS = 64;
const SAME_LINE_Y_EPS = 0.006;
const SAME_LINE_GAP_EPS = 0.008;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/**
 * Clamps and normalizes annotation rectangles into [0..1] bounds (max 64 rects).
 */
export function normalizeAnnotationRects(
  raw: readonly LiteratureAnnotationRect[] | undefined,
  allowZeroSize = false,
): LiteratureAnnotationRect[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: LiteratureAnnotationRect[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const x = clamp01(Number(r.x));
    const y = clamp01(Number(r.y));
    const w = clamp01(Math.min(Number(r.w), 1 - x));
    const h = clamp01(Math.min(Number(r.h), 1 - y));
    if (!allowZeroSize && (w <= 0.0005 || h <= 0.0005)) continue;
    out.push({ x: round4(x), y: round4(y), w: round4(w), h: round4(h) });
    if (out.length >= MAX_RECTS) break;
  }
  return out;
}

/**
 * Merges fragmented same-line DOMRects from multi-span PDF text layers:
 * uses strict weak-order sort by y (then x), groups into lines within |dy| < 0.006,
 * sorts each line by x, and merges adjacent rects with horizontal gap < 0.008.
 */
export function mergeSameLineRects(
  raw: readonly LiteratureAnnotationRect[],
): LiteratureAnnotationRect[] {
  const clean = normalizeAnnotationRects(raw, false);
  if (clean.length <= 1) return clean;
  const byY = [...clean].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: { yRef: number; items: LiteratureAnnotationRect[] }[] = [];
  for (const rect of byY) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(rect.y - lastLine.yRef) < SAME_LINE_Y_EPS) {
      lastLine.items.push(rect);
    } else {
      lines.push({ yRef: rect.y, items: [rect] });
    }
  }
  const merged: LiteratureAnnotationRect[] = [];
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x || a.y - b.y);
    const acc: { x: number; y: number; r: number; b: number }[] = [];
    for (const rect of line.items) {
      const rRight = rect.x + rect.w;
      const rBottom = rect.y + rect.h;
      const prev = acc[acc.length - 1];
      if (prev && rect.x - prev.r < SAME_LINE_GAP_EPS) {
        prev.x = Math.min(prev.x, rect.x);
        prev.y = Math.min(prev.y, rect.y);
        prev.r = Math.max(prev.r, rRight);
        prev.b = Math.max(prev.b, rBottom);
      } else {
        acc.push({ x: rect.x, y: rect.y, r: rRight, b: rBottom });
      }
    }
    for (const m of acc) {
      merged.push({
        x: round4(clamp01(m.x)),
        y: round4(clamp01(m.y)),
        w: round4(clamp01(m.r - m.x)),
        h: round4(clamp01(m.b - m.y)),
      });
      if (merged.length >= MAX_RECTS) return merged;
    }
  }
  return merged;
}

/**
 * Zotero-style deterministic reading-order sort key: `<page 5d>|<y*10000 5d>|<x*10000 5d>`.
 */
export function computeAnnotationSortIndex(
  page: number,
  rects?: readonly LiteratureAnnotationRect[],
): string {
  const safePage = Math.max(1, Math.floor(Number.isFinite(page) ? page : 1));
  const first = rects && rects.length > 0 ? rects[0]! : { x: 0, y: 0 };
  const yInt = Math.round(clamp01(first.y) * 10000);
  const xInt = Math.round(clamp01(first.x) * 10000);
  return `${String(safePage).padStart(5, "0")}|${String(yInt).padStart(5, "0")}|${String(xInt).padStart(5, "0")}`;
}

export function safeJsonForJs(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function parseAnchor(raw: unknown): ReaderAnchorPoint {
  if (!raw || typeof raw !== "object") return { clientX: 0, clientY: 0 };
  const obj = raw as { clientX?: unknown; clientY?: unknown };
  return {
    clientX: typeof obj.clientX === "number" && Number.isFinite(obj.clientX) ? obj.clientX : 0,
    clientY: typeof obj.clientY === "number" && Number.isFinite(obj.clientY) ? obj.clientY : 0,
  };
}

/**
 * Validates and normalizes incoming messages from the continuous reader WebView bridge.
 * When `expectedToken` is provided, rejects plain text and any JSON payload without `token === expectedToken`.
 */
export function parseReaderBridgeMessage(
  raw: unknown,
  expectedToken?: string,
): ReaderBridgeMessage | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        return parseReaderBridgeMessage(JSON.parse(trimmed), expectedToken);
      } catch {
        return null;
      }
    }
    if (expectedToken) return null;
    const clean = repairPdfSelectionSpacing(trimmed);
    return clean ? { type: "selection", text: clean.slice(0, 4000) } : null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (expectedToken && obj.token !== expectedToken) return null;
  const type = obj.type;
  if (type === "reader_ready") return { type: "reader_ready" };
  if (type === "viewport") {
    const vp = Number(obj.visiblePage);
    if (!Number.isFinite(vp) || vp < 1) return null;
    const visiblePage = Math.floor(vp);
    const ws = Number.isFinite(Number(obj.windowStart)) ? Math.max(1, Math.floor(Number(obj.windowStart))) : Math.max(1, visiblePage - 2);
    const we = Number.isFinite(Number(obj.windowEnd)) ? Math.max(ws, Math.floor(Number(obj.windowEnd))) : visiblePage + 2;
    return { type: "viewport", visiblePage, windowStart: ws, windowEnd: we };
  }
  if (type === "page") {
    const p = Number(obj.page);
    return Number.isFinite(p) && p >= 1 ? { type: "page", page: Math.floor(p) } : null;
  }
  if (type === "selection_ready") {
    const p = Number(obj.page);
    const quote = typeof obj.quote === "string" ? repairPdfSelectionSpacing(obj.quote).slice(0, 4000) : "";
    if (!quote || !Number.isFinite(p) || p < 1) return null;
    const rects = mergeSameLineRects(Array.isArray(obj.rects) ? (obj.rects as LiteratureAnnotationRect[]) : []);
    return { type: "selection_ready", page: Math.floor(p), quote, rects, anchor: parseAnchor(obj.anchor) };
  }
  if (type === "area_ready") {
    const p = Number(obj.page);
    const rects = normalizeAnnotationRects(Array.isArray(obj.rects) ? (obj.rects as LiteratureAnnotationRect[]) : [], false);
    if (!rects.length || !Number.isFinite(p) || p < 1) return null;
    return { type: "area_ready", page: Math.floor(p), rects: [rects[0]!], anchor: parseAnchor(obj.anchor) };
  }
  if (type === "pin_ready") {
    const p = Number(obj.page);
    const rects = normalizeAnnotationRects(Array.isArray(obj.rects) ? (obj.rects as LiteratureAnnotationRect[]) : [], true);
    if (!rects.length || !Number.isFinite(p) || p < 1) return null;
    const first = rects[0]!;
    return { type: "pin_ready", page: Math.floor(p), rects: [{ x: first.x, y: first.y, w: 0, h: 0 }], anchor: parseAnchor(obj.anchor) };
  }
  if (type === "annotation_click") {
    const id = typeof obj.id === "string" ? obj.id : "";
    const p = Number(obj.page);
    if (!id || !Number.isFinite(p) || p < 1) return null;
    return { type: "annotation_click", id, page: Math.floor(p), anchor: parseAnchor(obj.anchor) };
  }
  if (type === "selection" && typeof obj.text === "string") {
    const clean = repairPdfSelectionSpacing(obj.text);
    return clean ? { type: "selection", text: clean.slice(0, 4000) } : null;
  }
  return null;
}

export function buildSetAnnotationsJs(annotations: readonly LiteratureAnnotation[]): string {
  const payload = annotations.map((ann) => {
    const st = LITERATURE_ANNOTATION_STYLES[ann.color as LiteratureAnnotationColor] ?? LITERATURE_ANNOTATION_STYLES.yellow;
    return {
      id: ann.id,
      page: ann.page,
      kind: ann.kind,
      color: ann.color,
      rects: ann.rects ?? [],
      quote: ann.quote.slice(0, 240),
      comment: (ann.comment ?? ann.note ?? "").slice(0, 240),
      fill: st.fill,
      softBg: st.softBg,
      border: st.border,
      dot: st.dot,
      underline: st.underline,
    };
  });
  return `window.__droneReader&&window.__droneReader.setAnnotations(${safeJsonForJs(payload)});`;
}

export function buildSetToolJs(tool: ReaderAnnotationTool): string {
  return `window.__droneReader&&window.__droneReader.setTool(${safeJsonForJs(tool)});`;
}

export function buildSetZoomJs(zoom: string): string {
  return `window.__droneReader&&window.__droneReader.setZoom(${safeJsonForJs(zoom)});`;
}

export function buildScrollToPageJs(
  page: number,
  options?: { readonly behavior?: "smooth" | "instant"; readonly pulseAnnotationId?: string; readonly reduceMotion?: boolean },
): string {
  const safePage = Math.max(1, Math.floor(page));
  return `window.__droneReader&&window.__droneReader.scrollToPage(${safePage},${safeJsonForJs({
    behavior: options?.reduceMotion ? "instant" : (options?.behavior ?? "smooth"),
    pulseAnnotationId: options?.pulseAnnotationId ?? "",
    reduceMotion: Boolean(options?.reduceMotion),
  })});`;
}

export function buildMountPageJs(page: number, safeInnerHtml: string): string {
  return `window.__droneReader&&window.__droneReader.mountPage(${Math.max(1, Math.floor(page))},${safeJsonForJs(safeInnerHtml)});`;
}

export function buildSearchHighlightJs(query: string): string {
  return `window.__droneReader&&window.__droneReader.setSearchQuery(${safeJsonForJs(query.trim())});`;
}

export { buildReaderAnnotationsRuntimeScript } from "./reader-webview-runtime";
