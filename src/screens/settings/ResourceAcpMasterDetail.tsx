import { effect, signal, Text, View } from "nsh";
import type { DroneClient, IntegrationScopeMeta, IntegrationToggleEntry } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, InsetScrollArea } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { isReadOnlyAcp } from "./ResourceAcpShelf";
import { displayExtensionPath } from "./ResourceDiscoveredExtensions";
import { ResourceEmptyList, ResourceIndexRow } from "./ResourceIndexRow";
import { SHELF_LIST_PADDING, ShelfListHeader } from "./ShelfListHeader";
import {
  InspectorActionsFooter,
  InspectorEmptyState,
  InspectorFrame,
  InspectorHeader,
  InspectorKvRow,
  InspectorMetaLine,
  InspectorSection,
} from "./ResourceInspectorParts";
import type { ShelfNotice } from "./skill-shelf-actions";
import { settingsT } from "./strings";

export interface ResourceAcpMasterDetailProps {
  readonly client: DroneClient;
  readonly integrations: readonly IntegrationToggleEntry[];
  readonly searchQuery: string;
  readonly onlyActive: boolean;
  readonly narrow: boolean;
  readonly onIntegrationsChange: (next: IntegrationToggleEntry[]) => void;
}

/**
 * 资源库 › ACP (Plan A Master-Detail):
 * honest local CLI discovery rows with zero fake switches for detection-only hosts.
 */
export function ResourceAcpMasterDetail(props: ResourceAcpMasterDetailProps) {
  const zh = () => language() === "zh";
  const selectedId = signal<string | null>(null);
  const notice = signal<ShelfNotice | null>(null);

  const isDetected = (agent: IntegrationToggleEntry & IntegrationScopeMeta) =>
    isReadOnlyAcp(agent)
      ? agent.available !== false && (agent.available === true || Boolean(agent.binaryPath?.trim()) || agent.mode === "detected-only")
      : agent.enabled || agent.available === true || Boolean(agent.binaryPath?.trim());

  const statusText = (agent: IntegrationToggleEntry & IntegrationScopeMeta) => {
    if (isReadOnlyAcp(agent)) {
      return isDetected(agent) ? (zh() ? "本机已检测到" : "Detected") : (zh() ? "未检测到" : "Not found");
    }
    return isDetected(agent) ? (zh() ? "已安装" : "Installed") : (zh() ? "未检测到" : "Not found");
  };

  const agents = (): (IntegrationToggleEntry & IntegrationScopeMeta)[] => {
    const q = props.searchQuery.trim().toLowerCase();
    return props.integrations
      .filter((i) => i.kind === "acp")
      .filter((i) => !props.onlyActive || isDetected(i))
      .filter((i) => !q || `${i.name} ${i.detail} ${i.binaryPath ?? ""} ${i.version ?? ""}`.toLowerCase().includes(q));
  };

  effect(() => {
    const list = agents();
    const cur = selectedId();
    if (cur && list.some((a) => a.id === cur)) return;
    selectedId.set(list[0]?.id ?? null);
  });

  const selected = () => agents().find((a) => a.id === selectedId()) ?? null;
  const hasRouting = (agent: IntegrationToggleEntry) => agent.toolRouting ?? Boolean(agent.routeCapabilities?.length);

  const toggle = async (agent: IntegrationToggleEntry, enabled: boolean) => {
    notice.set(null);
    try {
      const updated = await props.client.settings.toggleIntegration(agent.id, enabled);
      props.onIntegrationsChange(props.integrations.map((row) => (row.id === updated.id ? updated : row)));
    } catch (err) {
      notice.set({ tone: "err", text: extractErrorMessage(err, "切换集成状态失败", "Failed to toggle integration") });
    }
  };

  return (
    <View testID="settings-section-acp" style={{ flex: 1, minHeight: 0, minWidth: 0, flexDirection: props.narrow ? "column" : "row" }}>
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <InsetScrollArea style={{ flex: 1, minWidth: 0 }} contentStyle={{ ...SHELF_LIST_PADDING }}>
          <If when={notice() !== null}>
            <View style={{ paddingBottom: 6 }}>
              <InlineBanner testID="settings-acp-notice" tone={notice()!.tone} title={notice()!.text} />
            </View>
          </If>

          <ShelfListHeader
            testID="resources-acp-header"
            label={zh() ? "本机自动发现 ACP 代理" : "DETECTED ACP AGENTS"}
            count={agents().length}
          />

          <If when={agents().length === 0}>
            <ResourceEmptyList text={settingsT("acpEmpty")} />
          </If>

          <View style={{ gap: 2 }}>
            <Each of={agents()} key={(a) => a.id}>
              {(agent) => (
                <ResourceIndexRow
                  testID={`settings-acp-row-${agent().id}`}
                  selectTestID={`settings-acp-select-${agent().id}`}
                  name={agent().name}
                  brief={displayExtensionPath(agent().binaryPath || agent().detail)}
                  dotTone={isDetected(agent()) ? "ok" : "off"}
                  selected={selectedId() === agent().id}
                  meta={agent().version ? `v${agent().version}` : statusText(agent())}
                  metaTone={isDetected(agent()) ? "ok" : "default"}
                  switchChecked={!isReadOnlyAcp(agent()) ? agent().enabled : undefined}
                  switchTestID={`settings-integration-switch-${agent().id}`}
                  switchLabel={agent().name}
                  onToggleSwitch={!isReadOnlyAcp(agent()) ? (checked) => void toggle(agent(), checked) : undefined}
                  onSelect={() => selectedId.set(agent().id)}
                />
              )}
            </Each>
          </View>
        </InsetScrollArea>
      </View>

      <InspectorFrame narrow={props.narrow} testID="resources-acp-inspector">
        <If
          when={selected()}
          else={<InspectorEmptyState text={zh() ? "点选左侧任意一项 ACP 代理查看路径与版本" : "Select an ACP agent to inspect path and version"} />}
        >
          {(ag) => {
            const readonly = () => isReadOnlyAcp(ag());
            return (
              <>
                <View style={{ gap: 6 }}>
                  <InspectorHeader
                    title={ag().name}
                    switchChecked={!readonly() ? ag().enabled : undefined}
                    onToggleSwitch={!readonly() ? (checked) => void toggle(ag(), checked) : undefined}
                  />
                  <InspectorMetaLine
                    parts={[
                      { text: statusText(ag()), tone: isDetected(ag()) ? "ok" : "default" },
                      ...(ag().version ? [{ text: `v${ag().version}` }] : []),
                      ...(!readonly() && (ag().fullPermission ?? ag().fullPermissions) ? [{ text: settingsT("acpFullPermission"), tone: "accent" as const }] : []),
                    ]}
                  />
                </View>

                <Text
                  testID={`resources-acp-readonly-note-${ag().id}`}
                  style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 19, color: palette().inkMuted }}
                >
                  {readonly()
                    ? (zh()
                      ? "本机 CLI 已就绪；模型对话登录请在「设置 → 模型」管理，外部 CLI 代理委派暂为只读检测。"
                      : "The CLI is ready on this machine; manage model sign-in in Settings → Models. Delegating to external CLI agents is detection-only for now.")
                    : (zh()
                      ? "由 Drone 自动发现本机已安装版本并以统一权限策略调用。"
                      : "Detected automatically by Drone with centralized permission oversight.")}
                </Text>

                <InspectorSection label={zh() ? "来源与路径" : "SOURCE & PATH"}>
                  <InspectorKvRow label={zh() ? "路径" : "Path"} value={displayExtensionPath(ag().binaryPath || ag().detail)} />
                  <If when={Boolean(ag().version)}>
                    <InspectorKvRow label={zh() ? "版本" : "Version"} value={`v${ag().version}`} />
                  </If>
                  <If when={!readonly()}>
                    <InspectorKvRow label={zh() ? "工具路由" : "Routing"} value={hasRouting(ag()) ? settingsT("acpToolRouting") : settingsT("acpNoRouting")} mono={false} />
                  </If>
                </InspectorSection>

                <InspectorActionsFooter>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                    {readonly() ? (zh() ? "只读本机发现项，无需手动配置" : "Read-only discovery item") : (zh() ? "由宿主统一托管权限" : "Managed by host")}
                  </Text>
                </InspectorActionsFooter>
              </>
            );
          }}
        </If>
      </InspectorFrame>
    </View>
  );
}
