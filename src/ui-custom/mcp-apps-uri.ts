import type {
  ChatMessage,
  McpAppDeclaredCspDto,
  McpAppRejectedDomainDto,
  McpAppSessionState,
  McpAppThemeMode,
} from "../client";
import { isSafeHttpsHref } from "./ui-spec-actions";

export interface McpAppInstanceRecord {
  readonly instanceId: string;
  readonly panelKey: string;
  readonly serverName: string;
  readonly resourceUri: string;
  readonly title?: string;
  readonly cwd?: string;
  readonly sessionId?: string;
  readonly state: McpAppSessionState;
  readonly url: string;
  readonly origin: string;
  readonly bootstrapTicket: string;
  readonly csrfToken: string;
  readonly bridgeToken: string;
  readonly approvedDomains: readonly string[];
  readonly pendingApprovalDomains: readonly string[];
  readonly rejectedDomains: readonly McpAppRejectedDomainDto[];
  readonly offlineMode: boolean;
  readonly reloadRevision: number;
  readonly error?: string;
}

export interface McpAppOpenInput {
  readonly serverName: string;
  readonly resourceUri: string;
  readonly title?: string;
  readonly cwd?: string;
  readonly sessionId?: string;
  readonly themeMode?: McpAppThemeMode;
  readonly offlineMode?: boolean;
  readonly declaredCsp?: McpAppDeclaredCspDto;
  readonly forceReload?: boolean;
  readonly expectedSessionId?: () => string;
}

const MAX_URI_LEN = 512;
const MAX_EXTERNAL_ORIGIN_LEN = 253;
const MAX_DISPLAY_TEXT_LEN = 120;
const SERVER_NAME_RE = /^[A-Za-z0-9._:@-]{1,128}$/;
const UI_HOST_RE = /^[a-z0-9](?:[a-z0-9._-]{0,126}[a-z0-9])?$/;
// eslint-disable-next-line no-control-regex
const CTRL_OR_FORMAT_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cf}]/u;
// eslint-disable-next-line no-control-regex
const CTRL_OR_SPACE_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cf}\s\\]/u;
const ENCODED_TRAVERSAL_RE = /%(?:00|2e|2f|5c|25)/i;
const STRICT_HTTPS_ORIGIN_RE =
  /^https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)$/i;
const BLOCKED_METADATA_HOSTS = new Set(["metadata.google.internal", "metadata.goog", "instance-data"]);
const IPV4_LITERAL_RE = /^\d+(?:\.\d+){1,3}$/;
const CSP_ARRAY_KEYS = ["connectDomains", "resourceDomains", "frameDomains", "baseUriDomains"] as const;

export interface ExtractedMcpAppResource {
  readonly serverName: string;
  readonly resourceUri: string;
  readonly title?: string;
  readonly declaredCsp?: McpAppDeclaredCspDto;
}

/** Strips ASCII control chars, Unicode BiDi/format/zero-width chars, and bounds display length. */
export function sanitizeMcpAppDisplayText(raw: unknown, maxLen = MAX_DISPLAY_TEXT_LEN): string {
  if (typeof raw !== "string") return "";
  const clean = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cf}]+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, Math.max(1, maxLen - 1))}…` : clean;
}

/** Sanitizes an untrusted domain label for safe display (strips BiDi, zero-width, control chars, whitespace, and truncates). */
export function sanitizeMcpAppDisplayDomain(raw: unknown, maxLen = MAX_DISPLAY_TEXT_LEN): string {
  if (typeof raw !== "string") return "";
  const clean = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cf}\s]+/gu, "")
    .trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, Math.max(1, maxLen - 1))}…` : clean;
}

/**
 * Strictly validates an external HTTPS bare origin for MCP App network approval.
 * Rejects control/BiDi/zero-width chars, wildcards, ports, paths, credentials, IP literals, and internal/metadata hosts.
 */
export function validateMcpAppExternalDomain(raw: unknown): string | null {
  if (typeof raw !== "string" || CTRL_OR_FORMAT_RE.test(raw)) return null;
  const s = raw.trim();
  if (!s || s.length > MAX_EXTERNAL_ORIGIN_LEN || CTRL_OR_SPACE_RE.test(s) || s.includes("*")) return null;
  if (!STRICT_HTTPS_ORIGIN_RE.test(s) || !isSafeHttpsHref(s)) return null;
  let parsed: URL;
  try { parsed = new URL(s); } catch { return null; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
  if ((parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || IPV4_LITERAL_RE.test(host) || BLOCKED_METADATA_HOSTS.has(host)) return null;
  return parsed.origin;
}

export function validateMcpAppServerName(raw: unknown): string | null {
  if (typeof raw !== "string" || CTRL_OR_FORMAT_RE.test(raw)) return null;
  const s = raw.trim();
  return s && SERVER_NAME_RE.test(s) && !s.includes("..") ? s : null;
}

function isCleanDecodedComponent(rawPart: string): boolean {
  let cur = rawPart;
  for (let pass = 0; pass < 4; pass += 1) {
    if (ENCODED_TRAVERSAL_RE.test(cur)) return false;
    let next: string;
    try { next = decodeURIComponent(cur); } catch { return false; }
    if (next.includes("..") || next.includes("\\") || next.includes("//") || CTRL_OR_SPACE_RE.test(next)) {
      return false;
    }
    if (next === cur) break;
    cur = next;
  }
  return true;
}

/** Fail-closed validator for `ui://` MCP App resource URIs (blocks traversal, credentials, ports, BiDi/control chars, case variants). */
export function validateMcpAppUri(raw: unknown): string | null {
  if (typeof raw !== "string" || CTRL_OR_FORMAT_RE.test(raw)) return null;
  const s = raw.trim();
  if (!s || s.length > MAX_URI_LEN || CTRL_OR_SPACE_RE.test(s)) return null;
  if (!s.startsWith("ui://") || ENCODED_TRAVERSAL_RE.test(s)) return null;
  const rawAuth = s.slice(5).split(/[/?#]/, 1)[0] ?? "";
  if (!rawAuth || rawAuth.includes("@") || rawAuth.includes(":") || rawAuth.includes("..")) return null;
  let parsed: URL;
  try { parsed = new URL(s); } catch { return null; }
  if (parsed.protocol !== "ui:" || parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== rawAuth.toLowerCase() || host.includes("..") || !UI_HOST_RE.test(host)) return null;
  const rawPath = (s.slice(5).split(/[?#]/, 1)[0] ?? "").slice(rawAuth.length);
  if (rawPath.includes("//")) return null;
  for (const seg of rawPath.split("/")) {
    if (!seg) continue;
    if (seg === ".." || !isCleanDecodedComponent(seg)) return null;
  }
  if (parsed.search && !isCleanDecodedComponent(parsed.search)) return null;
  if (parsed.hash && !isCleanDecodedComponent(parsed.hash)) return null;
  return s;
}

/** Parses a `ui://<server>/<path>` deep link into validated `(serverName, resourceUri)`. */
export function parseMcpAppLink(rawUrl: string): { readonly serverName: string; readonly resourceUri: string } | null {
  const uri = validateMcpAppUri(rawUrl);
  if (!uri) return null;
  const host = new URL(uri).hostname.toLowerCase();
  const serverName = validateMcpAppServerName(host);
  return serverName ? { serverName, resourceUri: uri } : null;
}

function sanitizeDeclaredCsp(raw: unknown): McpAppDeclaredCspDto | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: Record<string, readonly string[]> = {};
  for (const key of CSP_ARRAY_KEYS) {
    if (!Object.hasOwn(obj, key)) continue;
    const val = obj[key];
    if (!Array.isArray(val)) continue;
    const strings = val.filter((v): v is string => typeof v === "string").slice(0, 64);
    if (strings.length > 0) out[key] = strings;
  }
  return Object.keys(out).length > 0 ? (out as McpAppDeclaredCspDto) : undefined;
}

function tryBuildResource(raw: unknown): ExtractedMcpAppResource | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const metaUi =
    rec._meta && typeof rec._meta === "object" && !Array.isArray(rec._meta)
      ? ((rec._meta as Record<string, unknown>).ui as Record<string, unknown> | undefined)
      : undefined;
  const rawUri = rec.resourceUri ?? metaUi?.resourceUri;
  const resourceUri = validateMcpAppUri(rawUri);
  if (!resourceUri) return null;
  const fallbackServer = new URL(resourceUri).hostname.toLowerCase();
  const serverName = validateMcpAppServerName(rec.serverName ?? fallbackServer);
  if (!serverName) return null;
  const cleanTitle = sanitizeMcpAppDisplayText(rec.title, MAX_DISPLAY_TEXT_LEN);
  const declaredCsp = sanitizeDeclaredCsp(rec.declaredCsp ?? metaUi?.csp);
  return {
    serverName,
    resourceUri,
    ...(cleanTitle ? { title: cleanTitle } : {}),
    ...(declaredCsp ? { declaredCsp } : {}),
  };
}

/** Extracts validated `ui://` MCP App descriptors from structured message metadata or tool receipts. */
export function extractMcpAppResourcesFromMessage(message: ChatMessage): readonly ExtractedMcpAppResource[] {
  const out: ExtractedMcpAppResource[] = [];
  const seen = new Set<string>();
  const push = (item: ExtractedMcpAppResource | null) => {
    if (!item) return;
    const key = `${item.serverName}::${item.resourceUri}`;
    if (!seen.has(key)) { seen.add(key); out.push(item); }
  };
  const raw = message as unknown as Record<string, unknown>;
  push(tryBuildResource(raw.mcpApp));
  if (Array.isArray(raw.mcpApps)) {
    for (const item of raw.mcpApps) push(tryBuildResource(item));
  }
  push(tryBuildResource(raw));
  return out;
}
