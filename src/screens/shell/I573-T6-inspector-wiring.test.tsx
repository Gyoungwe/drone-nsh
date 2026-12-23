import { signal } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import { createAppClientSync } from "../../app/use-app-client-sync";
import { createAppKnowledgeInspector } from "../../app/use-app-knowledge-inspector";
import { expandSwarmSplit, openInspectorTab } from "../../app/inspector-routing";
import type { ArtifactPreviewState, CustomInspectorState, DroneAppState } from "../../app/app-helpers";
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
  WorkspaceEntry,
} from "../../client/types";
import { DEFAULT_CONTEXT_WINDOW } from "../../client/model-options";
import type { SquadronTabId } from "../ops";
import type { SettingsTabId } from "../settings";
import type { InspectorTabId, InspectorTodoItem, ShellRoute } from "./index";
import { createMockFixtureDriver } from "../../../tests/mocks";

const HARNESS = "../../../tests/harnesses/screens/shell/__i573_t6_wiring_harness__.tsx";

function createTestAppState(mock: ReturnType<typeof createMockFixtureDriver>): DroneAppState {
  return {
    defaultConfig: { kind: "custom", client: mock },
    client: signal(mock),
    backendIssue: signal(null),
    connectionState: signal("connected"),
    trustRequests: signal<PermissionRequest[]>([]),
    route: signal<ShellRoute>("conversation"),
    sessions: signal<SessionSummary[]>([
      { id: "sess-1", title: "测试会话", botId: "bee", cwd: "/research/lung", running: false, messageCount: 1, updatedAt: 100 },
    ]),
    projects: signal<ProjectSpace[]>([]),
    hosts: signal<ComputeHost[]>([]),
    jobs: signal<ComputeJob[]>([]),
    activeSessionId: signal<string | null>("sess-1"),
    focusedSessionId: signal<string | null>("sess-1"),
    activeBot: signal("bee"),
    activeCwd: signal("/research/lung"),
    defaultCwd: signal(""),
    displayCwd: (p) => p,
    activeProject: () => null,
    models: signal<ModelInfo[]>([]),
    selectedModelId: signal(""),
    workspaceFiles: signal<WorkspaceEntry[]>([]),
    contextUsage: signal<ContextUsageSnapshot>({ usedTokens: 0, maxTokens: DEFAULT_CONTEXT_WINDOW, ratio: 0 }),
    stageSummary: signal<string | undefined>(undefined),
    todos: signal<readonly InspectorTodoItem[]>([]),
    submittingHome: signal(false),
    memoryItems: signal<MemoryItem[]>([]),
    memoryProposals: signal<MemoryProposal[]>([]),
    knowledgeProposals: signal<KnowledgeProposal[]>([]),
    proposalError: signal<string | null>(null),
    knowledgeDiffText: signal<string | null>(null),
    fastBrainEnabled: signal(false),
    needsJevKey: signal(false),
    fastBrainLatencyMs: signal(0),
    accountQuota: signal(null),
    loggedInAccountLabel: signal(""),
    sidebarOpen: signal(true),
    inspectorOpen: signal(false),
    inspectorTab: signal<InspectorTabId>("overview"),
    previewArtifact: signal<ArtifactPreviewState | null>(null),
    customInspector: signal<CustomInspectorState | null>(null),
    squadronTab: signal<SquadronTabId>("bots"),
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
}

describe("Item #573-T6 Inspector Wiring, Memory Proposals Sync & Stream Declutter", () => {
  test("openInspectorTab opens inspector on target tab, clears previews/custom overlays, and respects botDoc guard", () => {
    const inspectorOpen = signal(false);
    const inspectorTab = signal<InspectorTabId>("overview");
    const customInspector = signal<CustomInspectorState | null>({ kind: "governance" });
    let closedPreviewCount = 0;
    let blocked = false;

    const ok = openInspectorTab(
      {
        inspectorOpen,
        inspectorTab,
        customInspector,
        closeArtifactPreview: () => {
          closedPreviewCount += 1;
        },
        botDocClosingBlocked: () => blocked,
      },
      "swarm",
    );

    expect(ok).toBe(true);
    expect(inspectorOpen()).toBe(true);
    expect(inspectorTab()).toBe("swarm");
    expect(customInspector()).toBeNull();
    expect(closedPreviewCount).toBe(1);

    blocked = true;
    const rejected = openInspectorTab(
      {
        inspectorOpen,
        inspectorTab,
        customInspector,
        closeArtifactPreview: () => {
          closedPreviewCount += 1;
        },
        botDocClosingBlocked: () => blocked,
      },
      "links",
    );
    expect(rejected).toBe(false);
    expect(inspectorTab()).toBe("swarm");
    expect(closedPreviewCount).toBe(1);
  });

  test("expandSwarmSplit opens main right split on desktop and falls back to squadron research-plan on narrow viewport", () => {
    const focused: string[] = [];
    const moved: Array<{ key: string; win: string; quad?: string }> = [];
    let openedSquadron = 0;

    const fakeRegistry = {
      focusOrRevealPanel: (key: string, opts?: { openInMain?: (k: string) => void }) => {
        focused.push(key);
        opts?.openInMain?.(key);
        return "opened-main" as const;
      },
      movePanelToWindow: (key: string, win: "main", quad?: "left" | "right" | "bottom") => {
        moved.push({ key, win, quad });
        return true;
      },
    };

    const desktopMode = expandSwarmSplit({
      isNarrow: () => false,
      hasRenderer: () => true,
      registry: fakeRegistry,
      openResearchPlan: () => {
        openedSquadron += 1;
      },
    });
    expect(desktopMode).toBe("split");
    expect(focused).toEqual(["swarm"]);
    expect(moved).toEqual([{ key: "swarm", win: "main", quad: "right" }]);
    expect(openedSquadron).toBe(0);

    const narrowMode = expandSwarmSplit({
      isNarrow: () => true,
      hasRenderer: () => true,
      registry: fakeRegistry,
      openResearchPlan: () => {
        openedSquadron += 1;
      },
    });
    expect(narrowMode).toBe("squadron");
    expect(openedSquadron).toBe(1);
  });

  test("createAppClientSync refreshes memoryProposals alongside knowledgeProposals on stream_delta(done) while preserving I571-B runStartedAt", async () => {
    const mock = createMockFixtureDriver();
    let currentProposals: MemoryProposal[] = [];
    let memoryCalls = 0;
    let knowledgeCalls = 0;

    if (mock.memory) {
      mock.memory.listProposals = async () => {
        memoryCalls += 1;
        return currentProposals.map((p) => ({ ...p }));
      };
    }
    mock.knowledge.listProposals = async () => {
      knowledgeCalls += 1;
      return [];
    };

    const state = createTestAppState(mock);
    const sync = createAppClientSync(state);
    try {
      await sync.mountClient(true);
      await new Promise((r) => setTimeout(r, 20));
      const initialMemoryCalls = memoryCalls;
      const initialKnowledgeCalls = knowledgeCalls;

      // Mid-stream delta records I571-B runStartedAt and does NOT spam proposal fetches
      mock.emitDemoEvent({
        type: "stream_delta",
        sessionId: "sess-1",
        messageId: "msg-1",
        delta: "analyzing...",
        done: false,
      });
      expect(typeof sync.getSessionRunStartedAt("sess-1")).toBe("number");
      expect(memoryCalls).toBe(initialMemoryCalls);

      // Turn completion (done: true) refreshes both knowledgeProposals and memoryProposals
      currentProposals = [
        {
          id: "prop-after-turn",
          sourcePath: "sess-1",
          sourceSessionId: "sess-1",
          sourceProjectCwd: "/research/lung",
          title: "记录单细胞批次参数",
          summary: "使用 donor_id 作为 scVI batch_key。",
          suggestedScope: "project",
          status: "pending",
        },
      ];
      mock.emitDemoEvent({
        type: "stream_delta",
        sessionId: "sess-1",
        messageId: "msg-1",
        delta: "",
        done: true,
      });
      await new Promise((r) => setTimeout(r, 30));

      expect(memoryCalls).toBeGreaterThan(initialMemoryCalls);
      expect(knowledgeCalls).toBeGreaterThan(initialKnowledgeCalls);
      expect(state.memoryProposals().map((p) => p.id)).toEqual(["prop-after-turn"]);
    } finally {
      sync.dispose();
    }
  });

  test("UI wiring: ActiveSwarmPill opens right Swarm tab, Split button expands Swarm split, stream_delta(done) refreshes Links proposals, and TurnProposals keeps SessionTasks without inline cards", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:i573-t6-wiring-harness");
    await app.waitFor("id:active-swarm-pill");

    // 1. ActiveSwarmPill displays "查看研究工单" and opens right inspector directly on Swarm tab (clearing preview)
    expect(app.texts("id:active-swarm-pill").join(" ")).toContain("查看研究工单");
    expect(app.shows("id:inspector-swarm-tab")).toBe(false);

    await app.press("id:active-swarm-pill");
    await app.waitFor("id:inspector-swarm-tab");
    expect(app.shows("id:inspector-artifact-preview")).toBe(false);
    expect(app.shows("id:inspector-swarm-expand-split")).toBe(true);
    expect(app.texts("id:harness-state-diag").join("")).toContain("inspectorOpen=true|tab=swarm|preview=false");

    // 2. Clicking "分屏展开" expands Swarm split panel inside main DockArea
    await app.press("id:inspector-swarm-expand-split");
    await app.waitFor("id:dock-swarm-split-live");
    expect(app.texts("id:harness-state-diag").join("")).toContain("expand=split");
    expect(app.texts("id:harness-state-diag").join("")).toContain("swarm");

    // 3. Emitting stream_delta(done) auto-refreshes memoryProposals into the right inspector Links tab
    await app.press("id:harness-emit-stream-done");
    await app.waitUntil(() => app.texts("id:harness-state-diag").join("").includes("memProps=1"));

    // 4. TurnProposals renders NO inline ProposalCard in the stream, while preserving SessionTasks
    const streamSlotText = app.texts("id:harness-turn-proposals-slot").join("\n");
    expect(streamSlotText).not.toContain("记到项目");
    expect(streamSlotText).not.toContain("新增 scVI 线粒体阈值");
    expect(app.shows("id:session-tasks-pill")).toBe(true);
    await app.press("id:session-tasks-pill");
    await app.waitFor("id:active-child-child-bot-t6-1");
    expect(app.texts("id:active-child-role-child-bot-t6-1").join("")).toContain("文献侦察");

    // Switch to right inspector Links tab -> newly refreshed proposal is ready for 1-click approval
    await app.press("id:inspector-tab-links");
    await app.waitFor("id:inspector-memory-proposals-section");
    expect(app.shows("id:proposal-accept-project-prop-live-done")).toBe(true);
    expect(app.texts("id:inspector-memory-proposals-section").join(" ")).toContain("新增 scVI 线粒体阈值");

    // Narrow fallback routes to squadron research-plan tab
    await app.press("id:harness-narrow-expand");
    await app.waitUntil(() =>
      app.texts("id:harness-state-diag").join("").includes("route=squadron|squadronTab=research-plan"),
    );
  });

  test("regression: stale listProposals() race cannot resurrect a resolved proposal, sends idempotencyKey, and accepts status=undefined proposals", async () => {
    const mock = createMockFixtureDriver();
    let releaseStaleList!: (list: MemoryProposal[]) => void;
    const staleListPromise = new Promise<MemoryProposal[]>((resolve) => {
      releaseStaleList = resolve;
    });
    const sentKeys: Array<string | undefined> = [];
    const sentCwds: Array<string | undefined> = [];

    if (mock.memory) {
      let listCall = 0;
      mock.memory.listProposals = async () => {
        listCall += 1;
        if (listCall === 2) return staleListPromise;
        return [];
      };
      mock.memory.resolveProposal = async (id, action, options) => {
        const opts = typeof options === "string" ? { projectCwd: options } : options;
        sentKeys.push(opts?.idempotencyKey);
        sentCwds.push(opts?.projectCwd);
        return {
          id: `mem-${id}`,
          scope: action === "accept_global" ? "global" : "project",
          title: opts?.editedTitle ?? "Edited",
          content: opts?.editedContent ?? "Body",
          projectCwd: opts?.projectCwd,
          updatedAt: Date.now(),
        };
      };
    }

    const state = createTestAppState(mock);
    const sync = createAppClientSync(state);
    const ki = createAppKnowledgeInspector(state, sync);
    try {
      await sync.mountClient(true);
      await new Promise((r) => setTimeout(r, 15));

      // Proposal with omitted status (undefined) & trailing slash sourceProjectCwd
      const pendingProp = {
        id: "prop-race-1",
        sourcePath: "sess-1",
        sourceSessionId: "sess-1",
        sourceProjectCwd: "/research/lung/",
        title: "Old Title",
        summary: "Summary",
        suggestedScope: "project",
      } as unknown as MemoryProposal;
      state.memoryProposals.set([pendingProp]);

      // Start an in-flight listProposals() that will return stale pending snapshot later
      const staleRefresh = sync.refreshMemoryProposals(mock);

      // Resolve while stale listProposals() is still in flight
      const ok = await ki.resolveMemoryProposal("prop-race-1", "accept_project", {
        editedTitle: "New Title",
      });
      expect(ok).toBe(true);
      expect(sentKeys[0]).toBe("mem-prop:prop-race-1:accept_project");
      expect(sentCwds[0]).toBe("/research/lung");
      expect(state.memoryProposals()[0]?.status).toBe("accepted");
      expect(state.memoryProposals()[0]?.title).toBe("New Title");

      // Now stale listProposals() resolves with prop-race-1 still pending -> MUST be discarded
      releaseStaleList([{ ...pendingProp, status: "pending" }]);
      await staleRefresh;
      expect(state.memoryProposals()[0]?.status).toBe("accepted");
    } finally {
      sync.dispose();
    }
  });
});
