import { host, mount, View } from "nsh";
import { HomeLaunchCards } from "../../../../src/screens/home/HomeLaunchCards";
import { SquadronScheduleScreen } from "../../../../src/screens/ops/SquadronScheduleScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();

function I640D2Harness() {
  const params = (host.params ?? {}) as {
    mode?: "home-cards" | "squadron-plan";
    compact?: boolean;
    stageWidth?: number;
  };
  const client = createMockFixtureDriver();

  if (params.mode === "squadron-plan") {
    return (
      <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
        <SquadronScheduleScreen
          client={client}
          projectDir="/tmp/proj-scrna"
          stageWidth={params.stageWidth ?? 680}
          activeTab="research-plan"
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", padding: 12, backgroundColor: palette().canvas }}>
      <HomeLaunchCards
        compact={Boolean(params.compact)}
        stageWidth={params.stageWidth}
        recentSessions={[
          {
            id: "sess-1",
            title: "单细胞转录组差异表达与通路富集分析",
            cwd: "/tmp/proj-scrna",
            botId: "bee",
            messageCount: 2,
            updatedAt: Date.now(),
            running: true,
          },
        ]}
        pendingProposalsCount={3}
        paperCount={12}
        onOpenSession={() => {}}
        onOpenKnowledge={() => {}}
        onOpenLiterature={() => {}}
      />
    </View>
  );
}

mount(I640D2Harness);
