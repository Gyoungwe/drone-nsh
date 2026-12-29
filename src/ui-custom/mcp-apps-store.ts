import { computed, effect, signal } from "nsh";
import { focusOrInsertSidecarPanel } from "../app/sidecar-layout";
import { uiOverridesStore } from "../app/ui-overrides-store";
import {
  getMcpAppsApi,
  type DroneClient, type McpAppJsonRpcRequest,
  type McpAppJsonRpcResponse, type McpAppRejectedDomainDto, type McpAppSessionDto,
} from "../client";
import { language } from "../i18n";
import { isOpaqueSidecarId, validateSidecarEndpoint } from "../screens/literature/lazy-webview-html";
import { buildMcpAppInitializeThemeContext, resolveMcpAppThemeMode } from "../screens/shell/mcp-app-theme-sync";
import { panelKeyFor } from "../screens/shell/panel-registry";
import type { WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import {
  parseMcpAppLink, sanitizeMcpAppDisplayDomain, sanitizeMcpAppDisplayText,
  validateMcpAppExternalDomain, validateMcpAppServerName, validateMcpAppUri,
  type McpAppInstanceRecord, type McpAppOpenInput,
} from "./mcp-apps-uri";
import { isSafeHttpsHref } from "./ui-spec-actions";

export { parseMcpAppLink, validateMcpAppServerName, validateMcpAppUri, type McpAppInstanceRecord, type McpAppOpenInput };

const instances = signal<ReadonlyMap<string, McpAppInstanceRecord>>(new Map());
const knownInstanceIds = signal<ReadonlySet<string>>(new Set());
const loading = signal<boolean>(false);
const approving = signal<boolean>(false);
const error = signal<string | null>(null);
const closedIds = new Set<string>();
const targetEpochs = new Map<string, number>();
const instanceEpochs = new Map<string, number>();
const activeOpenTokens = new Set<symbol>();
const inFlightApproves = new Set<string>();
let globalEpoch = 0;

const safeMode = computed<boolean>(() => uiOverridesStore.safeMode());
const zh = () => language() === "zh";
const normKey = (v: string | undefined) => (v ?? "").trim().replace(/\/+$/, "");
const toErr = (err: unknown) => (err instanceof Error ? err.message : String(err));
const rpcIdOf = (msg: McpAppJsonRpcRequest): string | number | null =>
  typeof msg.id === "string" || typeof msg.id === "number" ? msg.id : null;

function bumpInstanceEpoch(instanceId: string): number {
  const next = (instanceEpochs.get(instanceId) ?? 0) + 1;
  instanceEpochs.set(instanceId, next);
  return next;
}

function sanitizeDomainLists(
  rawApproved: readonly string[] | undefined,
  rawPending: readonly string[] | undefined,
  rawRejected: readonly McpAppRejectedDomainDto[] | undefined,
  offlineMode: boolean,
): {
  readonly approvedDomains: readonly string[];
  readonly pendingApprovalDomains: readonly string[];
  readonly rejectedDomains: readonly McpAppRejectedDomainDto[];
} {
  const rejected: McpAppRejectedDomainDto[] = [];
  const seenRejected = new Set<string>();
  const pushRejected = (domain: string, reason: string) => {
    const cleanDomain = sanitizeMcpAppDisplayDomain(domain) || "[invalid-domain]";
    const cleanReason = sanitizeMcpAppDisplayText(reason, 160) || "Disallowed domain";
    const key = `${cleanDomain}\0${cleanReason}`;
    if (!seenRejected.has(key)) {
      seenRejected.add(key);
      rejected.push({ domain: cleanDomain, reason: cleanReason });
    }
  };
  for (const item of rawRejected ?? []) pushRejected(item.domain, item.reason);
  if (offlineMode) {
    return { approvedDomains: [], pendingApprovalDomains: [], rejectedDomains: rejected };
  }
  const approvedSet = new Set<string>();
  for (const d of rawApproved ?? []) {
    const valid = validateMcpAppExternalDomain(d);
    if (valid) approvedSet.add(valid);
    else pushRejected(d, "Invalid approved domain");
  }
  const pendingSet = new Set<string>();
  for (const d of rawPending ?? []) {
    const valid = validateMcpAppExternalDomain(d);
    if (!valid) pushRejected(d, "Blocked unsafe or malformed domain");
    else if (!approvedSet.has(valid)) pendingSet.add(valid);
  }
  return {
    approvedDomains: [...approvedSet],
    pendingApprovalDomains: [...pendingSet],
    rejectedDomains: rejected,
  };
}

function buildRecord(dto: McpAppSessionDto, input: McpAppOpenInput, url: string, origin: string): McpAppInstanceRecord {
  const offlineMode = Boolean(dto.offlineMode);
  const domains = sanitizeDomainLists(dto.approvedDomains, dto.pendingApprovalDomains, dto.rejectedDomains, offlineMode);
  const cleanTitle = sanitizeMcpAppDisplayText(input.title, 120) || undefined;
  return {
    instanceId: dto.instanceId, panelKey: panelKeyFor("sidecar", dto.instanceId),
    serverName: dto.serverName, resourceUri: dto.resourceUri, title: cleanTitle,
    cwd: normKey(input.cwd) || undefined, sessionId: input.sessionId?.trim() || undefined,
    state: dto.state, url, origin,
    bootstrapTicket: typeof dto.bootstrapTicket === "string" ? dto.bootstrapTicket.trim() : "",
    csrfToken: typeof dto.csrfToken === "string" ? dto.csrfToken.trim() : "",
    bridgeToken: typeof dto.bridgeToken === "string" ? dto.bridgeToken.trim() : "",
    approvedDomains: domains.approvedDomains,
    pendingApprovalDomains: domains.pendingApprovalDomains,
    rejectedDomains: domains.rejectedDomains,
    offlineMode, reloadRevision: 0,
  };
}

function findMatching(input: McpAppOpenInput): McpAppInstanceRecord | undefined {
  const cwd = normKey(input.cwd);
  const sid = (input.sessionId ?? "").trim();
  const wantOffline = Boolean(input.offlineMode);
  for (const rec of instances().values()) {
    if (
      rec.state === "running" && rec.serverName === input.serverName && rec.resourceUri === input.resourceUri &&
      normKey(rec.cwd) === cwd && (rec.sessionId ?? "") === sid && rec.offlineMode === wantOffline
    ) return rec;
  }
  return undefined;
}

export const mcpAppsStore = {
  instances, knownInstanceIds, loading, approving, error, safeMode,
  get: (id: string) => instances().get(id),
  list: () => [...instances().values()],
  isMcpAppInstance: (id: string) => instances().has(id) || knownInstanceIds().has(id),
  clearError: () => error.set(null),

  consumeBootstrapTicket(instanceId: string): void {
    instances.update((prev) => {
      const cur = prev.get(instanceId);
      return cur && cur.bootstrapTicket ? new Map(prev).set(instanceId, { ...cur, bootstrapTicket: "" }) : prev;
    });
  },

  async open(client: DroneClient, rawInput: McpAppOpenInput): Promise<McpAppInstanceRecord | null> {
    if (uiOverridesStore.safeMode()) {
      error.set(zh() ? "安全模式已暂停外部交互视图" : "External interactive views are paused in Safe Mode");
      return null;
    }
    const serverName = validateMcpAppServerName(rawInput.serverName);
    const resourceUri = validateMcpAppUri(rawInput.resourceUri);
    if (!serverName || !resourceUri) { error.set(zh() ? "无效的外部交互视图地址" : "Invalid interactive view URI"); return null; }
    const input: McpAppOpenInput = { ...rawInput, serverName, resourceUri };
    if (!input.forceReload) { const existing = findMatching(input); if (existing) return existing; }
    const api = getMcpAppsApi(client);
    if (!api) { error.set(zh() ? "当前后台暂不支持外部交互视图" : "Interactive views are unavailable on this host"); return null; }
    const normSession = (input.sessionId ?? "").trim();
    const targetKey = `${serverName}::${resourceUri}::${normKey(input.cwd)}::${normSession}`;
    const myEpoch = (targetEpochs.get(targetKey) ?? 0) + 1;
    targetEpochs.set(targetKey, myEpoch);
    const startGlobal = globalEpoch;
    const openToken = Symbol("mcp-app-open");
    activeOpenTokens.add(openToken);
    loading.set(true); error.set(null);
    try {
      const dto = await api.open({
        serverName, resourceUri,
        ...(input.cwd?.trim() ? { cwd: normKey(input.cwd) } : {}),
        ...(normSession ? { sessionId: normSession } : {}),
        themeMode: input.themeMode ?? resolveMcpAppThemeMode(),
        ...(input.offlineMode !== undefined ? { offlineMode: Boolean(input.offlineMode) } : {}),
        ...(input.declaredCsp ? { declaredCsp: input.declaredCsp } : {}),
      });
      const staleSession = Boolean(
        input.expectedSessionId && normSession && input.expectedSessionId().trim() !== normSession,
      );
      if (uiOverridesStore.safeMode() || startGlobal !== globalEpoch || targetEpochs.get(targetKey) !== myEpoch || staleSession) {
        if (isOpaqueSidecarId(dto.instanceId)) void api.close({ instanceId: dto.instanceId }).catch(() => {});
        return null;
      }
      const validated = isOpaqueSidecarId(dto.instanceId)
        ? validateSidecarEndpoint(dto.url, dto.origin, [dto.bootstrapTicket, dto.csrfToken, dto.bridgeToken]) : null;
      if (!validated) {
        if (isOpaqueSidecarId(dto.instanceId)) void api.close({ instanceId: dto.instanceId }).catch(() => {});
        error.set(zh() ? "隔离安全窗地址未通过本地回环校验" : "Sandbox view endpoint failed loopback verification");
        return null;
      }
      const record = buildRecord(dto, input, validated.url, validated.origin);
      closedIds.delete(record.instanceId);
      bumpInstanceEpoch(record.instanceId);
      instances.update((prev) => new Map(prev).set(record.instanceId, record));
      knownInstanceIds.update((prev) => new Set(prev).add(record.instanceId));
      return record;
    } catch (err) {
      if (startGlobal === globalEpoch && targetEpochs.get(targetKey) === myEpoch) error.set(toErr(err));
      return null;
    } finally {
      activeOpenTokens.delete(openToken);
      loading.set(activeOpenTokens.size > 0);
    }
  },

  async openInDock(input: McpAppOpenInput & { readonly registry: WorkbenchWindowRegistry; readonly client: DroneClient }): Promise<McpAppInstanceRecord | null> {
    const rec = await mcpAppsStore.open(input.client, input);
    if (rec) focusOrInsertSidecarPanel(input.registry, rec.panelKey);
    return rec;
  },

  async approveDomains(client: DroneClient, instanceId: string, domains: readonly string[]): Promise<McpAppInstanceRecord | null> {
    const rec = instances().get(instanceId);
    const api = getMcpAppsApi(client);
    if (!rec || !api || uiOverridesStore.safeMode() || rec.offlineMode || inFlightApproves.has(instanceId)) return null;
    const pendingSet = new Set(rec.pendingApprovalDomains);
    const cleanSet = new Set<string>();
    for (const rawDomain of domains) {
      const valid = validateMcpAppExternalDomain(rawDomain);
      if (valid && pendingSet.has(valid)) cleanSet.add(valid);
    }
    const clean = [...cleanSet];
    if (clean.length === 0) return null;
    const startGlobal = globalEpoch;
    const myInstEpoch = bumpInstanceEpoch(instanceId);
    inFlightApproves.add(instanceId);
    approving.set(true); error.set(null);
    try {
      const res = await api.approveDomains({ instanceId, domains: clean });
      const cur = instances().get(instanceId);
      if (
        uiOverridesStore.safeMode() ||
        startGlobal !== globalEpoch ||
        instanceEpochs.get(instanceId) !== myInstEpoch ||
        !cur ||
        cur.offlineMode
      ) {
        return null;
      }
      const nextDomains = sanitizeDomainLists(res.approvedDomains, res.pendingApprovalDomains, res.rejectedDomains, false);
      const updated: McpAppInstanceRecord = {
        ...cur,
        approvedDomains: nextDomains.approvedDomains,
        pendingApprovalDomains: nextDomains.pendingApprovalDomains,
        rejectedDomains: nextDomains.rejectedDomains,
        reloadRevision: cur.reloadRevision + 1,
      };
      instances.update((prev) => new Map(prev).set(instanceId, updated));
      return updated;
    } catch (err) {
      if (startGlobal === globalEpoch && instanceEpochs.get(instanceId) === myInstEpoch) error.set(toErr(err));
      return null;
    } finally {
      inFlightApproves.delete(instanceId);
      approving.set(inFlightApproves.size > 0);
    }
  },

  async keepOffline(client: DroneClient, instanceId: string, registry?: WorkbenchWindowRegistry): Promise<McpAppInstanceRecord | null> {
    if (uiOverridesStore.safeMode()) return null;
    const cur = instances().get(instanceId);
    if (!cur) return null;
    const hadInFlightApprove = inFlightApproves.has(instanceId);
    bumpInstanceEpoch(instanceId);
    if (cur.approvedDomains.length === 0 && !hadInFlightApprove) {
      const nextRec: McpAppInstanceRecord = { ...cur, offlineMode: true, pendingApprovalDomains: [] };
      instances.update((prev) => new Map(prev).set(instanceId, nextRec));
      return nextRec;
    }
    await mcpAppsStore.close(client, instanceId, registry);
    if (uiOverridesStore.safeMode()) return null;
    const base = { serverName: cur.serverName, resourceUri: cur.resourceUri, title: cur.title, cwd: cur.cwd, sessionId: cur.sessionId, offlineMode: true, forceReload: true };
    return registry ? mcpAppsStore.openInDock({ registry, client, ...base }) : mcpAppsStore.open(client, base);
  },

  async callBridge(client: DroneClient, instanceId: string, message: McpAppJsonRpcRequest): Promise<McpAppJsonRpcResponse> {
    const id = rpcIdOf(message);
    if (uiOverridesStore.safeMode()) return { jsonrpc: "2.0", id, error: { code: -32003, message: "Safe Mode blocks bridge calls" } };
    const rec = instances().get(instanceId);
    const api = getMcpAppsApi(client);
    if (!rec || !api || rec.state !== "running" || !rec.bridgeToken) return { jsonrpc: "2.0", id, error: { code: -32000, message: "Session is closed" } };
    const method = typeof message.method === "string" ? message.method.trim() : "";
    if (!method) return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid JSON-RPC method" } };
    if (method.toLowerCase() === "ui/open-link") {
      const rawUrl = typeof message.params?.url === "string" ? message.params.url : "";
      if (!isSafeHttpsHref(rawUrl)) {
        return { jsonrpc: "2.0", id, error: { code: -32003, message: "Blocked non-public or unsafe HTTPS link" } };
      }
    }
    const startGlobal = globalEpoch;
    const res = await api.callBridge({ instanceId, origin: rec.origin, bridgeToken: rec.bridgeToken, message });
    if (uiOverridesStore.safeMode()) return { jsonrpc: "2.0", id, error: { code: -32003, message: "Safe Mode blocks bridge calls" } };
    if (startGlobal !== globalEpoch || !instances().has(instanceId)) return { jsonrpc: "2.0", id, error: { code: -32000, message: "Session is closed" } };
    if (method === "ui/initialize" && res.result && typeof res.result === "object" && !Array.isArray(res.result)) {
      const resultObj = res.result as Record<string, unknown>;
      const prevCtx = resultObj.hostContext && typeof resultObj.hostContext === "object" && !Array.isArray(resultObj.hostContext)
        ? (resultObj.hostContext as Record<string, unknown>) : {};
      return { ...res, result: { ...resultObj, hostContext: { ...buildMcpAppInitializeThemeContext(), ...prevCtx } } };
    }
    return res;
  },

  async close(client: DroneClient, instanceId: string, registry?: WorkbenchWindowRegistry, opts?: { readonly keepPanel?: boolean }): Promise<void> {
    bumpInstanceEpoch(instanceId);
    inFlightApproves.delete(instanceId);
    approving.set(inFlightApproves.size > 0);
    const rec = instances().get(instanceId);
    instances.update((prev) => { if (!prev.has(instanceId)) return prev; const n = new Map(prev); n.delete(instanceId); return n; });
    if (!opts?.keepPanel && registry) registry.closePanel(rec?.panelKey ?? panelKeyFor("sidecar", instanceId));
    if (closedIds.has(instanceId)) return;
    closedIds.add(instanceId);
    try { await getMcpAppsApi(client)?.close({ instanceId }); } catch { /* Best-effort teardown. */ }
  },

  async closeAllForSafeMode(client: DroneClient): Promise<number> {
    globalEpoch += 1; activeOpenTokens.clear(); inFlightApproves.clear(); instanceEpochs.clear();
    loading.set(false); approving.set(false);
    const activeIds = [...instances().keys()];
    instances.set(new Map());
    for (const id of activeIds) await mcpAppsStore.close(client, id, undefined, { keepPanel: true });
    return activeIds.length;
  },

  watchSafeMode(client: DroneClient): () => void {
    let disposed = false;
    effect(() => { if (!disposed && uiOverridesStore.safeMode()) void mcpAppsStore.closeAllForSafeMode(client); });
    return () => { disposed = true; };
  },

  registerMockInstanceForPreview(record: McpAppInstanceRecord): void {
    closedIds.delete(record.instanceId);
    bumpInstanceEpoch(record.instanceId);
    instances.update((prev) => new Map(prev).set(record.instanceId, record));
    knownInstanceIds.update((prev) => new Set(prev).add(record.instanceId));
  },
};

export function resetMcpAppsStoreForTests(): void {
  globalEpoch += 1; targetEpochs.clear(); instanceEpochs.clear(); activeOpenTokens.clear(); inFlightApproves.clear(); closedIds.clear();
  instances.set(new Map()); knownInstanceIds.set(new Set());
  loading.set(false); approving.set(false); error.set(null);
}
