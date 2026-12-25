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
  /** Per-WebView secret token trapped inside the injected closure to reject forged page messages. */
  readonly token?: string;
}

export const MAX_PICKER_MESSAGE_BYTES = 16_384;
export const MAX_PICKER_SELECTOR_LENGTH = 512;
export const MAX_PICKER_TAG_NAME_LENGTH = 64;
export const MAX_PICKER_ELEMENT_TEXT_LENGTH = 500;
const REGION_SUM_TOLERANCE = 1.001;
const MAX_CONTEXT_COORD = 100_000;
const TAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9:_-]*$/;
const STRIP_CONTROL_RE = /[\x00-\x1f\x7f-\x9f\p{Cf}]/gu;
const SAFE_CSS_COLOR_RE =
  /^(?:var\(--[a-zA-Z0-9_-]+\)|#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([0-9.,%\s/+-]+\)|[a-zA-Z]{3,32})$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Escapes JSON for safe embedding inside an inline `<script>` tag so `</script>`,
 * HTML comment sequences, ampersands, and JS line separators can never break out.
 */
export function safeJsonForInlineScript(value: unknown): string {
  const serialized = JSON.stringify(value) ?? "null";
  return serialized
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** Strips C0/C1/BiDi control characters, collapses whitespace, and caps length. */
export function sanitizeWebPickerText(raw: string, maxLen: number): string {
  return raw
    .replace(/\r\n|\r|\n|\t/g, " ")
    .replace(STRIP_CONTROL_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function sanitizeCssColor(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  return SAFE_CSS_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function parseStrictUnit(n: unknown): number | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1) return null;
  return Math.round(n * 10000) / 10000;
}

function hasForbiddenKeys(obj: Record<string, unknown>): boolean {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
  }
  return false;
}

/**
 * Parses and strictly validates whitelisted element-picker and context-menu messages from a
 * controlled HTML/SVG `<WebView>`. Rejects oversized payloads, prototype-pollution keys,
 * invalid/out-of-range coordinates, invalid tag names, and mismatched tokens.
 */
export function parseWebElementPickerMessage(
  raw: string,
  expectedToken?: string,
): ParsedWebElementPickerMessage | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_PICKER_MESSAGE_BYTES) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const data = parsed as Record<string, unknown>;
    if (hasForbiddenKeys(data)) return null;
    if (expectedToken !== undefined) {
      if (typeof data.token !== "string" || data.token !== expectedToken) return null;
    }

    if (data.type === "web_element") {
      const x = parseStrictUnit(data.x);
      const y = parseStrictUnit(data.y);
      const rawW = parseStrictUnit(data.width);
      const rawH = parseStrictUnit(data.height);
      if (x === null || y === null || rawW === null || rawH === null) return null;
      if (x + rawW > REGION_SUM_TOLERANCE || y + rawH > REGION_SUM_TOLERANCE) return null;
      const width = Math.round(Math.min(rawW, 1 - x) * 10000) / 10000;
      const height = Math.round(Math.min(rawH, 1 - y) * 10000) / 10000;

      let tagName = "";
      if (data.tagName !== undefined) {
        if (typeof data.tagName !== "string") return null;
        const candidate = data.tagName.trim();
        if (candidate.length === 0 || candidate.length > MAX_PICKER_TAG_NAME_LENGTH || !TAG_NAME_RE.test(candidate)) {
          return null;
        }
        tagName = candidate.toLowerCase();
      }

      let selector = "";
      if (data.selector !== undefined) {
        if (typeof data.selector !== "string") return null;
        const cleaned = sanitizeWebPickerText(data.selector, MAX_PICKER_SELECTOR_LENGTH + 1);
        if (cleaned.length > MAX_PICKER_SELECTOR_LENGTH) return null;
        selector = cleaned;
      }

      if (!tagName && !selector) return null;
      const finalTag = tagName || "element";
      const finalSelector = selector || finalTag;

      let elementText = "";
      if (data.elementText !== undefined) {
        if (typeof data.elementText !== "string") return null;
        elementText = sanitizeWebPickerText(data.elementText, MAX_PICKER_ELEMENT_TEXT_LENGTH);
      }

      return {
        type: "web_element",
        element: {
          selector: finalSelector,
          tagName: finalTag,
          elementText,
          x,
          y,
          width,
          height,
        },
      };
    }

    if (data.type === "context_menu") {
      if (
        typeof data.x !== "number" ||
        typeof data.y !== "number" ||
        !Number.isFinite(data.x) ||
        !Number.isFinite(data.y) ||
        data.x < 0 ||
        data.y < 0 ||
        data.x > MAX_CONTEXT_COORD ||
        data.y > MAX_CONTEXT_COORD
      ) {
        return null;
      }
      return { type: "context_menu", position: { x: Math.round(data.x), y: Math.round(data.y) } };
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Generates an idempotent, XSS-hardened host-injected JS IIFE (no `<script>` wrapper) for
 * `<WebView injectedJavaScript={...}>` / `webViewRef.injectJavaScript(...)` so page CSP
 * `default-src 'none'` stays 100% intact while host-side element picking & context menu work.
 * - Zero `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write` / `eval`.
 * - Immune to `<form>` DOM clobbering and handles SVG `className` (`SVGAnimatedString`).
 * - Clips picked boxes strictly to viewport `[0, 1]` bounds (`x + width <= 1`, `y + height <= 1`).
 * - Cleanly tears down prior listeners and overlays before re-installing or deactivating.
 */
export function buildWebElementPickerInjectedJs(opts: WebElementPickerScriptOptions): string {
  const cfg = safeJsonForInlineScript({
    active: Boolean(opts.active),
    accent: sanitizeCssColor(opts.accentColor, "currentColor"),
    surface: sanitizeCssColor(opts.surfaceColor, "canvas"),
    ink: sanitizeCssColor(opts.inkColor, "canvastext"),
    border: sanitizeCssColor(opts.borderColor, "currentColor"),
    token: opts.token ?? "",
  });

  return `(function(){
var C=${cfg};
if(typeof window.__dronePickerTeardown==="function"){try{window.__dronePickerTeardown();}catch(_){}}
var getAttr=Element.prototype.getAttribute;
function safeAttr(el,name){try{var v=getAttr.call(el,name);return typeof v==="string"?v:"";}catch(_){return "";}}
function cleanText(s,max){
  return String(s||"").replace(/[\\r\\n\\t]+/g," ").replace(/[\\x00-\\x1f\\x7f-\\x9f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]/g,"").replace(/\\s+/g," ").trim().slice(0,max);
}
function post(obj){
  if(C.token)obj.token=C.token;
  if(window.nsh&&window.nsh.postMessage){window.nsh.postMessage(JSON.stringify(obj));}
}
function onCtx(e){
  e.preventDefault();
  post({type:"context_menu",x:Math.max(0,Math.round(e.clientX||0)),y:Math.max(0,Math.round(e.clientY||0))});
}
document.addEventListener("contextmenu",onCtx,true);
var box=null,chip=null,lastTarget=null;
function teardown(){
  document.removeEventListener("contextmenu",onCtx,true);
  document.removeEventListener("mousemove",onMove,true);
  document.removeEventListener("mouseleave",onLeave,true);
  document.removeEventListener("click",onClick,true);
  if(box&&box.parentNode)box.parentNode.removeChild(box);
  if(chip&&chip.parentNode)chip.parentNode.removeChild(chip);
  box=null;chip=null;lastTarget=null;
}
window.__dronePickerTeardown=teardown;
if(!C.active)return;
var NS="http://www.w3.org/1999/xhtml";
box=document.createElementNS?document.createElementNS(NS,"div"):document.createElement("div");
box.setAttribute("data-drone-picker","box");
box.style.position="fixed";box.style.pointerEvents="none";box.style.zIndex="2147483646";
box.style.boxSizing="border-box";box.style.borderWidth="2px";box.style.borderStyle="solid";
box.style.borderColor=C.accent;box.style.borderRadius="4px";box.style.display="none";
chip=document.createElementNS?document.createElementNS(NS,"div"):document.createElement("div");
chip.setAttribute("data-drone-picker","chip");
chip.style.position="fixed";chip.style.pointerEvents="none";chip.style.zIndex="2147483647";
chip.style.padding="2px 6px";chip.style.borderRadius="4px";chip.style.fontSize="11px";
chip.style.fontFamily="monospace";chip.style.lineHeight="1.3";chip.style.whiteSpace="nowrap";
chip.style.maxWidth="240px";chip.style.overflow="hidden";chip.style.textOverflow="ellipsis";
chip.style.backgroundColor=C.surface;chip.style.color=C.ink;
chip.style.borderWidth="1px";chip.style.borderStyle="solid";chip.style.borderColor=C.border;
chip.style.display="none";
function mountOverlays(){
  if(document.body&&box&&!box.parentNode){document.body.appendChild(box);document.body.appendChild(chip);}
}
function isPickerNode(el){return !!(el&&safeAttr(el,"data-drone-picker"));}
function safeTag(el){
  var t=el&&typeof el.tagName==="string"?el.tagName.trim().toLowerCase():"";
  return /^[a-z][a-z0-9:_-]{0,63}$/.test(t)?t:"element";
}
function segFor(el){
  var tag=safeTag(el);
  var id=safeAttr(el,"id").trim();
  if(id&&/^[A-Za-z_][\\w-]{0,63}$/.test(id))return tag+"#"+id;
  var cls=safeAttr(el,"class");
  var parts=cls.trim().split(/\\s+/).filter(function(c){return /^[A-Za-z_][\\w-]{0,63}$/.test(c);}).slice(0,2);
  if(parts.length)return tag+"."+parts.join(".");
  var parent=el.parentElement;
  if(parent&&parent.childNodes){
    var same=0,idx=0;
    for(var i=0;i<parent.childNodes.length;i++){
      var ch=parent.childNodes[i];
      if(ch&&ch.nodeType===1&&safeTag(ch)===tag){same++;if(ch===el)idx=same;}
    }
    if(same>1&&idx>0)return tag+":nth-of-type("+idx+")";
  }
  return tag;
}
function buildSelector(el){
  var chain=[];var cur=el;
  while(cur&&cur.nodeType===1&&chain.length<3){
    var tag=safeTag(cur);
    if(tag==="html"||tag==="body")break;
    var s=segFor(cur);
    chain.unshift(s);
    if(s.indexOf("#")>=0)break;
    cur=cur.parentElement;
  }
  return cleanText(chain.join(" > ")||safeTag(el),512);
}
function highlight(el){
  mountOverlays();
  if(!box||!chip)return;
  if(!el||isPickerNode(el)||el===document.documentElement||el===document.body){
    box.style.display="none";chip.style.display="none";return;
  }
  var r=el.getBoundingClientRect();
  if(!r||r.width<=0||r.height<=0){box.style.display="none";chip.style.display="none";return;}
  box.style.left=Math.round(r.left)+"px";box.style.top=Math.round(r.top)+"px";
  box.style.width=Math.round(r.width)+"px";box.style.height=Math.round(r.height)+"px";
  box.style.display="block";
  chip.textContent=buildSelector(el);
  chip.style.left=Math.max(4,Math.round(r.left))+"px";
  chip.style.top=Math.max(4,Math.round(r.top>24?r.top-22:r.bottom+4))+"px";
  chip.style.display="block";
}
function onMove(e){
  var el=document.elementFromPoint(e.clientX,e.clientY);
  if(el!==lastTarget){lastTarget=el;highlight(el);}
}
function onLeave(){
  lastTarget=null;
  if(box)box.style.display="none";
  if(chip)chip.style.display="none";
}
function onClick(e){
  var el=document.elementFromPoint(e.clientX,e.clientY)||e.target;
  if(!el||el.nodeType!==1||isPickerNode(el)||el===document.documentElement||el===document.body)return;
  e.preventDefault();e.stopPropagation();
  var r=el.getBoundingClientRect();
  var vw=Math.max(1,window.innerWidth||1);
  var vh=Math.max(1,window.innerHeight||1);
  var left=Math.max(0,Math.min(vw,r.left));
  var top=Math.max(0,Math.min(vh,r.top));
  var right=Math.max(left,Math.min(vw,r.right));
  var bottom=Math.max(top,Math.min(vh,r.bottom));
  post({
    type:"web_element",
    selector:buildSelector(el),
    tagName:safeTag(el),
    elementText:cleanText(el.textContent,500),
    x:Math.round((left/vw)*10000)/10000,
    y:Math.round((top/vh)*10000)/10000,
    width:Math.round(((right-left)/vw)*10000)/10000,
    height:Math.round(((bottom-top)/vh)*10000)/10000
  });
}
document.addEventListener("mousemove",onMove,true);
document.addEventListener("mouseleave",onLeave,true);
document.addEventListener("click",onClick,true);
})();`;
}

/** Wraps the picker JS in a `<script>` tag for legacy/test callers. */
export function buildWebElementPickerScript(opts: WebElementPickerScriptOptions): string {
  return `<script>${buildWebElementPickerInjectedJs(opts)}</script>`;
}
