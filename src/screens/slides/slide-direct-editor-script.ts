import type {
  SlideBbox,
  SlideElementKind,
  SlideElementStyle,
  SlideNativePayloadKind,
  SlidePptxTier,
} from "../../client/protocol.generated";

export interface SlideDirectEditorScriptOptions {
  readonly active: boolean;
  readonly token: string;
  readonly accentColor: string;
  readonly surfaceColor: string;
  readonly inkColor: string;
  readonly borderColor: string;
  readonly lang?: "zh" | "en";
  readonly selectedElementId?: string | null;
}

export interface SlideSelectedElementPayload {
  readonly elementId: string;
  readonly tag: string;
  readonly kind: SlideElementKind;
  readonly pptxTier: SlidePptxTier;
  readonly style: SlideElementStyle;
  readonly bbox: SlideBbox;
  readonly text?: string;
  readonly nativePayloadKind?: SlideNativePayloadKind;
  readonly nativeJson?: Readonly<Record<string, unknown>>;
}

export type SlideDirectEditorMessage =
  | { readonly type: "slide_editor_ready" }
  | ({ readonly type: "slide_select" } & SlideSelectedElementPayload)
  | { readonly type: "slide_deselect" }
  | { readonly type: "slide_inline_editing"; readonly editing: boolean }
  | { readonly type: "slide_edit_commit"; readonly op: "update_text"; readonly elementId: string; readonly text: string }
  | { readonly type: "slide_edit_commit"; readonly op: "transform"; readonly elementId: string; readonly dx: number; readonly dy: number; readonly width: number; readonly height: number }
  | { readonly type: "slide_open_native_data"; readonly elementId: string; readonly kind: SlideNativePayloadKind; readonly nativeJson?: Readonly<Record<string, unknown>> };

const MAX_MSG_BYTES = 65_536;
const MAX_TEXT_LEN = 8_000;
const SAFE_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([0-9.,%\s/+-]+\)|[a-zA-Z]{3,24})$/;
const ELEMENT_ID_RE = /^[a-zA-Z0-9_.:-]{1,128}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_KINDS = new Set<SlideElementKind>(["text", "shape", "image", "connector", "table", "chart", "formula", "group", "path"]);
const VALID_NATIVE = new Set<SlideNativePayloadKind>(["table", "chart", "formula"]);

export function createSlideEditorBridgeToken(): string {
  return `se_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

function safeJson(value: unknown): string {
  return (JSON.stringify(value) ?? "null")
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function safeColor(raw: string, fallback: string): string {
  const t = raw.trim();
  return SAFE_COLOR_RE.test(t) ? t : fallback;
}

function hasForbiddenKeys(obj: unknown, depth = 0): boolean {
  if (!obj || typeof obj !== "object" || depth > 6) return false;
  if (Array.isArray(obj)) return obj.some((item) => hasForbiddenKeys(item, depth + 1));
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key) || hasForbiddenKeys((obj as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

function finiteNum(v: unknown, min = -50_000, max = 50_000): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 100) / 100 : null;
}

function parseElementId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return ELEMENT_ID_RE.test(s) ? s : null;
}

function parseBbox(raw: unknown): SlideBbox | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const x = finiteNum(r.x), y = finiteNum(r.y), w = finiteNum(r.w, 0, 50_000), h = finiteNum(r.h, 0, 50_000);
  return x !== null && y !== null && w !== null && h !== null ? { x, y, w, h } : null;
}

function parseStyle(raw: unknown): SlideElementStyle {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const sw = finiteNum(r.strokeWidth, 0, 100), op = finiteNum(r.opacity, 0, 1);
  const fs = finiteNum(r.fontSize, 4, 400), rx = finiteNum(r.rx, 0, 500);
  const anchor = r.textAnchor === "start" || r.textAnchor === "middle" || r.textAnchor === "end" ? r.textAnchor : undefined;
  return {
    ...(typeof r.fill === "string" && r.fill.length <= 40 ? { fill: r.fill } : {}),
    ...(typeof r.stroke === "string" && r.stroke.length <= 40 ? { stroke: r.stroke } : {}),
    ...(sw !== null ? { strokeWidth: sw } : {}),
    ...(op !== null ? { opacity: op } : {}),
    ...(fs !== null ? { fontSize: fs } : {}),
    ...(typeof r.fontFamily === "string" && r.fontFamily.length <= 80 ? { fontFamily: r.fontFamily } : {}),
    ...(typeof r.fontWeight === "string" && r.fontWeight.length <= 24 ? { fontWeight: r.fontWeight } : {}),
    ...(anchor ? { textAnchor: anchor } : {}),
    ...(rx !== null ? { rx } : {}),
  };
}

/** Maps element kind + PPTX compatibility tier to concise localized badge text. */
export function resolveSlidePptxTierBadge(kind: SlideElementKind, pptxTier: SlidePptxTier, lang: "zh" | "en" = "zh"): string {
  if (pptxTier === 3) return lang === "zh" ? "不支持 · 导出降级" : "Unsupported · Degrades";
  if (pptxTier === 2) return lang === "zh" ? "路径 · 仅移缩" : "Vector · Move & Scale";
  const labels: Record<SlideElementKind, readonly [string, string]> = {
    text: ["文本 · 原生可编辑", "Text · Native"],
    table: ["表格 · 原生 Excel", "Table · Native Excel"],
    chart: ["图表 · 原生图表", "Chart · Native"],
    formula: ["公式 · 原生 OMML", "Formula · Native OMML"],
    shape: ["形状 · 原生可编辑", "Shape · Native"],
    image: ["图片 · 原生可编辑", "Image · Native"],
    connector: ["连线 · 原生可编辑", "Connector · Native"],
    group: ["编组 · 整体移缩", "Group · Move & Scale"],
    path: ["路径 · 仅移缩", "Vector · Move & Scale"],
  };
  return labels[kind][lang === "zh" ? 0 : 1];
}

/** Strictly parses and validates whitelisted direct-editor bridge messages with token auth. */
export function parseSlideDirectEditorMessage(raw: unknown, expectedToken: string): SlideDirectEditorMessage | null {
  if (!expectedToken) return null;
  let data: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length === 0 || raw.length > MAX_MSG_BYTES) return null;
    const t = raw.trim();
    if (!t.startsWith("{") || !t.endsWith("}")) return null;
    try { data = JSON.parse(t); } catch { return null; }
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || hasForbiddenKeys(data)) return null;
  if (typeof raw !== "string") {
    try { if (JSON.stringify(data).length > MAX_MSG_BYTES) return null; } catch { return null; }
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj.token !== "string" || obj.token !== expectedToken) return null;

  if (obj.type === "slide_editor_ready") return { type: "slide_editor_ready" };
  if (obj.type === "slide_deselect") return { type: "slide_deselect" };
  if (obj.type === "slide_inline_editing") {
    return typeof obj.editing === "boolean" ? { type: "slide_inline_editing", editing: obj.editing } : null;
  }

  if (obj.type === "slide_select") {
    const elementId = parseElementId(obj.elementId);
    const kind = typeof obj.kind === "string" && VALID_KINDS.has(obj.kind as SlideElementKind) ? (obj.kind as SlideElementKind) : null;
    const tier = obj.pptxTier === 1 || obj.pptxTier === 2 || obj.pptxTier === 3 ? (obj.pptxTier as SlidePptxTier) : null;
    const bbox = parseBbox(obj.bbox);
    const tag = typeof obj.tag === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(obj.tag) ? obj.tag.toLowerCase() : null;
    if (!elementId || !kind || !tier || !bbox || !tag) return null;
    const nativePayloadKind = typeof obj.nativePayloadKind === "string" && VALID_NATIVE.has(obj.nativePayloadKind as SlideNativePayloadKind)
      ? (obj.nativePayloadKind as SlideNativePayloadKind) : undefined;
    const nativeJson = obj.nativeJson && typeof obj.nativeJson === "object" && !Array.isArray(obj.nativeJson)
      ? (obj.nativeJson as Record<string, unknown>) : undefined;
    const text = typeof obj.text === "string" ? obj.text.slice(0, MAX_TEXT_LEN) : undefined;
    return { type: "slide_select", elementId, tag, kind, pptxTier: tier, style: parseStyle(obj.style), bbox, text, nativePayloadKind, nativeJson };
  }

  if (obj.type === "slide_edit_commit") {
    const elementId = parseElementId(obj.elementId);
    if (!elementId) return null;
    if (obj.op === "update_text") {
      return typeof obj.text === "string" ? { type: "slide_edit_commit", op: "update_text", elementId, text: obj.text.slice(0, MAX_TEXT_LEN) } : null;
    }
    if (obj.op === "transform") {
      const dx = finiteNum(obj.dx), dy = finiteNum(obj.dy);
      const width = finiteNum(obj.width, 1, 50_000), height = finiteNum(obj.height, 1, 50_000);
      return dx !== null && dy !== null && width !== null && height !== null
        ? { type: "slide_edit_commit", op: "transform", elementId, dx, dy, width, height }
        : null;
    }
    return null;
  }

  if (obj.type === "slide_open_native_data") {
    const elementId = parseElementId(obj.elementId);
    const kind = typeof obj.kind === "string" && VALID_NATIVE.has(obj.kind as SlideNativePayloadKind)
      ? (obj.kind as SlideNativePayloadKind) : null;
    if (!elementId || !kind) return null;
    const nativeJson = obj.nativeJson && typeof obj.nativeJson === "object" && !Array.isArray(obj.nativeJson)
      ? (obj.nativeJson as Record<string, unknown>) : undefined;
    return { type: "slide_open_native_data", elementId, kind, nativeJson };
  }
  return null;
}

/** Restores selection highlight on an element after a flicker-free SVG update. */
export function buildSlideDirectEditorRestoreJs(elementId: string | null): string {
  const safeId = elementId && ELEMENT_ID_RE.test(elementId) ? safeJson(elementId) : "null";
  return `(function(){var e=window.__droneSlideEditor;if(e&&e.restore)e.restore(${safeId});})();`;
}

/** Builds host-injected WebView script for 60fps direct SVG selection, inline text edit, and drag/resize. */
export function buildSlideDirectEditorScript(options: SlideDirectEditorScriptOptions): string {
  const cfg = {
    active: Boolean(options.active),
    token: options.token,
    accent: safeColor(options.accentColor, "currentColor"),
    surface: safeColor(options.surfaceColor, "Canvas"),
    ink: safeColor(options.inkColor, "CanvasText"),
    border: safeColor(options.borderColor, "GrayText"),
    lang: options.lang === "en" ? "en" : "zh",
    selectedId: options.selectedElementId && ELEMENT_ID_RE.test(options.selectedElementId) ? options.selectedElementId : null,
  };
  return `(function(){
var C=${safeJson(cfg)},NS="http://www.w3.org/2000/svg";
var st=window.__droneSlideEditor||(window.__droneSlideEditor={});st.cfg=C;
var SKIP={defs:1,clippath:1,lineargradient:1,radialgradient:1,filter:1,style:1,metadata:1,title:1,desc:1};
var HPOS=[["nw",0,0],["n",0.5,0],["ne",1,0],["e",1,0.5],["se",1,1],["s",0.5,1],["sw",0,1],["w",0,0.5]];
function post(m){try{m.token=st.cfg.token;if(window.nsh&&window.nsh.postMessage)window.nsh.postMessage(JSON.stringify(m));}catch(_){}}
function getSvg(){return document.querySelector("svg");}
function svgScale(svg){try{var ctm=svg.getScreenCTM();if(ctm&&isFinite(ctm.a)&&ctm.a>0)return Math.max(0.05,ctm.a);}catch(_){}return 1;}
function toSvgPt(svg,cx,cy){
  try{var ctm=svg.getScreenCTM();if(ctm){var p=svg.createSVGPoint();p.x=cx;p.y=cy;var q=p.matrixTransform(ctm.inverse());return{x:q.x,y:q.y};}}catch(_){}
  var r=svg.getBoundingClientRect(),vb=(svg.getAttribute("viewBox")||"0 0 1280 720").split(/[\\s,]+/).map(Number);
  return{x:(vb[0]||0)+(cx-r.left)*((vb[2]||r.width||1280)/(r.width||1)),y:(vb[1]||0)+(cy-r.top)*((vb[3]||r.height||720)/(r.height||1))};
}
function classify(el){
  var rep=el.getAttribute("data-pptx-replace-with");
  if(rep==="table"||rep==="chart"||rep==="formula")return{kind:rep,tier:1,nativeKind:rep};
  var t=(el.tagName||"").toLowerCase();
  if(t==="text"||t==="tspan")return{kind:"text",tier:1};
  if(t==="image")return{kind:"image",tier:1};
  if(t==="line"||t==="polyline")return{kind:"connector",tier:1};
  if(t==="rect"||t==="circle"||t==="ellipse"||t==="polygon")return{kind:"shape",tier:1};
  if(t==="path")return{kind:"path",tier:2};
  if(t==="foreignobject")return{kind:"group",tier:3};
  return{kind:"group",tier:2};
}
function badgeText(k,tier){
  var lg=st.cfg.lang;
  if(tier===3)return lg==="zh"?"不支持 · 导出降级":"Unsupported · Degrades";
  if(tier===2)return lg==="zh"?"路径 · 仅移缩":"Vector · Move & Scale";
  var m=lg==="zh"?{text:"文本 · 原生可编辑",table:"表格 · 原生 Excel",chart:"图表 · 原生图表",formula:"公式 · 原生 OMML",shape:"形状 · 原生可编辑",image:"图片 · 原生可编辑",connector:"连线 · 原生可编辑",group:"编组 · 整体移缩",path:"路径 · 仅移缩"}:{text:"Text · Native",table:"Table · Native Excel",chart:"Chart · Native",formula:"Formula · Native OMML",shape:"Shape · Native",image:"Image · Native",connector:"Connector · Native",group:"Group · Move & Scale",path:"Vector · Move & Scale"};
  return m[k]||m.group;
}
function readNativeJson(el){var md=el.querySelector("metadata");if(!md||!md.textContent)return undefined;try{var v=JSON.parse(md.textContent);return v&&typeof v==="object"&&!Array.isArray(v)?v:undefined;}catch(_){return undefined;}}
function readBbox(el){try{var b=el.getBBox();return{x:Math.round(b.x*100)/100,y:Math.round(b.y*100)/100,w:Math.max(4,Math.round(b.width*100)/100),h:Math.max(4,Math.round(b.height*100)/100)};}catch(_){return{x:0,y:0,w:100,h:40};}}
function readStyle(el){
  var cs=window.getComputedStyle?window.getComputedStyle(el):null;
  var fs=parseFloat(el.getAttribute("font-size")||(cs&&cs.fontSize)||""),sw=parseFloat(el.getAttribute("stroke-width")||""),op=parseFloat(el.getAttribute("opacity")||""),rx=parseFloat(el.getAttribute("rx")||"");
  return{fill:el.getAttribute("fill")||(cs&&cs.fill)||undefined,stroke:el.getAttribute("stroke")||undefined,strokeWidth:isFinite(sw)?sw:undefined,opacity:isFinite(op)?op:undefined,fontSize:isFinite(fs)?Math.round(fs):undefined,fontFamily:el.getAttribute("font-family")||undefined,fontWeight:el.getAttribute("font-weight")||(cs&&cs.fontWeight)||undefined,textAnchor:el.getAttribute("text-anchor")||undefined,rx:isFinite(rx)?rx:undefined};
}
function pickTarget(raw){
  var svg=getSvg();if(!svg||!raw)return null;
  for(var el=raw;el&&el!==svg&&el!==document.body;el=el.parentElement){
    if(el.id==="__drone_se_overlay__")return null;
    if(el.getAttribute&&el.getAttribute("data-pptx-replace-with"))return el;
    var tag=(el.tagName||"").toLowerCase();
    if(tag==="tspan"&&el.parentElement&&(el.parentElement.tagName||"").toLowerCase()==="text")continue;
    if(!SKIP[tag]&&el.id)return el;
  }
  return null;
}
function clearOv(){
  var a=document.getElementById("__drone_se_overlay__");if(a&&a.parentNode)a.parentNode.removeChild(a);
  var b=document.getElementById("__drone_se_inline_edit__");if(b&&b.parentNode)b.parentNode.removeChild(b);
}
function drawOv(el){
  clearOv();if(!st.cfg.active||!el)return;
  var svg=getSvg();if(!svg)return;
  var b=readBbox(el),info=classify(el),g=document.createElementNS(NS,"g");g.setAttribute("id","__drone_se_overlay__");
  var r=document.createElementNS(NS,"rect");
  r.setAttribute("x",String(b.x));r.setAttribute("y",String(b.y));r.setAttribute("width",String(b.w));r.setAttribute("height",String(b.h));
  r.setAttribute("fill","none");r.setAttribute("stroke",st.cfg.accent);r.setAttribute("stroke-width","2");r.setAttribute("vector-effect","non-scaling-stroke");r.setAttribute("pointer-events","none");
  g.appendChild(r);
  var lbl=badgeText(info.kind,info.tier),bw=Math.max(84,lbl.length*9+16),bh=20,by=Math.max(2,b.y-bh-4);
  var bg=document.createElementNS(NS,"rect");
  bg.setAttribute("x",String(b.x));bg.setAttribute("y",String(by));bg.setAttribute("width",String(bw));bg.setAttribute("height",String(bh));bg.setAttribute("rx","4");bg.setAttribute("fill",st.cfg.accent);bg.setAttribute("pointer-events","none");g.appendChild(bg);
  var tx=document.createElementNS(NS,"text");
  tx.setAttribute("x",String(b.x+8));tx.setAttribute("y",String(by+14));tx.setAttribute("fill",st.cfg.surface);tx.setAttribute("font-size","11");tx.setAttribute("font-family","system-ui,sans-serif");tx.setAttribute("pointer-events","none");tx.textContent=lbl;g.appendChild(tx);
  var scale=svgScale(svg),hs=Math.round(10/scale),hh=hs/2,hsw=(1.5/scale).toFixed(2),hrx=(2/scale).toFixed(2);
  for(var i=0;i<HPOS.length;i++){
    var hp=HPOS[i],hr=document.createElementNS(NS,"rect");
    hr.setAttribute("data-se-handle",hp[0]);hr.setAttribute("x",String(b.x+b.w*hp[1]-hh));hr.setAttribute("y",String(b.y+b.h*hp[2]-hh));
    hr.setAttribute("width",String(hs));hr.setAttribute("height",String(hs));hr.setAttribute("rx",hrx);hr.setAttribute("fill",st.cfg.surface);hr.setAttribute("stroke",st.cfg.accent);hr.setAttribute("stroke-width",hsw);hr.style.cursor="pointer";g.appendChild(hr);
  }
  svg.appendChild(g);
}
function selectEl(el,silent){
  st.sel=el||null;
  if(!el){clearOv();if(!silent)post({type:"slide_deselect"});return;}
  drawOv(el);if(silent)return;
  var info=classify(el);
  post({type:"slide_select",elementId:el.id,tag:(el.tagName||"").toLowerCase(),kind:info.kind,pptxTier:info.tier,style:readStyle(el),bbox:readBbox(el),text:info.kind==="text"?(el.textContent||""):undefined,nativePayloadKind:info.nativeKind,nativeJson:info.nativeKind?readNativeJson(el):undefined});
}
function openInlineText(el){
  var old=document.getElementById("__drone_se_inline_edit__");if(old&&old.parentNode)old.parentNode.removeChild(old);
  var svg=getSvg(),scale=svg?svgScale(svg):1;
  var rect=el.getBoundingClientRect(),cs=window.getComputedStyle(el),ed=document.createElement("div");
  var fsPx=Math.max(10,Math.round((parseFloat(cs.fontSize)||16)*scale*10)/10);
  ed.id="__drone_se_inline_edit__";ed.setAttribute("contenteditable","plaintext-only");ed.textContent=el.textContent||"";
  ed.style.cssText="position:fixed;left:"+rect.left+"px;top:"+rect.top+"px;min-width:"+Math.max(60,rect.width+16)+"px;min-height:"+Math.max(20,rect.height+4)+"px;font-size:"+fsPx+"px;line-height:1.2;color:"+(cs.fill||st.cfg.ink)+";background:"+st.cfg.surface+";border:2px solid "+st.cfg.accent+";border-radius:4px;padding:1px 3px;box-sizing:border-box;outline:none;z-index:2147483646;white-space:pre-wrap;";
  var done=false;
  post({type:"slide_inline_editing",editing:true});
  function finish(commit){if(done)return;done=true;var val=ed.textContent||"";if(ed.parentNode)ed.parentNode.removeChild(ed);post({type:"slide_inline_editing",editing:false});if(commit&&val!==(el.textContent||"")){el.textContent=val;post({type:"slide_edit_commit",op:"update_text",elementId:el.id,text:val});}}
  ed.addEventListener("blur",function(){finish(true);});
  ed.addEventListener("keydown",function(ev){if(ev.key==="Escape"){ev.preventDefault();finish(false);}else if((ev.metaKey||ev.ctrlKey)&&ev.key==="Enter"){ev.preventDefault();finish(true);}});
  document.body.appendChild(ed);ed.focus();
}
st.restore=function(id){if(!st.cfg.active||!id){clearOv();st.sel=null;return;}var el=document.getElementById(id);if(el)selectEl(el,true);else{clearOv();st.sel=null;}};
if(!st.bound){
  st.bound=true;var drag=null;
  document.addEventListener("pointerdown",function(ev){
    if(!st.cfg.active||ev.button!==0||(ev.target&&ev.target.id==="__drone_se_inline_edit__"))return;
    var svg=getSvg();if(!svg)return;
    var handle=ev.target&&ev.target.getAttribute&&ev.target.getAttribute("data-se-handle");
    if(handle&&st.sel){ev.preventDefault();var sb=readBbox(st.sel);drag={mode:"resize",handle:handle,el:st.sel,start:toSvgPt(svg,ev.clientX,ev.clientY),box:sb,baseTf:st.sel.getAttribute("transform")||"",dx:0,dy:0,w:sb.w,h:sb.h};return;}
    var t=pickTarget(ev.target);if(!t){selectEl(null,false);return;}
    selectEl(t,false);var box=readBbox(t);drag={mode:"move",el:t,start:toSvgPt(svg,ev.clientX,ev.clientY),box:box,baseTf:t.getAttribute("transform")||"",dx:0,dy:0,w:box.w,h:box.h};
  },true);
  document.addEventListener("pointermove",function(ev){
    if(!drag||!st.cfg.active)return;var svg=getSvg();if(!svg)return;
    var pt=toSvgPt(svg,ev.clientX,ev.clientY),ddx=pt.x-drag.start.x,ddy=pt.y-drag.start.y;
    if(drag.mode==="move"){drag.dx=ddx;drag.dy=ddy;drag.el.setAttribute("transform",(drag.baseTf?drag.baseTf+" ":"")+"translate("+ddx.toFixed(1)+","+ddy.toFixed(1)+")");}
    else{
      var h=drag.handle,nw=drag.box.w,nh=drag.box.h,ox=0,oy=0;
      if(h.indexOf("e")>=0)nw=Math.max(12,drag.box.w+ddx);if(h.indexOf("s")>=0)nh=Math.max(12,drag.box.h+ddy);
      if(h.indexOf("w")>=0){nw=Math.max(12,drag.box.w-ddx);ox=drag.box.w-nw;}if(h.indexOf("n")>=0){nh=Math.max(12,drag.box.h-ddy);oy=drag.box.h-nh;}
      if(h.length===2){var sc=Math.max(nw/drag.box.w,nh/drag.box.h);nw=Math.max(12,drag.box.w*sc);nh=Math.max(12,drag.box.h*sc);if(h.indexOf("w")>=0)ox=drag.box.w-nw;if(h.indexOf("n")>=0)oy=drag.box.h-nh;}
      drag.dx=ox;drag.dy=oy;drag.w=nw;drag.h=nh;
      drag.el.setAttribute("transform",(drag.baseTf?drag.baseTf+" ":"")+"translate("+ox.toFixed(1)+","+oy.toFixed(1)+") scale("+(nw/drag.box.w).toFixed(3)+","+(nh/drag.box.h).toFixed(3)+")");
    }
    drawOv(drag.el);
  },true);
  document.addEventListener("pointerup",function(){
    if(!drag)return;var d=drag;drag=null;
    if(Math.abs(d.dx)>1||Math.abs(d.dy)>1||Math.abs(d.w-d.box.w)>1||Math.abs(d.h-d.box.h)>1){
      post({type:"slide_edit_commit",op:"transform",elementId:d.el.id,dx:Math.round(d.dx*100)/100,dy:Math.round(d.dy*100)/100,width:Math.round(d.w*100)/100,height:Math.round(d.h*100)/100});
    }
  },true);
  document.addEventListener("dblclick",function(ev){
    if(!st.cfg.active)return;var t=pickTarget(ev.target);if(!t)return;var info=classify(t);
    if(info.nativeKind){ev.preventDefault();post({type:"slide_open_native_data",elementId:t.id,kind:info.nativeKind,nativeJson:readNativeJson(t)});}
    else if(info.kind==="text"){ev.preventDefault();openInlineText(t);}
  },true);
  post({type:"slide_editor_ready"});
}
if(!C.active){clearOv();st.sel=null;}else if(C.selectedId){st.restore(C.selectedId);}
})();`;
}
