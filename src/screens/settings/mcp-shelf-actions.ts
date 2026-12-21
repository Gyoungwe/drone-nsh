import { effect, signal } from "nsh";
import type {
  ConnectorCatalogItem,
  DroneClient,
  InstallCatalogConnectorResult,
  McpStatusSnapshot,
  McpToolInfo,
  ScopedIntegrationEntry,
} from "../../client";
import { language } from "../../i18n";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import { extractErrorMessage } from "./helpers";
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
  const lastLatencyMsById = signal<Record<string, number>>({});
  const toolsByServer = signal<Record<string, readonly McpToolInfo[]>>({});
  const toolCountByServer = signal<Record<string, number>>({});
  const expandedServerIds = signal<Record<string, boolean>>({});
  const loadingToolsId = signal<string | null>(null);
  const testingServerId = signal<string | null>(null);
  const updatingExposureId = signal<string | null>(null);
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
    toolsByServer.set({});
    toolCountByServer.set({});
    expandedServerIds.set({});
    testResultsById.set({});
    lastLatencyMsById.set({});
  });

  const settings = () => deps.client().settings;
  const fail = (zh: string, en: string) => notice.set({ tone: "err", text: isZh() ? zh : en });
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
    notice.set(null);
    try {
      const updated = await settings().toggleIntegration(item.id, enabled, cwd());
      track("mcp", item.name || item.id);
      deps.onIntegrationsChange(deps.integrations().map((row) => (row.id === updated.id ? updated : row)));
    } catch (err) {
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
      if (loadingToolsId() === item.id) loadingToolsId.set(null);
    }
  };

  /** 「测通」: ping one server; the outcome lands in that server's row only. */
  const testServer = async (item: ScopedIntegrationEntry) => {
    const isProject = item.scope === "project";
    if (testingServerId() !== null) return;
    if (isProject ? !settings().listMcpTools : !settings().refreshMcpServer) return;
    const reqEpoch = cwdEpoch;
    const reqCwd = cwd();
    testingServerId.set(item.id);
    try {
      if (isProject) {
        if (!item.enabled) {
          testResultsById.update((m) => ({
            ...m,
            [item.id]: { tone: "error", text: isZh() ? "MCP 服务器已停用" : "MCP server is disabled", testedAt: Date.now() },
          }));
          return;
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
        return;
      }
      const res = await settings().refreshMcpServer!(item.name);
      if (reqEpoch !== cwdEpoch) return;
      if (res.ok) {
        setTools(item.id, res.tools, res.toolCount);
        lastLatencyMsById.update((m) => ({ ...m, [item.id]: res.latencyMs }));
      }
      testResultsById.update((m) => ({ ...m, [item.id]: mcpTestResultFromRefresh(item.name, res, isZh()) }));
    } catch (err) {
      if (reqEpoch !== cwdEpoch) return;
      const text = extractErrorMessage(err, `测试 MCP「${item.name}」失败`, `Failed to test MCP "${item.name}"`);
      testResultsById.update((m) => ({ ...m, [item.id]: { tone: "error", text, testedAt: Date.now() } }));
    } finally {
      if (testingServerId() === item.id) testingServerId.set(null);
    }
  };

  const dismissTestResult = (id: string) =>
    testResultsById.update((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });

  const changeExposure = async (item: ScopedIntegrationEntry, exposure: "codemode" | "deferred" | "hidden") => {
    if (item.scope === "project" || updatingExposureId() !== null || !settings().updateMcpServer) return;
    updatingExposureId.set(item.id);
    notice.set(null);
    try {
      const updated = await settings().updateMcpServer!(item.name, { exposure });
      deps.onIntegrationsChange(
        deps.integrations().map((row) =>
          row.id === updated.id || row.name === updated.name ? { ...row, ...updated, exposure } : row,
        ),
      );
      if (settings().listMcpTools && expandedServerIds()[item.id]) {
        try {
          setTools(item.id, await settings().listMcpTools!(item.id, cwd()));
        } catch {
          // Keep the cached tools when the refresh fails.
        }
      }
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "更新默认暴露模式失败", "Failed to update default exposure mode") });
    } finally {
      updatingExposureId.set(null);
    }
  };

  const removeServer = async (item: ScopedIntegrationEntry) => {
    if (item.scope === "project") return;
    if (!settings().removeMcpServer) return fail("当前后台暂不支持移除 MCP 服务器。", "Removing MCP servers is unavailable in this host.");
    notice.set(null);
    try {
      await settings().removeMcpServer!(item.id);
      deps.onIntegrationsChange(deps.integrations().filter((row) => row.id !== item.id));
      dismissTestResult(item.id);
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "移除 MCP 服务器失败", "Failed to remove MCP server") });
    }
  };

  const authorizeConnector = async (connector: McpConnectorItem) => {
    if (authConnectorId() !== null || authorizingPrompt()) return;
    if (!settings().authorizeConnector) return fail("当前后台暂不支持授权该连接器。", "Connector authorization is unavailable.");
    authConnectorId.set(connector.id);
    notice.set(null);
    try {
      await settings().authorizeConnector!(connector.id);
      track("connectors", connector.id || connector.name);
      markConnected(connector.id);
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "连接器授权未完成", "Connector authorization failed") });
    } finally {
      authConnectorId.set(null);
    }
  };

  const catalogInstalled = async (item: ConnectorCatalogItem, result: InstallCatalogConnectorResult) => {
    try {
      deps.onIntegrationsChange(await settings().listIntegrations(cwd()));
    } catch {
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
    authorizingPrompt.set(true);
    notice.set(null);
    try {
      await settings().authorizeConnector!(prompt.connectorId);
      track("connectors", prompt.connectorId || prompt.name);
      try {
        if (!settings().listConnectors) throw new Error("no list");
        deps.onConnectorsChange(await settings().listConnectors!());
      } catch {
        markConnected(prompt.connectorId);
      }
      pendingOauthPrompt.set(null);
      notice.set({ tone: "ok", text: settingsT("connectorOauthSuccess", { name: prompt.name }) });
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "OAuth 自动授权未完成", "OAuth authorization failed") });
    } finally {
      authorizingPrompt.set(false);
    }
  };

  /** 「恢复启用 MCP」: removes the global `-builtin:mcp` and refreshes the status + server list. */
  const restoreBuiltinMcp = async () => {
    if (restoringMcp() || !settings().enableBuiltinMcp) return;
    restoringMcp.set(true);
    notice.set(null);
    try {
      deps.onMcpStatusChange?.(await settings().enableBuiltinMcp!(cwd()));
      try {
        deps.onIntegrationsChange(await settings().listIntegrations(cwd()));
      } catch {
        // The banner already reflects the new status; keep the current rows.
      }
      notice.set({ tone: "ok", text: isZh() ? "已恢复内置 MCP，新会话会重新加载 MCP 服务器。" : "Built-in MCP restored; new conversations load MCP servers again." });
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "恢复内置 MCP 失败", "Failed to restore built-in MCP") });
    } finally {
      restoringMcp.set(false);
    }
  };

  return {
    notice,
    restoringMcp,
    restoreBuiltinMcp,
    testResultsById,
    lastLatencyMsById,
    toolsByServer,
    toolCountByServer,
    expandedServerIds,
    loadingToolsId,
    testingServerId,
    authConnectorId,
    pendingOauthPrompt,
    authorizingPrompt,
    toggleServer,
    toggleTools,
    testServer,
    dismissTestResult,
    changeExposure,
    removeServer,
    authorizeConnector,
    catalogInstalled,
    quickAuthorizeOauth,
  };
}

export type McpShelfActions = ReturnType<typeof createMcpShelfActions>;
