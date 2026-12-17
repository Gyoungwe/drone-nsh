import { signal, Text, View } from "nsh";
import type { DroneClient, McpStatusSnapshot, ScopedIntegrationEntry } from "../../client";
import { language } from "../../i18n";
import { StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ConnectorCatalogModal } from "./ConnectorCatalogModal";
import { createMcpShelfActions, type McpConnectorItem } from "./mcp-shelf-actions";
import { McpBuiltinBanner } from "./McpBuiltinBanner";
import { McpServerCard } from "./McpServerCard";
import { McpServerEditModal } from "./McpServerEditModal";
import { ShelfCard, ShelfEmpty, ShelfNoticeBanner, ShelfSearch, ShelfToolbar, SHELF_GAP, shelfRowStyle } from "./ResourceShelfParts";
import { settingsT } from "./strings";

export type { McpConnectorItem } from "./mcp-shelf-actions";

export interface ResourceMcpShelfProps {
  readonly client: DroneClient;
  readonly integrations: readonly ScopedIntegrationEntry[];
  readonly connectors: readonly McpConnectorItem[];
  readonly onIntegrationsChange: (next: ScopedIntegrationEntry[]) => void;
  readonly onConnectorsChange: (next: McpConnectorItem[]) => void;
  /** Extra filter from a host search box; the shelf also has its own search field. */
  readonly searchQuery?: string;
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogConfirmId?: string;
  /** Active project folder: project `.pi/mcp.json` servers, switches and tests resolve against it. */
  readonly activeProjectCwd?: string;
  /** `settings.getMcpStatus(cwd)`; null on older hosts (no banner). */
  readonly mcpStatus?: McpStatusSnapshot | null;
  readonly onMcpStatusChange?: (next: McpStatusSnapshot) => void;
}

/**
 * 资源库 › MCP: configured MCP servers (test / tools / edit / remove / enable), connector
 * discovery and OAuth connectors. Each server's test result stays inside its own row.
 */
export function ResourceMcpShelf(props: ResourceMcpShelfProps) {
  const isZh = () => language() === "zh";
  const searchDraft = signal("");
  const catalogOpen = signal(Boolean(props.initialCatalogOpen));
  const modalOpen = signal(false);
  const editingServer = signal<ScopedIntegrationEntry | null>(null);
  const a = createMcpShelfActions({
    client: () => props.client,
    integrations: () => props.integrations,
    connectors: () => props.connectors,
    onIntegrationsChange: (next) => props.onIntegrationsChange(next),
    onConnectorsChange: (next) => props.onConnectorsChange(next),
    cwd: () => props.activeProjectCwd,
    onMcpStatusChange: (next) => props.onMcpStatusChange?.(next),
  });

  const query = () => `${props.searchQuery ?? ""} ${searchDraft()}`.trim().toLowerCase();
  const servers = () => {
    const q = query();
    return props.integrations
      .filter((i) => i.kind === "mcp")
      .filter((i) => !q || `${i.name} ${i.detail} ${i.url ?? ""} ${i.command ?? ""}`.toLowerCase().includes(q));
  };
  const connectors = () => {
    const q = query();
    return q ? props.connectors.filter((c) => c.name.toLowerCase().includes(q)) : props.connectors;
  };

  const openModal = (server: ScopedIntegrationEntry | null) => {
    if (server?.scope === "project") return;
    editingServer.set(server);
    modalOpen.set(true);
  };

  return (
    <View testID="settings-tab-mcp" style={{ gap: SHELF_GAP }}>
      <McpBuiltinBanner
        status={props.mcpStatus}
        restoring={a.restoringMcp()}
        canRestore={Boolean(props.client.settings.enableBuiltinMcp)}
        onRestore={() => void a.restoreBuiltinMcp()}
      />
      <ShelfNoticeBanner testID="settings-integrations-notice" notice={a.notice()} />

      <If when={a.pendingOauthPrompt() !== null}>
        <View
          testID="settings-connector-oauth-prompt"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: RADIUS.panel,
            backgroundColor: palette().infoSurface,
          }}
        >
          <Text style={{ flex: 1, minWidth: 200, fontSize: 12.5, fontWeight: "600", color: palette().ink }}>
            {settingsT("connectorOauthPromptTitle", { name: a.pendingOauthPrompt()!.name })}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <V2Button
              testID="settings-connector-oauth-quick-btn"
              variant="primary"
              size="xs"
              disabled={a.authorizingPrompt()}
              onPress={() => void a.quickAuthorizeOauth()}
            >
              {a.authorizingPrompt() ? settingsT("connectorOauthAuthorizingBtn") : settingsT("connectorOauthQuickBtn")}
            </V2Button>
            <V2Button
              testID="settings-connector-oauth-dismiss-btn"
              variant="ghost"
              size="xs"
              disabled={a.authorizingPrompt()}
              onPress={() => a.pendingOauthPrompt.set(null)}
            >
              {settingsT("cancelButton")}
            </V2Button>
          </View>
        </View>
      </If>

      <ShelfToolbar
        testID="resources-mcp-toolbar"
        leading={
          <ShelfSearch
            testID="resources-mcp-search"
            value={searchDraft()}
            placeholder={isZh() ? "搜索服务器名称、地址或命令" : "Search servers, URLs or commands"}
            onChange={(next) => searchDraft.set(next)}
          />
        }
        trailing={
          <>
            <V2Button testID="settings-connectors-discover-btn" variant="secondary" size="xs" onPress={() => catalogOpen.set(true)}>
              {settingsT("connectorDiscoverBtn")}
            </V2Button>
            <V2Button testID="settings-mcp-add-btn" variant="primary" size="xs" onPress={() => openModal(null)}>
              {settingsT("mcpAddButton")}
            </V2Button>
          </>
        }
      />

      <ShelfCard testID="resources-mcp-servers-card" title={settingsT("sectionMcp")} count={servers().length}>
        <If when={servers().length === 0}>
          <ShelfEmpty text={settingsT("integrationsEmpty")} />
        </If>
        <View>
          <Each of={servers()} key={(s) => s.id}>
            {(server, idx) => (
              <McpServerCard
                server={server()}
                index={idx()}
                loadedTools={a.toolsByServer()[server().id]}
                expanded={Boolean(a.expandedServerIds()[server().id]) && a.toolsByServer()[server().id] !== undefined}
                loadingTools={a.loadingToolsId() === server().id}
                refreshing={a.testingServerId() === server().id}
                testResult={a.testResultsById()[server().id] ?? null}
                onDismissTestResult={() => a.dismissTestResult(server().id)}
                toolCount={a.toolCountByServer()[server().id]}
                canRefresh={Boolean(
                  server().scope === "project"
                    ? props.client.settings.listMcpTools
                    : props.client.settings.refreshMcpServer,
                )}
                canUpdateExposure={Boolean(props.client.settings.updateMcpServer) && server().scope !== "project"}
                onRefresh={() => void a.testServer(server())}
                onToggleTools={() => void a.toggleTools(server())}
                onEdit={() => openModal(server())}
                onRemove={() => void a.removeServer(server())}
                onToggleEnabled={(checked) => void a.toggleServer(server(), checked)}
                onChangeExposure={(next) => void a.changeExposure(server(), next)}
              />
            )}
          </Each>
        </View>
      </ShelfCard>

      <ShelfCard testID="settings-tab-connections" title={settingsT("sectionConnectors")} count={connectors().length}>
        <If when={connectors().length === 0}>
          <ShelfEmpty text={settingsT("connectorsEmpty")} />
        </If>
        <View style={{ gap: 10 }}>
          <Each of={connectors()} key={(c) => c.id}>
            {(conn, idx) => (
              <View
                testID={`settings-connector-row-${conn().id}`}
                style={{ ...shelfRowStyle(idx()), flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink }}>{conn().name}</Text>
                  <StatusChip tone={conn().connected ? "ok" : "idle"}>
                    {conn().connected ? settingsT("connectorConnected") : settingsT("authDisconnected")}
                  </StatusChip>
                </View>
                <V2Button
                  testID={`settings-connector-auth-${conn().id}`}
                  variant={conn().connected ? "ghost" : "secondary"}
                  size="xs"
                  disabled={a.authConnectorId() === conn().id}
                  onPress={() => void a.authorizeConnector(conn())}
                >
                  {conn().connected ? settingsT("providerRelogin") : settingsT("connectorConnect")}
                </V2Button>
              </View>
            )}
          </Each>
        </View>
      </ShelfCard>

      <McpServerEditModal
        client={props.client}
        open={modalOpen()}
        editing={editingServer()}
        onClose={() => modalOpen.set(false)}
        onSaved={(entry, created) =>
          props.onIntegrationsChange(
            created
              ? [...props.integrations, entry]
              : props.integrations.map((row) => (row.id === entry.id || row.name === entry.name ? entry : row)),
          )
        }
      />
      <ConnectorCatalogModal
        open={catalogOpen()}
        client={props.client}
        initialConfirmId={props.initialCatalogConfirmId}
        onClose={() => catalogOpen.set(false)}
        onInstalled={(item, result) => a.catalogInstalled(item, result)}
      />
    </View>
  );
}
