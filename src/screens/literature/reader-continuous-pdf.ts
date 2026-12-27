import type { LiteratureAnnotation, LiteraturePageDimension } from "../../client";
import { language } from "../../i18n";
import { palette } from "../../theme";
import { buildReaderAnnotationsRuntimeScript, safeJsonForJs } from "./reader-webview-annotations";

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  colon: ":", tab: "\t", newline: "\n", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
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

function stripPatternLoop(input: string, patterns: readonly RegExp[]): { readonly value: string; readonly converged: boolean } {
  let current = input;
  for (let pass = 0; pass < 8; pass += 1) {
    let next = current;
    for (const pattern of patterns) next = next.replace(pattern, "");
    if (next === current) return { value: current, converged: true };
    current = next;
  }
  let verify = current;
  for (const pattern of patterns) verify = verify.replace(pattern, "");
  return verify !== current ? { value: "", converged: false } : { value: current, converged: true };
}

const SAFE_RASTER_DATA_URI_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function isSafeCssUrlTarget(rawTarget: string): boolean {
  const cleaned = decodeBasicEntities(rawTarget).replace(/[\u0000-\u0020]+/g, "").replace(/^['"]|['"]$/g, "");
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
    .replace(/url\s*\(\s*(['"]?)(?!data:image\/(?:png|jpeg|jpg|webp|gif);base64,|#)[^)]*\1\s*\)/gi, "none")
    .replace(/url\s*\([^)]*$/gi, "none");
}

function isSafeSrcsetValue(rawVal: string): boolean {
  const candidates = rawVal.split(",").map((part) => part.trim()).filter(Boolean);
  for (const candidate of candidates) {
    const urlToken = candidate.split(/\s+/)[0] ?? "";
    const decodedCompact = decodeBasicEntities(urlToken).replace(/[\u0000-\u0020]+/g, "");
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(decodedCompact);
    if ((hasScheme || decodedCompact.startsWith("//")) && !SAFE_RASTER_DATA_URI_RE.test(decodedCompact)) return false;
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
      const attrPattern = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let match: RegExpExecArray | null;
      while ((match = attrPattern.exec(attrSource)) !== null) {
        const name = match[1]!;
        const lower = name.toLowerCase();
        const local = lower.includes(":") ? lower.slice(lower.lastIndexOf(":") + 1) : lower;
        if (local.startsWith("on") || local === "srcdoc") continue;
        if (restrictExternalSrc && local === "ping") continue;
        const val = match[2] ?? match[3] ?? match[4];
        if (val !== undefined) {
          const decoded = decodeBasicEntities(val);
          const decodedCompact = decoded.replace(/[\u0000-\u0020]+/g, "");
          if (restrictExternalSrc && local === "srcset" && !isSafeSrcsetValue(val)) continue;
          if (
            local === "href" || local === "src" || local === "action" || local === "formaction" ||
            (restrictExternalSrc && (local === "poster" || local === "background" || local === "data" || local === "codebase"))
          ) {
            const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(decodedCompact);
            if (hasScheme || decodedCompact.startsWith("//")) {
              const allowedData = SAFE_RASTER_DATA_URI_RE.test(decodedCompact);
              const allowExternalHttp = !restrictExternalSrc || (local === "href" && tagName.toLowerCase() === "a");
              if (!allowedData && !(allowExternalHttp && /^https?:/i.test(decodedCompact))) continue;
            }
          }
          if (local === "style") {
            const noComments = decoded.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
            if (noComments.includes("\\") || /javascript:|vbscript:|expression\s*\(|@import/i.test(noComments.replace(/[\u0000-\u0020]+/g, "")) || hasUnsafeCssUrls(noComments)) continue;
          } else if (
            /javascript:|vbscript:|data:text\/html|data:image\/svg\+xml|file:\/\//i.test(decodedCompact) ||
            (decoded.includes("\\") && /url/i.test(decodedCompact.replace(/\\/g, ""))) ||
            hasUnsafeCssUrls(decoded)
          ) continue;
          kept.push(`${name}="${val.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"`);
        } else kept.push(name);
      }
      return kept.length > 0 ? `<${tagName} ${kept.join(" ")}${selfClose}>` : `<${tagName}${selfClose}>`;
    },
  );
}

export function sanitizeStitchedHead(headSource: string): string {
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
  const safeStyles = (withoutScripts.value.match(/<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi) ?? []).map((block) => {
    const m = /<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/i.exec(block);
    if (!m) return "";
    const sanitized = sanitizeCssBlock(m[1]!);
    return sanitized.includes("<") || /<\/style/i.test(sanitized) ? "" : `<style>${sanitized}</style>`;
  });
  return [...safeMetas, ...safeStyles].filter(Boolean).join("\n") || `<meta charset="utf-8">`;
}

export function sanitizeStitchedPageBody(html: string): string {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const base = bodyMatch ? bodyMatch[1]! : html;
  const stripped = stripPatternLoop(base, [
    /<!--[\s\S]*?(?:-->|$)/g,
    /<!(?:doctype|entity)[^>]*>/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?script\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?script\b[^>]*>/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?style\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?style\s*>|$)/gi,
    /<(?:[a-z][a-z0-9_.-]*:)?(iframe|object|applet|form|noscript|svg|foreignObject|animate\w*|set|handler|video|audio)\b[^>]*>[\s\S]*?(?:<\/(?:[a-z][a-z0-9_.-]*:)?\1\s*>|$)/gi,
    /<\/?(?:[a-z][a-z0-9_.-]*:)?(?:iframe|object|embed|applet|base|link|meta|form|noscript|svg|foreignObject|animate\w*|set|handler|video|audio|source)\b[^>]*\/?>/gi,
    /<\/?(?:html|head|body|section)\b[^>]*>/gi,
  ]);
  return stripped.converged ? sanitizeHtmlTagAttributes(stripped.value.trim(), true) : "";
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

export function buildSandboxedHtmlPreview(rawContent: string, isSvg = false, options?: { readonly fitCanvas?: boolean }): string {
  const safe = sanitizeHtmlPreviewFragment(rawContent);
  if (isSvg) {
    const svgCss = options?.fitCanvas
      ? "html,body{margin:0;padding:0;width:100%;height:100%;background:#ffffff;display:flex;justify-content:center;align-items:center;overflow:hidden;box-sizing:border-box;}svg{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;display:block;}"
      : "html,body{margin:0;padding:12px;background:#ffffff;display:flex;justify-content:center;align-items:flex-start;box-sizing:border-box;}svg{max-width:100%;height:auto;}";
    return `<!doctype html><html><head>${PREVIEW_CSP_META}<meta charset="utf-8"><style>${svgCss}</style></head><body>${safe}</body></html>`;
  }
  const safeStyles: string[] = [];
  const withoutStyles = safe.replace(/<style>([\s\S]*?)<\/style>/gi, (block) => { safeStyles.push(block); return ""; });
  const safeBody = withoutStyles.replace(/<title\b[^>]*>[\s\S]*?(?:<\/title\s*>|$)/gi, "").replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "").trim();
  return `<!doctype html><html><head>${PREVIEW_CSP_META}<meta charset="utf-8">${safeStyles.join("")}</head><body>${safeBody}</body></html>`;
}

export interface ContinuousPdfPage { readonly page: number; readonly html: string; }
export interface ContinuousShellOptions {
  readonly totalPages: number; readonly pageDimensions?: readonly LiteraturePageDimension[];
  readonly initialPage?: number; readonly zoom?: string; readonly bridgeToken?: string; readonly lang?: "zh" | "en";
}

const CONTINUOUS_READER_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'">';

/**
 * Mount-Once Continuous PDF Shell (~12 KB for 50+ pages):
 * - Mounted ONCE per paper; page images/spans hydrate incrementally via `window.__droneReader.mountPage`.
 * - `.drone-page-frame` owns `position: relative` (fixing H4 badge vertical drift) so image, spans, and `.drone-ann-layer` share exact (0,0)->(100%,100%) origin.
 * - Unmounts `<img>` & `<span>` beyond visiblePage ± 3 while preserving measured height and `.drone-ann-layer`.
 */
export function buildContinuousReaderShellHtml(options: ContinuousShellOptions): string {
  const total = Math.max(1, Math.floor(options.totalPages));
  const initialPage = Math.max(1, Math.min(total, Math.floor(options.initialPage ?? 1)));
  const p = palette();
  const isZh = (options.lang ?? language()) === "zh";
  const dimMap = new Map<number, LiteraturePageDimension>();
  for (const d of options.pageDimensions ?? []) dimMap.set(d.page, d);

  const sections: string[] = [];
  for (let k = 1; k <= total; k++) {
    const dim = dimMap.get(k);
    const w = dim && dim.width > 0 ? dim.width : 612;
    const h = dim && dim.height > 0 ? dim.height : 792;
    sections.push(
      `<section id="page-${k}" data-page="${k}" class="drone-page-sec"><div class="drone-page-badge">${isZh ? `第 ${k} / ${total} 页` : `Page ${k} / ${total}`}</div><div class="drone-page-frame" data-page="${k}" data-hydrated="0" style="aspect-ratio:${w}/${h}"><div class="drone-page-content"><div class="drone-page-skeleton"></div></div><div class="drone-ann-layer" data-page="${k}"></div></div></section>`,
    );
  }

  const css = [
    "*{box-sizing:border-box}",
    `html,body{margin:0;padding:0;background:${p.canvas};color:${p.ink};font-family:-apple-system,BlinkMacSystemFont,sans-serif;overflow-x:auto;}`,
    "#drone-pages-root{width:100%;margin:0 auto;padding:12px 16px 48px;overflow-x:auto;}",
    ".drone-page-sec{margin:0 0 18px;contain:style;}",
    `.drone-page-badge{font:500 11px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;color:${p.inkSubtle};padding:4px 8px;margin:0 0 6px;border-bottom:1px solid ${p.border};user-select:none;font-variant-numeric:tabular-nums;}`,
    `.drone-page-frame{position:relative;width:100%;max-width:820px;margin:0 auto;background:#ffffff;border:1px solid ${p.border};border-radius:4px;overflow:hidden;}`,
    ".drone-page-content{position:relative;width:100%;height:100%;}",
    ".drone-page-content img{display:block;width:100%;height:auto;user-select:none;-webkit-user-drag:none;}",
    ".drone-page-content span{position:absolute;color:transparent;white-space:pre;transform-origin:0 0;line-height:1;cursor:text;}",
    `.drone-page-skeleton{width:100%;height:100%;min-height:360px;background:${p.surfaceSubtle};}`,
    ".drone-ann-layer{position:absolute;inset:0;pointer-events:none;}",
    ".drone-ann-hl{position:absolute;mix-blend-mode:multiply;border-radius:2px;pointer-events:auto;cursor:pointer;}",
    ".drone-ann-ul{position:absolute;border-bottom:2px solid transparent;pointer-events:auto;cursor:pointer;}",
    ".drone-ann-area{position:absolute;border:2px solid;border-radius:3px;pointer-events:auto;cursor:pointer;}",
    `.drone-ann-pin{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:6px;border:2px solid ${p.canvas};pointer-events:auto;cursor:pointer;padding:0;}`,
    `.drone-ann-badge{position:absolute;top:-3px;right:-3px;width:6px;height:6px;border-radius:999px;border:1px solid ${p.canvas};}`,
    `.drone-area-draft{position:absolute;border:1.5px dashed ${p.primary};background:color-mix(in srgb, ${p.primary} 12%, transparent);pointer-events:none;z-index:6;}`,
    `.drone-ann-pulse{outline:2.5px solid ${p.primary};outline-offset:2px;animation:dronePulse 1.2s ease-out;}`,
    "@keyframes dronePulse{0%{outline-offset:4px;opacity:1}50%{outline-offset:1px;opacity:.75}100%{outline-offset:2px;opacity:1}}",
    'body[data-tool="area"] .drone-page-frame{cursor:crosshair;}body[data-tool="note"] .drone-page-frame{cursor:copy;}',
    'mark[data-drone-hl="1"]{background:#FDE68A;color:#111;padding:0 1px;border-radius:2px;}',
  ].join("");

  const runtime = `(function(){
var TOTAL=${total},lastReported=${initialPage},guardUntil=0,rafId=0,scrollTimer=0,zoomTargetPx=0,currentSearch="",TOKEN=${safeJsonForJs(options.bridgeToken ?? "")};
function post(obj){if(window.nsh&&window.nsh.postMessage){if(TOKEN)obj.token=TOKEN;window.nsh.postMessage(JSON.stringify(obj));}}
function alignFrame(frame){
  if(!frame)return;
  var w=frame.clientWidth||zoomTargetPx||820;frame.style.setProperty("--drone-frame-w",w+"px");
  if(!frame.clientWidth)return;
  var spans=Array.from(frame.querySelectorAll(".drone-page-content span[data-width]"));
  var ks=spans.map(function(e){return e.offsetWidth>0?w*Number(e.dataset.width)/e.offsetWidth:0;});
  spans.forEach(function(e,i){if(Number.isFinite(ks[i])&&ks[i]>0)e.style.transform="scaleX("+ks[i]+")";});
}
function extractSpacedSelection(){
  var sel=window.getSelection?window.getSelection():null;if(!sel||sel.rangeCount===0)return "";
  var range=sel.getRangeAt(0),raw=String(sel).trim();if(!raw)return "";
  try{
    var anc=range.commonAncestorContainer,root=anc.nodeType===1?anc:anc.parentElement;if(!root)return raw;
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),parts=[],prev=null;
    while(w.nextNode()){
      var node=w.currentNode;if(!range.intersectsNode(node))continue;
      var txt=node.nodeValue||"";
      if(node===range.startContainer&&node===range.endContainer)txt=txt.slice(range.startOffset,range.endOffset);
      else if(node===range.startContainer)txt=txt.slice(range.startOffset);
      else if(node===range.endContainer)txt=txt.slice(0,range.endOffset);
      if(!txt)continue;
      var el=node.parentElement,rect=el&&el.getBoundingClientRect?el.getBoundingClientRect():null;
      if(parts.length>0&&prev&&rect){var ps=parts[parts.length-1];if(!/\\s$/.test(ps)&&!/^\\s/.test(txt)&&(Math.abs(rect.top-prev.top)>4||rect.left-prev.right>1.2))parts.push(" ");}
      parts.push(txt);prev=rect;
    }
    return parts.join("").trim()||raw;
  }catch(e){return raw;}
}
${buildReaderAnnotationsRuntimeScript()}
function detectVisiblePage(){
  var secs=document.querySelectorAll("section[data-page]");if(!secs.length)return lastReported;
  var mid=(window.innerHeight||720)*0.35,best=lastReported,bestDist=Infinity;
  for(var i=0;i<secs.length;i++){var r=secs[i].getBoundingClientRect(),p=Number(secs[i].dataset.page);if(!Number.isFinite(p))continue;var d=r.top<=mid&&r.bottom>=mid?0:Math.min(Math.abs(r.top-mid),Math.abs(r.bottom-mid));if(d<bestDist){bestDist=d;best=p;}}
  return best;
}
function recycleDistant(center){
  document.querySelectorAll("section[data-page]").forEach(function(sec){
    var p=Number(sec.dataset.page);if(Math.abs(p-center)<=3)return;
    var frame=sec.querySelector(".drone-page-frame");if(!frame||frame.dataset.hydrated!=="1")return;
    var h=frame.offsetHeight;if(h>200)frame.style.minHeight=Math.round(h)+"px";
    var content=frame.querySelector(".drone-page-content");
    if(content){while(content.firstChild)content.removeChild(content.firstChild);var sk=document.createElement("div");sk.className="drone-page-skeleton";content.appendChild(sk);}
    frame.dataset.hydrated="0";
  });
}
function emitViewport(p){lastReported=p;recycleDistant(p);post({type:"viewport",visiblePage:p,windowStart:Math.max(1,p-2),windowEnd:Math.min(TOTAL,p+2)});}
function flushScroll(){
  if(rafId&&typeof cancelAnimationFrame==="function")cancelAnimationFrame(rafId);
  if(scrollTimer)clearTimeout(scrollTimer);
  rafId=0;scrollTimer=0;var p=detectVisiblePage();if(p!==lastReported)emitViewport(p);
}
window.addEventListener("scroll",function(){
  if(Date.now()<guardUntil||rafId||scrollTimer)return;
  if(typeof requestAnimationFrame==="function")rafId=requestAnimationFrame(flushScroll);
  scrollTimer=setTimeout(flushScroll,80);
},{passive:true});
function alignHydrated(){document.querySelectorAll('.drone-page-frame[data-hydrated="1"]').forEach(alignFrame);}
window.addEventListener("resize",alignHydrated,{passive:true});
if(typeof ResizeObserver==="function"){var roRoot=document.getElementById("drone-pages-root");if(roRoot)new ResizeObserver(alignHydrated).observe(roRoot);}
function applySearchOnRoot(root,q){
  root.querySelectorAll('mark[data-drone-hl="1"]').forEach(function(om){var op=om.parentNode;if(op){op.replaceChild(document.createTextNode(om.textContent||""),om);op.normalize();}});
  if(!q)return;
  var re=new RegExp(q.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),"gi"),w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
  while(w.nextNode())nodes.push(w.currentNode);
  nodes.forEach(function(n){
    var par=n.parentElement;if(!par||par.tagName==="SCRIPT"||par.tagName==="STYLE"||par.tagName==="MARK")return;
    var txt=n.nodeValue||"";re.lastIndex=0;if(!re.test(txt))return;re.lastIndex=0;
    var frag=document.createDocumentFragment(),last=0,m;
    while((m=re.exec(txt))!==null){if(!m[0].length){re.lastIndex++;continue;}if(m.index>last)frag.appendChild(document.createTextNode(txt.slice(last,m.index)));var mk=document.createElement("mark");mk.setAttribute("data-drone-hl","1");mk.textContent=m[0];frag.appendChild(mk);last=m.index+m[0].length;}
    if(last<txt.length)frag.appendChild(document.createTextNode(txt.slice(last)));n.parentNode.replaceChild(frag,n);
  });
}
window.__droneReader={
  mountPage:function(pageNum,safeHtml){
    var sec=document.getElementById("page-"+pageNum);if(!sec)return;
    var frame=sec.querySelector(".drone-page-frame"),content=sec.querySelector(".drone-page-content");if(!frame||!content)return;
    var tpl=document.createElement("template");tpl.innerHTML=String(safeHtml||"").replace(/font-size:\s*([0-9.]+)vw/gi,"font-size:calc($1 * var(--drone-frame-w, 820px) / 100)");
    while(content.firstChild)content.removeChild(content.firstChild);content.appendChild(tpl.content.cloneNode(true));
    frame.dataset.hydrated="1";alignFrame(frame);if(currentSearch)applySearchOnRoot(content,currentSearch);renderPageAnnotations(pageNum);
  },
  setAnnotations:function(list){
    var next={},touched={};
    for(var i=0;i<list.length;i++){var a=list[i];(next[a.page]=next[a.page]||[]).push(a);}
    Object.keys(annsByPage).concat(Object.keys(next)).forEach(function(k){touched[k]=1;});
    annsByPage=next;Object.keys(touched).forEach(function(k){renderPageAnnotations(Number(k));});
  },
  setTool:function(t){activeTool=t||"select";document.body.dataset.tool=activeTool;},
  setZoom:function(z){
    var frames=document.querySelectorAll(".drone-page-frame");
    if(z==="fit"){zoomTargetPx=0;frames.forEach(function(f){f.style.width="100%";f.style.maxWidth="820px";f.style.minWidth="0";});}
    else{var n=Number(z);if(Number.isFinite(n)&&n>=0.5&&n<=2){zoomTargetPx=Math.round(820*n);var tp=zoomTargetPx+"px";frames.forEach(function(f){f.style.width=tp;f.style.minWidth=tp;f.style.maxWidth="none";});}}
    alignHydrated();
  },
  scrollToPage:function(p,opts){
    var sec=document.getElementById("page-"+p);if(!sec)return;
    guardUntil=Date.now()+350;lastReported=p;recycleDistant(p);
    if(sec.scrollIntoView)sec.scrollIntoView({behavior:(opts&&opts.behavior)||"smooth",block:"start"});
    if(opts&&opts.pulseAnnotationId){setTimeout(function(){pulseAnnotation(opts.pulseAnnotationId,Boolean(opts.reduceMotion));},180);}
  },
  setSearchQuery:function(q){currentSearch=q||"";document.querySelectorAll('.drone-page-frame[data-hydrated="1"] .drone-page-content').forEach(function(c){applySearchOnRoot(c,currentSearch);});}
};
window.__droneReader.setZoom(${safeJsonForJs(options.zoom ?? "fit")});
if(${initialPage}>1){window.__droneReader.scrollToPage(${initialPage},{behavior:"instant"});}
post({type:"reader_ready"});emitViewport(${initialPage});
})();`;

  return `<!doctype html><html data-drone-continuous="1"><head>${CONTINUOUS_READER_CSP_META}<meta charset="utf-8"><style>${css}</style></head><body data-tool="select"><div id="drone-pages-root">${sections.join("")}</div><script>${runtime}</script></body></html>`;
}

/**
 * Legacy helper kept for security-sanitization regression tests (`artifact-preview-format.test.ts`
 * and `literature-s3-28b.test.tsx`). Fixes H4 by putting `position: relative` on `.drone-page-frame`.
 */
export function stitchContinuousPdfHtml(
  pages: readonly (string | ContinuousPdfPage)[], headSource: string, focusPage?: number,
  _annotations?: readonly LiteratureAnnotation[], totalPages?: number,
): string {
  const extractedHead = sanitizeStitchedHead(headSource);
  const normalized: ContinuousPdfPage[] = pages.map((entry, idx) =>
    typeof entry === "string" ? { page: idx + 1, html: entry } : entry,
  );
  const resolvedTotal = Math.max(totalPages ?? 0, normalized.reduce((acc, item) => Math.max(acc, item.page), 0), 1);
  const safeFocus = typeof focusPage === "number" && Number.isFinite(focusPage) && focusPage >= 1 ? Math.floor(focusPage) : (normalized[0]?.page ?? 1);
  const isZh = language() === "zh";
  const sections = normalized.map(({ page, html }) => {
    const inner = html ? sanitizeStitchedPageBody(html) : "";
    if (!inner) return "";
    const safePage = Math.max(1, Math.floor(page));
    return `<section id="page-${safePage}" data-page="${safePage}"><div class="drone-page-badge">${isZh ? `第 ${safePage} / ${resolvedTotal} 页` : `Page ${safePage} / ${resolvedTotal}`}</div><div class="drone-page-frame" data-page="${safePage}" data-hydrated="1">${inner}</div></section>`;
  }).filter(Boolean).join("\n");
  const sectionStyle = `<style>section[data-page]{margin-bottom:16px;contain:layout style;}.drone-page-frame{position:relative;}.drone-page-badge{font:500 11px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;color:${palette().inkSubtle};padding:4px 10px;margin:0 0 6px;border-bottom:1px solid ${palette().border};user-select:none;}</style>`;
  const focusScript = typeof focusPage === "number" && Number.isFinite(focusPage) && focusPage >= 1
    ? `<script>(function(){var el=document.getElementById("page-${safeFocus}");if(el&&el.scrollIntoView)el.scrollIntoView({behavior:"instant",block:"start"});})();</script>` : "";
  return `<!doctype html><html data-drone-continuous="1"><head>${extractedHead}${sectionStyle}</head><body>${sections}${focusScript}</body></html>`;
}
