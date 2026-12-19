import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  DroneClientWithResearchPlans,
  DroneEvent,
  ResearchPlanSnapshot,
  ResearchPlanUpdatedEvent,
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ActiveSwarmPill } from "../../../../src/screens/conversation/ActiveSwarmPill";
import { ResearchPlanPanel } from "../../../../src/screens/research-plan/ResearchPlanPanel";
import { SwarmBoardFeed } from "../../../../src/screens/research-plan/SwarmBoardFeed";
import { SwarmMembersView } from "../../../../src/screens/research-plan/SwarmMembersView";
import { SwarmSideDockPane } from "../../../../src/screens/research-plan/SwarmSideDockPane";
import { applyDroneTheme, droneThemePreset, palette, setDroneThemePreset } from "../../../../src/theme";

applyDroneTheme();
setLanguage("zh");

const SHA_1 = "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";

const INITIAL_MEMBERS: readonly ResearchSwarmMemberSnapshot[] = [
  {
    memberId: "hic-scaffold",
    displayName: "Hi-C 挂载工程师",
    roleSummary: "负责染色体级 Hi-C 挂载与交互矩阵质控",
    brief: "独立完成 YaHS 挂载与接触热图导出，并在交接前验证 N50 与锚定率指标。".repeat(3),
    ephemeral: true,
    status: "working",
    capabilities: { exec: true, egress: false },
    model: "claude-sonnet",
    currentTicketId: "T2",
    childSessionId: "child-hic-1",
    spawnedAt: "2026-12-17T07:50:00Z",
    updatedAt: "2026-12-17T07:59:00Z",
  },
  {
    memberId: "busco-qc",
    displayName: "BUSCO 完整性核查",
    roleSummary: "仅读评估基因组完整性与重复率",
    brief: "汇总完整单拷贝比例并输出到看板。",
    ephemeral: true,
    status: "done",
    capabilities: { exec: false, egress: false },
    currentTicketId: "T1",
    childSessionId: "child-busco-1",
    spawnedAt: "2026-12-17T07:45:00Z",
    updatedAt: "2026-12-17T07:55:00Z",
  },
  {
    memberId: "blind-verifier",
    displayName: "独立盲审复核",
    roleSummary: "隔离环境下复核统计与挂载边界",
    brief: "独立复核所有统计阈值。",
    ephemeral: true,
    status: "working",
    capabilities: { exec: false, egress: false },
    currentTicketId: "T3",
    childSessionId: "secret-blind-child-99",
    spawnedAt: "2026-12-17T07:56:00Z",
    updatedAt: "2026-12-17T07:59:00Z",
  },
  {
    memberId: "literature-preset",
    displayName: "文献助手",
    roleSummary: "检索参考物种染色体数目与文献基线",
    brief: "联网检索近三年同属参考基因组指标。",
    ephemeral: false,
    presetBotId: "dragonfly",
    status: "waiting",
    capabilities: { exec: false, egress: true },
    childSessionId: "child-lit-1",
    spawnedAt: "2026-12-17T07:44:00Z",
    updatedAt: "2026-12-17T07:58:00Z",
  },
];

const INITIAL_POSTS: readonly ResearchSwarmBoardPostSnapshot[] = [
  {
    seq: 1,
    authorId: "coordinator",
    authorName: "主控协调者",
    targetIds: ["hic-scaffold", "busco-qc"],
    kind: "brief",
    ticketId: "T1",
    text: "请并行完成 Hi-C 挂载与 BUSCO 完整性基线评估。",
    createdAt: "2026-12-17T07:51:00Z",
  },
  {
    seq: 2,
    authorId: "busco-qc",
    authorName: "BUSCO 完整性核查",
    targetIds: ["hic-scaffold"],
    kind: "handoff",
    ticketId: "T1",
    text: "BUSCO 完整性达到 98.4%，报告已归档，可继续挂载。",
    artifacts: [{ path: "runs/qc/busco_summary.json", sha256: SHA_1 }],
    createdAt: "2026-12-17T07:55:00Z",
  },
  {
    seq: 3,
    authorId: "hic-scaffold",
    authorName: "Hi-C 挂载工程师",
    targetIds: ["coordinator"],
    kind: "progress",
    ticketId: "T2",
    text: "已完成 12 条染色体锚定，正在生成接触矩阵热图。",
    createdAt: "2026-12-17T07:59:00Z",
  },
];

function makeSwarmPlan(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "plan-genome-01",
    title: "染色体级基因组挂载 Swarm",
    projectDir: "/lab/genome",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetUsed: 32_000,
    rootBudgetLimit: 100_000,
    createdAt: "2026-12-17T07:44:00Z",
    updatedAt: "2026-12-17T07:59:00Z",
    members: INITIAL_MEMBERS,
    boardPosts: INITIAL_POSTS,
    redactedBoardPostCount: 2,
    tickets: [
      {
        id: "T1",
        title: "BUSCO 完整性基线",
        kind: "task",
        status: "done",
        assigneeBotId: "busco-qc",
        deps: [],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        updatedAt: "2026-12-17T07:55:00Z",
      },
      {
        id: "T2",
        title: "Hi-C 染色体挂载",
        kind: "task",
        status: "running",
        assigneeBotId: "hic-scaffold",
        deps: ["T1"],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        updatedAt: "2026-12-17T07:59:00Z",
      },
      {
        id: "T3",
        title: "盲审复核",
        kind: "blind_review",
        status: "running",
        assigneeBotId: "blind-verifier",
        deps: ["T2"],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "isolated",
        tainted: false,
        taintSources: [],
        updatedAt: "2026-12-17T07:59:00Z",
      },
    ],
    ...overrides,
  };
}

function SwarmBoardMembersHarness() {
  const mode = signal<"board" | "members" | "panel" | "dock">("board");
  const inspectedMember = signal("");
  const dockOpen = signal(false);
  const expandClicks = signal(0);
  const listeners = new Set<(event: DroneEvent | ResearchPlanUpdatedEvent) => void>();
  const listCalls = signal(0);
  const listenerCount = signal(0);
  let currentPlan = makeSwarmPlan();

  const client = {
    driverKind: "mock" as const,
    connectionState: "connected" as const,
    sessions: {
      getChild: async (childSessionId: string) => ({
        id: `handoff-${childSessionId}`,
        childSessionId,
        botId: "beetle",
        title: `子会话 ${childSessionId}`,
        status: "running",
        summary: "正在执行挂载分析",
        startedAt: Date.parse("2026-12-17T07:50:00Z"),
        stepCount: 1,
        childMessages: [],
        readOnly: true,
      }),
      sendToChild: async () => ({ messageId: "m-1" }),
    },
    researchPlans: {
      listResearchPlans: async () => {
        listCalls.update(count => count + 1);
        return [currentPlan];
      },
      getResearchPlan: async (id: string) => (id === currentPlan.planId ? currentPlan : null),
    },
    events: {
      subscribe: (fn: (event: DroneEvent) => void) => {
        listeners.add(fn as (event: DroneEvent | ResearchPlanUpdatedEvent) => void);
        listenerCount.set(listeners.size);
        return () => {
          listeners.delete(fn as (event: DroneEvent | ResearchPlanUpdatedEvent) => void);
          listenerCount.set(listeners.size);
        };
      },
    },
  } as unknown as DroneClientWithResearchPlans as DroneClient;

  const emitNewBoardPost = () => {
    const nextPost: ResearchSwarmBoardPostSnapshot = {
      seq: 4,
      authorId: "hic-scaffold",
      authorName: "Hi-C 挂载工程师",
      targetIds: ["coordinator"],
      kind: "decision",
      ticketId: "T2",
      text: "挂载锚定率 99.1% 达标，已冻结最终染色体序列。",
      createdAt: "2026-12-17T08:02:00Z",
    };
    currentPlan = makeSwarmPlan({
      updatedAt: "2026-12-17T08:02:00Z",
      boardPosts: [...INITIAL_POSTS, nextPost],
    });
    const evt: ResearchPlanUpdatedEvent = {
      type: "researchPlan.updated",
      planId: currentPlan.planId,
      plan: currentPlan,
    };
    for (const fn of [...listeners]) fn(evt);
  };

  // Live push that reassigns @hic-scaffold onto the unrevealed blind-review ticket T3.
  const emitBlindReassign = () => {
    currentPlan = makeSwarmPlan({
      updatedAt: "2026-12-17T08:03:00Z",
      members: INITIAL_MEMBERS.map((m) => (m.memberId === "hic-scaffold" ? { ...m, currentTicketId: "T3" } : m)),
    });
    const evt: ResearchPlanUpdatedEvent = { type: "researchPlan.updated", planId: currentPlan.planId, plan: currentPlan };
    for (const fn of [...listeners]) fn(evt);
  };

  return (
    <View testID="sbm-harness" style={{ flex: 1, padding: 10, gap: 8, backgroundColor: palette().canvas }}>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <Button testID="mode-board" onPress={() => mode.set("board")}>Board</Button>
        <Button testID="mode-members" onPress={() => mode.set("members")}>Members</Button>
        <Button testID="mode-panel" onPress={() => mode.set("panel")}>Panel</Button>
        <Button testID="mode-dock" onPress={() => mode.set("dock")}>Dock</Button>
        <Button testID="emit-live-post" onPress={emitNewBoardPost}>EmitLivePost</Button>
        <Button testID="emit-blind-reassign" onPress={emitBlindReassign}>EmitBlindReassign</Button>
        <Button
          testID="theme-toggle"
          onPress={() =>
            setDroneThemePreset(droneThemePreset() === "light-glass" ? "warm-alabaster" : "light-glass", { persist: false })
          }
        >
          {`theme:${droneThemePreset()}`}
        </Button>
        <Text testID="inspected-member">{`inspected:${inspectedMember()}`}</Text>
        <Text testID="expand-clicks">{`expand:${expandClicks()}`}</Text>
      </View>

      <If when={mode() === "board"}>
        <SwarmBoardFeed
          posts={INITIAL_POSTS}
          members={INITIAL_MEMBERS}
          tickets={currentPlan.tickets}
          redactedCount={2}
        />
      </If>

      <If when={mode() === "members"}>
        <SwarmMembersView
          members={INITIAL_MEMBERS}
          tickets={currentPlan.tickets}
          boardPosts={INITIAL_POSTS}
          onInspectMemberSession={(m) => inspectedMember.set(m.memberId)}
        />
      </If>

      <If when={mode() === "panel"}>
        <ResearchPlanPanel client={client} projectDir="/lab/genome" />
      </If>

      <If when={mode() === "dock"}>
        <View style={{ flexDirection: "row", flex: 1, minHeight: 0 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
            <ActiveSwarmPill
              active={true}
              client={client}
              projectDir="/lab/genome"
              dockOpen={dockOpen()}
              onToggleSideDock={() => dockOpen.update((v) => !v)}
              onOpenResearchPlan={() => expandClicks.update((n) => n + 1)}
            />
            <Text testID="dock-conversation-alive">Conversation stays mounted</Text>
            <Text>{`sync:${listCalls()}:${listenerCount()}`}</Text>
          </View>
          <If when={dockOpen()}>
            <SwarmSideDockPane
              client={client}
              projectDir="/lab/genome"
              stageWidth={1200}
              onExpandFullScreen={() => expandClicks.update((n) => n + 1)}
              onClose={() => dockOpen.set(false)}
            />
          </If>
        </View>
      </If>
    </View>
  );
}

mount(SwarmBoardMembersHarness);
export default SwarmBoardMembersHarness;
