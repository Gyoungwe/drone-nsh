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

export function buildSidecarThemeVariables(mode: "warm" | "glass"): Readonly<Record<string, string>> {
  const p = palette();
  return {
    "--drone-canvas": p.canvas,
    "--drone-surface": p.surface,
    "--drone-surface-subtle": p.surfaceSubtle,
    "--drone-ink": p.ink,
    "--drone-ink-muted": p.inkMuted,
    "--drone-border": p.border,
    "--drone-primary": p.primary,
    "--drone-accent": p.primary,
    "--drone-theme-mode": mode,
    "--bg": p.canvas,
    "--surface": p.surface,
    "--ink": p.ink,
    "--ink-muted": p.inkMuted,
    "--border": p.border,
    "--primary": p.primary,
    "--accent": p.primary,
  };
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

const MAX_SIDECAR_RAW_MESSAGE_LEN = 16_384;
const MAX_SIDECAR_SNIPPET_LEN = 4_000;
const MAX_SIDECAR_LOCATOR_LEN = 120;
const MAX_SIDECAR_CSV_FILENAME_LEN = 120;
const MAX_SIDECAR_CSV_DATA_LEN = 12_000;
const ANSI_ESCAPE_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const SIDECAR_OPAQUE_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SIDECAR_CSV_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,115}\.csv$/i;
const SIDECAR_XLSX_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,115}\.xlsx$/i;
const SIDECAR_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/;
const SIDECAR_URL_SECRET_PARAM_RE = /(?:^|[?&#;])(?:bootstrap_?ticket|ticket|csrf(?:_?token|token)?|token|auth|secret)=/i;
const SIDECAR_NOTICE_URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;
const SIDECAR_NOTICE_SECRET_KV_RE = /\b((?:bootstrap_?ticket|ticket|csrf(?:_?token|token)?|token|auth|secret)=)[^\s&'"<>#]+/gi;

export function isOpaqueSidecarId(raw: string | undefined | null): boolean {
  return typeof raw === "string" && SIDECAR_OPAQUE_ID_RE.test(raw);
}

/** Strictly extracts `http://127.0.0.1:<port>` origin from a loopback URL; returns `null` otherwise. */
export function extractLoopbackOrigin(rawUrl: string | undefined | null): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s\x00-\x1F\x7F]/.test(trimmed)) return null;
  const match = trimmed.match(/^(http:\/\/127\.0\.0\.1:([1-9]\d{0,4}))(?:\/|$)/);
  if (!match) return null;
  const port = Number(match[2]);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? match[1]! : null;
}

/** Validates that `url` and `origin` match an exact single-port `http://127.0.0.1:<port>` loopback origin with no leaked secrets in URL. */
export function validateSidecarEndpoint(
  rawUrl: string | undefined | null,
  rawOrigin: string | undefined | null,
  secrets: readonly (string | undefined)[] = [],
): { readonly url: string; readonly origin: string } | null {
  if (typeof rawUrl !== "string" || typeof rawOrigin !== "string") return null;
  const url = rawUrl.trim();
  const origin = rawOrigin.trim();
  const originMatch = origin.match(SIDECAR_ORIGIN_RE);
  if (!originMatch) return null;
  const port = Number(originMatch[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const extracted = extractLoopbackOrigin(url);
  if (!extracted || extracted !== origin) return null;
  const qIdx = url.indexOf("?");
  const hIdx = url.indexOf("#");
  const suffixStart = qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : Math.max(qIdx, hIdx);
  if (suffixStart >= 0 && SIDECAR_URL_SECRET_PARAM_RE.test(url.slice(suffixStart))) return null;
  for (const s of secrets) {
    if (s && s.length >= 4 && url.includes(s)) return null;
  }
  return { url, origin };
}

/** Strips URL query/hash, redacts secret parameters/literals and control chars from WebView navigation warnings. */
export function sanitizeSidecarNotice(raw: string, secrets: readonly (string | undefined)[] = []): string {
  let clean = raw
    .replace(ANSI_ESCAPE_RE, "")
    .replace(CONTROL_CHARS_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(SIDECAR_NOTICE_URL_RE, (u) => u.replace(/[?#].*$/, ""))
    .replace(SIDECAR_NOTICE_SECRET_KV_RE, "$1[REDACTED]");
  for (const s of secrets) {
    if (s && s.length >= 4) clean = clean.split(s).join("[REDACTED]");
  }
  return clean.length > 300 ? `${clean.slice(0, 297)}...` : clean;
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

/** Strictly validates an optional CSV export filename: basename only, `.csv` extension, no traversal/separators/control chars. */
export function validateSidecarCsvFilename(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_SIDECAR_CSV_FILENAME_LEN) return null;
  if (/[\x00-\x1F\x7F/\\<>:"|?*]/.test(trimmed) || trimmed.includes("..")) return null;
  return SIDECAR_CSV_FILENAME_RE.test(trimmed) ? trimmed : null;
}

/** Strictly validates an optional XLSX export filename: basename only, `.xlsx` extension, no traversal/separators/control chars. */
export function validateSidecarXlsxFilename(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_SIDECAR_CSV_FILENAME_LEN) return null;
  if (/[\x00-\x1F\x7F/\\<>:"|?*]/.test(trimmed) || trimmed.includes("..")) return null;
  return SIDECAR_XLSX_FILENAME_RE.test(trimmed) ? trimmed : null;
}

export type SidecarInboundMessage =
  | { readonly type: "sidecar:ready"; readonly instanceId?: string }
  | { readonly type: "sidecar:review_snippet"; readonly text: string; readonly locator?: string; readonly instanceId?: string }
  | { readonly type: "sidecar:export_csv"; readonly filename?: string; readonly data?: string; readonly instanceId?: string }
  | { readonly type: "sidecar:export_xlsx"; readonly filename?: string; readonly instanceId?: string };

export function parseSidecarInboundMessage(raw: string): SidecarInboundMessage | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_SIDECAR_RAW_MESSAGE_LEN) return null;
  const parsed = tryParseBridgePayload(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const rec = parsed as {
    readonly type?: unknown;
    readonly text?: unknown;
    readonly reviewSnippet?: unknown;
    readonly locator?: unknown;
    readonly instanceId?: unknown;
    readonly filename?: unknown;
    readonly data?: unknown;
    readonly csv?: unknown;
  };
  let instanceId: string | undefined;
  if (rec.instanceId !== undefined) {
    if (typeof rec.instanceId !== "string" || !isOpaqueSidecarId(rec.instanceId)) return null;
    instanceId = rec.instanceId;
  }
  if (rec.type === "sidecar:ready") {
    return instanceId ? { type: "sidecar:ready", instanceId } : { type: "sidecar:ready" };
  }
  if (rec.type === "sidecar:export_xlsx") {
    let filename: string | undefined;
    if (rec.filename !== undefined) {
      const validName = validateSidecarXlsxFilename(rec.filename);
      if (!validName) return null;
      filename = validName;
    }
    return {
      type: "sidecar:export_xlsx",
      ...(filename ? { filename } : {}),
      ...(instanceId ? { instanceId } : {}),
    };
  }
  if (rec.type === "sidecar:export_csv") {
    let filename: string | undefined;
    if (rec.filename !== undefined) {
      const validName = validateSidecarCsvFilename(rec.filename);
      if (!validName) return null;
      filename = validName;
    }
    const rawCsv = rec.data !== undefined ? rec.data : rec.csv;
    let data: string | undefined;
    if (rawCsv !== undefined) {
      if (typeof rawCsv !== "string" || rawCsv.length > MAX_SIDECAR_CSV_DATA_LEN || rawCsv.includes("\x00")) return null;
      data = rawCsv.replace(ANSI_ESCAPE_RE, "").replace(CONTROL_CHARS_RE, "");
    }
    return {
      type: "sidecar:export_csv",
      ...(filename ? { filename } : {}),
      ...(data !== undefined ? { data } : {}),
      ...(instanceId ? { instanceId } : {}),
    };
  }
  const rawSnippet = typeof rec.text === "string"
    ? rec.text
    : typeof rec.reviewSnippet === "string"
      ? rec.reviewSnippet
      : null;
  if ((rec.type === "sidecar:review_snippet" || rec.type === "sidecar:send-message") && rawSnippet !== null) {
    const cleanText = rawSnippet.replace(ANSI_ESCAPE_RE, "").replace(CONTROL_CHARS_RE, "").trim();
    if (!cleanText) return null;
    const text = cleanText.length > MAX_SIDECAR_SNIPPET_LEN ? cleanText.slice(0, MAX_SIDECAR_SNIPPET_LEN) : cleanText;
    let locator: string | undefined;
    if (typeof rec.locator === "string") {
      const cleanLoc = rec.locator.replace(ANSI_ESCAPE_RE, "").replace(CONTROL_CHARS_RE, "").replace(/\s+/g, " ").trim();
      if (cleanLoc) locator = cleanLoc.length > MAX_SIDECAR_LOCATOR_LEN ? cleanLoc.slice(0, MAX_SIDECAR_LOCATOR_LEN) : cleanLoc;
    }
    return { type: "sidecar:review_snippet", text, locator, ...(instanceId ? { instanceId } : {}) };
  }
  return null;
}
