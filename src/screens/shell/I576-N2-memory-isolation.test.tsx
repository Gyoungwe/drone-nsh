import { signal } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import type { ArtifactPreviewState, CustomInspectorState, DroneAppState } from "../../app/app-helpers";
import { createAppClientSync } from "../../app/use-app-client-sync";
import { createAppKnowledgeInspector } from "../../app/use-app-knowledge-inspector";
import { DEFAULT_CONTEXT_WINDOW } from "../../client/model-options";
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
import { setLanguage } from "../../i18n";
import type { SquadronTabId } from "../ops";
import type { SettingsTabId } from "../settings";
import { countInspectorLinks } from "./InspectorLinksTab";
import {
  filterPendingMemoryProposalsForSession,
  isSameNormalizedProjectPath,
  selectScopedRecentAcceptedMemories,
  type RecentAcceptedMemoryItem,
  type ScopableMemoryProposal,
} from "./memory-proposal-scope";
import type { InspectorTabId, InspectorTodoItem, ShellRoute } from "./index";
import { createMockFixtureDriver } from "../../../tests/mocks";

const SHELL_HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";

function createTestAppState(mock: ReturnType<typeof createMockFixtureDriver>): DroneAppState {
  return {
    defaultConfig: { kind: "custom", client: mock },
    client: signal(mock),
    backendIssue: signal(null),
    connectionState: signal("connected"),
    trustRequests: signal<PermissionRequest[]>([]),
    route: signal<ShellRoute>("conversation"),
    sessions: signal<SessionSummary[]>([
      { id: "sess-a", title: "Session A", botId: "bee", cwd: "/research/proj-a", running: false, messageCount: 1, updatedAt: 100 },
      { id: "sess-b", title: "Session B", botId: "bee", cwd: "/research/proj-b", running: false, messageCount: 1, updatedAt: 90 },
    ]),
    projects: signal<ProjectSpace[]>([]),
    hosts: signal<ComputeHost[]>([]),
    jobs: signal<ComputeJob[]>([]),
    activeSessionId: signal<string | null>("sess-a"),
    focusedSessionId: signal<string | null>("sess-a"),
    activeBot: signal("bee"),
    activeCwd: signal("/research/proj-a"),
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
    inspectorOpen: signal(true),
    inspectorTab: signal<InspectorTabId>("links"),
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

describe("Item #576-N2 Memory Proposal & Recent Accepted Strict Isolation", () => {
  test("filterPendingMemoryProposalsForSession strictly isolates A/B sessions and blocks missing/legacy proposals", () => {
    const proposals: readonly ScopableMemoryProposal[] = [
      { id: "p-a", sourcePath: "a", sourceSessionId: "sess-a", title: "A pending", summary: "s", suggestedScope: "project", status: "pending" },
      { id: "p-b", sourcePath: "b", sourceSessionId: "sess-b", title: "B pending", summary: "s", suggestedScope: "project", status: "pending" },
      { id: "p-legacy-flag", sourcePath: "l", sourceSessionId: "sess-a", legacyUnscoped: true, title: "Legacy flag", summary: "s", suggestedScope: "global", status: "pending" },
      { id: "p-no-sid", sourcePath: "n", title: "No session", summary: "s", suggestedScope: "global", status: "pending" },
      { id: "p-empty-sid", sourcePath: "e", sourceSessionId: "   ", title: "Blank session", summary: "s", suggestedScope: "project", status: "pending" },
      { id: "p-a-accepted", sourcePath: "a", sourceSessionId: "sess-a", title: "Accepted", summary: "s", suggestedScope: "project", status: "accepted" },
      { id: "p-a-dismissed", sourcePath: "a", sourceSessionId: "sess-a", title: "Dismissed", summary: "s", suggestedScope: "project", status: "dismissed" },
      { id: "p-a-trim", sourcePath: "a", sourceSessionId: " sess-a ", title: "Trimmed", summary: "s", suggestedScope: "project", status: "pending" },
    ];

    expect(filterPendingMemoryProposalsForSession(proposals, { sessionId: "sess-a" }).map((p) => p.id)).toEqual(["p-a", "p-a-trim"]);
    expect(filterPendingMemoryProposalsForSession(proposals, { sessionId: "sess-b" }).map((p) => p.id)).toEqual(["p-b"]);
    expect(filterPendingMemoryProposalsForSession(proposals, { sessionId: "" })).toEqual([]);
    expect(filterPendingMemoryProposalsForSession(proposals, { sessionId: null })).toEqual([]);
    expect(filterPendingMemoryProposalsForSession(proposals, {})).toEqual([]);
  });

  test("countInspectorLinks counts only linked assets + L3 conflicts (excludes pending memory/knowledge proposals)", () => {
    const proposals: readonly ScopableMemoryProposal[] = [
      { id: "p-a", sourcePath: "a", sourceSessionId: "sess-a", title: "A", summary: "s", suggestedScope: "project", status: "pending" },
      { id: "p-b", sourcePath: "b", sourceSessionId: "sess-b", title: "B", summary: "s", suggestedScope: "project", status: "pending" },
      { id: "p-unscoped", sourcePath: "u", title: "U", summary: "s", suggestedScope: "global", status: "pending" },
      { id: "p-legacy", sourcePath: "l", sourceSessionId: "sess-a", legacyUnscoped: true, title: "L", summary: "s", suggestedScope: "global", status: "pending" },
    ];
    expect(countInspectorLinks({ sessionId: "sess-a", memoryProposals: proposals })).toBe(0);
    expect(countInspectorLinks({ sessionId: "sess-b", memoryProposals: proposals })).toBe(0);
    expect(countInspectorLinks({
      sessionId: "sess-a",
      memoryProposals: proposals,
      memoryConflicts: [
        { conflictId: "cf-1", kind: "locked_rule", scope: "global", createdAt: "2026-12-27T00:00:00Z", existingTitle: "R", existingText: "A", candidateTitle: "R", candidateText: "B", reason: "locked", status: "pending" },
      ],
    })).toBe(1);
    expect(countInspectorLinks({ sessionId: null, memoryProposals: proposals })).toBe(0);
    expect(countInspectorLinks({ memoryProposals: proposals })).toBe(0);
  });

  test("selectScopedRecentAcceptedMemories enforces fail-closed session/project isolation, path normalization, server receipt precedence, dedup, and limit 6", () => {
    expect(isSameNormalizedProjectPath("/research/proj-a/", "/research/./proj-a")).toBe(true);
    expect(isSameNormalizedProjectPath("C:\\Work\\Lab\\", "c:/work/lab")).toBe(true);
    expect(isSameNormalizedProjectPath("/research/proj-a", "/research/Proj-A")).toBe(false);
    expect(isSameNormalizedProjectPath("~/proj", "~/proj")).toBe(false);
    expect(isSameNormalizedProjectPath("relative/proj", "relative/proj")).toBe(false);

    const serverReceipts: readonly RecentAcceptedMemoryItem[] = [
      { id: "rcpt-a-1", memoryId: "mem-a-global", proposalId: "p-a-1", sessionId: "sess-a", projectCwd: "/research/proj-a/", scope: "global", title: "会话A全局采纳回执", content: "权威回执内容", acceptedAt: 1000 },
      { id: "rcpt-b-1", memoryId: "mem-b-1", sessionId: "sess-b", projectCwd: "/research/proj-b", scope: "project", title: "项目B回执", content: "B", acceptedAt: 2000 },
    ];
    const proposals: readonly ScopableMemoryProposal[] = [
      { id: "p-a-1", sourcePath: "a", sourceSessionId: "sess-a", sourceProjectCwd: "/research/proj-a", title: "会话A全局采纳回执", summary: "旧提案摘要", suggestedScope: "global", status: "accepted", acceptedAt: 950 },
      { id: "p-a2", sourcePath: "a2", sourceSessionId: "sess-a2", sourceProjectCwd: "/research/proj-a/", title: "同项目其他会话", summary: "项目级可见", suggestedScope: "project", status: "accepted", acceptedAt: 900 },
      { id: "p-legacy", sourcePath: "l", sourceSessionId: "sess-a", sourceProjectCwd: "/research/proj-a", legacyUnscoped: true, title: "Legacy accepted", summary: "blocked", suggestedScope: "global", status: "accepted", acceptedAt: 9999 },
    ];
    const items: readonly MemoryItem[] = [
      { id: "mem-a-global", scope: "global", title: "会话A全局采纳回执", content: "local global", updatedAt: 980 },
      { id: "mem-a-local-global", scope: "global", title: "会话A直接采纳全局", content: "显式登记", updatedAt: 850 },
      { id: "mem-hist-global", scope: "global", title: "无关历史全局记忆", content: "绝不泄漏", updatedAt: 9999 },
      { id: "mem-proj-a", scope: "project", projectCwd: "/research/./proj-a", title: "项目A既有记忆", content: "A", updatedAt: 700 },
      { id: "mem-proj-b", scope: "project", projectCwd: "/research/proj-b", title: "项目B记忆", content: "B", updatedAt: 800 },
    ];

    const sessionList = selectScopedRecentAcceptedMemories({
      sessionId: "sess-a",
      activeProjectCwd: "/research/proj-a",
      scope: "session",
      serverRecentAccepted: serverReceipts,
      memoryProposals: proposals,
      memoryItems: items,
      sessionAcceptedIds: new Set(["mem-a-global", "mem-a-local-global"]),
    });
    expect(sessionList.map((m) => m.id)).toEqual(["rcpt-a-1", "mem-a-local-global"]);
    expect(sessionList[0]?.content).toBe("权威回执内容");

    const projectList = selectScopedRecentAcceptedMemories({
      sessionId: "sess-a",
      activeProjectCwd: "/research/proj-a",
      scope: "project",
      serverRecentAccepted: serverReceipts,
      memoryProposals: proposals,
      memoryItems: items,
      sessionAcceptedIds: new Set(["mem-a-global", "mem-a-local-global"]),
    });
    expect(projectList.map((m) => m.id)).toEqual(["rcpt-a-1", "accepted-p-a2", "mem-proj-a"]);

    // Missing session/project returns [] unconditionally
    expect(selectScopedRecentAcceptedMemories({ sessionId: null, scope: "session", memoryItems: items, memoryProposals: proposals })).toEqual([]);
    expect(selectScopedRecentAcceptedMemories({ activeProjectCwd: "", scope: "project", memoryItems: items, memoryProposals: proposals })).toEqual([]);

    // Cap at 6 newest-first
    const manyItems: MemoryItem[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `m-${idx}`,
      scope: "project",
      projectCwd: "/research/proj-a",
      title: `Item ${idx}`,
      content: `c-${idx}`,
      updatedAt: idx * 10,
    }));
    const capped = selectScopedRecentAcceptedMemories({
      sessionId: "sess-a",
      activeProjectCwd: "/research/proj-a",
      scope: "project",
      memoryItems: manyItems,
    });
    expect(capped.length).toBe(6);
    expect(capped[0]?.id).toBe("m-9");
    expect(capped[5]?.id).toBe("m-4");
  });

  test("use-app-knowledge-inspector buckets accepted IDs by session and blocks cross-session/legacy resolution", async () => {
    setLanguage("zh");
    const mock = createMockFixtureDriver();
    const calls: string[] = [];
    if (mock.memory) {
      mock.memory.listProposals = async () => [];
      mock.memory.resolveProposal = async (id, action, options) => {
        const opts = typeof options === "string" ? { projectCwd: options } : options;
        calls.push(`${id}:${action}`);
        return {
          id: `created-${id}`,
          scope: action === "accept_global" ? "global" : "project",
          title: opts?.editedTitle ?? "T",
          content: opts?.editedContent ?? "C",
          projectCwd: opts?.projectCwd,
          updatedAt: Date.now(),
        };
      };
    }
    const state = createTestAppState(mock);
    const sync = createAppClientSync(state);
    const ki = createAppKnowledgeInspector(state, sync);
    try {
      const propA: MemoryProposal = {
        id: "pa",
        sourcePath: "sess-a",
        sourceSessionId: "sess-a",
        sourceProjectCwd: "/research/proj-a",
        title: "A prop",
        summary: "sum",
        suggestedScope: "global",
        status: "pending",
      };
      const propLegacy = {
        id: "pl",
        sourcePath: "legacy",
        sourceSessionId: "sess-a",
        legacyUnscoped: true,
        title: "Legacy",
        summary: "sum",
        suggestedScope: "global",
        status: "pending",
      } as ScopableMemoryProposal;
      state.memoryProposals.set([propA, propLegacy]);

      // Cross-session attempt rejected before touching backend
      const blockedCross = await ki.resolveMemoryProposal("pa", "accept_global", { expectedSessionId: "sess-b" });
      expect(blockedCross).toBe(false);
      expect(calls).toEqual([]);
      expect(state.proposalError()).toContain("不属于当前会话");

      // Legacy unscoped rejected in session-scoped approval
      const blockedLegacy = await ki.resolveMemoryProposal("pl", "accept_global", { expectedSessionId: "sess-a" });
      expect(blockedLegacy).toBe(false);
      expect(calls).toEqual([]);

      // Valid session-scoped approval credits ONLY sess-a bucket
      const ok = await ki.resolveMemoryProposal("pa", "accept_global", { expectedSessionId: "sess-a" });
      expect(ok).toBe(true);
      expect(calls).toEqual(["pa:accept_global"]);
      expect(ki.getSessionAcceptedIds("sess-a")).toEqual(["created-pa", "mem-prop-pa"]);
      expect(ki.getSessionAcceptedIds("sess-b")).toEqual([]);
    } finally {
      sync.dispose();
    }
  });

  test("UI: dual-session inspector isolates pending proposals, defaults recent accepted to session, toggles to project, hides global leaks, and resets 0ms on switch", async () => {
    setLanguage("zh");
    const app = await open(SHELL_HARNESS, {
      width: 960,
      height: 760,
      platform: "macos",
      host: {
        params: { standaloneInspectorMode: "conversation", memoryIsolationDemo: true },
      },
    });

    await app.waitFor("id:inspector-memory-proposals-section");

    // 1. Session A sees ONLY its own pending proposal (badge = 1), never B or legacy
    expect(app.texts("id:inspector-memory-proposals-badge").join("")).toBe("1");
    expect(app.shows("id:memory-proposal-prop-a-pending")).toBe(true);
    expect(app.shows("id:memory-proposal-prop-b-pending")).toBe(false);
    expect(app.shows("id:memory-proposal-prop-legacy-unscoped")).toBe(false);
    expect(app.shows("id:inspector-links-proposal-error")).toBe(true);

    // 2. Recent accepted defaults to "本会话": sees A's accepted + A's session-accepted global, NEVER global history or B
    expect(app.shows("id:inspector-recent-accepted-memories")).toBe(true);
    expect(app.shows("id:inspector-recent-scope-session")).toBe(true);
    expect(app.shows("id:inspector-recent-scope-project")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-accepted-prop-a-accepted")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-mem-a-global-accepted")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-accepted-prop-a2-accepted")).toBe(false);
    expect(app.shows("id:inspector-recent-memory-mem-hist-global")).toBe(false);
    expect(app.shows("id:inspector-recent-memory-mem-proj-b")).toBe(false);

    // 3. Toggle to "本项目": reveals same-project other session, still blocks global history & Project B
    await app.press("id:inspector-recent-scope-project");
    expect(app.shows("id:inspector-recent-memory-accepted-prop-a2-accepted")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-accepted-prop-a-accepted")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-mem-hist-global")).toBe(false);
    expect(app.shows("id:inspector-recent-memory-accepted-prop-b-accepted")).toBe(false);
    expect(app.shows("id:inspector-recent-memory-mem-proj-b")).toBe(false);

    // 4. Open inline edit draft on Session A, then switch to Session B -> 0ms reset!
    await app.press("id:proposal-edit-prop-a-pending");
    await app.waitFor("id:proposal-title-input-prop-a-pending");
    await app.clear("id:proposal-title-input-prop-a-pending");
    await app.type("id:proposal-title-input-prop-a-pending", "脏草稿不得串台");

    await app.press("id:iso-switch-b");
    await app.waitFor("id:memory-proposal-prop-b-pending");

    // Session B: badge = 1, only B visible, previous error cleared, scope reset to "本会话" with empty state
    expect(app.texts("id:inspector-memory-proposals-badge").join("")).toBe("1");
    expect(app.shows("id:memory-proposal-prop-a-pending")).toBe(false);
    expect(app.shows("id:memory-proposal-prop-legacy-unscoped")).toBe(false);
    expect(app.shows("id:inspector-links-proposal-error")).toBe(false);
    expect(app.shows("id:inspector-recent-accepted-empty")).toBe(true);
    expect(app.texts("id:inspector-recent-accepted-empty").join("")).toContain("本会话暂无已采纳记忆");
    expect(app.shows("id:inspector-recent-memory-mem-hist-global")).toBe(false);

    // Switch to Project B -> sees Project B's accepted memories only
    await app.press("id:inspector-recent-scope-project");
    expect(app.shows("id:inspector-recent-memory-accepted-prop-b-accepted")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-mem-proj-b")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-accepted-prop-a-accepted")).toBe(false);
    expect(app.shows("id:inspector-recent-memory-mem-hist-global")).toBe(false);

    // Switch back to Session A -> draft was reset (clean original title, editor closed)
    await app.press("id:iso-switch-a");
    await app.waitFor("id:memory-proposal-prop-a-pending");
    expect(app.shows("id:proposal-title-input-prop-a-pending")).toBe(false);
    expect(app.texts("id:memory-proposal-prop-a-pending").join(" ")).toContain("会话A待审提案");
    expect(app.texts("id:memory-proposal-prop-a-pending").join(" ")).not.toContain("脏草稿不得串台");

    // Switch to no-project session -> "本项目" toggle hidden
    await app.press("id:iso-switch-noproj");
    expect(app.shows("id:inspector-memory-proposals-section")).toBe(false);
    expect(app.shows("id:inspector-recent-scope-project")).toBe(false);
  });
});
