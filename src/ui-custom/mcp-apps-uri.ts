import type {
  ChatMessage,
  McpAppDeclaredCspDto,
  McpAppRejectedDomainDto,
  McpAppSessionState,
  McpAppThemeMode,
} from "../client";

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
}

const MAX_URI_LEN = 512;
const SERVER_NAME_RE = /^[A-Za-z0-9._:@-]{1,128}$/;
const UI_HOST_RE = /^[a-z0-9](?:[a-z0-9._-]{0,126}[a-z0-9])?$/;
// eslint-disable-next-line no-control-regex
const CTRL_OR_SPACE_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\s\\]/;
const ENCODED_TRAVERSAL_RE = /%(?:00|2e|2f|5c|25)/i;

export interface ExtractedMcpAppResource {
  readonly serverName: string;
  readonly resourceUri: string;
  readonly title?: string;
  readonly declaredCsp?: McpAppDeclaredCspDto;
}

export function validateMcpAppServerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  return s && SERVER_NAME_RE.test(s) && !s.includes("..") ? s : null;
}

/** Fail-closed validator for `ui://` MCP App resource URIs (blocks traversal, credentials, ports, control chars). */
export function validateMcpAppUri(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > MAX_URI_LEN || CTRL_OR_SPACE_RE.test(s)) return null;
  if (!/^ui:\/\//i.test(s) || ENCODED_TRAVERSAL_RE.test(s)) return null;
  const rawAuth = s.slice(5).split(/[/?#]/, 1)[0] ?? "";
  if (!rawAuth || rawAuth.includes("@") || rawAuth.includes(":")) return null;
  let parsed: URL;
  try { parsed = new URL(s); } catch { return null; }
  if (parsed.protocol !== "ui:" || parsed.username || parsed.password || parsed.port) return null;
  if (!UI_HOST_RE.test(parsed.hostname.toLowerCase())) return null;
  const rawPath = (s.slice(5).split(/[?#]/, 1)[0] ?? "").slice(rawAuth.length);
  for (const seg of rawPath.split("/")) {
    if (!seg) continue;
    let dec = seg;
    try { dec = decodeURIComponent(seg); } catch { return null; }
    if (seg === ".." || dec.includes("..") || dec.includes("\\") || CTRL_OR_SPACE_RE.test(dec)) return null;
  }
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
  const rawTitle = typeof rec.title === "string" ? rec.title.trim() : "";
  const rawCsp = (rec.declaredCsp ?? metaUi?.csp) as McpAppDeclaredCspDto | undefined;
  return {
    serverName,
    resourceUri,
    ...(rawTitle ? { title: rawTitle } : {}),
    ...(rawCsp && typeof rawCsp === "object" && !Array.isArray(rawCsp) ? { declaredCsp: rawCsp } : {}),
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
