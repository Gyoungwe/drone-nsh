/**
 * Performance & layout helpers for the Literature PDF Reader:
 * - Mount-Once ContinuousPageScheduler (MAX_CONCURRENCY = 2, distance-sorted visiblePage ± 2, generation cancellation)
 * - Per-paper bounded LRU page cache (64 pages)
 * - Rect-aware PDF text selection spacing repair
 * - Narrow-container adaptive rail clamping
 */
import { sanitizeStitchedPageBody } from "./reader-continuous-pdf";

export const READER_WIDE_BREAKPOINT = 860;
export const READER_MIN_PDF_WIDTH = 420;
export const READER_MIN_RAIL_WIDTH = 280;
export const DEFAULT_VIEWPORT_RADIUS = 2;
export const MAX_PAGE_FETCH_CONCURRENCY = 2;
const MAX_CACHE_ENTRIES = 64;

export interface CachedPdfPage {
  readonly html: string;
  readonly text?: string;
  readonly pages: number;
}

export class PdfPageCache {
  private readonly store = new Map<string, CachedPdfPage>();

  private key(paperId: string, page: number): string {
    return `${paperId}:${page}`;
  }

  get(paperId: string, page: number): CachedPdfPage | undefined {
    const k = this.key(paperId, page);
    const hit = this.store.get(k);
    if (!hit) return undefined;
    this.store.delete(k);
    this.store.set(k, hit);
    return hit;
  }

  set(paperId: string, page: number, entry: CachedPdfPage): void {
    const k = this.key(paperId, page);
    if (this.store.has(k)) this.store.delete(k);
    this.store.set(k, entry);
    if (this.store.size > MAX_CACHE_ENTRIES) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
  }

  clearPaper(paperId: string): void {
    const prefix = `${paperId}:`;
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  size(): number {
    return this.store.size;
  }
}

export const sharedPdfPageCache = new PdfPageCache();

/**
 * Extracts safe inner HTML (raster image + transparent text spans) from a single-page preview HTML
 * for zero-reload `window.__droneReader.mountPage(page, safeInnerHtml)` hydration.
 */
export function extractMountablePageHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  return sanitizeStitchedPageBody(rawHtml);
}

export interface ContinuousPageSchedulerOptions {
  readonly paperId: string;
  readonly totalPages: number;
  readonly fetchPage: (paperId: string, page: number) => Promise<{ html: string; text?: string; pages?: number }>;
  readonly onPageReady: (page: number, safeInnerHtml: string) => void;
  readonly cache?: PdfPageCache;
  readonly maxConcurrency?: number;
  readonly radius?: number;
}

/**
 * Viewport-driven page scheduler for Mount-Once continuous reading:
 * - Enforces MAX_CONCURRENCY = 2
 * - Prioritizes pages by distance from visiblePage (0, ±1, ±2)
 * - Increments `generation` on paper switch or large jump (> 3 pages) to cancel queued work & drop stale responses
 */
export class ContinuousPageScheduler {
  private readonly paperId: string;
  private readonly totalPages: number;
  private readonly fetchPage: ContinuousPageSchedulerOptions["fetchPage"];
  private readonly onPageReady: ContinuousPageSchedulerOptions["onPageReady"];
  private readonly cache: PdfPageCache;
  private readonly maxConcurrency: number;
  private readonly radius: number;

  private generation = 0;
  private disposed = false;
  private activeCount = 0;
  private centerPage = 1;
  private queue: number[] = [];
  private readonly inFlight = new Set<number>();
  private readonly mounted = new Set<number>();

  constructor(options: ContinuousPageSchedulerOptions) {
    this.paperId = options.paperId;
    this.totalPages = Math.max(1, Math.floor(options.totalPages));
    this.fetchPage = options.fetchPage;
    this.onPageReady = options.onPageReady;
    this.cache = options.cache ?? sharedPdfPageCache;
    this.maxConcurrency = Math.max(1, options.maxConcurrency ?? MAX_PAGE_FETCH_CONCURRENCY);
    this.radius = Math.max(1, options.radius ?? DEFAULT_VIEWPORT_RADIUS);
  }

  /** Clear tracked mounted pages so a newly-ready WebView re-mounts cached pages on focusPage. */
  resetMounted(): void {
    this.mounted.clear();
  }

  /** Seed an already-fetched page (e.g. initial previewPage) without extra IPC. */
  seedPage(page: number, rawHtml: string, text?: string): void {
    if (this.disposed || !rawHtml) return;
    this.cache.set(this.paperId, page, { html: rawHtml, text, pages: this.totalPages });
    const safe = extractMountablePageHtml(rawHtml);
    if (safe) {
      this.mounted.add(page);
      this.onPageReady(page, safe);
    }
  }

  /** Update viewport focus; large jumps (> 3 pages) cancel queued work immediately. */
  focusPage(visiblePage: number): void {
    if (this.disposed) return;
    const clamped = Math.max(1, Math.min(this.totalPages, Math.floor(visiblePage)));
    if (Math.abs(clamped - this.centerPage) > 3) {
      this.generation += 1;
      this.queue = [];
      this.inFlight.clear();
    }
    this.centerPage = clamped;

    // Pages beyond ±3 are recycled by the WebView shell, so allow re-mounting if scrolled back
    for (const m of [...this.mounted]) {
      if (Math.abs(m - clamped) > this.radius + 1) this.mounted.delete(m);
    }

    const win = computeViewportRenderWindow(clamped, this.totalPages, this.radius);
    const desired: number[] = [];
    for (let p = win.start; p <= win.end; p++) {
      if (!this.mounted.has(p) && !this.inFlight.has(p)) desired.push(p);
    }
    desired.sort((a, b) => Math.abs(a - clamped) - Math.abs(b - clamped) || a - b);

    // Hydrate cached pages immediately, queue uncached pages
    const toFetch: number[] = [];
    for (const p of desired) {
      const cached = this.cache.get(this.paperId, p);
      if (cached?.html) {
        const safe = extractMountablePageHtml(cached.html);
        if (safe) {
          this.mounted.add(p);
          this.onPageReady(p, safe);
        }
      } else {
        toFetch.push(p);
      }
    }
    this.queue = toFetch;
    this.pump();
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.queue = [];
    this.inFlight.clear();
  }

  private pump(): void {
    if (this.disposed) return;
    while (this.activeCount < this.maxConcurrency && this.queue.length > 0) {
      const nextPage = this.queue.shift()!;
      if (this.mounted.has(nextPage) || this.inFlight.has(nextPage)) continue;
      const gen = this.generation;
      this.inFlight.add(nextPage);
      this.activeCount += 1;
      void this.fetchPage(this.paperId, nextPage)
        .then((res) => {
          if (this.disposed || gen !== this.generation || !res?.html) return;
          this.cache.set(this.paperId, nextPage, {
            html: res.html,
            text: res.text,
            pages: res.pages ?? this.totalPages,
          });
          const safe = extractMountablePageHtml(res.html);
          if (safe) {
            this.mounted.add(nextPage);
            this.onPageReady(nextPage, safe);
          }
        })
        .catch(() => {
          // Non-fatal: individual page fetch failure leaves skeleton intact
        })
        .finally(() => {
          if (gen === this.generation) this.inFlight.delete(nextPage);
          this.activeCount = Math.max(0, this.activeCount - 1);
          if (!this.disposed) this.pump();
        });
    }
  }
}

export function computeViewportRenderWindow(
  centerPage: number,
  totalPages: number,
  radius = DEFAULT_VIEWPORT_RADIUS,
): { readonly start: number; readonly end: number } {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safeCenter = Math.max(1, Math.min(safeTotal, Math.floor(centerPage)));
  const safeRadius = Math.max(1, Math.floor(radius));
  return {
    start: Math.max(1, safeCenter - safeRadius),
    end: Math.min(safeTotal, safeCenter + safeRadius),
  };
}

export function resolveAdaptiveRailLayout(
  stageWidth: number,
  requestedRailWidth: number,
): { readonly isWide: boolean; readonly clampedRailWidth: number } {
  const safeStage = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 1280;
  const isWide = safeStage >= READER_WIDE_BREAKPOINT;
  if (!isWide) return { isWide: false, clampedRailWidth: safeStage };
  const maxRail = Math.max(READER_MIN_RAIL_WIDTH, Math.min(520, safeStage - READER_MIN_PDF_WIDTH - 20));
  const safeReq = Number.isFinite(requestedRailWidth) ? requestedRailWidth : 390;
  return { isWide: true, clampedRailWidth: Math.max(READER_MIN_RAIL_WIDTH, Math.min(maxRail, Math.round(safeReq))) };
}

export function repairPdfSelectionSpacing(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/([A-Za-z])-\s*\n\s*([a-z])/g, "$1$2")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/([,;:])([A-Za-z])/g, "$1 $2")
    .replace(/([a-z]{2,}\.)([A-Z][a-z]{2,})/g, "$1 $2")
    .replace(/\b(of|in|to|on|by|as|at|or|the|and|for|with|from|into|that|this|using|between|within|across|under|over)([A-Z][a-z]{2,})/g, "$1 $2")
    .replace(/\b(the)(diagnostics|posterior|likelihood|parameters|distribution|convergence|analysis|algorithm|program|software|method|model|results|phylogenetic|mitochondrial|evolution)\b/gi, "$1 $2")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export type ParsedWebViewMessage =
  | { readonly type: "page"; readonly page: number }
  | { readonly type: "selection"; readonly text: string };

export function parseWebViewMessage(raw: string): ParsedWebViewMessage | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as { type?: unknown; page?: unknown; text?: unknown };
      if (parsed.type === "page" && typeof parsed.page === "number" && Number.isFinite(parsed.page) && parsed.page >= 1) {
        return { type: "page", page: Math.floor(parsed.page) };
      }
      if (parsed.type === "selection" && typeof parsed.text === "string") {
        const cleaned = repairPdfSelectionSpacing(parsed.text);
        return cleaned ? { type: "selection", text: cleaned.slice(0, 4000) } : null;
      }
    } catch {
      // Fall through to plain text selection
    }
  }
  const cleaned = repairPdfSelectionSpacing(trimmed);
  return cleaned ? { type: "selection", text: cleaned.slice(0, 4000) } : null;
}

/**
 * Lightweight rect-aware selection bridge injected into standalone single-page WebViews (e.g. DetachedPaperPane).
 */
export function buildSinglePageSelectionScript(): string {
  return `<script>(function(){
if(window.__droneSelectionBridge)return;
window.__droneSelectionBridge=true;
function extractSpaced(){
  var sel=window.getSelection?window.getSelection():null;
  if(!sel||sel.rangeCount===0)return "";
  var range=sel.getRangeAt(0),raw=String(sel).trim();
  if(!raw)return "";
  try{
    var anc=range.commonAncestorContainer,root=anc.nodeType===1?anc:anc.parentElement;
    if(!root)return raw;
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),parts=[],prev=null;
    while(w.nextNode()){
      var node=w.currentNode;if(!range.intersectsNode(node))continue;
      var txt=node.nodeValue||"";
      if(node===range.startContainer&&node===range.endContainer)txt=txt.slice(range.startOffset,range.endOffset);
      else if(node===range.startContainer)txt=txt.slice(range.startOffset);
      else if(node===range.endContainer)txt=txt.slice(0,range.endOffset);
      if(!txt)continue;
      var el=node.parentElement,rect=el&&el.getBoundingClientRect?el.getBoundingClientRect():null;
      if(parts.length>0&&prev&&rect){
        var ps=parts[parts.length-1];
        if(!/\\s$/.test(ps)&&!/^\\s/.test(txt)&&(Math.abs(rect.top-prev.top)>4||rect.left-prev.right>1.2))parts.push(" ");
      }
      parts.push(txt);prev=rect;
    }
    return parts.join("").trim()||raw;
  }catch(e){return raw;}
}
document.onmouseup=function(){
  var t=extractSpaced();
  if(t&&window.nsh&&window.nsh.postMessage)window.nsh.postMessage(JSON.stringify({type:"selection",text:t.slice(0,4000)}));
};
})();</script>`;
}
