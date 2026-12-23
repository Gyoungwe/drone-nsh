import { effect, mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import { createAppClientSync } from "../../../../src/app/use-app-client-sync";
import { expandSwarmSplit, openInspectorTab } from "../../../../src/app/inspector-routing";
import type { ArtifactPreviewState, CustomInspectorState, DroneAppState } from "../../../../src/app/app-helpers";
import type { DroneClientWithResearchPlans, ResearchPlanSnapshot } from "../../../../src/client";
import type {
  ComputeHost,
  ComputeJob,
  ContextUsageSnapshot,
  KnowledgeProposal,
  MemoryItem,
  MemoryProposal,
  ModelInfo,
  PermissionRequest,
  ProjectSpace,
  SessionSummary,
  SubagentHandoffSnapshot,
  WorkspaceEntry,
} from "../../../../src/client/types";
import { DEFAULT_CONTEXT_WINDOW } from "../../../../src/client/model-options";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { ActiveSwarmPill } from "../../../../src/screens/conversation/ActiveSwarmPill";
import { TurnProposals } from "../../../../src/screens/conversation/TurnProposals";
import type { SquadronTabId } from "../../../../src/screens/ops";
import type { SettingsTabId } from "../../../../src/screens/settings";
import { WorkbenchShell, type InspectorTabId, type InspectorTodoItem, type ShellRoute } from "../../../../src/screens/shell";
import { buildDefaultFreeLayout } from "../../../../src/screens/shell/DockLayoutManager";
import { registerPanelRenderer } from "../../../../src/screens/shell/panel-registry";
import { collectLayoutPanelKeys } from "../../../../src/screens/shell/window-layout-ops";
import { workbenchWindowRegistry } from "../../../../src/screens/shell/workbench-window-registry";
import { applyDroneTheme, palette } from "../../../../src/theme";

applyDroneTheme();

const ACTIVE_PLAN: ResearchPlanSnapshot = {
  planId: "plan-t6-wiring",
  title: "单细胞多组学验证计划",
  projectDir: "/research/lung-gut-atlas",
  status: "active",
  storageBackend: "sqlite",
  rootBudgetLimit: 180_000,
  rootBudgetUsed: 22_000,
  createdAt: "2026-12-23T06:00:00Z",
  updatedAt: "2026-12-23T06:10:00Z",
  tickets: [
    {
      id: "T1",
      kind: "task",
      status: "running",
      title: "质控与批次校正",
      deps: [],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: "revealed",
      tainted: false,
      taintSources: [],
      updatedAt: "2026-12-23T06:10:00Z",
    },
  ],
  members: [
    {
      memberId: "scout",
      displayName: "数据侦察",
      roleSummary: "检索并校验质控阈值",
      brief: "核查线粒体阈值",
      capabilities: { exec: false, egress: false },
      ephemeral: true,
      status: "working",
      currentTicketId: "T1",
      spawnedAt: "2026-12-23T06:01:00Z",
      updatedAt: "2026-12-23T06:10:00Z",
    },
  ],
  boardPosts: [],
};

const ACTIVE_CHILD: SubagentHandoffSnapshot = {
  childSessionId: "child-bot-t6-1",
  botId: "dragonfly",
  roleName: "文献侦察",
  title: "GEO 数据集检索",
  summary: "正在检索肺组织单细胞数据集",
  task: "检索 GEO 肺组织数据集",
  status: "running",
  stepCount: 2,
  childMessages: [],
  startedAt: Date.now() - 4000,
};

function I573T6WiringHarness() {
  setLanguage("zh");

  const mock = createMockFixtureDriver();
  let backendMemoryProposals: MemoryProposal[] = [];
  const memoryListCalls = signal(0);
  const knowledgeListCalls = signal(0);

  if (mock.memory) {
    mock.memory.listProposals = async () => {
      memoryListCalls.update((n) => n + 1);
      return backendMemoryProposals.map((p) => ({ ...p }));
    };
  }
  mock.knowledge.listProposals = async () => {
    knowledgeListCalls.update((n) => n + 1);
    return [];
  };
  (mock as DroneClientWithResearchPlans & { researchPlans?: { list: () => Promise<ResearchPlanSnapshot[]> } }).researchPlans = {
    list: async () => [ACTIVE_PLAN],
  };
  mock.ops.listJobs = async () => [];

  const client = signal(mock);
  const route = signal<ShellRoute>("conversation");
  const sessions = signal<SessionSummary[]>([
    {
      id: "sess-t6-1",
      title: "肺肠图谱接线验证",
      botId: "bee",
      cwd: "/research/lung-gut-atlas",
      running: false,
      messageCount: 3,
      updatedAt: Date.now(),
    },
  ]);
  mock.sessions.list = async () => sessions().map((s) => ({ ...s }));
  const projects = signal<ProjectSpace[]>([
    { id: "proj-1", name: "肺肠图谱项目", cwd: "/research/lung-gut-atlas", trusted: true, sessionCount: 3 },
  ]);
  const activeSessionId = signal<string | null>("sess-t6-1");
  const focusedSessionId = signal<string | null>("sess-t6-1");
  const activeCwd = signal("/research/lung-gut-atlas");
  const inspectorOpen = signal(false);
  const inspectorTab = signal<InspectorTabId>("overview");
  const previewArtifact = signal<ArtifactPreviewState | null>({
    id: "file:README.md",
    title: "README.md",
    kind: "MD",
    path: "/research/lung-gut-atlas/README.md",
  });
  const customInspector = signal<CustomInspectorState | null>(null);
  const squadronTab = signal<SquadronTabId>("bots");
  const memoryItems = signal<MemoryItem[]>([]);
  const memoryProposals = signal<MemoryProposal[]>([]);
  const knowledgeProposals = signal<KnowledgeProposal[]>([]);
  const lastLaunchPrompt = signal("");
  const lastExpandMode = signal("");

  const state: DroneAppState = {
    defaultConfig: { kind: "custom", client: mock },
    client,
    backendIssue: signal(null),
    connectionState: signal("connected"),
    trustRequests: signal<PermissionRequest[]>([]),
    route,
    sessions,
    projects,
    hosts: signal<ComputeHost[]>([]),
    jobs: signal<ComputeJob[]>([]),
    activeSessionId,
    focusedSessionId,
    activeBot: signal("bee"),
    activeCwd,
    defaultCwd: signal(""),
    displayCwd: (p) => p,
    activeProject: () => projects()[0] ?? null,
    models: signal<ModelInfo[]>([]),
    selectedModelId: signal(""),
    workspaceFiles: signal<WorkspaceEntry[]>([]),
    contextUsage: signal<ContextUsageSnapshot>({ usedTokens: 0, maxTokens: DEFAULT_CONTEXT_WINDOW, ratio: 0 }),
    stageSummary: signal<string | undefined>(undefined),
    todos: signal<readonly InspectorTodoItem[]>([]),
    submittingHome: signal(false),
    memoryItems,
    memoryProposals,
    knowledgeProposals,
    proposalError: signal<string | null>(null),
    knowledgeDiffText: signal<string | null>(null),
    fastBrainEnabled: signal(false),
    needsJevKey: signal(false),
    fastBrainLatencyMs: signal(0),
    accountQuota: signal(null),
    loggedInAccountLabel: signal(""),
    sidebarOpen: signal(false),
    inspectorOpen,
    inspectorTab,
    previewArtifact,
    customInspector,
    squadronTab,
    settingsTab: signal<SettingsTabId>("models"),
    memoryRevision: signal(0),
    knowledgeRevision: signal(0),
    knowledgeFocusPath: signal<string | null>(null),
    squadronRevision: signal(0),
    commandOpen: signal(false),
    getAssistanceRevision: () => 0,
    updateAssistance: () => {},
    canLeaveNote: () => true,
    botDocClosingBlocked: () => false,
    leavingBlocked: () => false,
  };

  const sync = createAppClientSync(state);
  void sync.mountClient(true);

  workbenchWindowRegistry.setMainLayout(buildDefaultFreeLayout());
  const unregister = registerPanelRenderer((panelKey) => {
    if (panelKey === "swarm") {
      return (
        <View testID="dock-swarm-split-live" style={{ flex: 1, padding: 12 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
            Swarm 分屏看板已展开
          </Text>
        </View>
      );
    }
    return undefined;
  });

  effect(() => () => {
    unregister();
    workbenchWindowRegistry.setMainLayout(buildDefaultFreeLayout());
    sync.dispose();
  });

  const handleOpenInspectorSwarm = () => {
    openInspectorTab(
      {
        inspectorOpen,
        inspectorTab,
        customInspector,
        closeArtifactPreview: () => previewArtifact.set(null),
        botDocClosingBlocked: () => false,
      },
      "swarm",
    );
  };

  const handleExpandSwarmSplit = () => {
    const mode = expandSwarmSplit({
      isNarrow: () => false,
      openResearchPlan: () => {
        squadronTab.set("research-plan");
        route.set("squadron");
      },
    });
    lastExpandMode.set(mode);
  };

  const handleNarrowFallback = () => {
    const mode = expandSwarmSplit({
      isNarrow: () => true,
      openResearchPlan: () => {
        squadronTab.set("research-plan");
        route.set("squadron");
      },
    });
    lastExpandMode.set(mode);
  };

  const handleEmitStreamDone = () => {
    backendMemoryProposals = [
      {
        id: "prop-live-done",
        sourcePath: "sess-t6-1",
        sourceSessionId: "sess-t6-1",
        sourceProjectCwd: "/research/lung-gut-atlas",
        title: "新增 scVI 线粒体阈值",
        summary: "肺组织样本统一采用 mt% < 15，批次键为 donor_id。",
        suggestedScope: "project",
        suggestedType: "project",
        status: "pending",
      },
    ];
    mock.emitDemoEvent({
      type: "stream_delta",
      sessionId: "sess-t6-1",
      messageId: "msg-done-1",
      delta: "",
      done: true,
    });
  };

  const panelKeysText = () => collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout()).join(",");

  return (
    <View testID="i573-t6-wiring-harness" style={{ flex: 1, width: "100%", height: "100%" }}>
      <WorkbenchShell
        viewportMode="desktop"
        route={route()}
        onRouteChange={(next) => route.set(next)}
        sessions={sessions()}
        activeSessionId={activeSessionId()}
        focusedSessionId={focusedSessionId()}
        onNewSession={() => {}}
        onSelectSession={(id) => activeSessionId.set(id)}
        onArchiveSession={() => {}}
        workspaceFiles={[]}
        workspacePath={activeCwd()}
        client={mock}
        sidebarOpen={false}
        inspectorOpen={inspectorOpen()}
        onInspectorOpenChange={(open) => inspectorOpen.set(open)}
        activeTab={inspectorTab()}
        onTabChange={(tab) => inspectorTab.set(tab)}
        onExpandSwarmSplit={handleExpandSwarmSplit}
        onLaunchSwarm={(prompt) => lastLaunchPrompt.set(prompt)}
        previewArtifact={previewArtifact()}
        onCloseArtifactPreview={() => previewArtifact.set(null)}
        memoryItems={memoryItems()}
        memoryProposals={memoryProposals()}
        knowledgeProposals={knowledgeProposals()}
        projects={projects()}
        activeProjectCwd={activeCwd()}
      >
        <View style={{ flex: 1, padding: 12, gap: 10 }}>
          <ActiveSwarmPill
            active={true}
            client={mock}
            projectDir={activeCwd()}
            onOpenResearchPlan={handleOpenInspectorSwarm}
          />

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <V2Button testID="harness-emit-stream-done" size="xs" variant="secondary" onPress={handleEmitStreamDone}>
              触发 stream_delta(done)
            </V2Button>
            <V2Button testID="harness-narrow-expand" size="xs" variant="secondary" onPress={handleNarrowFallback}>
              窄屏回退展开
            </V2Button>
          </View>

          <Text testID="harness-state-diag" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {`route=${route()}|squadronTab=${squadronTab()}|inspectorOpen=${inspectorOpen()}|tab=${inspectorTab()}|preview=${Boolean(previewArtifact())}|expand=${lastExpandMode()}|panels=${panelKeysText()}|memProps=${memoryProposals().length}|memCalls=${memoryListCalls()}|knowCalls=${knowledgeListCalls()}|launch=${lastLaunchPrompt()}`}
          </Text>

          <View testID="harness-turn-proposals-slot" style={{ gap: 6 }}>
            <TurnProposals
              client={mock}
              session="sess-t6-1"
              cwd={activeCwd()}
              running={false}
              activeBots={[ACTIVE_CHILD]}
            />
          </View>
        </View>
      </WorkbenchShell>
    </View>
  );
}

mount(() => <I573T6WiringHarness />);
