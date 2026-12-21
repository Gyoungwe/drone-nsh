import { Text, View } from "nsh";
import type { DroneClient, ScopedIntegrationEntry } from "../../client";
import { language } from "../../i18n";
import { Segmented, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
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
  readonly actions: McpShelfActions;
  readonly onEdit: (server: ScopedIntegrationEntry) => void;
}

/**
 * Right ~300px inspector panel for 资源库 › MCP.
 * Pure project servers (`scope === "project"`) strictly hide Edit, Remove and global exposure editor;
 * only toggle & cwd-scoped `settings.listMcpTools(id, cwd)` connection test are permitted.
 */
export function ResourceMcpInspector(props: ResourceMcpInspectorProps) {
  const zh = () => language() === "zh";
  const a = props.actions;

  return (
    <InspectorFrame narrow={props.narrow} testID="resources-mcp-inspector">
      <If
        when={props.server !== null}
        else={<InspectorEmptyState text={zh() ? "点选左侧任意一台 MCP 服务器查看工具与操作" : "Select an MCP server to inspect tools and actions"} />}
      >
        {() => {
          const s = () => props.server!;
          const isProject = () => s().scope === "project";
          const tools = () => a.toolsByServer()[s().id];
          const toolsExpanded = () => Boolean(a.expandedServerIds()[s().id]) && tools() !== undefined;
          const defaultExp = () => resolveServerDefaultExposure(s(), tools());
          const res = () => a.testResultsById()[s().id] ?? null;
          const lat = () => a.lastLatencyMsById()[s().id];
          const canTest = () => Boolean(isProject() ? props.client.settings.listMcpTools : props.client.settings.refreshMcpServer);
          const canEditExp = () => Boolean(props.client.settings.updateMcpServer) && !isProject();
          const metaParts = () => [
            { text: isProject() ? (zh() ? "当前项目" : "This project") : (zh() ? "全局" : "Global"), tone: isProject() ? "accent" as const : "default" as const },
            ...(s().overriddenByProject ? [{ text: zh() ? "项目覆写" : "Project override", tone: "warn" as const }] : []),
            { text: resolveServerTransport(s()) },
            ...(lat() !== undefined && res()?.tone === "ok" ? [{ text: `${lat()}ms`, tone: "ok" as const }] : []),
            ...(res()?.tone === "error" ? [{ text: zh() ? "连接异常" : "Failed", tone: "warn" as const }] : []),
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
              </View>

              <McpTestResultStrip
                serverId={s().id}
                testing={a.testingServerId() === s().id}
                result={res()}
                onDismiss={() => a.dismissTestResult(s().id)}
              />

              <InspectorSection label={zh() ? "来源与配置" : "SOURCE & CONFIG"}>
                <InspectorKvRow label={zh() ? "位置" : "Config"} value={isProject() ? "<project>/.pi/mcp.json" : "~/.pi/agent/mcp.json"} />
                <InspectorKvRow label={zh() ? "端点" : "Endpoint"} value={resolveServerEndpointSubtitle(s())} />
                <InspectorKvRow label={zh() ? "暴露模式" : "Exposure"} value={exposureBadge(defaultExp(), zh()).label} mono={false} />
              </InspectorSection>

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
                    <Segmented<"codemode" | "deferred" | "hidden">
                      testID={`settings-mcp-exposure-seg-${s().id}`}
                      size="sm"
                      label={zh() ? "默认暴露模式" : "Default exposure"}
                      value={defaultExp() === "deferred" || defaultExp() === "hidden" ? defaultExp() as "deferred" | "hidden" : "codemode"}
                      options={[
                        { value: "codemode", label: "codemode" },
                        { value: "deferred", label: "deferred" },
                        { value: "hidden", label: "hidden" },
                      ]}
                      onChange={(next) => void a.changeExposure(s(), next)}
                    />
                  </If>
                </View>

                <If when={toolsExpanded()}>
                  <View testID={`settings-mcp-tools-list-${s().id}`} style={{ flexDirection: "row", flexWrap: "wrap", gap: 5, paddingTop: 2 }}>
                    <If when={(tools()?.length ?? 0) === 0}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{settingsT("mcpToolsEmpty")}</Text>
                    </If>
                    <Each of={tools() ?? []} key={(tool) => tool.name}>
                      {(tool) => {
                        const mode = () => normalizeExposure(tool().exposure) ?? tool().exposure.trim().toLowerCase();
                        const isExc = () => mode() !== defaultExp();
                        const b = () => exposureBadge(tool().exposure, zh());
                        return (
                          <InspectorToolChip
                            testID={`settings-mcp-tool-row-${s().id}-${tool().name}`}
                            name={isExc() ? `${tool().name} · ${b().label}` : tool().name}
                            tone={isExc() ? (b().tone === "warn" ? "warn" : "accent") : "default"}
                          />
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
                    disabled={a.testingServerId() === s().id}
                    onPress={() => void a.testServer(s())}
                  >
                    {a.testingServerId() === s().id ? (zh() ? "测通中…" : "Pinging…") : (zh() ? "测试连接" : "Test")}
                  </V2Button>
                </If>
                <If when={!isProject()}>
                  <V2Button testID={`settings-mcp-edit-${s().id}`} variant="secondary" size="xs" onPress={() => props.onEdit(s())}>
                    {settingsT("editButton")}
                  </V2Button>
                </If>
                <If when={!isProject()}>
                  <V2Button testID={`settings-mcp-remove-${s().id}`} variant="destructive" size="xs" onPress={() => void a.removeServer(s())}>
                    {settingsT("mcpRemoveButton")}
                  </V2Button>
                </If>
                <If when={isProject()}>
                  <Text testID={`resources-mcp-project-note-${s().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                    {zh() ? "项目级 .pi/mcp.json 配置，仅允许开关与测通" : "Project .pi/mcp.json entry: toggle & test only"}
                  </Text>
                </If>
              </InspectorActionsFooter>
            </>
          );
        }}
      </If>
    </InspectorFrame>
  );
}
