import { host, mount, signal, Text, View } from "nsh";
import { setLanguage } from "../../../../src/i18n";
import { HomeLaunchCards } from "../../../../src/screens/home/HomeLaunchCards";
import { ScheduleCalendar } from "../../../../src/screens/ops/ScheduleCalendar";
import { SquadronScheduleScreen } from "../../../../src/screens/ops/SquadronScheduleScreen";
import { WorkbenchShell, type ShellRoute, type ViewportMode } from "../../../../src/screens/shell";
import { runWorkbenchCommand, type WorkbenchCommandId } from "../../../../src/screens/shell/workbench-commands";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();

function I640D2Harness() {
  const params = (host.params ?? {}) as {
    mode?: "home-cards" | "squadron-plan" | "medium-shell" | "schedule-week-narrow";
    compact?: boolean;
    stageWidth?: number;
  };
  const client = createMockFixtureDriver();

  if (params.mode === "medium-shell") {
    const route = signal<ShellRoute>("home");
    const viewportMode = signal<ViewportMode>("medium");
    host.on("set_route", (next: unknown) => {
      if (typeof next === "string") route.set(next as ShellRoute);
    });
    host.on("set_viewport_mode", (next: unknown) => {
      if (next === "compact" || next === "medium" || next === "desktop" || next === "auto") {
        viewportMode.set(next);
      }
    });
    host.on("trigger_command", (cmd: unknown) => {
      if (cmd === "sidebar" || cmd === "inspector" || cmd === "terminal") {
        runWorkbenchCommand(cmd as WorkbenchCommandId);
      }
    });
    return (
      <WorkbenchShell
        route={route()}
        viewportMode={viewportMode()}
        onRouteChange={(next) => route.set(next)}
        sessions={[
          {
            id: "sess-1",
            title: "单细胞转录组差异表达分析",
            cwd: "/tmp/proj-scrna",
            botId: "bee",
            messageCount: 4,
            updatedAt: Date.now(),
            running: false,
          },
        ]}
        activeSessionId="sess-1"
        onNewSession={() => {}}
        onSelectSession={() => route.set("conversation")}
        onArchiveSession={() => {}}
      >
        <View testID="d2-medium-stage-body" style={{ flex: 1, padding: 16 }}>
          <Text>{route()}</Text>
        </View>
      </WorkbenchShell>
    );
  }

  if (params.mode === "schedule-week-narrow") {
    setLanguage("zh");
    const fixedMonday = new Date(2026, 3, 13, 10, 0, 0, 0);
    return (
      <View style={{ flex: 1, width: "100%", height: "100%", padding: 12, backgroundColor: palette().canvas }}>
        <ScheduleCalendar
          unit="week"
          schedules={[]}
          calendarItems={[]}
          selected=""
          availableWidth={params.stageWidth ?? 680}
          now={fixedMonday}
          onOpen={() => {}}
        />
      </View>
    );
  }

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
