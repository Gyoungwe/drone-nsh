import type { DroneClient } from "../client";
import type { WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { openSidecarInDock, type SidecarInstanceRecord } from "./sidecar-layout";

const CONTROL_OR_SPACE_RE = /[\u0000-\u001f\u007f-\u009f\s\\]/;
const SAFE_QUERY_TOKEN_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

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

function normalizeViewToken(segments: readonly string[]): "citations" | "dataset" | null {
  for (const seg of segments) {
    const low = seg.toLowerCase();
    if (CITATIONS_TOKENS.has(low)) return "citations";
    if (DATASET_TOKENS.has(low)) return "dataset";
  }
  return null;
}

/**
 * Strictly parses offline `sidecar://` viewer deep links emitted in conversation or artifacts.
 * Supports canonical forms (`sidecar://citations`, `sidecar://dataset`) and Antigravity skill forms
 * (`sidecar://scientific-literature/citations_viewer/ui.html`, `sidecar://scientific-literature/curated_dataset_viewer/ui.html`).
 * Fail-closed for any traversal, control char, or unknown viewer target.
 */
export function parseSidecarLink(rawUrl: string): ParsedSidecarLink | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!/^sidecar:\/\//i.test(trimmed) || CONTROL_OR_SPACE_RE.test(trimmed) || trimmed.includes("..")) {
    return null;
  }
  const rest = trimmed.slice("sidecar://".length);
  const [pathPart = "", queryAndHash = ""] = rest.split("?", 2);
  const cleanPath = pathPart.split("#", 1)[0] ?? "";
  const segments = cleanPath.split("/").filter(Boolean);
  if (segments.length === 0 || segments.length > 4) return null;
  for (const seg of segments) {
    if (!/^[A-Za-z0-9_.:-]+$/.test(seg) || seg === "." || seg === "..") return null;
  }
  const viewId = normalizeViewToken(segments);
  if (!viewId) return null;

  let tab: string | undefined;
  let itemId: string | undefined;
  const queryOnly = queryAndHash.split("#", 1)[0] ?? "";
  if (queryOnly) {
    const params = new URLSearchParams(queryOnly);
    const rawTab = params.get("tab")?.trim();
    if (rawTab && SAFE_QUERY_TOKEN_RE.test(rawTab)) tab = rawTab;
    const rawItem = (params.get("claimId") ?? params.get("rowId") ?? params.get("target"))?.trim();
    if (rawItem && SAFE_QUERY_TOKEN_RE.test(rawItem)) itemId = rawItem;
  }

  return {
    url: trimmed,
    pluginKey: viewId === "citations" ? "builtin:literature" : "builtin:compute",
    viewId,
    ...(tab ? { tab } : {}),
    ...(itemId ? { itemId } : {}),
  };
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
