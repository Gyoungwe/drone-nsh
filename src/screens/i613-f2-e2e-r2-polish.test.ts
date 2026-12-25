import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type { BotSquadronMember, MemoryItem, ResearchPlanSnapshot } from "../client";
import { setLanguage } from "../i18n";
import { PAGE } from "../theme/page";
import { createMemoryInspectorSync } from "../app/memory-inspector-sync";
import { buildCommandCatalog, consolidateCommandGroups } from "./command/command-catalog";
import { wrapLongSingleLineCodeBlocks } from "./conversation/MarkdownBody";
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
  expect(PAGE.sidebarMin).toBe(200);
  expect(clampLeftSidebarWidth(180)).toBe(PAGE.sidebarMin);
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
