import { effect, signal } from "nsh";
import type {
  ConnectorCatalogItem, DroneClient, InstallCatalogConnectorResult, McpExposure,
  McpReloadReceipt, McpStatusSnapshot, McpToolInfo, ScopedIntegrationEntry,
} from "../../client";
import { language } from "../../i18n";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import { extractErrorMessage } from "./helpers";
import { formatMcpReloadReceipt, sanitizeMcpError } from "./mcp-edit-helpers";
import { mcpTestResultFromRefresh, type McpTestResult } from "./McpTestResultStrip";
import type { ShelfNotice } from "./skill-shelf-actions";
import { settingsT } from "./strings";

export interface McpConnectorItem {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
}

export interface McpShelfActionDeps {
  readonly client: () => DroneClient;
  readonly integrations: () => readonly ScopedIntegrationEntry[];
  readonly connectors: () => readonly McpConnectorItem[];
  readonly onIntegrationsChange: (next: ScopedIntegrationEntry[]) => void;
  readonly onConnectorsChange: (next: McpConnectorItem[]) => void;
  /** Active project folder: project `.pi/mcp.json` rows and their switches resolve against it. */
  readonly cwd?: () => string | undefined;
  readonly onMcpStatusChange?: (next: McpStatusSnapshot) => void;
}

/**
 * State + async handlers of the 资源库 › MCP shelf. A server's 「测通」 result lives in
 * `testResultsById` and is rendered inside that server's own row, never in the shelf banner.
 */
export function createMcpShelfActions(deps: McpShelfActionDeps) {
  const isZh = () => language() === "zh";
  const notice = signal<ShelfNotice | null>(null);
  const testResultsById = signal<Record<string, McpTestResult>>({});
  const reloadReceiptById = signal<Record<string, McpReloadReceipt>>({});
  const lastLatencyMsById = signal<Record<string, number>>({});
  const toolsByServer = signal<Record<string, readonly McpToolInfo[]>>({});
  const toolCountByServer = signal<Record<string, number>>({});
  const expandedServerIds = signal<Record<string, boolean>>({});
  const loadingToolsId = signal<string | null>(null);
  const testingServerId = signal<string | null>(null);
  const updatingExposureId = signal<string | null>(null);
  const pendingRemoveServer = signal<ScopedIntegrationEntry | null>(null);
  const removingServer = signal(false);
  const authConnectorId = signal<string | null>(null);
  const pendingOauthPrompt = signal<{ connectorId: string; name: string } | null>(null);
  const authorizingPrompt = signal(false);
  const restoringMcp = signal(false);
  const cwd = () => deps.cwd?.() || undefined;
  let lastCwd: string | undefined = cwd();
  let cwdEpoch = 0;
  effect(() => {
    const next = cwd();
    if (next === lastCwd) return;
    lastCwd = next;
    cwdEpoch += 1;
    toolsByServer.set({}); toolCountByServer.set({}); expandedServerIds.set({});
    testResultsById.set({}); reloadReceiptById.set({}); lastLatencyMsById.set({});
    loadingToolsId.set(null); testingServerId.set(null); updatingExposureId.set(null);
    pendingRemoveServer.set(null); removingServer.set(false); restoringMcp.set(false);
  });

  const settings = () => deps.client().settings;
  const fail = (zh: string, en: string) => notice.set({ tone: "err", text: isZh() ? zh : en });
  const errNotice = (err: unknown, zh: string, en: string) =>
    notice.set({ tone: "err", text: sanitizeMcpError(extractErrorMessage(err, zh, en)) });
  const recordReload = (id: string | null, receipt: McpReloadReceipt | undefined, prefixZh?: string, prefixEn?: string) => {
    if (id && receipt) reloadReceiptById.update((m) => ({ ...m, [id]: receipt }));
    const fmt = formatMcpReloadReceipt(receipt, isZh());
    if (!fmt) return;
    const prefix = isZh() ? prefixZh : prefixEn;
    notice.set({ tone: fmt.tone, text: prefix ? `${prefix} · ${fmt.summary}` : fmt.summary });
  };
  const track = (kind: "mcp" | "connectors", label: string) => {
    const slug = toSafeUsageSlug(label);
    if (slug) trackUsageEvent(deps.client(), kind, slug);
  };
  const setTools = (id: string, tools: readonly McpToolInfo[], count = tools.length) => {
    toolsByServer.update((m) => ({ ...m, [id]: tools }));
    toolCountByServer.update((m) => ({ ...m, [id]: count }));
  };
  const markConnected = (connectorId: string) =>
    deps.onConnectorsChange(deps.connectors().map((c) => (c.id === connectorId ? { ...c, connected: true } : c)));

  const toggleServer = async (item: ScopedIntegrationEntry, enabled: boolean) => {
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    notice.set(null);
    try {
      const updated = await settings().toggleIntegration(item.id, enabled, reqCwd);
      if (reqEpoch !== cwdEpoch) return;
      track("mcp", item.name || item.id);
      deps.onIntegrationsChange(deps.integrations().map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      notice.set({ tone: "err", text: extractErrorMessage(err, "切换集成状态失败", "Failed to toggle integration") });
    }
  };

  const toggleTools = async (item: ScopedIntegrationEntry) => {
    if (expandedServerIds()[item.id]) return expandedServerIds.update((m) => ({ ...m, [item.id]: false }));
    if (toolsByServer()[item.id] !== undefined) return expandedServerIds.update((m) => ({ ...m, [item.id]: true }));
    if (!settings().listMcpTools) return fail("当前后台暂不支持查看 MCP 工具列表。", "Listing MCP tools is unavailable in this host.");
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    loadingToolsId.set(item.id);
    notice.set(null);
    try {
      const tools = await settings().listMcpTools!(item.id, reqCwd);
      if (reqEpoch !== cwdEpoch) return;
      track("mcp", item.name || item.id);
      setTools(item.id, tools);
      expandedServerIds.update((m) => ({ ...m, [item.id]: true }));
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      notice.set({ tone: "err", text: extractErrorMessage(err, "获取 MCP 工具列表失败", "Failed to load MCP tools") });
    } finally {
      if (reqEpoch === cwdEpoch && loadingToolsId() === item.id) loadingToolsId.set(null);
    }
  };

  /** 「测通」: ping one server; the outcome lands in that server's row/inspector only. */
  const testServer = async (item: ScopedIntegrationEntry) => {
    const isProject = item.scope === "project";
    if (testingServerId() !== null) return;
    const hasRefresh = Boolean(settings().refreshMcpServer);
    const hasTools = Boolean(settings().listMcpTools);
    if (isProject ? (!hasTools && !hasRefresh) : !hasRefresh) return;
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    testingServerId.set(item.id);
    try {
      if (isProject && !item.enabled) {
        testResultsById.update((m) => ({
          ...m,
          [item.id]: { tone: "error", text: isZh() ? "MCP 服务器已停用" : "MCP server is disabled", testedAt: Date.now() },
        }));
        return;
      }
      if (hasRefresh) {
        const res = await settings().refreshMcpServer!(item.name, reqCwd);
        if (reqEpoch !== cwdEpoch) return;
        const missingOnLegacyMock = isProject && !res.ok && /Unknown MCP server|未找到 MCP 服务器/.test(res.error ?? "") && hasTools;
        if (!missingOnLegacyMock) {
          if (res.ok) {
            setTools(item.id, res.tools, res.toolCount);
            lastLatencyMsById.update((m) => ({ ...m, [item.id]: res.latencyMs }));
          }
          if (res.reload) reloadReceiptById.update((m) => ({ ...m, [item.id]: res.reload! }));
          testResultsById.update((m) => ({ ...m, [item.id]: mcpTestResultFromRefresh(item.name, res, isZh()) }));
          return;
        }
      }
      const start = Date.now();
      const tools = await settings().listMcpTools!(item.id, reqCwd);
      if (reqEpoch !== cwdEpoch) return;
      const latencyMs = Math.max(0, Date.now() - start);
      setTools(item.id, tools, tools.length);
      lastLatencyMsById.update((m) => ({ ...m, [item.id]: latencyMs }));
      testResultsById.update((m) => ({
        ...m,
        [item.id]: mcpTestResultFromRefresh(item.name, { ok: true, name: item.name, toolCount: tools.length, tools, latencyMs }, isZh()),
      }));
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      const text = sanitizeMcpError(extractErrorMessage(err, `测试 MCP「${item.name}」失败`, `Failed to test MCP "${item.name}"`));
      testResultsById.update((m) => ({ ...m, [item.id]: { tone: "error", text, testedAt: Date.now() } }));
    } finally {
      if (reqEpoch === cwdEpoch && testingServerId() === item.id) testingServerId.set(null);
    }
  };

  const dropKey = <T,>(sig: { update: (fn: (m: Record<string, T>) => Record<string, T>) => void }, id: string) =>
    sig.update((m) => { const next = { ...m }; delete next[id]; return next; });

  const dismissTestResult = (id: string) => {
    dropKey(testResultsById, id);
    dropKey(reloadReceiptById, id);
  };

  const changeExposure = async (item: ScopedIntegrationEntry, exposure: McpExposure) => {
    if (updatingExposureId() !== null || !settings().updateMcpServer) return;
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    const isProject = item.scope === "project";
    if (isProject && !reqCwd) return;
    updatingExposureId.set(item.id);
    notice.set(null);
    try {
      const patch = { exposure, ...(item.scope ? { scope: item.scope } : {}), ...(isProject && reqCwd ? { projectCwd: reqCwd } : {}) };
      const updated = await settings().updateMcpServer!(item.name, patch, isProject ? reqCwd : undefined);
      if (reqEpoch !== cwdEpoch) return;
      deps.onIntegrationsChange(
        deps.integrations().map((row) =>
          (row.scope ?? "global") === (item.scope ?? "global") && (row.id === updated.id || row.name === updated.name)
            ? { ...row, ...updated, exposure }
            : row,
        ),
      );
      recordReload(item.id, updated.reload, `已更新「${item.name}」暴露模式`, `Updated "${item.name}" exposure`);
      if (settings().listMcpTools && expandedServerIds()[item.id]) {
        try {
          const tools = await settings().listMcpTools!(item.id, reqCwd);
          if (reqEpoch !== cwdEpoch) return;
          setTools(item.id, tools);
        } catch { /* Keep cached tools on refresh failure. */ }
      }
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      errNotice(err, "更新默认暴露模式失败", "Failed to update default exposure mode");
    } finally {
      if (reqEpoch === cwdEpoch) updatingExposureId.set(null);
    }
  };

  const removeServer = async (item: ScopedIntegrationEntry) => {
    if (!settings().removeMcpServer) return fail("当前后台暂不支持移除 MCP 服务器。", "Removing MCP servers is unavailable in this host.");
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    const isProject = item.scope === "project";
    if (isProject && !reqCwd) return fail("缺少项目路径，无法移除项目级 MCP。", "Missing project folder for project MCP removal.");
    removingServer.set(true);
    notice.set(null);
    try {
      const payload = isProject
        ? { id: item.id, name: item.name, scope: "project" as const, cwd: reqCwd, projectCwd: reqCwd }
        : { id: item.id, name: item.name, scope: "global" as const };
      const res = await settings().removeMcpServer!(payload, isProject ? reqCwd : undefined);
      if (reqEpoch !== cwdEpoch) return;
      deps.onIntegrationsChange(deps.integrations().filter((row) => row.id !== item.id));
      dismissTestResult(item.id);
      dropKey(lastLatencyMsById, item.id);
      dropKey(toolsByServer, item.id);
      dropKey(toolCountByServer, item.id);
      dropKey(expandedServerIds, item.id);
      pendingRemoveServer.set(null);
      if (res && typeof res === "object" && "reload" in res) {
        recordReload(null, res.reload, `已移除「${item.name}」`, `Removed "${item.name}"`);
      } else {
        notice.set({ tone: "ok", text: isZh() ? `已移除 MCP 服务器「${item.name}」。` : `Removed MCP server "${item.name}".` });
      }
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      pendingRemoveServer.set(null);
      errNotice(err, "移除 MCP 服务器失败", "Failed to remove MCP server");
    } finally {
      if (reqEpoch === cwdEpoch) removingServer.set(false);
    }
  };

  const confirmRemoveServer = async () => {
    const target = pendingRemoveServer();
    if (!target || removingServer()) return;
    await removeServer(target);
  };

  const recordServerSaved = (entry: ScopedIntegrationEntry, created: boolean, reload?: McpReloadReceipt) => {
    const entryScope = entry.scope ?? "global";
    deps.onIntegrationsChange(
      created
        ? [...deps.integrations(), entry]
        : deps.integrations().map((row) =>
            (row.scope ?? "global") === entryScope && (row.id === entry.id || row.name === entry.name)
              ? { ...row, ...entry }
              : row,
          ),
    );
    recordReload(
      entry.id,
      reload,
      created ? `已添加「${entry.name}」` : `已保存「${entry.name}」`,
      created ? `Added "${entry.name}"` : `Saved "${entry.name}"`,
    );
  };

  const authorizeConnector = async (connector: McpConnectorItem) => {
    if (authConnectorId() !== null || authorizingPrompt()) return;
    if (!settings().authorizeConnector) return fail("当前后台暂不支持授权该连接器。", "Connector authorization is unavailable.");
    const reqCwd = cwd();
    authConnectorId.set(connector.id);
    notice.set(null);
    try {
      const res = await settings().authorizeConnector!(connector.id, reqCwd);
      track("connectors", connector.id || connector.name);
      markConnected(connector.id);
      if (res && typeof res === "object" && "reload" in res) {
        recordReload(null, res.reload, `已授权「${connector.name}」`, `Authorized "${connector.name}"`);
      }
    } catch (err) {
      errNotice(err, "连接器授权未完成", "Connector authorization failed");
    } finally {
      authConnectorId.set(null);
    }
  };

  const catalogInstalled = async (item: ConnectorCatalogItem, result: InstallCatalogConnectorResult) => {
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    try {
      const nextList = await settings().listIntegrations(reqCwd);
      if (reqEpoch !== cwdEpoch) return;
      deps.onIntegrationsChange(nextList);
    } catch {
      if (reqEpoch !== cwdEpoch) return;
      const created = result.entry ?? result.integration;
      if (created) {
        const list = deps.integrations();
        deps.onIntegrationsChange(
          list.some((row) => row.id === created.id) ? list.map((row) => (row.id === created.id ? created : row)) : [...list, created],
        );
      }
    }
    if (settings().listConnectors) {
      try {
        deps.onConnectorsChange(await settings().listConnectors!());
      } catch {
        // Keep the current connectors when the refresh is unavailable.
      }
    }
    if (item.authKind === "oauth" || result.authKind === "oauth") {
      pendingOauthPrompt.set({ connectorId: result.connectorId ?? item.connectorId ?? result.serverName, name: item.name });
      notice.set(null);
    } else {
      pendingOauthPrompt.set(null);
      notice.set({ tone: "ok", text: settingsT("connectorInstalledSuccess", { name: item.name, exposure: result.exposure }) });
    }
  };

  const quickAuthorizeOauth = async () => {
    const prompt = pendingOauthPrompt();
    if (!prompt || authorizingPrompt() || authConnectorId() !== null) return;
    if (!settings().authorizeConnector) return fail("当前后台暂不支持授权该连接器。", "Connector authorization is unavailable.");
    const reqCwd = cwd();
    authorizingPrompt.set(true);
    notice.set(null);
    try {
      const res = await settings().authorizeConnector!(prompt.connectorId, reqCwd);
      track("connectors", prompt.connectorId || prompt.name);
      try {
        if (!settings().listConnectors) throw new Error("no list");
        deps.onConnectorsChange(await settings().listConnectors!());
      } catch { markConnected(prompt.connectorId); }
      pendingOauthPrompt.set(null);
      if (res && typeof res === "object" && "reload" in res) {
        recordReload(null, res.reload, settingsT("connectorOauthSuccess", { name: prompt.name }), settingsT("connectorOauthSuccess", { name: prompt.name }));
      } else {
        notice.set({ tone: "ok", text: settingsT("connectorOauthSuccess", { name: prompt.name }) });
      }
    } catch (err) {
      errNotice(err, "OAuth 自动授权未完成", "OAuth authorization failed");
    } finally {
      authorizingPrompt.set(false);
    }
  };

  /** 「恢复启用 MCP」: removes the global `-builtin:mcp` and refreshes the status + server list. */
  const restoreBuiltinMcp = async () => {
    if (restoringMcp() || !settings().enableBuiltinMcp) return;
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    restoringMcp.set(true);
    notice.set(null);
    try {
      const status = await settings().enableBuiltinMcp!(reqCwd);
      if (reqEpoch !== cwdEpoch) return;
      deps.onMcpStatusChange?.(status);
      try {
        const list = await settings().listIntegrations(reqCwd);
        if (reqEpoch !== cwdEpoch) return;
        deps.onIntegrationsChange(list);
      } catch { /* Keep current rows if list refresh fails. */ }
      if (reqEpoch !== cwdEpoch) return;
      notice.set({ tone: "ok", text: isZh() ? "已恢复内置 MCP，新会话会重新加载 MCP 服务器。" : "Built-in MCP restored; new conversations load MCP servers again." });
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      errNotice(err, "恢复内置 MCP 失败", "Failed to restore built-in MCP");
    } finally {
      if (reqEpoch === cwdEpoch) restoringMcp.set(false);
    }
  };

  return {
    notice, restoringMcp, restoreBuiltinMcp, testResultsById, reloadReceiptById, lastLatencyMsById,
    toolsByServer, toolCountByServer, expandedServerIds, loadingToolsId, testingServerId,
    pendingRemoveServer, removingServer, authConnectorId, pendingOauthPrompt, authorizingPrompt,
    toggleServer, toggleTools, testServer, dismissTestResult, changeExposure,
    removeServer, confirmRemoveServer, recordServerSaved, authorizeConnector, catalogInstalled, quickAuthorizeOauth,
  };
}

export type McpShelfActions = ReturnType<typeof createMcpShelfActions>;
