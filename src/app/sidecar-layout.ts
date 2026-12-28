import { signal } from "nsh";
import type { DroneClient } from "../client";
import type { PluginSidecarState, PluginViewerKind, PluginsSidecarStatusDto } from "../client/protocol.generated";
import { extractLoopbackOrigin, isOpaqueSidecarId, validateSidecarEndpoint } from "../screens/literature/lazy-webview-html";
import { panelKeyFor } from "../screens/shell/panel-registry";
import { focusPanelKey, insertPanelKey, layoutHasPanelKey } from "../screens/shell/window-layout-ops";
import type { WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { droneThemePreset } from "../theme";
import { isSameProjectScope } from "./job-project-scope";

export { extractLoopbackOrigin };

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
const inFlightOpens = new Map<string, Promise<SidecarInstanceRecord | null>>();
const stoppedInstances = new Set<string>();
let projectSwitchEpoch = 0;
let activeProjectCwd: string | undefined;

const normalizeProjectKey = (cwd: string | undefined) => (cwd ?? "").trim().replace(/\/+$/, "");
const normalizeSessionKey = (sessionId: string | undefined) => (sessionId ?? "").trim();

/** Normalize shared built-in sidecar views to their canonical owner pluginKey (P0-2). */
export function normalizeSidecarOwnerPluginKey(pluginKey: string, viewId: PluginViewerKind): string {
  if (viewId === "citations") return "builtin:literature";
  if (viewId === "dataset") return "builtin:compute";
  return pluginKey;
}

export const getSidecarRecord = (instanceId: string) => records().get(instanceId);
export const listSidecarRecords = () => [...records().values()];
export const clearAllSidecarRecords = () => {
  projectSwitchEpoch++;
  activeProjectCwd = undefined;
  records.set(new Map());
  inFlightOpens.clear();
  stoppedInstances.clear();
};

export function registerSidecarRecord(record: SidecarInstanceRecord): void {
  stoppedInstances.delete(record.instanceId);
  records.update((prev) => {
    const next = new Map(prev);
    next.set(record.instanceId, record);
    return next;
  });
}

/** Wipes the one-time bootstrap ticket from memory immediately after postMessage delivery. */
export function consumeSidecarBootstrapTicket(instanceId: string): void {
  records.update((prev) => {
    const cur = prev.get(instanceId);
    if (!cur || !cur.bootstrapTicket) return prev;
    const next = new Map(prev);
    next.set(instanceId, { ...cur, bootstrapTicket: "" });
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

/** Find an existing live sidecar matching `(ownerPluginKey, viewId, cwd, sessionId)` (isolates projects & sessions). */
export function findMatchingSidecarRecord(
  pluginKey: string,
  viewId: PluginViewerKind,
  cwd: string | undefined,
  sessionId?: string,
): SidecarInstanceRecord | undefined {
  const normOwner = normalizeSidecarOwnerPluginKey(pluginKey, viewId);
  const normCwd = normalizeProjectKey(cwd);
  const normSession = normalizeSessionKey(sessionId);
  for (const rec of records().values()) {
    if (
      normalizeSidecarOwnerPluginKey(rec.pluginKey, rec.viewId) === normOwner &&
      rec.viewId === viewId &&
      normalizeProjectKey(rec.cwd) === normCwd &&
      normalizeSessionKey(rec.sessionId) === normSession
    ) {
      if (rec.state !== "stopped" && rec.state !== "failed") return rec;
    }
  }
  return undefined;
}

export function focusOrInsertSidecarPanel(
  registry: WorkbenchWindowRegistry,
  panelKey: string,
  options?: { readonly focusIfOpen?: boolean },
): "focused-secondary" | "focused-main" | "opened-right" {
  const focusIfOpen = options?.focusIfOpen ?? true;
  const owner = registry.ownerOf(panelKey);
  if (owner && owner !== "main") {
    if (focusIfOpen) registry.focusOrRevealPanel(panelKey);
    return "focused-secondary";
  }
  const layout = registry.mainLayout();
  if (owner === "main" || layoutHasPanelKey(layout, panelKey)) {
    if (focusIfOpen) registry.setMainLayout(focusPanelKey(layout, panelKey));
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
  readonly themeMode?: "warm" | "glass";
  readonly expectedSessionId?: () => string;
  readonly focusIfOpen?: boolean;
}): Promise<SidecarInstanceRecord | null> {
  const normCwd = normalizeProjectKey(input.cwd);
  if (!normCwd) return null;
  const ownerPluginKey = normalizeSidecarOwnerPluginKey(input.pluginKey, input.viewId);
  const normSession = normalizeSessionKey(input.sessionId);
  const existing = findMatchingSidecarRecord(ownerPluginKey, input.viewId, normCwd, normSession || undefined);
  if (existing) {
    focusOrInsertSidecarPanel(input.registry, existing.panelKey, { focusIfOpen: input.focusIfOpen });
    return existing;
  }
  const api = input.client.plugins;
  if (!api) return null;
  const epoch = projectSwitchEpoch;
  const flightKey = `${epoch}::${ownerPluginKey}::${input.viewId}::${normCwd}::${normSession}`;
  const pending = inFlightOpens.get(flightKey);
  if (pending) return pending;

  const themeMode: "warm" | "glass" = input.themeMode ?? (droneThemePreset() === "light-glass" ? "glass" : "warm");

  const task = (async (): Promise<SidecarInstanceRecord | null> => {
    const status: PluginsSidecarStatusDto = await api.openSidecar({
      pluginKey: ownerPluginKey,
      viewId: input.viewId,
      cwd: normCwd,
      sessionId: normSession || undefined,
      themeMode,
    });
    const staleProject =
      epoch !== projectSwitchEpoch ||
      (activeProjectCwd !== undefined && (!activeProjectCwd || !normCwd || !isSameProjectScope(normCwd, activeProjectCwd)));
    const staleSession = Boolean(
      input.expectedSessionId && normSession && normalizeSessionKey(input.expectedSessionId()) !== normSession,
    );
    if (staleProject || staleSession) {
      if (isOpaqueSidecarId(status.instanceId) && !stoppedInstances.has(status.instanceId)) {
        stoppedInstances.add(status.instanceId);
        try { await api.stopSidecar({ instanceId: status.instanceId }); } catch { /* Best-effort cleanup. */ }
      }
      return null;
    }
    if (!isOpaqueSidecarId(status.instanceId)) {
      throw new Error("Invalid sidecar instance identifier");
    }
    const bootstrapTicket = typeof status.bootstrapTicket === "string" ? status.bootstrapTicket.trim() : "";
    const csrfToken = typeof status.csrfToken === "string" ? status.csrfToken.trim() : "";
    const origin = extractLoopbackOrigin(status.url);
    const validated = status.url
      ? (origin ? validateSidecarEndpoint(status.url, origin, [bootstrapTicket, csrfToken]) : null)
      : null;
    if (status.url && !validated) {
      try { await api.stopSidecar({ instanceId: status.instanceId }); } catch { /* Best-effort cleanup. */ }
      throw new Error("Rejected non-loopback or unsafe sidecar URL");
    }
    // Always derive opaque `sidecar:<opaqueInstanceId>` so persisted layouts never store URLs or tickets.
    const panelKey = panelKeyFor("sidecar", status.instanceId);
    const record: SidecarInstanceRecord = {
      instanceId: status.instanceId,
      panelKey,
      pluginKey: status.pluginKey,
      viewId: status.viewId,
      cwd: normCwd,
      sessionId: input.sessionId,
      url: validated?.url,
      origin: validated?.origin,
      bootstrapTicket,
      csrfToken,
      state: status.state,
      error: status.error,
    };
    registerSidecarRecord(record);
    focusOrInsertSidecarPanel(input.registry, panelKey);
    return record;
  })();

  inFlightOpens.set(flightKey, task);
  try {
    return await task;
  } finally {
    if (inFlightOpens.get(flightKey) === task) inFlightOpens.delete(flightKey);
  }
}

export async function closeSidecarInDock(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly instanceId: string;
}): Promise<void> {
  const rec = getSidecarRecord(input.instanceId);
  clearSidecarRecord(input.instanceId);
  const panelKey = rec?.panelKey ?? panelKeyFor("sidecar", input.instanceId);
  input.registry.closePanel(panelKey);
  if (stoppedInstances.has(input.instanceId)) return;
  stoppedInstances.add(input.instanceId);
  try {
    await input.client.plugins?.stopSidecar({ instanceId: input.instanceId });
  } catch { /* Best-effort port cleanup if host already stopped the sidecar. */ }
}

/** Close and stop any sidecar panels outside `targetCwd` (fail-closed when `targetCwd` is empty). */
export function pruneCrossProjectSidecarPanels(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly targetCwd: string | undefined;
}): number {
  const target = normalizeProjectKey(input.targetCwd);
  projectSwitchEpoch++;
  activeProjectCwd = target;
  const toClose = new Set<string>();
  for (const rec of records().values()) {
    if (!target || !rec.cwd || !isSameProjectScope(rec.cwd, target)) {
      toClose.add(rec.instanceId);
    }
  }
  for (const key of input.registry.panelOwnerMap().keys()) {
    if (!key.startsWith("sidecar:")) continue;
    const id = key.slice("sidecar:".length);
    const rec = getSidecarRecord(id);
    if (!rec || !target || !rec.cwd || !isSameProjectScope(rec.cwd, target)) {
      toClose.add(id);
    }
  }
  for (const instanceId of toClose) {
    void closeSidecarInDock({ registry: input.registry, client: input.client, instanceId });
  }
  return toClose.size;
}

/** Close and stop all running sidecar panels owned by an uninstalled plugin. */
export function closeSidecarsForPlugin(input: {
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly pluginKey: string;
}): number {
  const targetKey = input.pluginKey.trim();
  if (!targetKey) return 0;
  const toClose = new Set<string>();
  for (const rec of records().values()) {
    const canonicalOwner = normalizeSidecarOwnerPluginKey(rec.pluginKey, rec.viewId);
    if (rec.pluginKey === targetKey || canonicalOwner === targetKey) {
      toClose.add(rec.instanceId);
    }
  }
  for (const instanceId of toClose) {
    void closeSidecarInDock({ registry: input.registry, client: input.client, instanceId });
  }
  return toClose.size;
}
