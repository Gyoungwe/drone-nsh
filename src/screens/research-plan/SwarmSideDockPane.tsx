import { Text, View } from "nsh";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { StatusChip, UiIcon, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ResearchPlanPanel, type ResearchPlanTab } from "./ResearchPlanPanel";
import { summarizeSwarmPlan, swarmStateLabel, type SwarmOverallState } from "./swarm-strings";
import { createResearchPlanSync } from "./use-research-plan-sync";

export interface SwarmSideDockPaneProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly sessionId?: string;
  readonly stageWidth?: number;
  readonly defaultTab?: ResearchPlanTab;
  readonly onExpandFullScreen?: () => void;
  readonly onClose: () => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly testID?: string;
}

/**
 * Coplanar right-side task panel dock rendered beside ConversationScreen
 * without unmounting or interrupting the active conversation stream.
 */
function dockBadgeTone(state: SwarmOverallState): StatusTone {
  if (state === "completed") return "ok";
  if (state === "blocked") return "err";
  if (state === "awaiting_confirmation") return "warn";
  if (state === "settled") return "idle";
  return "working";
}

export function SwarmSideDockPane(props: SwarmSideDockPaneProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const paneWidth = () => ((props.stageWidth ?? 1200) >= 1240 ? 480 : 450);
  const sync = createResearchPlanSync({
    getClient: () => props.client,
    getProjectDir: () => props.projectDir,
    getSessionId: () => props.sessionId,
  });
  const summary = () => {
    const plan = sync.activePlan();
    return plan ? summarizeSwarmPlan(plan, isZh()) : null;
  };

  return (
    <View
      testID={props.testID ?? "swarm-side-dock-pane"}
      style={{
        width: paneWidth(),
        minWidth: 360,
        maxWidth: 500,
        minHeight: 0,
        borderLeftWidth: 1,
        borderLeftColor: p().border,
        backgroundColor: p().canvas,
        paddingHorizontal: 10,
        paddingTop: 8,
        paddingBottom: 10,
        gap: 8,
      }}
    >
      <View
        testID="swarm-dock-header"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: 4,
          paddingBottom: 4,
          borderBottomWidth: 1,
          borderBottomColor: p().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink }}>
            {isZh() ? "任务协作面板" : "Task Board"}
          </Text>
          <If when={summary() !== null}>
            <If
              when={summary()?.state === "running"}
              else={
                <StatusChip testID="swarm-dock-status-badge" tone={dockBadgeTone(summary()!.state)}>
                  {swarmStateLabel(summary()!.state, isZh())}
                </StatusChip>
              }
            >
              <View
                testID="swarm-dock-live-badge"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: RADIUS.pill,
                  backgroundColor: p().okSurface,
                }}
              >
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: RADIUS.pill,
                    backgroundColor: p().ok,
                  }}
                />
                <Text style={{ fontSize: 10, fontWeight: "600", color: p().ok }}>
                  {isZh() ? "进行中" : "Live"}
                </Text>
              </View>
            </If>
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <If when={Boolean(props.onExpandFullScreen)}>
            <V2Button
              testID="swarm-dock-expand"
              variant="ghost"
              size="xs"
              onPress={() => props.onExpandFullScreen?.()}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <UiIcon name="external-link" size={12} color={p().inkMuted} strokeWidth={1.7} />
                <Text style={{ fontSize: 11, color: p().inkMuted }}>
                  {isZh() ? "全屏" : "Full View"}
                </Text>
              </View>
            </V2Button>
          </If>
          <V2Button
            testID="swarm-dock-close"
            variant="ghost"
            size="xs"
            onPress={props.onClose}
          >
            <UiIcon name="x" size={13} color={p().inkMuted} strokeWidth={1.8} />
          </V2Button>
        </View>
      </View>

      <ResearchPlanPanel
        testID="swarm-dock-plan-panel"
        client={props.client}
        projectDir={props.projectDir}
        sessionId={props.sessionId}
        projectScopeMode="current-only"
        compact={true}
        defaultTab={props.defaultTab ?? "overview"}
        onLaunchSwarm={props.onLaunchSwarm}
      />
    </View>
  );
}
