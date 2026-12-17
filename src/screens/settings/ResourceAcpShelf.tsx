import { signal, Text, View } from "nsh";
import type { DroneClient, IntegrationToggleEntry } from "../../client";
import { language } from "../../i18n";
import { MetaTag, StatusChip, Switch } from "../../primitives";
import { palette } from "../../theme";
import { countAvailableIntegrations, extractErrorMessage } from "./helpers";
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

/** 资源库 › ACP: locally installed ACP agent CLIs, their status, path and routing flags. */
export function ResourceAcpShelf(props: ResourceAcpShelfProps) {
  const isZh = () => language() === "zh";
  const searchDraft = signal("");
  const notice = signal<ShelfNotice | null>(null);
  const query = () => `${props.searchQuery ?? ""} ${searchDraft()}`.trim().toLowerCase();

  const agents = () => {
    const q = query();
    return props.integrations
      .filter((i) => i.kind === "acp")
      .filter((i) => !q || `${i.name} ${i.detail} ${i.binaryPath ?? ""} ${i.version ?? ""}`.toLowerCase().includes(q));
  };

  const isDetected = (agent: IntegrationToggleEntry) =>
    agent.enabled || agent.available === true || Boolean(agent.binaryPath?.trim());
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
        hint={isZh() ? "本机已安装的 ACP 代理软件，开启后可在对话中调用。" : "ACP agent CLIs installed on this machine; enable one to use it in conversations."}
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
                      {isDetected(agent()) ? (isZh() ? "已安装" : "Installed") : (isZh() ? "未检测到" : "Not found")}
                    </StatusChip>
                    <If when={Boolean(agent().version)}>
                      <MetaTag>{`v${agent().version}`}</MetaTag>
                    </If>
                    <If when={Boolean(agent().fullPermission ?? agent().fullPermissions)}>
                      <MetaTag tone="accent">{settingsT("acpFullPermission")}</MetaTag>
                    </If>
                    <MetaTag tone={hasRouting(agent()) ? "accent" : "default"}>
                      {hasRouting(agent()) ? settingsT("acpToolRouting") : settingsT("acpNoRouting")}
                    </MetaTag>
                  </View>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {agent().binaryPath || agent().detail}
                  </Text>
                </View>
                <Switch
                  testID={`settings-integration-switch-${agent().id}`}
                  checked={agent().enabled}
                  onCheckedChange={(checked) => void toggle(agent(), checked)}
                  accessibilityLabel={agent().name}
                />
              </View>
            )}
          </Each>
        </View>
      </ShelfCard>
    </View>
  );
}
