import { effect, signal, Text, View } from "nsh";
import type { DroneClient, McpStatusSnapshot, ScopedIntegrationEntry } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, InsetScrollArea, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ConnectorCatalogModal } from "./ConnectorCatalogModal";
import { canMutateMcpServer } from "./mcp-edit-helpers";
import { createMcpShelfActions, type McpConnectorItem } from "./mcp-shelf-actions";
import { McpBuiltinBanner } from "./McpBuiltinBanner";
import { resolveServerEndpointSubtitle, resolveServerTransport } from "./McpServerCard";
import { McpServerEditModal } from "./McpServerEditModal";
import { ResourceEmptyList, ResourceIndexRow } from "./ResourceIndexRow";
import { SHELF_LIST_PADDING, ShelfListHeader } from "./ShelfListHeader";
import { ResourceMcpInspector } from "./ResourceMcpInspector";
import { settingsT } from "./strings";

export interface ResourceMcpMasterDetailProps {
  readonly client: DroneClient;
  readonly integrations: readonly ScopedIntegrationEntry[];
  readonly connectors: readonly McpConnectorItem[];
  readonly searchQuery: string;
  readonly onlyActive: boolean;
  readonly narrow: boolean;
  readonly addModalNonce: number;
  readonly onIntegrationsChange: (next: ScopedIntegrationEntry[]) => void;
  readonly onConnectorsChange: (next: McpConnectorItem[]) => void;
  readonly activeProjectCwd?: string;
  readonly mcpStatus?: McpStatusSnapshot | null;
  readonly onMcpStatusChange?: (next: McpStatusSnapshot) => void;
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogConfirmId?: string;
}

/**
 * 资源库 › MCP (Plan A Master-Detail):
 * 36px compact server index + compact OAuth connector rows on the left;
 * right ~300px inspector holds endpoint KV, test strip, tools list & actions.
 */
export function ResourceMcpMasterDetail(props: ResourceMcpMasterDetailProps) {
  const zh = () => language() === "zh";
  const selectedServerId = signal<string | null>(null);
  const catalogOpen = signal(Boolean(props.initialCatalogOpen));
  const modalOpen = signal(false);
  const editingServer = signal<ScopedIntegrationEntry | null>(null);
  let lastNonce = props.addModalNonce;

  const a = createMcpShelfActions({
    client: () => props.client,
    integrations: () => props.integrations,
    connectors: () => props.connectors,
    onIntegrationsChange: (next) => props.onIntegrationsChange(next),
    onConnectorsChange: (next) => props.onConnectorsChange(next),
    cwd: () => props.activeProjectCwd,
    onMcpStatusChange: (next) => props.onMcpStatusChange?.(next),
  });

  const openModal = (server: ScopedIntegrationEntry | null) => {
    if (server && !canMutateMcpServer(server, props.activeProjectCwd, props.mcpStatus?.projectTrusted)) return;
    editingServer.set(server);
    modalOpen.set(true);
  };

  effect(() => {
    if (props.addModalNonce === lastNonce) return;
    lastNonce = props.addModalNonce;
    openModal(null);
  });

  const query = () => props.searchQuery.trim().toLowerCase();
  const servers = () => {
    const q = query();
    return props.integrations
      .filter((i) => i.kind === "mcp")
      .filter((i) => (!props.onlyActive || i.enabled))
      .filter((i) => !q || `${i.name} ${i.detail} ${i.url ?? ""} ${i.command ?? ""}`.toLowerCase().includes(q));
  };
  const connectors = () => {
    const q = query();
    return props.connectors.filter((c) => {
      if (props.onlyActive && !c.connected) return false;
      return !q || c.name.toLowerCase().includes(q);
    });
  };

  effect(() => {
    const list = servers();
    const cur = selectedServerId();
    if (cur && list.some((s) => s.id === cur)) return;
    selectedServerId.set(list[0]?.id ?? null);
  });

  const selectedServer = (): ScopedIntegrationEntry | null =>
    servers().find((s) => s.id === selectedServerId()) ?? null;

  const serverDotTone = (s: ScopedIntegrationEntry) => {
    const res = a.testResultsById()[s.id];
    if (res?.tone === "error") return "err" as const;
    if (!s.enabled) return "off" as const;
    if (res?.tone === "ok") return "ok" as const;
    if (res?.tone === "warn") return "warn" as const;
    return "off" as const;
  };

  const serverRowMeta = (s: ScopedIntegrationEntry) => {
    const res = a.testResultsById()[s.id];
    const lat = a.lastLatencyMsById()[s.id];
    if (res?.tone === "error") return { text: zh() ? "异常" : "Error", tone: "err" as const };
    if (lat !== undefined && res?.tone === "ok") {
      return { text: s.scope === "project" ? `${zh() ? "项目" : "Project"} · ${lat}ms` : `${lat}ms`, tone: "ok" as const };
    }
    if (s.scope === "project") return { text: zh() ? "项目" : "Project", tone: "accent" as const };
    if (s.overriddenByProject) return { text: zh() ? "项目覆写" : "Override", tone: "warn" as const };
    if (!s.enabled) return { text: zh() ? "停用" : "Off", tone: "default" as const };
    return { text: resolveServerTransport(s), tone: "default" as const };
  };

  return (
    <View testID="settings-tab-mcp" style={{ flex: 1, minHeight: 0, minWidth: 0, flexDirection: props.narrow ? "column" : "row" }}>
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <InsetScrollArea style={{ flex: 1, minWidth: 0 }} contentStyle={{ ...SHELF_LIST_PADDING }}>
          <McpBuiltinBanner
            status={props.mcpStatus}
            restoring={a.restoringMcp()}
            canRestore={Boolean(props.client.settings.enableBuiltinMcp)}
            onRestore={() => void a.restoreBuiltinMcp()}
          />
          <If when={a.notice() !== null}>
            <InlineBanner testID="settings-integrations-notice" tone={a.notice()!.tone} title={a.notice()!.text} />
          </If>

          <If when={a.pendingOauthPrompt() !== null}>
            <View
              testID="settings-connector-oauth-prompt"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: RADIUS.overlay,
                backgroundColor: palette().infoSurface,
              }}
            >
              <Text style={{ flex: 1, minWidth: 160, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink }}>
                {settingsT("connectorOauthPromptTitle", { name: a.pendingOauthPrompt()!.name })}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <V2Button testID="settings-connector-oauth-quick-btn" variant="primary" size="xs" disabled={a.authorizingPrompt()} onPress={() => void a.quickAuthorizeOauth()}>
                  {a.authorizingPrompt() ? settingsT("connectorOauthAuthorizingBtn") : settingsT("connectorOauthQuickBtn")}
                </V2Button>
                <V2Button testID="settings-connector-oauth-dismiss-btn" variant="ghost" size="xs" disabled={a.authorizingPrompt()} onPress={() => a.pendingOauthPrompt.set(null)}>
                  {settingsT("cancelButton")}
                </V2Button>
              </View>
            </View>
          </If>

          <ShelfListHeader testID="resources-mcp-header" label={zh() ? "MCP 服务器" : "MCP SERVERS"} count={servers().length} />

          <If when={servers().length === 0}>
            <ResourceEmptyList text={settingsT("integrationsEmpty")} />
          </If>

          <View style={{ gap: 2 }}>
            <Each of={servers()} key={(s) => s.id}>
              {(server) => {
                const m = () => serverRowMeta(server());
                return (
                  <ResourceIndexRow
                    testID={`settings-integration-row-${server().id}`}
                    selectTestID={`settings-mcp-select-${server().id}`}
                    name={server().name}
                    brief={resolveServerEndpointSubtitle(server())}
                    dotTone={serverDotTone(server())}
                    selected={selectedServerId() === server().id}
                    meta={m().text}
                    metaTone={m().tone}
                    switchChecked={server().enabled}
                    switchTestID={`settings-integration-switch-${server().id}`}
                    switchLabel={server().name}
                    onToggleSwitch={(checked) => void a.toggleServer(server(), checked)}
                    onSelect={() => selectedServerId.set(server().id)}
                  />
                );
              }}
            </Each>
          </View>

          <View testID="settings-tab-connections" style={{ paddingTop: 4, gap: 2 }}>
            <ShelfListHeader
              testID="resources-mcp-connectors-header"
              label={zh() ? "连接器" : "CONNECTORS"}
              count={connectors().length}
              topGap={true}
              trailing={
                <V2Button testID="settings-connectors-discover-btn" variant="ghost" size="xs" onPress={() => catalogOpen.set(true)}>
                  {settingsT("connectorDiscoverBtn")}
                </V2Button>
              }
            />
            <If when={connectors().length === 0}>
              <Text style={{ paddingHorizontal: 10, paddingVertical: 8, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {settingsT("connectorsEmpty")}
              </Text>
            </If>
            <Each of={connectors()} key={(c) => c.id}>
              {(conn) => (
                <View
                  testID={`settings-connector-row-${conn().id}`}
                  style={{ height: 36, paddingHorizontal: 10, borderRadius: RADIUS.control, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                    <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: conn().connected ? palette().ok : palette().idle, flexShrink: 0 }} />
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {conn().name}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, flexShrink: 0 }}>
                      {conn().connected ? settingsT("connectorConnected") : settingsT("authDisconnected")}
                    </Text>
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
        </InsetScrollArea>
      </View>

      <ResourceMcpInspector
        client={props.client}
        server={selectedServer()}
        narrow={props.narrow}
        activeProjectCwd={props.activeProjectCwd}
        projectTrusted={props.mcpStatus?.projectTrusted}
        actions={a}
        onEdit={(srv) => openModal(srv)}
      />

      <McpServerEditModal
        client={props.client}
        open={modalOpen()}
        editing={editingServer()}
        activeProjectCwd={props.activeProjectCwd}
        projectTrusted={props.mcpStatus?.projectTrusted}
        onClose={() => modalOpen.set(false)}
        onSaved={(entry, created, reload) => a.recordServerSaved(entry, created, reload)}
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
