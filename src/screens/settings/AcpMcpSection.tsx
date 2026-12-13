import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type {
  AddMcpServerInput,
  ConnectorCatalogItem,
  DroneClient,
  InstallCatalogConnectorResult,
  IntegrationToggleEntry,
} from "../../client";
import { language } from "../../i18n";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import {
  CountBadge,
  EditorialModal,
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ConnectorCatalogModal } from "./ConnectorCatalogModal";
import { extractErrorMessage } from "./helpers";
import { settingsT } from "./strings";

export interface McpConnectorItem {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
}

export interface AcpMcpSectionProps {
  readonly client: DroneClient;
  readonly integrations: readonly IntegrationToggleEntry[];
  readonly connectors: readonly McpConnectorItem[];
  readonly searchQuery: string;
  readonly onIntegrationsChange: (next: IntegrationToggleEntry[]) => void;
  readonly onConnectorsChange: (next: McpConnectorItem[]) => void;
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogConfirmId?: string;
}

interface McpToolItem {
  readonly name: string;
  readonly exposure: string;
}

function exposureBadge(exposure: string, isZh: boolean): { label: string; tone: "default" | "accent" | "warn" } {
  const norm = exposure.trim().toLowerCase();
  if (norm === "codemode") return { label: isZh ? "代码模式 (codemode)" : "codemode", tone: "accent" };
  if (norm === "hidden") return { label: isZh ? "已隐藏 (hidden)" : "hidden", tone: "warn" };
  if (norm === "deferred") return { label: isZh ? "按需调用 (deferred)" : "deferred", tone: "default" };
  return { label: exposure, tone: "default" };
}

function parseEnvLines(raw: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatEnvLines(env?: Readonly<Record<string, string>>): string {
  if (!env) return "";
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

export function AcpMcpSection(props: AcpMcpSectionProps) {
  const isZh = () => language() === "zh";
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const toolsByServer = signal<Record<string, readonly McpToolItem[]>>({});
  const loadingToolsId = signal<string | null>(null);
  const authConnectorId = signal<string | null>(null);

  // Connector Catalog Modal & Post-Install OAuth Quick-Authorize Prompt
  const catalogOpen = signal(Boolean(props.initialCatalogOpen));
  const pendingOauthPrompt = signal<{ connectorId: string; name: string } | null>(null);
  const authorizingPrompt = signal(false);

  // Add / Edit MCP Modal state
  const modalOpen = signal(false);
  const editingServer = signal<IntegrationToggleEntry | null>(null);
  const nameDraft = signal("");
  const transportDraft = signal<"https" | "stdio">("https");
  const urlDraft = signal("");
  const commandDraft = signal("");
  const argsDraft = signal("");
  const envDraft = signal("");
  const modalError = signal<string | null>(null);
  const savingModal = signal(false);

  const query = () => props.searchQuery.trim().toLowerCase();

  const acpAgents = () => {
    const q = query();
    return props.integrations
      .filter((i) => i.kind === "acp")
      .filter((i) => {
        if (!q) return true;
        return `${i.name} ${i.detail} ${i.binaryPath ?? ""} ${i.version ?? ""}`.toLowerCase().includes(q);
      });
  };

  const mcpServers = () => {
    const q = query();
    return props.integrations
      .filter((i) => i.kind === "mcp")
      .filter((i) => {
        if (!q) return true;
        return `${i.name} ${i.detail} ${i.url ?? ""} ${i.command ?? ""}`.toLowerCase().includes(q);
      });
  };

  const visibleConnectors = () => {
    const q = query();
    if (!q) return props.connectors;
    return props.connectors.filter((c) => c.name.toLowerCase().includes(q));
  };

  const handleToggleIntegration = async (item: IntegrationToggleEntry, enabled: boolean) => {
    notice.set(null);
    try {
      const updated = await props.client.settings.toggleIntegration(item.id, enabled);
      if (item.kind === "mcp") {
        const slug = toSafeUsageSlug(item.name || item.id);
        if (slug) trackUsageEvent(props.client, "mcp", slug);
      }
      props.onIntegrationsChange(
        props.integrations.map((row) => (row.id === updated.id ? updated : row)),
      );
    } catch (err) {
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "切换集成状态失败", "Failed to toggle integration"),
      });
    }
  };

  const handleToggleTools = async (item: IntegrationToggleEntry) => {
    const current = toolsByServer();
    if (current[item.id]) {
      const next = { ...current };
      delete next[item.id];
      toolsByServer.set(next);
      return;
    }
    if (!props.client.settings.listMcpTools) {
      notice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持查看 MCP 工具列表。" : "Listing MCP tools is unavailable in this host.",
      });
      return;
    }
    loadingToolsId.set(item.id);
    notice.set(null);
    try {
      const tools = await props.client.settings.listMcpTools(item.id);
      const slug = toSafeUsageSlug(item.name || item.id);
      if (slug) trackUsageEvent(props.client, "mcp", slug);
      toolsByServer.set({ ...toolsByServer(), [item.id]: tools });
    } catch (err) {
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "获取 MCP 工具列表失败", "Failed to load MCP tools"),
      });
    } finally {
      loadingToolsId.set(null);
    }
  };

  const handleRemoveMcp = async (item: IntegrationToggleEntry) => {
    if (!props.client.settings.removeMcpServer) {
      notice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持移除 MCP 服务器。" : "Removing MCP servers is unavailable in this host.",
      });
      return;
    }
    notice.set(null);
    try {
      await props.client.settings.removeMcpServer(item.id);
      props.onIntegrationsChange(props.integrations.filter((row) => row.id !== item.id));
    } catch (err) {
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "移除 MCP 服务器失败", "Failed to remove MCP server"),
      });
    }
  };

  const openAddModal = () => {
    editingServer.set(null);
    nameDraft.set("");
    transportDraft.set("https");
    urlDraft.set("");
    commandDraft.set("");
    argsDraft.set("");
    envDraft.set("");
    modalError.set(null);
    modalOpen.set(true);
  };

  const openEditModal = (item: IntegrationToggleEntry) => {
    editingServer.set(item);
    nameDraft.set(item.name);
    const inferredTransport =
      item.transport ?? (item.url || /^https/i.test(item.detail) ? "https" : "stdio");
    transportDraft.set(inferredTransport);
    urlDraft.set(item.url ?? "");
    commandDraft.set(item.command ?? "");
    argsDraft.set((item.args ?? []).join(" "));
    envDraft.set(formatEnvLines(item.env));
    modalError.set(null);
    modalOpen.set(true);
  };

  const handleSaveMcpModal = async () => {
    modalError.set(null);
    const target = editingServer();
    const transport = transportDraft();
    const name = nameDraft().trim();
    const url = urlDraft().trim();
    const command = commandDraft().trim();
    const args = argsDraft()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const env = parseEnvLines(envDraft());

    if (!target && !name) {
      modalError.set(isZh() ? "请填写 MCP 服务器名称。" : "Enter an MCP server name.");
      return;
    }
    if (transport === "https" && !url) {
      modalError.set(isZh() ? "HTTPS 模式必须填写有效地址。" : "HTTPS transport requires a URL.");
      return;
    }
    if (transport === "stdio" && !command) {
      modalError.set(isZh() ? "stdio 模式必须填写可执行命令。" : "stdio transport requires a command.");
      return;
    }

    savingModal.set(true);
    try {
      if (target) {
        if (!props.client.settings.updateMcpServer) {
          throw new Error(isZh() ? "当前后台暂不支持编辑 MCP 配置。" : "Updating MCP servers is unavailable.");
        }
        const updated = await props.client.settings.updateMcpServer(target.name, {
          transport,
          url: transport === "https" ? url : undefined,
          command: transport === "stdio" ? command : undefined,
          args: transport === "stdio" ? args : undefined,
          env,
        });
        props.onIntegrationsChange(
          props.integrations.map((row) => (row.id === updated.id || row.name === updated.name ? updated : row)),
        );
      } else {
        if (!props.client.settings.addMcpServer) {
          throw new Error(isZh() ? "当前后台暂不支持添加 MCP 服务器。" : "Adding MCP servers is unavailable.");
        }
        const payload: AddMcpServerInput = {
          name,
          transport,
          ...(transport === "https" ? { url } : { command, args, env }),
        };
        const created = await props.client.settings.addMcpServer(payload);
        props.onIntegrationsChange([...props.integrations, created]);
      }
      modalOpen.set(false);
    } catch (err) {
      modalError.set(
        extractErrorMessage(err, "保存 MCP 服务器失败，请检查配置。", "Failed to save MCP server."),
      );
    } finally {
      savingModal.set(false);
    }
  };

  const handleAuthorizeConnector = async (connector: McpConnectorItem) => {
    if (authConnectorId() !== null || authorizingPrompt()) return;
    if (!props.client.settings.authorizeConnector) {
      notice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持授权该连接器。" : "Connector authorization is unavailable.",
      });
      return;
    }
    authConnectorId.set(connector.id);
    notice.set(null);
    try {
      await props.client.settings.authorizeConnector(connector.id);
      const slug = toSafeUsageSlug(connector.id || connector.name);
      if (slug) trackUsageEvent(props.client, "connectors", slug);
      props.onConnectorsChange(
        props.connectors.map((c) => (c.id === connector.id ? { ...c, connected: true } : c)),
      );
    } catch (err) {
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "连接器授权未完成", "Connector authorization failed"),
      });
    } finally {
      authConnectorId.set(null);
    }
  };

  const handleCatalogInstalled = async (
    item: ConnectorCatalogItem,
    result: InstallCatalogConnectorResult,
  ) => {
    try {
      const nextIntegrations = await props.client.settings.listIntegrations();
      props.onIntegrationsChange(nextIntegrations);
    } catch {
      const createdEntry = result.entry ?? result.integration;
      if (createdEntry) {
        const exists = props.integrations.some((row) => row.id === createdEntry.id);
        props.onIntegrationsChange(
          exists
            ? props.integrations.map((row) =>
                row.id === createdEntry.id ? createdEntry : row,
              )
            : [...props.integrations, createdEntry],
        );
      }
    }
    if (props.client.settings.listConnectors) {
      try {
        const nextConnectors = await props.client.settings.listConnectors();
        props.onConnectorsChange(nextConnectors);
      } catch {
        // Keep existing connectors list if refresh is unavailable
      }
    }

    const isOauth = item.authKind === "oauth" || result.authKind === "oauth";
    if (isOauth) {
      const connectorId = result.connectorId ?? item.connectorId ?? result.serverName;
      pendingOauthPrompt.set({ connectorId, name: item.name });
      notice.set(null);
    } else {
      pendingOauthPrompt.set(null);
      notice.set({
        tone: "ok",
        text: settingsT("connectorInstalledSuccess", {
          name: item.name,
          exposure: result.exposure,
        }),
      });
    }
  };

  const handleQuickAuthorizeOauth = async () => {
    const prompt = pendingOauthPrompt();
    if (!prompt || authorizingPrompt() || authConnectorId() !== null) return;
    if (!props.client.settings.authorizeConnector) {
      notice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持授权该连接器。" : "Connector authorization is unavailable.",
      });
      return;
    }
    authorizingPrompt.set(true);
    notice.set(null);
    try {
      await props.client.settings.authorizeConnector(prompt.connectorId);
      const slug = toSafeUsageSlug(prompt.connectorId || prompt.name);
      if (slug) trackUsageEvent(props.client, "connectors", slug);
      if (props.client.settings.listConnectors) {
        try {
          props.onConnectorsChange(await props.client.settings.listConnectors());
        } catch {
          props.onConnectorsChange(
            props.connectors.map((c) =>
              c.id === prompt.connectorId ? { ...c, connected: true } : c,
            ),
          );
        }
      } else {
        props.onConnectorsChange(
          props.connectors.map((c) =>
            c.id === prompt.connectorId ? { ...c, connected: true } : c,
          ),
        );
      }
      pendingOauthPrompt.set(null);
      notice.set({
        tone: "ok",
        text: settingsT("connectorOauthSuccess", { name: prompt.name }),
      });
    } catch (err) {
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "OAuth 自动授权未完成", "OAuth authorization failed"),
      });
    } finally {
      authorizingPrompt.set(false);
    }
  };

  return (
    <View testID="settings-tab-integrations" style={{ gap: 20 }}>
      <If when={notice() !== null}>
        <InlineBanner
          testID="settings-integrations-notice"
          tone={notice()!.tone}
          title={notice()!.text}
        />
      </If>

      {/* Post-install OAuth 2.1 One-Click Loopback Authorization Prompt */}
      <If when={pendingOauthPrompt() !== null}>
        <View
          testID="settings-connector-oauth-prompt"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().info,
            backgroundColor: palette().infoSurface,
          }}
        >
          <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: palette().ink }}>
              {settingsT("connectorOauthPromptTitle", {
                name: pendingOauthPrompt()!.name,
              })}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <V2Button
              testID="settings-connector-oauth-quick-btn"
              variant="primary"
              size="xs"
              disabled={authorizingPrompt()}
              onPress={() => void handleQuickAuthorizeOauth()}
            >
              {authorizingPrompt()
                ? settingsT("connectorOauthAuthorizingBtn")
                : settingsT("connectorOauthQuickBtn")}
            </V2Button>
            <V2Button
              testID="settings-connector-oauth-dismiss-btn"
              variant="ghost"
              size="xs"
              disabled={authorizingPrompt()}
              onPress={() => pendingOauthPrompt.set(null)}
            >
              {settingsT("cancelButton")}
            </V2Button>
          </View>
        </View>
      </If>

      {/* 1. Local ACP External Agents (Auto-Detected) + Discover Research Connectors Top-Bar Entry */}
      <View testID="settings-section-acp" style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("sectionAcp")}
            </Text>
            <CountBadge count={acpAgents().length} />
          </View>
          <V2Button
            testID="settings-connectors-discover-btn"
            variant="primary"
            size="xs"
            onPress={() => catalogOpen.set(true)}
          >
            {settingsT("connectorDiscoverBtn")}
          </V2Button>
        </View>

        <If when={acpAgents().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("acpEmpty")}
          </Text>
        </If>

        <Each of={acpAgents()} key={(a) => a.id}>
          {(agent, idx) => (
            <View
              testID={`settings-acp-row-${agent().id}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                paddingVertical: 10,
                borderTopWidth: idx() === 0 ? 0 : 1,
                borderTopColor: palette().border,
              }}
            >
              <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                    {agent().name}
                  </Text>
                  <If when={Boolean(agent().version)}>
                    <MetaTag>{`v${agent().version}`}</MetaTag>
                  </If>
                  <If when={Boolean(agent().fullPermission ?? agent().fullPermissions)}>
                    <MetaTag tone="accent">{settingsT("acpFullPermission")}</MetaTag>
                  </If>
                  <MetaTag
                    tone={
                      (agent().toolRouting ?? Boolean(agent().routeCapabilities?.length))
                        ? "accent"
                        : "default"
                    }
                  >
                    {(agent().toolRouting ?? Boolean(agent().routeCapabilities?.length))
                      ? settingsT("acpToolRouting")
                      : settingsT("acpNoRouting")}
                  </MetaTag>
                </View>
                <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                  {agent().binaryPath || agent().detail}
                </Text>
              </View>

              <Switch
                testID={`settings-integration-switch-${agent().id}`}
                checked={agent().enabled}
                onCheckedChange={(checked) => void handleToggleIntegration(agent(), checked)}
                accessibilityLabel={agent().name}
              />
            </View>
          )}
        </Each>
      </View>

      {/* 2. MCP Servers */}
      <View
        testID="settings-tab-mcp"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 16,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("sectionMcp")}
            </Text>
            <CountBadge count={mcpServers().length} />
          </View>
          <V2Button
            testID="settings-mcp-add-btn"
            variant="secondary"
            size="xs"
            onPress={openAddModal}
          >
            {settingsT("mcpAddButton")}
          </V2Button>
        </View>

        <If when={mcpServers().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("integrationsEmpty")}
          </Text>
        </If>

        <Each of={mcpServers()} key={(s) => s.id}>
          {(server, idx) => {
            const expandedTools = () => toolsByServer()[server().id];
            const isLoadingTools = () => loadingToolsId() === server().id;
            const transportLabel = () =>
              (server().transport ?? (/^https/i.test(server().detail) ? "https" : "stdio")).toUpperCase();

            return (
              <View
                testID={`settings-integration-row-${server().id}`}
                style={{
                  borderTopWidth: idx() === 0 ? 0 : 1,
                  borderTopColor: palette().border,
                  paddingTop: idx() === 0 ? 4 : 10,
                  paddingBottom: 6,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <View style={{ flex: 1, gap: 3, minWidth: 180 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                        {server().name}
                      </Text>
                      <MetaTag>{transportLabel()}</MetaTag>
                    </View>
                    <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                      {server().detail}
                    </Text>
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    <V2Button
                      testID={`settings-mcp-edit-${server().id}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => openEditModal(server())}
                    >
                      {settingsT("editButton")}
                    </V2Button>
                    <V2Button
                      testID={`settings-mcp-tools-${server().id}`}
                      variant="secondary"
                      size="xs"
                      disabled={isLoadingTools()}
                      onPress={() => void handleToggleTools(server())}
                    >
                      {expandedTools() ? settingsT("mcpHideToolsButton") : settingsT("mcpToolsButton")}
                    </V2Button>
                    <V2Button
                      testID={`settings-mcp-remove-${server().id}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => void handleRemoveMcp(server())}
                    >
                      {settingsT("mcpRemoveButton")}
                    </V2Button>
                    <Switch
                      testID={`settings-integration-switch-${server().id}`}
                      checked={server().enabled}
                      onCheckedChange={(checked) => void handleToggleIntegration(server(), checked)}
                      accessibilityLabel={server().name}
                    />
                  </View>
                </View>

                {/* Structured MCP Tools List with exposure badges */}
                <If when={expandedTools() !== undefined}>
                  <View
                    testID={`settings-mcp-tools-list-${server().id}`}
                    style={{
                      backgroundColor: palette().surfaceSubtle,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <If when={(expandedTools()?.length ?? 0) === 0}>
                      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                        {settingsT("mcpToolsEmpty")}
                      </Text>
                    </If>
                    <Each of={expandedTools() ?? []} key={(tool) => tool.name}>
                      {(tool) => {
                        const badge = exposureBadge(tool().exposure, isZh());
                        return (
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().ink }}>
                              {tool().name}
                            </Text>
                            <MetaTag tone={badge.tone}>{badge.label}</MetaTag>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </If>
              </View>
            );
          }}
        </Each>
      </View>

      {/* 3. OAuth Connectors */}
      <View
        testID="settings-tab-connections"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 16,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
            {settingsT("sectionConnectors")}
          </Text>
          <CountBadge count={visibleConnectors().length} />
        </View>

        <If when={visibleConnectors().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("connectorsEmpty")}
          </Text>
        </If>

        <Each of={visibleConnectors()} key={(c) => c.id}>
          {(conn, idx) => (
            <View
              testID={`settings-connector-row-${conn().id}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                paddingVertical: 8,
                borderTopWidth: idx() === 0 ? 0 : 1,
                borderTopColor: palette().border,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink }}>
                  {conn().name}
                </Text>
                <StatusChip tone={conn().connected ? "ok" : "idle"}>
                  {conn().connected ? settingsT("connectorConnected") : settingsT("authDisconnected")}
                </StatusChip>
              </View>
              <V2Button
                testID={`settings-connector-auth-${conn().id}`}
                variant={conn().connected ? "ghost" : "secondary"}
                size="xs"
                disabled={authConnectorId() === conn().id}
                onPress={() => void handleAuthorizeConnector(conn())}
              >
                {conn().connected ? settingsT("providerRelogin") : settingsT("connectorConnect")}
              </V2Button>
            </View>
          )}
        </Each>
      </View>

      {/* Native EditorialModal for Add / Edit MCP Server (HTTPS & stdio) */}
      <EditorialModal
        testID="settings-mcp-modal"
        open={modalOpen()}
        size="md"
        title={editingServer() ? settingsT("mcpModalEditTitle") : settingsT("mcpModalAddTitle")}
        onClose={() => modalOpen.set(false)}
        actions={[
          {
            id: "cancel",
            label: settingsT("cancelButton"),
            variant: "ghost",
            onPress: () => modalOpen.set(false),
          },
          {
            id: "save",
            label: settingsT("saveButton"),
            variant: "primary",
            disabled: savingModal(),
            onPress: () => void handleSaveMcpModal(),
          },
        ]}
      >
        <View style={{ gap: 10 }}>
          <If when={modalError() !== null}>
            <InlineBanner
              testID="settings-mcp-modal-error"
              tone="err"
              title={modalError()!}
            />
          </If>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("mcpNameLabel")}
            </Text>
            <Input
              testID="settings-mcp-name-input"
              value={nameDraft()}
              disabled={editingServer() !== null}
              placeholder={settingsT("mcpNamePlaceholder")}
              onChange={(e) => nameDraft.set(e.value)}
              style={fieldStyle({ density: "compact", tone: "surface" })}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("mcpTransportLabel")}
            </Text>
            <Segmented<"https" | "stdio">
              testID="settings-mcp-transport-seg"
              label={settingsT("mcpTransportLabel")}
              value={transportDraft()}
              onChange={(v) => transportDraft.set(v)}
              options={[
                { value: "https", label: "HTTPS" },
                { value: "stdio", label: "stdio" },
              ]}
            />
          </View>

          <If when={transportDraft() === "https"}>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                {settingsT("mcpUrlLabel")}
              </Text>
              <Input
                testID="settings-mcp-url-input"
                value={urlDraft()}
                placeholder={settingsT("mcpUrlPlaceholder")}
                onChange={(e) => urlDraft.set(e.value)}
                style={fieldStyle({ density: "compact", tone: "surface" })}
              />
            </View>
          </If>

          <If when={transportDraft() === "stdio"}>
            <View style={{ gap: 8 }}>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                  {settingsT("mcpCommandLabel")}
                </Text>
                <Input
                  testID="settings-mcp-command-input"
                  value={commandDraft()}
                  placeholder={settingsT("mcpCommandPlaceholder")}
                  onChange={(e) => commandDraft.set(e.value)}
                  style={fieldStyle({ density: "compact", tone: "surface" })}
                />
              </View>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                  {settingsT("mcpArgsLabel")}
                </Text>
                <Input
                  testID="settings-mcp-args-input"
                  value={argsDraft()}
                  placeholder={settingsT("mcpArgsPlaceholder")}
                  onChange={(e) => argsDraft.set(e.value)}
                  style={fieldStyle({ density: "compact", tone: "surface" })}
                />
              </View>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                  {settingsT("mcpEnvLabel")}
                </Text>
                <Input
                  testID="settings-mcp-env-input"
                  value={envDraft()}
                  multiline={true}
                  placeholder={settingsT("mcpEnvPlaceholder")}
                  onChange={(e) => envDraft.set(e.value)}
                  style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 54 }}
                />
              </View>
            </View>
          </If>
        </View>
      </EditorialModal>
      {/* Discover Research Connectors Catalog Modal */}
      <ConnectorCatalogModal
        open={catalogOpen()}
        client={props.client}
        initialConfirmId={props.initialCatalogConfirmId}
        onClose={() => catalogOpen.set(false)}
        onInstalled={handleCatalogInstalled}
      />
    </View>
  );
}
