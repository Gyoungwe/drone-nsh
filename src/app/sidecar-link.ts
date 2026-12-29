import type { DroneClient } from "../client";
import type { WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { mcpAppsStore, parseMcpAppLink, type McpAppInstanceRecord } from "../ui-custom/mcp-apps-store";
import { openSidecarInDock, type SidecarInstanceRecord } from "./sidecar-layout";

const MAX_SIDECAR_URL_LEN = 256;
const UNSAFE_SIDECAR_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}\s\\%#<>'"`();{}|]/u;
const SAFE_PLUGIN_SLUG_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_QUERY_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const ALLOWED_QUERY_KEYS = new Set(["tab", "claimId", "rowId", "target"]);

export interface ParsedSidecarLink {
  readonly url: string;
  readonly pluginKey: "builtin:literature" | "builtin:compute";
  readonly viewId: "citations" | "dataset";
  readonly tab?: string;
  readonly itemId?: string;
}

const CITATIONS_TOKENS = new Set([
  "citations",
  "citations_viewer",
  "citations_viewer_mcp",
  "citation_check_viewer",
]);

const DATASET_TOKENS = new Set([
  "dataset",
  "dataset_viewer",
  "curated_dataset_viewer",
]);

function resolveViewToken(token: string): "citations" | "dataset" | null {
  const low = token.toLowerCase();
  if (CITATIONS_TOKENS.has(low)) return "citations";
  if (DATASET_TOKENS.has(low)) return "dataset";
  return null;
}

function parseCanonicalSidecarPath(pathPart: string): "citations" | "dataset" | null {
  if (!pathPart || pathPart.startsWith("/") || pathPart.endsWith("/") || pathPart.includes("//")) {
    return null;
  }
  const segments = pathPart.split("/");
  if (segments.length === 1) {
    return resolveViewToken(segments[0]!);
  }
  if (segments.length === 2) {
    const [first, second] = segments as [string, string];
    if (second.toLowerCase() === "ui.html") return resolveViewToken(first);
    return SAFE_PLUGIN_SLUG_RE.test(first) ? resolveViewToken(second) : null;
  }
  if (segments.length === 3) {
    const [pluginSlug, viewToken, leaf] = segments as [string, string, string];
    if (leaf.toLowerCase() !== "ui.html" || !SAFE_PLUGIN_SLUG_RE.test(pluginSlug)) return null;
    return resolveViewToken(viewToken);
  }
  return null;
}

function parseStrictSidecarQuery(
  queryPart: string,
): { readonly ok: true; readonly tab?: string; readonly itemId?: string } | { readonly ok: false } {
  if (!queryPart) return { ok: true };
  if (queryPart.includes("?")) return { ok: false };
  const seen = new Set<string>();
  let tab: string | undefined;
  let itemId: string | undefined;
  for (const pair of queryPart.split("&")) {
    if (!pair) return { ok: false };
    const eq = pair.indexOf("=");
    if (eq <= 0 || pair.indexOf("=", eq + 1) >= 0) return { ok: false };
    const key = pair.slice(0, eq);
    const val = pair.slice(eq + 1);
    if (!ALLOWED_QUERY_KEYS.has(key) || seen.has(key)) return { ok: false };
    if (!SAFE_QUERY_VALUE_RE.test(val) || val.includes("..")) return { ok: false };
    seen.add(key);
    if (key === "tab") tab = val;
    else if (!itemId) itemId = val;
  }
  return { ok: true, tab, itemId };
}

/**
 * Strictly parses offline `sidecar://` viewer deep links emitted in conversation or artifacts.
 * Supports canonical forms (`sidecar://citations`, `sidecar://dataset`) and Antigravity skill forms
 * (`sidecar://scientific-literature/citations_viewer/ui.html`, `sidecar://scientific-literature/curated_dataset_viewer/ui.html`).
 * Fail-closed for any traversal, percent-encoding, mixed-case scheme, control/BiDi char, HTML/JS payload, or unknown target.
 */
export function parseSidecarLink(rawUrl: string): ParsedSidecarLink | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (
    !trimmed.startsWith("sidecar://") ||
    trimmed.length > MAX_SIDECAR_URL_LEN ||
    UNSAFE_SIDECAR_CHARS_RE.test(trimmed) ||
    trimmed.includes("..")
  ) {
    return null;
  }
  const rest = trimmed.slice("sidecar://".length);
  const qIdx = rest.indexOf("?");
  const pathPart = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
  const queryPart = qIdx >= 0 ? rest.slice(qIdx + 1) : "";
  if (qIdx >= 0 && !queryPart) return null;

  const viewId = parseCanonicalSidecarPath(pathPart);
  if (!viewId) return null;

  const parsedQuery = parseStrictSidecarQuery(queryPart);
  if (!parsedQuery.ok) return null;

  return {
    url: trimmed,
    pluginKey: viewId === "citations" ? "builtin:literature" : "builtin:compute",
    viewId,
    ...(parsedQuery.tab ? { tab: parsedQuery.tab } : {}),
    ...(parsedQuery.itemId ? { itemId: parsedQuery.itemId } : {}),
  };
}

/** Validates either a `sidecar://` viewer link or a `ui://` MCP App resource URI. */
export function parseSidecarOrMcpAppUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (/^ui:\/\//i.test(trimmed)) return parseMcpAppLink(trimmed)?.resourceUri ?? null;
  return parseSidecarLink(trimmed)?.url ?? null;
}

/** Smoothly opens or focuses the corresponding offline Citations / Dataset Sidecar dock panel. */
export async function openSidecarFromLink(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly url: string;
  readonly cwd?: string;
  readonly sessionId?: string;
  readonly expectedSessionId?: () => string;
}): Promise<SidecarInstanceRecord | null> {
  const parsed = parseSidecarLink(input.url);
  if (!parsed) return null;
  return openSidecarInDock({
    registry: input.registry,
    client: input.client,
    pluginKey: parsed.pluginKey,
    viewId: parsed.viewId,
    cwd: input.cwd,
    sessionId: input.sessionId,
    expectedSessionId: input.expectedSessionId,
  });
}

/** Opens either a `sidecar://` viewer or a `ui://` L3 MCP App sandbox in the workbench Dock. */
export async function openSidecarOrMcpAppFromLink(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly url: string;
  readonly cwd?: string;
  readonly sessionId?: string;
  readonly expectedSessionId?: () => string;
}): Promise<SidecarInstanceRecord | McpAppInstanceRecord | null> {
  const trimmed = typeof input.url === "string" ? input.url.trim() : "";
  if (/^ui:\/\//i.test(trimmed)) {
    const parsedUi = parseMcpAppLink(trimmed);
    if (!parsedUi) return null;
    return mcpAppsStore.openInDock({
      registry: input.registry,
      client: input.client,
      serverName: parsedUi.serverName,
      resourceUri: parsedUi.resourceUri,
      cwd: input.cwd,
      sessionId: input.sessionId,
      expectedSessionId: input.expectedSessionId,
    });
  }
  return openSidecarFromLink(input);
}
