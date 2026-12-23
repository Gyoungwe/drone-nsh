/**
 * Performance & layout helpers for the Literature PDF Reader:
 * - Strict viewport-windowed continuous PDF rendering (`currentPage ± 2`) with height-preserving recycling
 * - Per-paper bounded page cache so continuous/single-page navigation never re-fetches rendered pages
 * - rAF-throttled visible-page detection that only notifies on genuine page changes
 * - Rect-aware PDF text selection spacing repair (prevents glued words like "Tracerprogram")
 * - Narrow-container adaptive rail clamping so the PDF canvas is never squeezed
 */

export const READER_WIDE_BREAKPOINT = 860;
export const READER_MIN_PDF_WIDTH = 420;
export const READER_MIN_RAIL_WIDTH = 280;
export const DEFAULT_VIEWPORT_RADIUS = 2;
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
    // Refresh LRU order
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
 * Fetches a page range for continuous-scroll mode in small concurrent batches of 2,
 * reusing `sharedPdfPageCache` so already-rendered pages never trigger redundant IPC calls.
 */
export async function fetchContinuousWindowPages(params: {
  paperId: string;
  startPage: number;
  endPage: number;
  totalPages: number;
  activePage: number;
  activeHtml: string;
  activeText?: string;
  fetchPage: (paperId: string, page: number) => Promise<{ html: string; text?: string; pages?: number }>;
  isStale: () => boolean;
}): Promise<{ page: number; html: string }[] | null> {
  if (params.activeHtml) {
    sharedPdfPageCache.set(params.paperId, params.activePage, {
      html: params.activeHtml,
      text: params.activeText,
      pages: params.totalPages,
    });
  }
  const fetched: { page: number; html: string }[] = [];
  for (let p = params.startPage; p <= params.endPage; p += 2) {
    if (params.isStale()) return null;
    const batchNums = p + 1 <= params.endPage ? [p, p + 1] : [p];
    const batchPages = await Promise.all(
      batchNums.map(async (pageNum) => {
        if (pageNum === params.activePage && params.activeHtml) {
          return { page: pageNum, html: params.activeHtml };
        }
        const cached = sharedPdfPageCache.get(params.paperId, pageNum);
        if (cached?.html) return { page: pageNum, html: cached.html };
        const res = await params.fetchPage(params.paperId, pageNum).catch(() => null);
        if (res?.html) {
          sharedPdfPageCache.set(params.paperId, pageNum, {
            html: res.html,
            text: res.text,
            pages: res.pages ?? params.totalPages,
          });
          return { page: pageNum, html: res.html };
        }
        return { page: pageNum, html: "" };
      }),
    );
    fetched.push(...batchPages);
  }
  return params.isStale() ? null : fetched;
}

/**
 * Computes the strict active DOM render window (`centerPage ± radius`, default `± 2`)
 * inside continuous scroll mode. Pages outside this window stay dehydrated as lightweight
 * fixed-height placeholders so memory & paint cost stay constant even for 100+ page PDFs.
 */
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

/**
 * Computes whether the reader is wide enough for side-by-side PDF + Right Rail,
 * and clamps the right rail width so the PDF canvas always retains at least `READER_MIN_PDF_WIDTH`.
 */
export function resolveAdaptiveRailLayout(
  stageWidth: number,
  requestedRailWidth: number,
): { readonly isWide: boolean; readonly clampedRailWidth: number } {
  const safeStage = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 1280;
  const isWide = safeStage >= READER_WIDE_BREAKPOINT;
  if (!isWide) {
    return { isWide: false, clampedRailWidth: safeStage };
  }
  const maxRail = Math.max(READER_MIN_RAIL_WIDTH, Math.min(520, safeStage - READER_MIN_PDF_WIDTH - 20));
  const safeReq = Number.isFinite(requestedRailWidth) ? requestedRailWidth : 390;
  const clampedRailWidth = Math.max(READER_MIN_RAIL_WIDTH, Math.min(maxRail, Math.round(safeReq)));
  return { isWide: true, clampedRailWidth };
}

/**
 * Repairs common PDF text-layer selection artifacts where adjacent spans glue words together:
 * - Soft line-wrap hyphens (`evolu-\ntion` -> `evolution`)
 * - Missing spaces after sentence/clause punctuation (`diagnostics.The` -> `diagnostics. The`)
 * - Common glued English function-word prefixes (`thediagnostics` -> `the diagnostics`, `ofBayesian` -> `of Bayesian`)
 */
export function repairPdfSelectionSpacing(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/([A-Za-z])-\s*\n\s*([a-z])/g, "$1$2")
    .replace(/\s*\n+\s*/g, " ")
    // Space after punctuation followed immediately by a letter (preserve decimals like 0.05 and URLs)
    .replace(/([,;:])([A-Za-z])/g, "$1 $2")
    .replace(/([a-z]{2,}\.)([A-Z][a-z]{2,})/g, "$1 $2")
    // Separate glued lowercase word + Capitalized word when left side is a common academic preposition/article
    .replace(/\b(of|in|to|on|by|as|at|or|the|and|for|with|from|into|that|this|using|between|within|across|under|over)([A-Z][a-z]{2,})/g, "$1 $2")
    // Separate glued "the" + long lowercase academic word when clearly concatenated (e.g. "thediagnostics")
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
 * Generates an inline WebView script that:
 * 1. Extracts text selections using span bounding-rect gaps so PDF text layers don't glue adjacent words.
 * 2. In continuous mode, enforces strict viewport windowing (`visiblePage ± radius`):
 *    - Hydrates sections near the viewport from `<template class="drone-page-tpl">` and aligns only hydrated sections.
 *    - Dehydrates distant sections back into `<template>` while preserving their exact measured height.
 *    - Throttles scroll detection via `requestAnimationFrame` and posts `{type:"page",page}` ONLY when page changes.
 */
export function buildContinuousViewportScript(focusPage: number | null, radius = DEFAULT_VIEWPORT_RADIUS): string {
  const safeFocus = focusPage !== null && Number.isFinite(focusPage) && focusPage >= 1 ? Math.floor(focusPage) : 1;
  const safeRadius = Math.max(1, Math.floor(radius));
  return `<script>(function(){
var RADIUS=${safeRadius};
var lastReported=${safeFocus};
var rafId=0;
function alignSection(sec){
  if(!sec||sec.dataset.aligned==="1")return;
  var w=sec.clientWidth;
  if(!w)return;
  var spans=Array.from(sec.querySelectorAll("span[data-width]"));
  var ks=spans.map(function(e){return e.offsetWidth>0?w*Number(e.dataset.width)/e.offsetWidth:0;});
  spans.forEach(function(e,i){if(Number.isFinite(ks[i])&&ks[i]>0)e.style.transform="scaleX("+ks[i]+")";});
  sec.dataset.aligned="1";
}
function hydrateSection(sec){
  var frame=sec&&sec.querySelector(".drone-page-frame");
  if(!frame||frame.dataset.hydrated==="1")return;
  var tpl=sec.querySelector("template.drone-page-tpl");
  if(tpl&&tpl.content){
    while(frame.firstChild)frame.removeChild(frame.firstChild);
    frame.appendChild(tpl.content.cloneNode(true));
    frame.dataset.hydrated="1";
    sec.dataset.aligned="0";
    alignSection(sec);
  }
}
function dehydrateSection(sec){
  var frame=sec&&sec.querySelector(".drone-page-frame");
  if(!frame||frame.dataset.hydrated!=="1")return;
  var tpl=sec.querySelector("template.drone-page-tpl");
  if(!tpl)return;
  var h=Math.max(320,Math.round(frame.offsetHeight||Number(frame.dataset.estHeight||920)));
  frame.dataset.estHeight=String(h);
  while(frame.firstChild)frame.removeChild(frame.firstChild);
  var ph=document.createElement("div");
  ph.className="drone-page-placeholder";
  ph.style.minHeight=Math.max(240,h)+"px";
  frame.appendChild(ph);
  frame.dataset.hydrated="0";
  sec.dataset.aligned="0";
}
function detectVisiblePage(){
  var secs=document.querySelectorAll("section[data-page]");
  if(!secs.length)return lastReported;
  var mid=(window.innerHeight||720)*0.35;
  var best=lastReported;
  var bestDist=Infinity;
  for(var i=0;i<secs.length;i++){
    var r=secs[i].getBoundingClientRect();
    var p=Number(secs[i].dataset.page);
    if(!Number.isFinite(p))continue;
    var dist=r.top<=mid&&r.bottom>=mid?0:Math.min(Math.abs(r.top-mid),Math.abs(r.bottom-mid));
    if(dist<bestDist){bestDist=dist;best=p;}
  }
  return best;
}
function syncWindow(centerPage,notify){
  var secs=document.querySelectorAll("section[data-page]");
  for(var i=0;i<secs.length;i++){
    var p=Number(secs[i].dataset.page);
    if(!Number.isFinite(p))continue;
    if(Math.abs(p-centerPage)<=RADIUS){hydrateSection(secs[i]);}
    else{dehydrateSection(secs[i]);}
  }
  if(notify&&centerPage!==lastReported){
    lastReported=centerPage;
    if(window.nsh&&window.nsh.postMessage){
      window.nsh.postMessage(JSON.stringify({type:"page",page:centerPage}));
    }
  }
}
function onScroll(){
  if(rafId)return;
  var schedule=typeof requestAnimationFrame==="function"?requestAnimationFrame:function(fn){return setTimeout(fn,16);};
  rafId=schedule(function(){
    rafId=0;
    var p=detectVisiblePage();
    syncWindow(p,true);
  });
}
function extractSpacedSelection(){
  var sel=window.getSelection?window.getSelection():null;
  if(!sel||sel.rangeCount===0)return "";
  var range=sel.getRangeAt(0);
  var raw=String(sel).trim();
  if(!raw)return "";
  try{
    var ancestor=range.commonAncestorContainer;
    var root=ancestor.nodeType===1?ancestor:ancestor.parentElement;
    if(!root)return raw;
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    var parts=[];
    var prevRect=null;
    while(w.nextNode()){
      var node=w.currentNode;
      if(!range.intersectsNode(node))continue;
      var txt=node.nodeValue||"";
      if(node===range.startContainer&&node===range.endContainer){txt=txt.slice(range.startOffset,range.endOffset);}
      else if(node===range.startContainer){txt=txt.slice(range.startOffset);}
      else if(node===range.endContainer){txt=txt.slice(0,range.endOffset);}
      if(!txt)continue;
      var el=node.parentElement;
      var rect=el&&el.getBoundingClientRect?el.getBoundingClientRect():null;
      if(parts.length>0&&prevRect&&rect){
        var prevStr=parts[parts.length-1];
        var needsSpace=!/\\s$/.test(prevStr)&&!/^\\s/.test(txt);
        var lineJump=Math.abs(rect.top-prevRect.top)>4;
        var horizGap=rect.left-prevRect.right>1.2;
        if(needsSpace&&(lineJump||horizGap))parts.push(" ");
      }
      parts.push(txt);
      prevRect=rect;
    }
    var joined=parts.join("").trim();
    return joined||raw;
  }catch(e){return raw;}
}
window.addEventListener("scroll",onScroll,{passive:true});
window.addEventListener("resize",function(){
  document.querySelectorAll('section[data-page]').forEach(function(sec){
    var frame=sec.querySelector('.drone-page-frame');
    if(frame&&frame.dataset.hydrated==="1"){sec.dataset.aligned="0";alignSection(sec);}
  });
},{passive:true});
document.addEventListener("mouseup",function(){
  var t=extractSpacedSelection();
  if(t&&window.nsh&&window.nsh.postMessage){
    window.nsh.postMessage(JSON.stringify({type:"selection",text:t.slice(0,4000)}));
  }
});
syncWindow(${safeFocus},false);
})();</script>`;
}

/**
 * Lightweight rect-aware selection bridge injected into single-page PDF views too,
 * so word spacing is repaired identically in both single-page and continuous modes.
 */
export function buildSinglePageSelectionScript(): string {
  return `<script>(function(){
if(window.__droneSelectionBridge)return;
window.__droneSelectionBridge=true;
function extractSpaced(){
  var sel=window.getSelection?window.getSelection():null;
  if(!sel||sel.rangeCount===0)return "";
  var range=sel.getRangeAt(0);
  var raw=String(sel).trim();
  if(!raw)return "";
  try{
    var ancestor=range.commonAncestorContainer;
    var root=ancestor.nodeType===1?ancestor:ancestor.parentElement;
    if(!root)return raw;
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    var parts=[];
    var prevRect=null;
    while(w.nextNode()){
      var node=w.currentNode;
      if(!range.intersectsNode(node))continue;
      var txt=node.nodeValue||"";
      if(node===range.startContainer&&node===range.endContainer){txt=txt.slice(range.startOffset,range.endOffset);}
      else if(node===range.startContainer){txt=txt.slice(range.startOffset);}
      else if(node===range.endContainer){txt=txt.slice(0,range.endOffset);}
      if(!txt)continue;
      var el=node.parentElement;
      var rect=el&&el.getBoundingClientRect?el.getBoundingClientRect():null;
      if(parts.length>0&&prevRect&&rect){
        var prevStr=parts[parts.length-1];
        var needsSpace=!/\\s$/.test(prevStr)&&!/^\\s/.test(txt);
        var lineJump=Math.abs(rect.top-prevRect.top)>4;
        var horizGap=rect.left-prevRect.right>1.2;
        if(needsSpace&&(lineJump||horizGap))parts.push(" ");
      }
      parts.push(txt);
      prevRect=rect;
    }
    var joined=parts.join("").trim();
    return joined||raw;
  }catch(e){return raw;}
}
document.onmouseup=function(){
  var t=extractSpaced();
  if(t&&window.nsh&&window.nsh.postMessage){
    window.nsh.postMessage(JSON.stringify({type:"selection",text:t.slice(0,4000)}));
  }
};
})();</script>`;
}
