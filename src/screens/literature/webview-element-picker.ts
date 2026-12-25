export interface PickedWebElement {
  readonly selector: string;
  readonly tagName: string;
  readonly elementText: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WebViewContextMenuPayload {
  readonly x: number;
  readonly y: number;
}

export type ParsedWebElementPickerMessage =
  | { readonly type: "web_element"; readonly element: PickedWebElement }
  | { readonly type: "context_menu"; readonly position: WebViewContextMenuPayload };

export interface WebElementPickerScriptOptions {
  readonly active: boolean;
  readonly accentColor: string;
  readonly surfaceColor: string;
  readonly inkColor: string;
  readonly borderColor: string;
}

/**
 * Escapes JSON for safe embedding inside an inline `<script>` tag so `</script>`,
 * HTML comment sequences, and JS line separators can never break out.
 */
export function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function clampUnit(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.round(Math.max(0, Math.min(1, n)) * 10000) / 10000;
}

/**
 * Parses whitelisted element-picker and context-menu messages from a controlled HTML/SVG `<WebView>`.
 * Returns `null` for non-matching payloads so existing `parseWebViewMessage` handles PDF messages.
 */
export function parseWebElementPickerMessage(raw: string): ParsedWebElementPickerMessage | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const data = JSON.parse(trimmed) as Record<string, unknown>;
    if (data.type === "web_element") {
      const tagRaw = typeof data.tagName === "string" ? data.tagName.trim().toLowerCase() : "";
      const selectorRaw = typeof data.selector === "string" ? data.selector.trim() : "";
      if (!tagRaw && !selectorRaw) return null;
      const tagName = (tagRaw || "element").slice(0, 32);
      const selector = (selectorRaw || tagName).slice(0, 160);
      const textRaw = typeof data.elementText === "string" ? data.elementText : "";
      const elementText = textRaw.replace(/\s+/g, " ").trim().slice(0, 200);
      return {
        type: "web_element",
        element: {
          selector,
          tagName,
          elementText,
          x: clampUnit(data.x),
          y: clampUnit(data.y),
          width: clampUnit(data.width),
          height: clampUnit(data.height),
        },
      };
    }
    if (data.type === "context_menu") {
      const x = typeof data.x === "number" && Number.isFinite(data.x) ? data.x : 0;
      const y = typeof data.y === "number" && Number.isFinite(data.y) ? data.y : 0;
      return { type: "context_menu", position: { x, y } };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Generates a read-only, XSS-hardened inline script for controlled local HTML/SVG previews:
 * - Zero `innerHTML`; builds overlay nodes strictly via `document.createElement` + `textContent`.
 * - Escapes all config strings via `safeJsonForInlineScript`.
 * - Always reports right-click coordinates (`context_menu`) so host opens the unified native menu.
 * - When `active === true`, highlights hovered DOM/SVG elements via `document.elementFromPoint`
 *   and intercepts clicks to report `{ type: "web_element", selector, tagName, elementText, x, y, width, height }`.
 */
export function buildWebElementPickerScript(opts: WebElementPickerScriptOptions): string {
  const cfg = safeJsonForInlineScript({
    active: Boolean(opts.active),
    accent: opts.accentColor,
    surface: opts.surfaceColor,
    ink: opts.inkColor,
    border: opts.borderColor,
  });

  return `<script>(function(){
var C=${cfg};
function post(obj){
  if(window.nsh&&window.nsh.postMessage){window.nsh.postMessage(JSON.stringify(obj));}
}
document.addEventListener("contextmenu",function(e){
  e.preventDefault();
  post({type:"context_menu",x:Math.round(e.clientX||0),y:Math.round(e.clientY||0)});
},true);
if(!C.active)return;
var box=document.createElement("div");
box.setAttribute("data-drone-picker","box");
box.style.position="fixed";
box.style.pointerEvents="none";
box.style.zIndex="2147483646";
box.style.boxSizing="border-box";
box.style.border="2px solid "+C.accent;
box.style.borderRadius="4px";
box.style.display="none";
var chip=document.createElement("div");
chip.setAttribute("data-drone-picker","chip");
chip.style.position="fixed";
chip.style.pointerEvents="none";
chip.style.zIndex="2147483647";
chip.style.padding="2px 6px";
chip.style.borderRadius="4px";
chip.style.fontSize="11px";
chip.style.fontFamily="monospace";
chip.style.lineHeight="1.3";
chip.style.whiteSpace="nowrap";
chip.style.maxWidth="240px";
chip.style.overflow="hidden";
chip.style.textOverflow="ellipsis";
chip.style.background=C.surface;
chip.style.color=C.ink;
chip.style.border="1px solid "+C.border;
chip.style.display="none";
function mountOverlays(){
  if(document.body&&!box.parentNode){
    document.body.appendChild(box);
    document.body.appendChild(chip);
  }
}
function isPickerNode(el){
  return !!(el&&el.getAttribute&&el.getAttribute("data-drone-picker"));
}
function segFor(el){
  var tag=(el.tagName||"el").toLowerCase();
  if(el.id&&/^[A-Za-z_][\\w-]*$/.test(el.id))return tag+"#"+el.id;
  var cls="";
  if(typeof el.className==="string"){cls=el.className;}
  else if(el.className&&typeof el.className.baseVal==="string"){cls=el.className.baseVal;}
  var parts=cls.trim().split(/\\s+/).filter(function(c){return /^[A-Za-z_][\\w-]*$/.test(c);}).slice(0,2);
  if(parts.length)return tag+"."+parts.join(".");
  var parent=el.parentElement;
  if(parent){
    var same=0,idx=0;
    for(var i=0;i<parent.children.length;i++){
      var ch=parent.children[i];
      if((ch.tagName||"").toLowerCase()===tag){same++;if(ch===el)idx=same;}
    }
    if(same>1&&idx>0)return tag+":nth-of-type("+idx+")";
  }
  return tag;
}
function buildSelector(el){
  var chain=[];
  var cur=el;
  while(cur&&cur.nodeType===1&&chain.length<3){
    var tag=(cur.tagName||"").toLowerCase();
    if(tag==="html"||tag==="body")break;
    var s=segFor(cur);
    chain.unshift(s);
    if(s.indexOf("#")>=0)break;
    cur=cur.parentElement;
  }
  return chain.join(" > ")||(el.tagName||"element").toLowerCase();
}
function highlight(el){
  mountOverlays();
  if(!el||isPickerNode(el)||el===document.documentElement||el===document.body){
    box.style.display="none";
    chip.style.display="none";
    return;
  }
  var r=el.getBoundingClientRect();
  if(!r||r.width<=0||r.height<=0){
    box.style.display="none";
    chip.style.display="none";
    return;
  }
  box.style.left=Math.round(r.left)+"px";
  box.style.top=Math.round(r.top)+"px";
  box.style.width=Math.round(r.width)+"px";
  box.style.height=Math.round(r.height)+"px";
  box.style.display="block";
  chip.textContent=buildSelector(el);
  chip.style.left=Math.max(4,Math.round(r.left))+"px";
  chip.style.top=Math.max(4,Math.round(r.top>24?r.top-22:r.bottom+4))+"px";
  chip.style.display="block";
}
var lastTarget=null;
document.addEventListener("mousemove",function(e){
  var el=document.elementFromPoint(e.clientX,e.clientY);
  if(el!==lastTarget){lastTarget=el;highlight(el);}
},true);
document.addEventListener("mouseleave",function(){
  lastTarget=null;
  box.style.display="none";
  chip.style.display="none";
},true);
document.addEventListener("click",function(e){
  var el=document.elementFromPoint(e.clientX,e.clientY)||e.target;
  if(!el||isPickerNode(el)||el===document.documentElement||el===document.body)return;
  e.preventDefault();
  e.stopPropagation();
  var r=el.getBoundingClientRect();
  var vw=Math.max(1,window.innerWidth||1);
  var vh=Math.max(1,window.innerHeight||1);
  var txt=(el.textContent||"").replace(/\\s+/g," ").trim().slice(0,200);
  post({
    type:"web_element",
    selector:buildSelector(el),
    tagName:(el.tagName||"element").toLowerCase(),
    elementText:txt,
    x:Math.max(0,Math.min(1,r.left/vw)),
    y:Math.max(0,Math.min(1,r.top/vh)),
    width:Math.max(0,Math.min(1,r.width/vw)),
    height:Math.max(0,Math.min(1,r.height/vh))
  });
},true);
})();</script>`;
}
