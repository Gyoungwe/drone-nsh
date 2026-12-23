import { Text, View } from "nsh";
import type { DroneClient, ScopedIntegrationEntry } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, MetaTag, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { canMutateMcpServer } from "./mcp-edit-helpers";
import type { McpShelfActions } from "./mcp-shelf-actions";
import {
  exposureBadge,
  normalizeExposure,
  resolveServerDefaultExposure,
  resolveServerEndpointSubtitle,
  resolveServerTransport,
} from "./McpServerCard";
import { McpTestResultStrip } from "./McpTestResultStrip";
import {
  InspectorActionsFooter,
  InspectorEmptyState,
  InspectorFrame,
  InspectorHeader,
  InspectorKvRow,
  InspectorMetaLine,
  InspectorSection,
  InspectorToolChip,
} from "./ResourceInspectorParts";
import { settingsT } from "./strings";

export interface ResourceMcpInspectorProps {
  readonly client: DroneClient;
  readonly server: ScopedIntegrationEntry | null;
  readonly narrow: boolean;
  readonly activeProjectCwd?: string;
  readonly projectTrusted?: boolean;
  readonly actions: McpShelfActions;
  readonly onEdit: (server: ScopedIntegrationEntry) => void;
}

/** Confirmation modal before removing a global or project MCP server. */
export function McpRemoveConfirmModal(props: { readonly actions: McpShelfActions }) {
  const zh = () => language() === "zh";
  const a = props.actions;
  const target = () => a.pendingRemoveServer();
  const scopeLabel = () =>
    target()?.scope === "project"
      ? (zh() ? "当前项目 (.pi/mcp.json)" : "Project (.pi/mcp.json)")
      : (zh() ? "全局 (~/.pi/agent/mcp.json)" : "Global (~/.pi/agent/mcp.json)");

  return (
    <EditorialModal
      testID="settings-mcp-remove-confirm-modal"
      open={target() !== null}
      title={zh() ? `移除 MCP 服务器「${target()?.name ?? ""}」` : `Remove MCP server "${target()?.name ?? ""}"`}
      subtitle={
        zh()
          ? `将从 ${scopeLabel()} 移除该服务器配置，清理关联 OAuth 凭据并热重载活跃会话。`
          : `Removes this server from ${scopeLabel()}, clears any linked OAuth tokens, and reloads active sessions.`
      }
      tone="danger"
      size="sm"
      onClose={() => {
        if (!a.removingServer()) a.pendingRemoveServer.set(null);
      }}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="settings-mcp-remove-cancel-btn"
            variant="secondary"
            size="sm"
            disabled={a.removingServer()}
            onPress={() => a.pendingRemoveServer.set(null)}
          >
            {settingsT("cancelButton")}
          </V2Button>
          <V2Button
            testID="settings-mcp-remove-confirm-btn"
            variant="destructive"
            size="sm"
            busy={a.removingServer()}
            disabled={a.removingServer()}
            onPress={() => void a.confirmRemoveServer()}
          >
            {settingsT("mcpRemoveButton")}
          </V2Button>
        </View>
      }
    />
  );
}

/**
 * Right ~300px inspector panel for 资源库 › MCP.
 * Supports global & trusted project-scope servers; untrusted project entries stay read-only.
 */
export function ResourceMcpInspector(props: ResourceMcpInspectorProps) {
  const zh = () => language() === "zh";
  const a = props.actions;

  return (
    <InspectorFrame narrow={props.narrow} testID="resources-mcp-inspector">
      <If
        when={props.server}
        else={<InspectorEmptyState text={zh() ? "点选左侧任意一台 MCP 服务器查看工具与操作" : "Select an MCP server to inspect tools and actions"} />}
      >
        {(s) => {
          const isProject = () => s().scope === "project";
          const canMutate = () => canMutateMcpServer(s(), props.activeProjectCwd, props.projectTrusted);
          const tools = () => a.toolsByServer()[s().id];
          const toolsExpanded = () => Boolean(a.expandedServerIds()[s().id]) && tools() !== undefined;
          const defaultExp = () => resolveServerDefaultExposure(s(), tools());
          const res = () => a.testResultsById()[s().id] ?? null;
          const reload = () => a.reloadReceiptById()[s().id] ?? null;
          const lat = () => a.lastLatencyMsById()[s().id];
          const canTest = () => Boolean(props.client.settings.refreshMcpServer || (isProject() && props.client.settings.listMcpTools));
          const canEditExp = () => Boolean(props.client.settings.updateMcpServer) && canMutate();
          const hasSecrets = () => (s().headers?.length ?? 0) > 0 || (s().envKeys?.length ?? 0) > 0;
          const metaParts = () => [
            { text: isProject() ? (zh() ? "当前项目" : "This project") : (zh() ? "全局" : "Global"), tone: isProject() ? "accent" as const : "default" as const },
            ...(s().overriddenByProject ? [{ text: zh() ? "项目覆写" : "Project override", tone: "warn" as const }] : []),
            { text: resolveServerTransport(s()) },
            ...(lat() !== undefined && res()?.tone === "ok" ? [{ text: `${lat()}ms`, tone: "ok" as const }] : []),
            ...(res()?.tone === "error" ? [{ text: zh() ? "连接异常" : "Failed", tone: "err" as const }] : []),
          ];
          return (
            <>
              <View style={{ gap: 6 }}>
                <InspectorHeader
                  title={s().name}
                  titleTestID="resources-mcp-inspector-title"
                  switchChecked={s().enabled}
                  switchTestID={`resources-mcp-inspector-switch-${s().id}`}
                  onToggleSwitch={(checked) => void a.toggleServer(s(), checked)}
                />
                <InspectorMetaLine parts={metaParts()} />
                <If when={Boolean(s().description)}>
                  <Text testID="resources-mcp-inspector-desc" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                    {s().description}
                  </Text>
                </If>
              </View>

              <McpTestResultStrip
                serverId={s().id}
                testing={a.testingServerId() === s().id}
                result={res()}
                reload={reload()}
                onDismiss={() => a.dismissTestResult(s().id)}
              />

              <InspectorSection label={zh() ? "来源与配置" : "SOURCE & CONFIG"}>
                <InspectorKvRow
                  label={zh() ? "作用域" : "Scope"}
                  value={isProject() ? (zh() ? "当前项目" : "Project") : (zh() ? "全局" : "Global")}
                  mono={false}
                />
                <InspectorKvRow
                  label={zh() ? "配置文件" : "Config"}
                  value={s().configPath || (isProject() ? "<project>/.pi/mcp.json" : "~/.pi/agent/mcp.json")}
                  testID="resources-mcp-inspector-config-path"
                />
                <InspectorKvRow label={zh() ? "端点" : "Endpoint"} value={resolveServerEndpointSubtitle(s())} />
                <InspectorKvRow label={zh() ? "暴露模式" : "Exposure"} value={exposureBadge(defaultExp(), zh()).label} mono={false} />
                <If when={Boolean(s().cwd)}>
                  <InspectorKvRow label={zh() ? "工作目录" : "CWD"} value={s().cwd!} />
                </If>
                <If when={s().timeout !== undefined}>
                  <InspectorKvRow label={zh() ? "超时" : "Timeout"} value={`${s().timeout} ms`} />
                </If>
              </InspectorSection>

              <If when={hasSecrets()}>
                <InspectorSection label={zh() ? "已配置密钥（脱敏）" : "CONFIGURED SECRETS"}>
                  <View testID="resources-mcp-inspector-secrets" style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
                    <Each of={s().headers ?? []} key={(h) => `h:${h.key}`}>
                      {(h) => (
                        <MetaTag testID={`resources-mcp-header-tag-${h().key}`}>
                          {`Header ${h().key} · ${h().isSet ? (zh() ? "已设置" : "set") : (zh() ? "空" : "empty")}`}
                        </MetaTag>
                      )}
                    </Each>
                    <Each of={s().envKeys ?? []} key={(e) => `e:${e.key}`}>
                      {(e) => (
                        <MetaTag testID={`resources-mcp-env-tag-${e().key}`}>
                          {`Env ${e().key} · ${e().isSet ? (zh() ? "已设置" : "set") : (zh() ? "空" : "empty")}`}
                        </MetaTag>
                      )}
                    </Each>
                  </View>
                </InspectorSection>
              </If>

              <InspectorSection label={zh() ? `暴露工具${a.toolCountByServer()[s().id] !== undefined ? ` (${a.toolCountByServer()[s().id]})` : ""}` : `TOOLS${a.toolCountByServer()[s().id] !== undefined ? ` (${a.toolCountByServer()[s().id]})` : ""}`}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <V2Button
                    testID={`settings-mcp-tools-${s().id}`}
                    variant="secondary"
                    size="xs"
                    disabled={a.loadingToolsId() === s().id}
                    onPress={() => void a.toggleTools(s())}
                  >
                    {a.loadingToolsId() === s().id
                      ? (zh() ? "读取中…" : "Loading…")
                      : toolsExpanded() ? (zh() ? "收起工具" : "Hide tools") : (zh() ? "查看工具" : "Load tools")}
                  </V2Button>
                  <If when={canEditExp()}>
                    <View
                      testID={`settings-mcp-exposure-seg-${s().id}`}
                      style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, width: "100%" }}
                    >
                      <Each of={["deferred", "codemode", "hidden", "direct"] as const} key={(m) => m}>
                        {(mode) => (
                          <V2Button
                            variant={defaultExp() === mode() ? "secondary" : "ghost"}
                            size="xs"
                            accessibilityLabel={`${zh() ? "默认暴露模式" : "Default exposure"}: ${mode()}`}
                            onPress={() => void a.changeExposure(s(), mode())}
                          >
                            {mode()}
                          </V2Button>
                        )}
                      </Each>
                    </View>
                  </If>
                </View>

                <If when={toolsExpanded()}>
                  <View testID={`settings-mcp-tools-list-${s().id}`} style={{ gap: 6, paddingTop: 2 }}>
                    <If when={(tools()?.length ?? 0) === 0}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{settingsT("mcpToolsEmpty")}</Text>
                    </If>
                    <Each of={tools() ?? []} key={(tool) => tool.name}>
                      {(tool) => {
                        const mode = () => normalizeExposure(tool().exposure) ?? tool().exposure.trim().toLowerCase();
                        const isExc = () => mode() !== defaultExp();
                        const b = () => exposureBadge(tool().exposure, zh());
                        return (
                          <View style={{ gap: 2 }}>
                            <View style={{ flexDirection: "row" }}>
                              <InspectorToolChip
                                testID={`settings-mcp-tool-row-${s().id}-${tool().name}`}
                                name={isExc() ? `${tool().name} · ${b().label}` : tool().name}
                                tone={isExc() ? (b().tone === "warn" ? "warn" : "accent") : "default"}
                              />
                            </View>
                            <If when={Boolean(tool().description)}>
                              <Text
                                testID={`settings-mcp-tool-desc-${s().id}-${tool().name}`}
                                style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, paddingLeft: 2, numberOfLines: 2, textOverflow: "ellipsis" }}
                              >
                                {tool().description}
                              </Text>
                            </If>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </If>
              </InspectorSection>

              <InspectorActionsFooter>
                <If when={canTest()}>
                  <V2Button
                    testID={`settings-mcp-refresh-${s().id}`}
                    variant="primary"
                    size="xs"
                    busy={a.testingServerId() === s().id}
                    disabled={a.testingServerId() !== null}
                    onPress={() => void a.testServer(s())}
                  >
                    {a.testingServerId() === s().id ? (zh() ? "测通中…" : "Pinging…") : (zh() ? "测试连接" : "Test")}
                  </V2Button>
                </If>
                <If when={canMutate()}>
                  <V2Button testID={`settings-mcp-edit-${s().id}`} variant="secondary" size="xs" onPress={() => props.onEdit(s())}>
                    {settingsT("editButton")}
                  </V2Button>
                </If>
                <If when={canMutate()}>
                  <V2Button testID={`settings-mcp-remove-${s().id}`} variant="destructive" size="xs" onPress={() => a.pendingRemoveServer.set(s())}>
                    {settingsT("mcpRemoveButton")}
                  </V2Button>
                </If>
                <If when={!canMutate()}>
                  <Text testID={`resources-mcp-project-note-${s().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                    {zh() ? "未受信任项目的 .pi/mcp.json 仅允许开关与测通" : "Untrusted project .pi/mcp.json: toggle & test only"}
                  </Text>
                </If>
              </InspectorActionsFooter>
            </>
          );
        }}
      </If>
      <McpRemoveConfirmModal actions={a} />
    </InspectorFrame>
  );
}
