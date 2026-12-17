import { signal, Text, View } from "nsh";
import type { DroneClient, IntegrationScopeMeta, IntegrationToggleEntry } from "../../client";
import { language } from "../../i18n";
import { MetaTag, StatusChip, Switch } from "../../primitives";
import { palette } from "../../theme";
import { countAvailableIntegrations, extractErrorMessage } from "./helpers";
import { displayExtensionPath } from "./ResourceDiscoveredExtensions";
import { ShelfCard, ShelfEmpty, ShelfNoticeBanner, ShelfSearch, ShelfToolbar, SHELF_GAP, shelfRowStyle } from "./ResourceShelfParts";
import type { ShelfNotice } from "./skill-shelf-actions";
import { settingsT } from "./strings";

export interface ResourceAcpShelfProps {
  readonly client: DroneClient;
  readonly integrations: readonly IntegrationToggleEntry[];
  readonly onIntegrationsChange: (next: IntegrationToggleEntry[]) => void;
  /** Extra filter from a host search box; the shelf also has its own search field. */
  readonly searchQuery?: string;
}

/** ACP agents detected on this machine (installed binary, enabled or explicitly available). */
export function countDetectedAcpAgents(list: readonly IntegrationToggleEntry[]): number {
  return countAvailableIntegrations(list.filter((i) => i.kind === "acp"));
}

/** Detection-only ACP row from a newer host: no switch, just an honest "found on this machine". */
export function isReadOnlyAcp(agent: IntegrationToggleEntry & IntegrationScopeMeta): boolean {
  return agent.readOnly === true || agent.mode === "detected-only";
}

/** 资源库 › ACP: locally installed ACP agent CLIs, their status, path and routing flags. */
export function ResourceAcpShelf(props: ResourceAcpShelfProps) {
  const isZh = () => language() === "zh";
  const searchDraft = signal("");
  const notice = signal<ShelfNotice | null>(null);
  const query = () => `${props.searchQuery ?? ""} ${searchDraft()}`.trim().toLowerCase();

  const agents = (): (IntegrationToggleEntry & IntegrationScopeMeta)[] => {
    const q = query();
    return props.integrations
      .filter((i) => i.kind === "acp")
      .filter((i) => !q || `${i.name} ${i.detail} ${i.binaryPath ?? ""} ${i.version ?? ""}`.toLowerCase().includes(q));
  };

  const isDetected = (agent: IntegrationToggleEntry & IntegrationScopeMeta) =>
    isReadOnlyAcp(agent) || agent.enabled || agent.available === true || Boolean(agent.binaryPath?.trim());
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
    <View testID="settings-section-acp" style={{ gap: SHELF_GAP }}>
      <ShelfNoticeBanner testID="settings-acp-notice" notice={notice()} />

      <ShelfToolbar
        testID="resources-acp-toolbar"
        leading={
          <ShelfSearch
            testID="resources-acp-search"
            value={searchDraft()}
            placeholder={isZh() ? "搜索代理名称、路径或版本" : "Search agents, paths or versions"}
            onChange={(next) => searchDraft.set(next)}
          />
        }
      />

      <ShelfCard
        testID="resources-acp-card"
        title={settingsT("sectionAcp")}
        count={agents().length}
        hint={isZh() ? "本机已安装的 ACP 代理软件。" : "ACP agent CLIs installed on this machine."}
      >
        <If when={agents().length === 0}>
          <ShelfEmpty text={settingsT("acpEmpty")} />
        </If>
        <View style={{ gap: 10 }}>
          <Each of={agents()} key={(a) => a.id}>
            {(agent, idx) => (
              <View
                testID={`settings-acp-row-${agent().id}`}
                style={{ ...shelfRowStyle(idx()), flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
              >
                <View style={{ flex: 1, gap: 4, minWidth: 200 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{agent().name}</Text>
                    <StatusChip testID={`resources-acp-status-${agent().id}`} tone={isDetected(agent()) ? "ok" : "idle"}>
                      {isReadOnlyAcp(agent())
                        ? (isZh() ? "本机已检测到" : "Found on this machine")
                        : isDetected(agent()) ? (isZh() ? "已安装" : "Installed") : (isZh() ? "未检测到" : "Not found")}
                    </StatusChip>
                    <If when={Boolean(agent().version)}>
                      <MetaTag>{`v${agent().version}`}</MetaTag>
                    </If>
                    <If when={!isReadOnlyAcp(agent()) && Boolean(agent().fullPermission ?? agent().fullPermissions)}>
                      <MetaTag tone="accent">{settingsT("acpFullPermission")}</MetaTag>
                    </If>
                    <If when={!isReadOnlyAcp(agent())}>
                      <MetaTag tone={hasRouting(agent()) ? "accent" : "default"}>
                        {hasRouting(agent()) ? settingsT("acpToolRouting") : settingsT("acpNoRouting")}
                      </MetaTag>
                    </If>
                  </View>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {displayExtensionPath(agent().binaryPath || agent().detail)}
                  </Text>
                  <If when={isReadOnlyAcp(agent())}>
                    <Text testID={`resources-acp-readonly-note-${agent().id}`} style={{ fontSize: 12, lineHeight: 17, color: palette().inkMuted }}>
                      {isZh()
                        ? "本机 CLI 已就绪；模型对话登录请在「设置 → 模型」管理，外部 CLI 代理委派暂为只读检测。"
                        : "The CLI is ready on this machine; manage model sign-in in Settings → Models. Delegating to external CLI agents is detection-only for now."}
                    </Text>
                  </If>
                </View>
                <If when={!isReadOnlyAcp(agent())}>
                  <Switch
                    testID={`settings-integration-switch-${agent().id}`}
                    checked={agent().enabled}
                    onCheckedChange={(checked) => void toggle(agent(), checked)}
                    accessibilityLabel={agent().name}
                  />
                </If>
              </View>
            )}
          </Each>
        </View>
      </ShelfCard>
    </View>
  );
}
