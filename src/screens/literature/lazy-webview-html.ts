import { palette } from "../../theme";
import { buildSinglePageSelectionScript } from "./reader-pdf-perf";

export type ArtifactPreviewKind = "pdf" | "html" | "mermaid" | "artifact" | "sidecar";

export interface SidecarThemeTokens {
  readonly mode: "warm" | "glass";
  readonly canvas: string;
  readonly surface: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly border: string;
  readonly primary: string;
}

export function isLocalPdf(kind: string, path: string): boolean {
  return kind === "pdf" && /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) && /\.pdf$/i.test(path);
}

/** Generates an XSS-safe inline script that highlights `query` across text nodes using DOM APIs only. */
export function buildHighlightScript(rawQuery: string): string {
  const query = rawQuery.trim();
  if (!query) return "";
  const safeJson = JSON.stringify(query).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const hlStyle = `background:${palette().warnSurface};color:${palette().ink};padding:0 2px;border-radius:2px`;
  return `<script>(function(){var q=${safeJson};if(!q||!document.body)return;var old=document.querySelectorAll('mark[data-drone-hl="1"]');for(var i=0;i<old.length;i++){var om=old[i],op=om.parentNode;if(op){op.replaceChild(document.createTextNode(om.textContent||""),om);op.normalize();}}var re=new RegExp(q.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),"gi");var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);var nodes=[];while(w.nextNode())nodes.push(w.currentNode);nodes.forEach(function(n){var p=n.parentElement;if(!p||(p.closest&&p.closest("script,style,noscript,textarea,title,mark"))||p.tagName==="SCRIPT"||p.tagName==="STYLE"||p.tagName==="NOSCRIPT"||p.tagName==="TEXTAREA"||p.tagName==="TITLE"||p.tagName==="MARK")return;var txt=n.nodeValue||"";re.lastIndex=0;if(!re.test(txt))return;re.lastIndex=0;var frag=document.createDocumentFragment();var last=0;var m;while((m=re.exec(txt))!==null){if(m[0].length===0){re.lastIndex++;continue;}if(m.index>last)frag.appendChild(document.createTextNode(txt.slice(last,m.index)));var mark=document.createElement("mark");mark.setAttribute("data-drone-hl","1");mark.style.cssText=${JSON.stringify(hlStyle)};mark.textContent=m[0];frag.appendChild(mark);last=m.index+m[0].length;}if(last<txt.length)frag.appendChild(document.createTextNode(txt.slice(last)));n.parentNode.replaceChild(frag,n);});var first=document.querySelector('mark[data-drone-hl="1"]');if(first&&first.scrollIntoView)first.scrollIntoView({block:"center"});})();</script>`;
}

function insertBeforeLastTag(html: string, closingTag: string, snippet: string): string {
  const idx = html.toLowerCase().lastIndexOf(closingTag.toLowerCase());
  if (idx === -1) return closingTag === "</head>" ? `${snippet}${html}` : `${html}${snippet}`;
  return `${html.slice(0, idx)}${snippet}${html.slice(idx)}`;
}

/** Safely injects validated zoom CSS and XSS-hardened search highlight script into preview HTML (never for sidecar). */
export function decoratePreviewHtml(
  raw: string | undefined,
  options: { kind?: ArtifactPreviewKind; zoom?: string; highlightQuery?: string; disableSelectionBridge?: boolean },
): string | undefined {
  if (!raw || options.kind === "sidecar") return undefined;
  const allowScripts = options.kind !== "html";
  const isContinuousShell = raw.includes("data-drone-continuous") || raw.includes("drone-page-tpl");
  let zoomStyle = "";
  if (!isContinuousShell) {
    if (options.zoom === "fit") {
      zoomStyle = `.page{box-sizing:border-box !important;max-width:none !important;width:calc(100% - 24px) !important;padding:32px 36px 44px !important;}`;
    } else if (options.zoom && options.zoom !== "1" && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(options.zoom)) {
      const parsed = Number(options.zoom);
      if (Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 5) zoomStyle = `body{zoom:${parsed};}`;
    }
  }
  const highlightScript = allowScripts && !isContinuousShell && options.highlightQuery?.trim() ? buildHighlightScript(options.highlightQuery) : "";
  const selectionBridge = allowScripts && !isContinuousShell && !options.disableSelectionBridge ? buildSinglePageSelectionScript() : "";
  if (!zoomStyle && !highlightScript && !selectionBridge) return raw;
  let html = raw;
  if (zoomStyle) html = insertBeforeLastTag(html, "</head>", `<style>${zoomStyle}</style>`);
  if (highlightScript) html = insertBeforeLastTag(html, "</body>", highlightScript);
  if (selectionBridge) html = insertBeforeLastTag(html, "</body>", selectionBridge);
  return html;
}

export function tryParseBridgePayload(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try { return JSON.parse(trimmed); } catch { return raw; }
  }
  return raw;
}

export function createWebViewReadyController(notify: () => void) {
  let fallbackFired = false;
  let realLoadFired = false;
  return {
    reset: () => { fallbackFired = false; realLoadFired = false; },
    notifyFallback: () => { if (!fallbackFired && !realLoadFired) { fallbackFired = true; notify(); } },
    notifyRealLoad: () => { if (!realLoadFired) { realLoadFired = true; notify(); } },
  };
}

/** True when a WebView error comes from blocking an unauthorized external/cross-port navigation. */
export function isSidecarBlockedNavError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    const text = String(err ?? "");
    return text.includes("ERR_ACCESS_DENIED") || text.includes("Frame load interrupted");
  }
  const rec = err as { readonly code?: unknown; readonly message?: unknown };
  const code = typeof rec.code === "string" ? rec.code : "";
  const msg = typeof rec.message === "string" ? rec.message : "";
  return code === "ERR_ACCESS_DENIED" || msg.includes("ERR_ACCESS_DENIED") || msg.includes("Frame load interrupted");
}

export type SidecarInboundMessage =
  | { readonly type: "sidecar:ready" }
  | { readonly type: "sidecar:review_snippet"; readonly text: string; readonly locator?: string };

export function parseSidecarInboundMessage(raw: string): SidecarInboundMessage | null {
  const parsed = tryParseBridgePayload(raw);
  if (!parsed || typeof parsed !== "object") return null;
  const rec = parsed as { readonly type?: unknown; readonly text?: unknown; readonly locator?: unknown };
  if (rec.type === "sidecar:ready") return { type: "sidecar:ready" };
  if ((rec.type === "sidecar:review_snippet" || rec.type === "sidecar:send-message") && typeof rec.text === "string" && rec.text.trim()) {
    return {
      type: "sidecar:review_snippet",
      text: rec.text.trim(),
      locator: typeof rec.locator === "string" && rec.locator.trim() ? rec.locator.trim() : undefined,
    };
  }
  return null;
}
