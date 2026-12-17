import { Text, View } from "nsh";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ResearchPlanPanel, type ResearchPlanTab } from "./ResearchPlanPanel";

export interface SwarmSideDockPaneProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly stageWidth?: number;
  readonly defaultTab?: ResearchPlanTab;
  readonly onExpandFullScreen?: () => void;
  readonly onClose: () => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly testID?: string;
}

/**
 * Coplanar right-side Live Swarm Board dock pane rendered beside ConversationScreen
 * without unmounting or interrupting the active conversation stream.
 */
export function SwarmSideDockPane(props: SwarmSideDockPaneProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const paneWidth = () => ((props.stageWidth ?? 1200) >= 1240 ? 480 : 450);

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
      {/* Minimal dock chrome header */}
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
            {isZh() ? "Swarm 实时看板" : "Live Swarm Board"}
          </Text>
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
              Live
            </Text>
          </View>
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
                  {isZh() ? "全屏展开" : "Full View"}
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

      {/* Embedded compact 4-tab live Swarm board */}
      <ResearchPlanPanel
        testID="swarm-dock-plan-panel"
        client={props.client}
        projectDir={props.projectDir}
        compact={true}
        defaultTab={props.defaultTab ?? "board"}
        onLaunchSwarm={props.onLaunchSwarm}
      />
    </View>
  );
}
