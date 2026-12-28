import { signal } from "nsh";
import type { DroneClient } from "../client";
import type { PluginSidecarState, PluginViewerKind, PluginsSidecarStatusDto } from "../client/protocol.generated";
import { panelKeyFor } from "../screens/shell/panel-registry";
import { focusPanelKey, insertPanelKey, layoutHasPanelKey } from "../screens/shell/window-layout-ops";
import type { WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";

/** Runtime-only Sidecar metadata in memory; layout persistence stores only `sidecar:<opaqueInstanceId>`. */
export interface SidecarInstanceRecord {
  readonly instanceId: string;
  readonly panelKey: string;
  readonly pluginKey: string;
  readonly viewId: PluginViewerKind;
  readonly cwd: string;
  readonly sessionId?: string;
  readonly url?: string;
  readonly origin?: string;
  readonly bootstrapTicket: string;
  readonly csrfToken: string;
  readonly state: PluginSidecarState;
  readonly error?: string;
}

const records = signal<ReadonlyMap<string, SidecarInstanceRecord>>(new Map());

/** Strictly extracts `http://127.0.0.1:<port>` origin from a sidecar URL; returns `null` otherwise. */
export function extractLoopbackOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const match = rawUrl.trim().match(/^(http:\/\/127\.0\.0\.1:(\d{1,5}))(?:\/|$)/);
  if (!match) return null;
  const port = Number(match[2]);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? match[1]! : null;
}

const normalizeProjectKey = (cwd: string | undefined) => (cwd ?? "").trim().replace(/\/+$/, "");
const randomOpaqueToken = () => `tk_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

export const getSidecarRecord = (instanceId: string) => records().get(instanceId);
export const listSidecarRecords = () => [...records().values()];
export const clearAllSidecarRecords = () => { records.set(new Map()); };

export function registerSidecarRecord(record: SidecarInstanceRecord): void {
  records.update((prev) => {
    const next = new Map(prev);
    next.set(record.instanceId, record);
    return next;
  });
}

export function clearSidecarRecord(instanceId: string): void {
  records.update((prev) => {
    if (!prev.has(instanceId)) return prev;
    const next = new Map(prev);
    next.delete(instanceId);
    return next;
  });
}

/** Find an existing live sidecar matching `(pluginKey, viewId, cwd)` (isolates different projects). */
export function findMatchingSidecarRecord(
  pluginKey: string,
  viewId: PluginViewerKind,
  cwd: string | undefined,
): SidecarInstanceRecord | undefined {
  const normCwd = normalizeProjectKey(cwd);
  for (const rec of records().values()) {
    if (rec.pluginKey === pluginKey && rec.viewId === viewId && normalizeProjectKey(rec.cwd) === normCwd) {
      if (rec.state !== "stopped" && rec.state !== "failed") return rec;
    }
  }
  return undefined;
}

export function focusOrInsertSidecarPanel(
  registry: WorkbenchWindowRegistry,
  panelKey: string,
): "focused-secondary" | "focused-main" | "opened-right" {
  const owner = registry.ownerOf(panelKey);
  if (owner && owner !== "main") {
    registry.focusOrRevealPanel(panelKey);
    return "focused-secondary";
  }
  const layout = registry.mainLayout();
  if (owner === "main" || layoutHasPanelKey(layout, panelKey)) {
    registry.setMainLayout(focusPanelKey(layout, panelKey));
    return "focused-main";
  }
  registry.setMainLayout(insertPanelKey(layout, panelKey, "right"));
  return "opened-right";
}

export async function openSidecarInDock(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly pluginKey: string;
  readonly viewId: PluginViewerKind;
  readonly cwd?: string;
  readonly sessionId?: string;
}): Promise<SidecarInstanceRecord | null> {
  const existing = findMatchingSidecarRecord(input.pluginKey, input.viewId, input.cwd);
  if (existing) {
    focusOrInsertSidecarPanel(input.registry, existing.panelKey);
    return existing;
  }
  const api = input.client.plugins;
  if (!api) return null;
  const status: PluginsSidecarStatusDto = await api.openSidecar({
    pluginKey: input.pluginKey,
    viewId: input.viewId,
    cwd: input.cwd,
    sessionId: input.sessionId,
  });
  const ext = status as PluginsSidecarStatusDto & { readonly bootstrapTicket?: string; readonly csrfToken?: string };
  const panelKey = status.panelKey?.startsWith("sidecar:") ? status.panelKey : panelKeyFor("sidecar", status.instanceId);
  const record: SidecarInstanceRecord = {
    instanceId: status.instanceId,
    panelKey,
    pluginKey: status.pluginKey,
    viewId: status.viewId,
    cwd: normalizeProjectKey(input.cwd),
    sessionId: input.sessionId,
    url: status.url,
    origin: extractLoopbackOrigin(status.url) ?? undefined,
    bootstrapTicket: ext.bootstrapTicket ?? randomOpaqueToken(),
    csrfToken: ext.csrfToken ?? randomOpaqueToken(),
    state: status.state,
    error: status.error,
  };
  registerSidecarRecord(record);
  focusOrInsertSidecarPanel(input.registry, panelKey);
  return record;
}

export async function closeSidecarInDock(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly instanceId: string;
}): Promise<void> {
  clearSidecarRecord(input.instanceId);
  input.registry.closePanel(panelKeyFor("sidecar", input.instanceId));
  try {
    await input.client.plugins?.stopSidecar({ instanceId: input.instanceId });
  } catch { /* Best-effort port cleanup if host already stopped the sidecar. */ }
}
