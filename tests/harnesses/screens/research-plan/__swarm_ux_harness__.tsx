import { mount, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  DroneClientWithResearchPlans,
  DroneEvent,
  ResearchPlanSnapshot,
  ResearchPlanUpdatedEvent,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ActiveSwarmPill } from "../../../../src/screens/conversation/ActiveSwarmPill";
import { ResearchComposer } from "../../../../src/screens/home/ResearchComposer";
import { SwarmOverviewBanner } from "../../../../src/screens/research-plan/SwarmOverviewBanner";
import { SwarmQuickLaunchCard } from "../../../../src/screens/research-plan/SwarmQuickLaunchCard";
import { applyDroneTheme } from "../../../../src/theme";

applyDroneTheme();
setLanguage("zh");

const MOCK_PLAN: ResearchPlanSnapshot = {
  planId: "plan-swarm-ux-1",
  title: "PBMC scRNA-seq 多组学复现 Swarm",
  projectDir: "/lab/pbmc",
  status: "active",
  storageBackend: "sqlite",
  rootBudgetLimit: 100_000,
  rootBudgetUsed: 42_000,
  createdAt: "2026-12-16T10:00:00Z",
  updatedAt: "2026-12-16T10:12:00Z",
  tickets: [
    {
      id: "T1",
      title: "文献抽参",
      kind: "task",
      status: "done",
      assigneeBotId: "literature",
      deps: [],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: "revealed",
      tainted: false,
      taintSources: [],
      updatedAt: "2026-12-16T10:04:00Z",
    },
    {
      id: "T2",
      title: "文献补充校验",
      kind: "task",
      status: "done",
      assigneeBotId: "dragonfly",
      deps: [],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: "revealed",
      tainted: false,
      taintSources: [],
      updatedAt: "2026-12-16T10:05:00Z",
    },
    {
      id: "T3",
      title: "参数冻结卡",
      kind: "param_card",
      status: "running",
      assigneeBotId: "main",
      deps: ["T1"],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: "revealed",
      tainted: false,
      taintSources: [],
      pendingParamCard: {
        cardId: "card-1",
        studyId: "pbmc",
        parameters: { max_mt_pct: 12 },
        excerptPointers: [],
      },
      updatedAt: "2026-12-16T10:08:00Z",
    },
    {
      id: "T4",
      title: "质控与差异分析",
      kind: "task",
      status: "running",
      assigneeBotId: "analysis",
      deps: ["T3"],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: "revealed",
      tainted: false,
      taintSources: [],
      updatedAt: "2026-12-16T10:10:00Z",
    },
    {
      id: "T5",
      title: "独立盲审",
      kind: "blind_review",
      status: "pending",
      assigneeBotId: "review",
      deps: ["T4"],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: "isolated",
      tainted: false,
      taintSources: [],
      updatedAt: "2026-12-16T10:12:00Z",
    },
  ],
};

function createStubClient(initialPlans: ResearchPlanSnapshot[]) {
  const listeners = new Set<(event: DroneEvent) => void>();
  let currentPlans = [...initialPlans];

  const client = {
    driverKind: "mock" as const,
    connectionState: "connected" as const,
    events: {
      subscribe: (fn: (event: DroneEvent) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    researchPlans: {
      listResearchPlans: async () => [...currentPlans],
      getResearchPlan: async (planId: string) => currentPlans.find((p) => p.planId === planId) ?? null,
    },
  } as unknown as DroneClientWithResearchPlans;

  return {
    client: client as DroneClient,
    setPlans: (next: ResearchPlanSnapshot[]) => {
      currentPlans = [...next];
    },
    emitPlanUpdate: (plan: ResearchPlanSnapshot) => {
      const evt: ResearchPlanUpdatedEvent = {
        type: "researchPlan.updated",
        planId: plan.planId,
        plan,
      };
      for (const fn of listeners) fn(evt as unknown as DroneEvent);
    },
  };
}

function SwarmUxHarness() {
  const stub = createStubClient([]);
  const launchedPrompts = signal<string[]>([]);
  const bannerLaunchClicks = signal(0);
  const pillNavClicks = signal(0);
  const composerSubmits = signal<string[]>([]);

  return (
    <Scroll testID="swarm-ux-harness" style={{ flex: 1 }} contentStyle={{ padding: 10, gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button
          testID="harness-emit-active-plan"
          onPress={() => {
            stub.setPlans([MOCK_PLAN]);
            stub.emitPlanUpdate(MOCK_PLAN);
          }}
        >
          Emit Active Plan
        </Button>
        <Text testID="harness-banner-clicks">{`banner-clicks:${bannerLaunchClicks()}`}</Text>
        <Text testID="harness-launched-last">{`launched-last:${launchedPrompts().at(-1) ?? ""}`}</Text>
        <Text testID="harness-launched-count">{`launched-count:${launchedPrompts().length}`}</Text>
        <Text testID="harness-pill-clicks">{`pill-clicks:${pillNavClicks()}`}</Text>
        <Text testID="harness-composer-submits">{`composer-submits:${composerSubmits().length}`}</Text>
        <Text testID="harness-composer-last">{`composer-last:${composerSubmits().at(-1) ?? ""}`}</Text>
      </View>

      <ActiveSwarmPill
        client={stub.client}
        projectDir="/lab/pbmc"
        onOpenResearchPlan={() => pillNavClicks.update((n) => n + 1)}
      />

      <SwarmOverviewBanner
        plan={MOCK_PLAN}
        onLaunchSwarm={() => bannerLaunchClicks.update((n) => n + 1)}
      />

      <SwarmQuickLaunchCard
        compact={true}
        onLaunchSwarm={(prompt) => launchedPrompts.update((prev) => [...prev, prompt])}
      />

      <ResearchComposer
        selectedBot="bee"
        onSelectBot={() => {}}
        models={[{ id: "model-a", label: "Model A", provider: "test", enabled: true, contextWindow: 128_000 }]}
        selectedModelId="model-a"
        onSelectModel={() => {}}
        slashCommands={[]}
        onSubmitPrompt={(payload) => composerSubmits.update((prev) => [...prev, payload.text])}
      />
    </Scroll>
  );
}

mount(SwarmUxHarness);
