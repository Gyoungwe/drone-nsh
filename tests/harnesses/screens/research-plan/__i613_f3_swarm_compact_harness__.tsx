import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { ChatMessage, DroneClient, ResearchPlanSnapshot } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ResearchPlanPanel } from "../../../../src/screens/research-plan/ResearchPlanPanel";
import { publishSessionPlanHints, resetSessionPlanLinks } from "../../../../src/screens/research-plan/session-plan-links";
import { applyDroneTheme, palette } from "../../../../src/theme";

applyDroneTheme();
setLanguage("zh");
resetSessionPlanLinks();

const PROJECT_DIR = "/Users/gaoyangwei/Documents/drone-nsh-test";

function makePlan(overrides: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "e2e-readonly-2tickets-20261225",
    title: "e2e-readonly-2tickets-20261225",
    projectDir: PROJECT_DIR,
    storageBackend: "sqlite",
    rootBudgetUsed: 0,
    rootBudgetLimit: 10,
    status: "completed",
    createdAt: "2026-12-25T11:10:00Z",
    updatedAt: "2026-12-25T11:12:00Z",
    tickets: [
      {
        id: "T1",
        title: "Read-only check 1",
        kind: "task",
        status: "done",
        reworkRound: 0,
        maxReworkRounds: 1,
        deps: [],
        artifactDigests: [],
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        createdAt: "2026-12-25T11:10:00Z",
        updatedAt: "2026-12-25T11:11:00Z",
      },
      {
        id: "T2",
        title: "Read-only check 2",
        kind: "task",
        status: "done",
        reworkRound: 0,
        maxReworkRounds: 1,
        deps: ["T1"],
        artifactDigests: [],
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        createdAt: "2026-12-25T11:11:00Z",
        updatedAt: "2026-12-25T11:12:00Z",
      },
    ],
    members: [],
    boardPosts: [],
    ...overrides,
  };
}

const PLANS: ResearchPlanSnapshot[] = [
  makePlan({
    planId: "legacy-plan-20261220",
    title: "历史旧计划",
    updatedAt: "2026-12-20T09:00:00Z",
  }),
  makePlan({
    planId: "e2e-readonly-2tickets-20261225",
    title: "e2e-readonly-2tickets-20261225",
    updatedAt: "2026-12-25T11:12:00Z",
  }),
];

const D1_MESSAGES: ChatMessage[] = [
  { id: "u1", role: "user", content: "运行 2 工单只读研究计划", createdAt: 1 },
  {
    id: "a1",
    role: "assistant",
    content: "已完成 e2e-readonly-2tickets-20261225。",
    createdAt: 2,
    processSteps: [
      {
        id: "rp-1",
        kind: "tool",
        label: "research_plan",
        detail: '{"action":"create","planId":"e2e-readonly-2tickets-20261225"}',
        status: "done",
      },
    ],
  },
];

publishSessionPlanHints("sess-d1", D1_MESSAGES);
publishSessionPlanHints("sess-bioenv", [
  { id: "u2", role: "user", content: "检查环境", createdAt: 3 },
]);

const client = {
  events: { subscribe: () => () => {} },
  researchPlans: {
    list: async () => ({ plans: PLANS }),
    get: async (input: string | { planId: string }) => {
      const id = typeof input === "string" ? input : input.planId;
      return { plan: PLANS.find((p) => p.planId === id) ?? null };
    },
  },
} as unknown as DroneClient;

const activeSessionId = signal("sess-bioenv");

mount(() => (
  <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 12, gap: 8 }}>
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Button testID="switch-bioenv" onPress={() => activeSessionId.set("sess-bioenv")}>
        Bioenv
      </Button>
      <Button testID="switch-d1" onPress={() => activeSessionId.set("sess-d1")}>
        D1
      </Button>
    </View>
    <ResearchPlanPanel
      testID="compact-swarm-panel"
      client={client}
      projectDir={PROJECT_DIR}
      sessionId={activeSessionId()}
      compact={true}
    />
  </View>
));
