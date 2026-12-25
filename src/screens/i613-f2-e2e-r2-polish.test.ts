import { signal } from "nsh";
import { TextView } from "nsh/base";
import { expect, test } from "nsh/test";
import type { BotSquadronMember, DroneEvent, MemoryItem, PipeTransport, ResearchPlanSnapshot } from "../client";
import { setLanguage } from "../i18n";
import { PAGE } from "../theme/page";
import { hydrateAppClient } from "../app/hydrate-app-client";
import { createMemoryInspectorSync } from "../app/memory-inspector-sync";
import { createDroneApp } from "../app/use-drone-app";
import { buildCommandCatalog, consolidateCommandGroups } from "./command/command-catalog";
import { wrapLongSingleLineCodeBlocks } from "./conversation/MarkdownBody";
import { listMemoryItemsForSource } from "./conversation/Sources";
import { resolveBotDisplayStatus } from "./ops/BotSwitcherBar";
import { shouldShowOverviewGoalHeadline } from "./research-plan/ResearchPlanOverviewSection";
import { pickPreferredPlanForScope } from "./research-plan/swarm-project-scope";
import { filterMatchedMemoriesForProject } from "./shell/InspectorLinksTab";
import { summarizeInspectorSwarmBadge } from "./shell/InspectorSwarmTab";
import { filterVisibleInspectorTodos, resolveVisibleStageSummary } from "./shell/InspectorTaskAndContext";
import { clampLeftSidebarWidth } from "./shell/layout-persistence";

function makePlan(overrides: Partial<ResearchPlanSnapshot> = {}): ResearchPlanSnapshot {
  return {
    planId: "plan-1",
    title: "单细胞测序质量控制",
    projectDir: "/lab/project-a",
    storageBackend: "sqlite",
    rootBudgetUsed: 0,
    rootBudgetLimit: 10,
    status: "active",
    createdAt: "2026-12-24T09:00:00Z",
    updatedAt: "2026-12-24T10:00:00Z",
    tickets: [
      { id: "t1", title: "Step 1", kind: "task", status: "done", reworkRound: 0, maxReworkRounds: 1, deps: [], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [], createdAt: "2026-12-24T09:00:00Z", updatedAt: "2026-12-24T09:05:00Z" },
      { id: "t2", title: "Step 2", kind: "task", status: "running", reworkRound: 0, maxReworkRounds: 1, deps: ["t1"], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [], createdAt: "2026-12-24T09:05:00Z", updatedAt: "2026-12-24T09:10:00Z" },
    ],
    members: [],
    boardPosts: [
      { seq: 1, authorId: "a", targetIds: [], kind: "progress", text: "p1", createdAt: "2026-12-24T09:01:00Z" },
      { seq: 2, authorId: "a", targetIds: [], kind: "progress", text: "p2", createdAt: "2026-12-24T09:02:00Z" },
      { seq: 3, authorId: "a", targetIds: [], kind: "progress", text: "p3", createdAt: "2026-12-24T09:03:00Z" },
      { seq: 4, authorId: "a", targetIds: [], kind: "progress", text: "p4", createdAt: "2026-12-24T09:04:00Z" },
    ],
    ...overrides,
  };
}

test("I613-F2 (1): sidebar default/min widths prevent Drone brand clipping", () => {
  expect(PAGE.sidebar).toBeGreaterThanOrEqual(256);
  expect(PAGE.sidebarMin).toBeGreaterThanOrEqual(232);
  expect(clampLeftSidebarWidth(180)).toBe(PAGE.sidebarMin);
  expect(clampLeftSidebarWidth(200)).toBe(PAGE.sidebarMin);
});

test("I613-F2 (2): strictSessionScope binds current session plan, hides unrelated plans on normal sessions, and deduplicates header title", () => {
  setLanguage("zh");
  const oldPlan = makePlan({ planId: "plan-old", sessionId: "sess-old", title: "旧计划", status: "completed", updatedAt: "2026-12-23T10:00:00Z" });
  const curPlan = makePlan({ planId: "plan-cur", sessionId: "sess-cur", title: "新蜂群计划", status: "active", updatedAt: "2026-12-24T10:00:00Z" });

  expect(
    pickPreferredPlanForScope([oldPlan, curPlan], { activeSessionId: "sess-cur", strictSessionScope: true })?.planId,
  ).toBe("plan-cur");

  expect(
    pickPreferredPlanForScope([oldPlan, curPlan], { activeSessionId: "sess-bioenv", strictSessionScope: true }),
  ).toBeNull();

  const idleBadge = summarizeInspectorSwarmBadge([oldPlan, curPlan], true, {
    activeSessionId: "sess-bioenv",
    strictSessionScope: true,
  });
  expect(idleBadge.hasPlan).toBe(false);
  expect(idleBadge.activePlan).toBeNull();

  const curBadge = summarizeInspectorSwarmBadge([oldPlan, curPlan], true, {
    activeSessionId: "sess-cur",
    strictSessionScope: true,
  });
  expect(curBadge.hasPlan).toBe(true);
  expect(curBadge.activePlan?.planId).toBe("plan-cur");

  expect(shouldShowOverviewGoalHeadline("新蜂群计划", "新蜂群计划")).toBe(false);
  expect(shouldShowOverviewGoalHeadline("SingleCell   QC", "  singlecell qc  ")).toBe(false);
  expect(shouldShowOverviewGoalHeadline("   ", "任意标题")).toBe(false);
  expect(shouldShowOverviewGoalHeadline("新蜂群计划", undefined)).toBe(true);
  expect(shouldShowOverviewGoalHeadline("真实目标摘要", "e2e-readonly-2tickets")).toBe(true);
});

test("I613-F2 (3): memory-inspector-sync explicitly queries global + active projectCwd with zero cross-project leakage", async () => {
  const listCalls: Array<[string | undefined, string | undefined]> = [];
  const globalMem: MemoryItem = { id: "g1", scope: "global", title: "全局偏好", content: "中文优先", updatedAt: 100 };
  const projAMem: MemoryItem = { id: "pa1", scope: "project", projectCwd: "/lab/a", title: "A项目记忆", content: "A", updatedAt: 90 };
  const projBMem: MemoryItem = { id: "pb1", scope: "project", projectCwd: "/lab/b", title: "B项目记忆", content: "B", updatedAt: 95 };

  const memoryItems = signal<MemoryItem[]>([]);
  const activeCwd = signal("/lab/a");
  const activeSessionId = signal<string | null>("sess-a");
  const connectionState = signal<"connected" | "disconnected">("connected");
  const route = signal("conversation");
  const memoryRevision = signal(0);

  const client = {
    memory: {
      list: async (scope?: "project" | "global", projectCwd?: string) => {
        listCalls.push([scope, projectCwd]);
        if (scope === "global") return [globalMem];
        if (scope === "project" && projectCwd === "/lab/a") return [projAMem, projBMem];
        return [];
      },
      listProposals: async () => [],
      listRecentAccepted: async () => [],
      upsert: async (x: MemoryItem) => x,
      remove: async () => {},
      resolveProposal: async () => null,
    },
  } as unknown as import("../client").DroneClient;

  const clientSig = signal(client);
  createMemoryInspectorSync({
    state: {
      client: clientSig,
      activeSessionId,
      activeCwd,
      connectionState,
      route,
      memoryRevision,
      memoryItems,
    } as unknown as import("../app/app-helpers").DroneAppState,
    sync: {
      refreshMemoryProposals: async () => {},
      bumpMemoryProposalsSeq: () => {},
    } as unknown as import("../app/use-app-client-sync").AppClientSync,
    getSessionAcceptedIds: () => [],
    resolveMemoryProposal: async () => true,
  });

  await new Promise((r) => setTimeout(r, 20));
  expect(listCalls).toContainEqual(["global", undefined]);
  expect(listCalls).toContainEqual(["project", "/lab/a"]);
  expect(memoryItems().map((m) => m.id)).toEqual(["pa1", "g1"]);

  const filtered = filterMatchedMemoriesForProject([globalMem, projAMem, projBMem], "/lab/a");
  expect(filtered.map((m) => m.id)).toEqual(["g1", "pa1"]);
});

test("I613-F2 (4a): single-line long path code blocks wrap naturally & idle thinking stageSummary/todos are hidden", () => {
  setLanguage("zh");
  const longPath = "/Users/gaoyangwei/Documents/ChatGPT/Drone/workspace/results/single_cell_qc_summary.tsv";
  const doc = wrapLongSingleLineCodeBlocks({
    blocks: [
      { type: "codeBlock", code: longPath },
      { type: "codeBlock", language: "python", code: "x = 1\ny = 2" },
      { type: "codeBlock", code: "short" },
    ],
  });
  expect(doc.blocks[0]?.type === "codeBlock" && doc.blocks[0].wrap).toBe(true);
  expect(doc.blocks[1]?.type === "codeBlock" && doc.blocks[1].wrap).toBeUndefined();
  expect(doc.blocks[2]?.type === "codeBlock" && doc.blocks[2].wrap).toBeUndefined();

  expect(resolveVisibleStageSummary("思考过程", false)).toBeUndefined();
  expect(resolveVisibleStageSummary("思考过程 · 100%", false)).toBeUndefined();
  expect(resolveVisibleStageSummary("思考过程", true)).toBe("思考过程");
  expect(filterVisibleInspectorTodos([{ id: "t1", label: "思考过程 · 待处理", done: false, status: "pending" }], false)).toEqual([]);
});

test("I613-F2 (4b & 4c): bot status hides stale blocked badge without approvals & CommandPalette groups never duplicate", () => {
  setLanguage("zh");
  const staleBlockedBot: Pick<BotSquadronMember, "status" | "recentRuns"> = {
    status: "blocked",
    recentRuns: [{ id: "r1", status: "done", title: "Done" }],
  };
  expect(resolveBotDisplayStatus(staleBlockedBot)).toBe("idle");
  expect(resolveBotDisplayStatus(staleBlockedBot, { hasPendingApprovals: true })).toBe("blocked");
  expect(
    resolveBotDisplayStatus({
      status: "blocked",
      recentRuns: [{ id: "r2", status: "blocked", title: "Needs approval" }],
    }),
  ).toBe("blocked");

  const catalog = consolidateCommandGroups(buildCommandCatalog({}));
  const transitions: string[] = [];
  for (const item of catalog) {
    const g = item.group ?? "";
    if (transitions[transitions.length - 1] !== g) transitions.push(g);
  }
  expect(new Set(transitions).size).toBe(transitions.length);
  expect(transitions.filter((g) => g === "页面导航").length).toBe(1);
  expect(transitions.filter((g) => g === "研究操作").length).toBe(1);
});

test("I613-F2 review regressions: Sources global lookup omits projectCwd, memory sync prunes stale project cache & resists out-of-order races", async () => {
  const calls: Array<readonly unknown[]> = [];
  const globalMem: MemoryItem = { id: "g1", scope: "global", title: "全局规范", content: "300 DPI", updatedAt: 100 };
  const projAMem: MemoryItem = { id: "pa1", scope: "project", title: "A项目", content: "A", updatedAt: 90 };
  const projBMem: MemoryItem = { id: "pb1", scope: "project", projectCwd: "/lab/b", title: "B项目", content: "B", updatedAt: 95 };

  const fakeMemApi = {
    list: async (...args: unknown[]) => {
      calls.push(args);
      if (args[0] === "global") return [globalMem];
      return [];
    },
  } as unknown as NonNullable<import("../client").DroneClient["memory"]>;

  // Global source must NEVER pass homedir or blank cwd as 2nd arg (I613-F1 fail-closed contract)
  expect(await listMemoryItemsForSource(fakeMemApi, "global", "/Users/alice")).toEqual([globalMem]);
  expect(calls[0]).toEqual(["global"]);
  expect(await listMemoryItemsForSource(fakeMemApi, "project", "   ")).toEqual([]);
  expect(calls.length).toBe(1);

  // Concurrent project switch + single-side project failure preserves global memories & drops stale project A cache
  let resolveSlowA: ((items: MemoryItem[]) => void) | undefined;
  const memoryItems = signal<MemoryItem[]>([]);
  const activeCwd = signal("/lab/a");
  const activeSessionId = signal<string | null>("sess-a");
  const connectionState = signal<"connected" | "disconnected">("connected");
  const route = signal("conversation");
  const memoryRevision = signal(0);

  const client = {
    memory: {
      list: (scope?: "project" | "global", projectCwd?: string) => {
        if (scope === "global") return Promise.resolve([globalMem]);
        if (projectCwd === "/lab/a") return new Promise<MemoryItem[]>((r) => { resolveSlowA = r; });
        if (projectCwd === "/lab/b") return Promise.resolve([projBMem]);
        return Promise.reject(new Error("PATH_OUTSIDE_WORKSPACE"));
      },
      listProposals: async () => [],
      listRecentAccepted: async () => [],
      upsert: async (x: MemoryItem) => x,
      remove: async () => {},
      resolveProposal: async () => null,
    },
  } as unknown as import("../client").DroneClient;

  createMemoryInspectorSync({
    state: { client: signal(client), activeSessionId, activeCwd, connectionState, route, memoryRevision, memoryItems } as unknown as import("../app/app-helpers").DroneAppState,
    sync: { refreshMemoryProposals: async () => {}, bumpMemoryProposalsSeq: () => {} } as unknown as import("../app/use-app-client-sync").AppClientSync,
    getSessionAcceptedIds: () => [],
    resolveMemoryProposal: async () => true,
  });

  await new Promise((r) => setTimeout(r, 10));
  activeCwd.set("/lab/b");
  await new Promise((r) => setTimeout(r, 20));
  expect(memoryItems().map((m) => m.id)).toEqual(["pb1", "g1"]);

  // Slow project A resolves AFTER switch to B -> must be discarded
  resolveSlowA?.([projAMem]);
  await new Promise((r) => setTimeout(r, 10));
  expect(memoryItems().map((m) => m.id)).toEqual(["pb1", "g1"]);

  // Switch to invalid cwd -> immediately evicts project B cache, keeps global memory when project list rejects
  activeCwd.set("/Users/alice");
  expect(memoryItems().map((m) => m.id)).toEqual(["g1"]);
  await new Promise((r) => setTimeout(r, 20));
  expect(memoryItems().map((m) => m.id)).toEqual(["g1"]);

  // hydrateAppClient must not clobber memoryItems when activeCwd changes before hydration resolves
  let resolveHydrateGlobal: ((items: MemoryItem[]) => void) | undefined;
  const hActiveCwd = signal("/lab/a");
  const hMemItems = signal<MemoryItem[]>([projBMem]);
  const hClient = {
    sessions: { list: async () => [] },
    ops: { listProjects: async () => [], listHosts: async () => [], listJobs: async () => [] },
    settings: { listModels: async () => [], listProviders: async () => [], get: async () => null, getFastBrain: async () => null },
    knowledge: { listProposals: async () => [] },
    memory: {
      list: (scope?: "project" | "global") =>
        scope === "global" ? new Promise<MemoryItem[]>((r) => { resolveHydrateGlobal = r; }) : Promise.resolve([projAMem]),
      listProposals: async () => [],
    },
  } as unknown as import("../client").DroneClient;
  hydrateAppClient({
    state: {
      activeCwd: hActiveCwd, activeSessionId: signal(null), sessions: signal([]), projects: signal([]),
      models: signal([]), selectedModelId: signal(""), contextUsage: signal({ usedTokens: 0, maxTokens: 1, ratio: 0 }),
      loggedInAccountLabel: signal(null), fastBrainLatencyMs: signal(null), fastBrainEnabled: signal(false),
      accountQuota: signal(null), needsJevKey: signal(false), hosts: signal([]), jobs: signal([]),
      memoryItems: hMemItems, memoryProposals: signal([]), knowledgeProposals: signal([]),
      memoryRevision: signal(0), route: signal("home"), stageSummary: signal(undefined), todos: signal([]),
      getAssistanceRevision: () => 0, updateAssistance: () => {},
    } as unknown as import("../app/app-helpers").DroneAppState,
    nextClient: hClient, isCurrent: () => true, initialRevision: 0, initialModelsSeq: 0, getModelsRefreshSeq: () => 0,
    refreshWorkspaceFiles: async () => {}, refreshSessionContext: async () => {},
  });
  hActiveCwd.set("/lab/b");
  resolveHydrateGlobal?.([globalMem]);
  await new Promise((r) => setTimeout(r, 15));
  expect(hMemItems().map((m) => m.id)).toEqual(["pb1"]);
});

test("I613-F2 review regressions: TextView.parse + wrapLongSingleLineCodeBlocks handles real fenced code blocks", () => {
  const longPath = "/Users/gaoyangwei/Documents/ChatGPT/Drone/workspace/results/single_cell_qc_summary.tsv";
  const parsed = TextView.parse(`\`\`\`\n${longPath}\n\`\`\`\n\n\`\`\`python\nx = 1\ny = 2\n\`\`\``, { math: true, links: true, alerts: true }, null);
  const wrapped = wrapLongSingleLineCodeBlocks(parsed);
  expect(wrapped.blocks[0]?.type === "codeBlock" && wrapped.blocks[0].wrap).toBe(true);
  expect(wrapped.blocks[1]?.type === "codeBlock" && wrapped.blocks[1].wrap).toBeUndefined();
});

test("I613-F2 review regressions: late tool_stage(done/error) after stream_delta(done) never resurrects stageSummary", async () => {
  let pushLine: ((line: string) => void) | undefined;
  let seq = 0;
  const pipeFactory = (): PipeTransport => ({
    listen(onLine) { pushLine = onLine; },
    write(raw) {
      const f = JSON.parse(raw) as { type: string; id?: string; method?: string };
      if (f.type === "hello") {
        queueMicrotask(() => pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 1 })));
      } else if (f.type === "invoke" && f.id) {
        const data = f.method === "sessions.list"
          ? [{ id: "s1", title: "S1", cwd: "/lab/a", botId: "bee", updatedAt: 1, messageCount: 1, running: false }]
          : f.method === "sessions.contextUsage" ? { usedTokens: 0, maxTokens: 1000, ratio: 0 }
          : f.method === "settings.get" ? { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" }
          : f.method === "settings.getFastBrain" || f.method === "statusBar.quota" ? null : [];
        queueMicrotask(() => pushLine?.(JSON.stringify({ type: "result", id: f.id, ok: true, data })));
      }
    },
    close() {},
  });
  const app = createDroneApp({ kind: "rust-pipe", pipeFactory });
  try {
    for (let i = 0; i < 30 && app.connectionState() !== "connected"; i++) await new Promise((r) => setTimeout(r, 10));
    app.activeSessionId.set("s1");
    const emit = (event: DroneEvent) => pushLine?.(JSON.stringify({ type: "event", seq: ++seq, event }));
    emit({ type: "tool_stage", sessionId: "s1", stage: "思考过程", phase: "running" });
    expect(app.stageSummary()).toBe("思考过程");
    emit({ type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "", done: true });
    expect(app.stageSummary()).toBeUndefined();
    emit({ type: "tool_stage", sessionId: "s1", stage: "thinking_end", phase: "done" });
    expect(app.stageSummary()).toBeUndefined();
    emit({ type: "tool_stage", sessionId: "s1", stage: "tool_execution_end", phase: "error" });
    expect(app.stageSummary()).toBeUndefined();
  } finally {
    app.dispose();
  }
});
