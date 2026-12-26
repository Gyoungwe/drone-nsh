import { describe, expect, open, test } from "nsh/test";
import type { MemoryItem, MemoryProposal, ResearchPlanSnapshot } from "../../client";
import { setLanguage } from "../../i18n";
import {
  filterPendingMemoryProposalsForSession,
  selectScopedRecentAcceptedMemories,
} from "./InspectorMemoryProposalsSection";
import { summarizeInspectorSwarmBadge } from "./InspectorSwarmTab";
import { shellStr } from "./strings";

const SHELL_HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";
const WAVE2_HARNESS = "../../../tests/harnesses/screens/shell/__wave2_inspector_harness__.tsx";

function makePlan(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "plan-demo",
    title: "单细胞多组学复现",
    projectDir: "/research/lung",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 200_000,
    rootBudgetUsed: 40_000,
    createdAt: "2026-12-23T05:00:00Z",
    updatedAt: "2026-12-23T05:10:00Z",
    tickets: [
      {
        id: "T1",
        kind: "task",
        status: "done",
        title: "数据检索",
        deps: [],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        updatedAt: "2026-12-23T05:05:00Z",
      },
      {
        id: "T2",
        kind: "task",
        status: "running",
        title: "差异分析",
        deps: ["T1"],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        updatedAt: "2026-12-23T05:09:00Z",
      },
    ],
    members: [
      {
        memberId: "scout",
        displayName: "数据侦察",
        roleSummary: "检索 GEO 数据集",
        brief: "收集并核查公开单细胞数据",
        capabilities: { exec: false, egress: false },
        ephemeral: true,
        status: "done",
        currentTicketId: "T1",
        spawnedAt: "2026-12-23T05:01:00Z",
        updatedAt: "2026-12-23T05:05:00Z",
      },
      {
        memberId: "analyst",
        displayName: "差异分析员",
        roleSummary: "运行差异基因与通路富集",
        brief: "完成聚类与差异分析",
        capabilities: { exec: false, egress: false },
        ephemeral: true,
        status: "working",
        currentTicketId: "T2",
        spawnedAt: "2026-12-23T05:06:00Z",
        updatedAt: "2026-12-23T05:09:00Z",
      },
    ],
    boardPosts: [],
    ...overrides,
  };
}

describe("Item #573-T5 Right Inspector 5-Tab Integration", () => {
  test("summarizeInspectorSwarmBadge computes live count, idle, completed, and guards terminal all-done plans", () => {
    const empty = summarizeInspectorSwarmBadge([], true);
    expect(empty.hasPlan).toBe(false);
    expect(empty.isLive).toBe(false);
    expect(empty.badgeCount).toBeUndefined();
    expect(empty.statusText).toBe("待命");

    const live = summarizeInspectorSwarmBadge([makePlan()], true);
    expect(live.hasPlan).toBe(true);
    expect(live.isLive).toBe(true);
    expect(live.badgeCount).toBe(1);
    expect(live.tone).toBe("working");
    expect(live.progressText).toContain("1/2");

    // Defensive check: legacy stale SQLite plan with status="active" but all members done & 0 active tickets
    const staleTerminal = makePlan({
      status: "active",
      tickets: [
        { ...makePlan().tickets[0]!, status: "ready" },
        { ...makePlan().tickets[1]!, status: "pending" },
      ],
      members: [
        { ...makePlan().members![0]!, status: "done" },
        { ...makePlan().members![1]!, status: "done" },
      ],
    });
    const guarded = summarizeInspectorSwarmBadge([staleTerminal], true);
    expect(guarded.isLive).toBe(false);
    expect(guarded.badgeCount).toBeUndefined();
    expect(guarded.tone).toBe("ok");
    expect(guarded.statusText).toBe("已完成");

    const completed = summarizeInspectorSwarmBadge([makePlan({ status: "completed" })], false);
    expect(completed.isLive).toBe(false);
    expect(completed.badgeCount).toBeUndefined();
    expect(completed.tone).toBe("ok");
    expect(completed.statusText).toBe("Completed");
  });

  test("memory proposal selectors strictly scope pending items by session and recent accepted items by session/project", () => {
    const proposals: readonly MemoryProposal[] = [
      { id: "p1", sourcePath: "s1", sourceSessionId: "sess-a", sourceProjectCwd: "/research/proj-a", title: "线粒体过滤阈值", summary: "max_mt_pct=12%", suggestedScope: "project", status: "pending" },
      { id: "p2", sourcePath: "s2", sourceSessionId: "sess-a", sourceProjectCwd: "/research/proj-a", title: "双基准默认开启", summary: "同时跑 Harmony 与 scVI", suggestedScope: "global", status: "accepted" },
      { id: "p3", sourcePath: "s3", sourceSessionId: "sess-a", sourceProjectCwd: "/research/proj-a", title: "已忽略建议", summary: "不需要", suggestedScope: "project", status: "dismissed" },
      { id: "p4", sourcePath: "s4", sourceSessionId: "sess-b", sourceProjectCwd: "/research/proj-b", title: "其他会话提案", summary: "应屏蔽", suggestedScope: "project", status: "pending" },
    ];
    const items: readonly MemoryItem[] = [
      { id: "m1", scope: "project", projectCwd: "/research/proj-a", title: "批次校正规范", content: "batch 列纳入协变量", updatedAt: 200 },
      { id: "m2", scope: "global", title: "绘图字体规范", content: "Nature 图使用 Arial 6pt", updatedAt: 500 },
    ];

    expect(filterPendingMemoryProposalsForSession(proposals, { sessionId: "sess-a" }).map((p) => p.id)).toEqual(["p1"]);
    expect(filterPendingMemoryProposalsForSession(proposals, { sessionId: null })).toEqual([]);
    const recentSession = selectScopedRecentAcceptedMemories({
      sessionId: "sess-a",
      activeProjectCwd: "/research/proj-a",
      scope: "session",
      memoryItems: items,
      memoryProposals: proposals,
      sessionAcceptedIds: ["m2"],
      limit: 5,
    });
    expect(recentSession.map((r) => r.title)).toEqual(["绘图字体规范", "双基准默认开启"]);
    expect(recentSession[0]!.scope).toBe("global");
    expect(recentSession[1]!.scope).toBe("global");
  });

  test("shellStr provides concise 2-character Chinese and English labels for all 6 tabs", () => {
    setLanguage("zh");
    try {
      expect([
        shellStr("inspector.tabOverview"),
        shellStr("inspector.tabSwarm"),
        shellStr("inspector.tabLinks"),
        shellStr("inspector.tabFiles"),
        shellStr("inspector.tabCompute"),
        shellStr("inspector.tabLedger"),
      ]).toEqual(["总览", "蜂群", "关联", "文件", "算力", "账本"]);
      expect(shellStr("inspector.swarmExpandSplit")).toBe("分屏展开");
      expect(shellStr("inspector.hiddenFilesShort")).toBe("隐藏");

      setLanguage("en");
      expect(shellStr("inspector.tabSwarm")).toBe("Swarm");
      expect(shellStr("inspector.tabLedger")).toBe("Ledger");
      expect(shellStr("inspector.swarmExpandSplit")).toBe("Split View");
    } finally {
      setLanguage("zh");
    }
  });

  test("6-tab switcher fits on a single row, Swarm tab shows split button, and Links tab accepts edited memory proposal with instant recent-memory echo", async () => {
    const app = await open(SHELL_HARNESS, {
      width: 960,
      height: 760,
      platform: "macos",
      host: {
        params: { standaloneInspectorMode: "conversation", withHiddenFiles: true },
      },
    });

    // 1. All 6 tabs render on a single horizontal row without overlap
    const tabIds = [
      "id:inspector-tab-overview",
      "id:inspector-tab-swarm",
      "id:inspector-tab-links",
      "id:inspector-tab-files",
      "id:inspector-tab-compute",
      "id:inspector-tab-ledger",
    ];
    const layouts = tabIds.map((id) => {
      expect(app.shows(id)).toBe(true);
      return app.layout(id)!;
    });
    for (let i = 1; i < layouts.length; i += 1) {
      expect(Math.abs(layouts[i]!.y - layouts[0]!.y)).toBeLessThanOrEqual(2);
      expect(layouts[i]!.x).toBeGreaterThanOrEqual(layouts[i - 1]!.x + layouts[i - 1]!.width - 1);
    }

    // 2. Hidden files switch sits inline in the files header row (not below the file tree)
    expect(app.shows("id:inspector-hidden-files-row")).toBe(false);
    expect(app.shows("id:inspector-hidden-files-inline")).toBe(true);
    expect(app.shows("id:inspector-hidden-files-count")).toBe(true);
    expect(app.shows("id:inspector-toggle-hidden-files")).toBe(true);

    // 3. Switch to Swarm tab -> compact header + split-expand button + quick launch fallback
    await app.press("id:inspector-tab-swarm");
    await app.waitFor("id:inspector-swarm-tab");
    expect(app.shows("id:inspector-swarm-header")).toBe(true);
    expect(app.shows("id:inspector-swarm-status-chip")).toBe(true);
    expect(app.shows("id:inspector-swarm-expand-split")).toBe(true);
    expect(app.shows("id:inspector-swarm-fallback-launcher")).toBe(true);

    // 4. Switch to Links tab -> pinned Pending Memory Proposals expanded for 1-click accept + inline edit
    await app.press("id:inspector-tab-links");
    await app.waitFor("id:inspector-links-tab");
    expect(app.shows("id:inspector-memory-proposals-section")).toBe(true);
    expect(app.texts("id:inspector-memory-proposals-badge").join("")).toBe("1");
    expect(app.shows("id:proposal-accept-project-prop-1")).toBe(true);
    expect(app.shows("id:proposal-accept-global-prop-1")).toBe(true);
    expect(app.shows("id:proposal-dismiss-prop-1")).toBe(true);

    // Inline edit title & accept to project -> immediately echoes under "近期已采纳记忆"
    await app.press("id:proposal-edit-prop-1");
    await app.waitFor("id:proposal-title-input-prop-1");
    await app.clear("id:proposal-title-input-prop-1");
    await app.type("id:proposal-title-input-prop-1", "scVI 潜空间基准 v2");
    await app.press("id:proposal-accept-project-prop-1");

    expect(app.shows("id:inspector-memory-proposals-section")).toBe(false);
    expect(app.texts("id:diag-resolved").join("")).toContain("resolved:prop-1:accept_project:scVI 潜空间基准 v2|");
    expect(app.shows("id:inspector-recent-accepted-memories")).toBe(true);
    expect(app.shows("id:inspector-recent-memory-accepted-prop-1")).toBe(true);
    expect(app.texts("id:inspector-recent-accepted-memories").join(" ")).toContain("scVI 潜空间基准 v2");
    expect(app.texts("id:inspector-recent-memory-scope-accepted-prop-1").join("")).toBe("项目");
  });

  test("Links tab dismisses a memory proposal cleanly and Files tab preserves inline hidden-files switch", async () => {
    const app = await open(SHELL_HARNESS, {
      width: 960,
      height: 760,
      platform: "macos",
      host: {
        params: { standaloneInspectorMode: "conversation", withHiddenFiles: true },
      },
    });

    await app.press("id:inspector-tab-files");
    await app.waitFor("id:inspector-files-tab");
    expect(app.shows("id:inspector-hidden-files-row")).toBe(false);
    expect(app.shows("id:inspector-hidden-files-inline")).toBe(true);
    const filesHeader = app.layout("id:inspector-files-tree-card-header")!;
    const filesToggle = app.layout("id:inspector-toggle-hidden-files")!;
    expect(Math.abs(filesToggle.y - filesHeader.y)).toBeLessThanOrEqual(8);

    await app.press("id:inspector-tab-links");
    await app.waitFor("id:inspector-memory-proposals-section");
    await app.press("id:proposal-dismiss-prop-1");
    expect(app.shows("id:inspector-memory-proposals-section")).toBe(false);
    expect(app.shows("id:inspector-recent-accepted-memories")).toBe(false);
    expect(app.texts("id:diag-resolved").join("")).toContain("resolved:prop-1:dismiss:");
  });

  test("RightInspectorPane supports defaultTab='swarm' backward-compatible entry", async () => {
    const app = await open(WAVE2_HARNESS, {
      width: 1080,
      height: 780,
      platform: "macos",
      host: { params: { defaultTab: "swarm" } },
    });

    await app.waitFor("id:inspector-swarm-tab");
    expect(app.shows("id:inspector-swarm-expand-split")).toBe(true);
  });

  test("regression: summarizeInspectorSwarmBadge never shows fake live dot on settled/blocked plans or false Completed on failed/blind-gate plans, and proposals stay project-scoped", () => {
    const waitingOnly = makePlan({
      status: "active",
      members: [{ ...makePlan().members![0]!, status: "waiting" }],
      tickets: [
        { ...makePlan().tickets[0]!, status: "ready" },
        { ...makePlan().tickets[1]!, status: "pending" },
      ],
    });
    const waitBadge = summarizeInspectorSwarmBadge([waitingOnly], true);
    expect(waitBadge.isLive).toBe(false);
    expect(waitBadge.badgeCount).toBeUndefined();
    expect(waitBadge.tone).toBe("idle");

    const blockedPlan = makePlan({
      status: "blocked",
      members: [{ ...makePlan().members![0]!, status: "failed" }],
      tickets: [{ ...makePlan().tickets[0]!, status: "blocked" }],
    });
    const blockedBadge = summarizeInspectorSwarmBadge([blockedPlan], true);
    expect(blockedBadge.isLive).toBe(false);
    expect(blockedBadge.tone).toBe("err");

    const failedTicketAllDone = makePlan({
      status: "active",
      members: [{ ...makePlan().members![0]!, status: "done" }],
      tickets: [{ ...makePlan().tickets[0]!, status: "failed" }],
    });
    const failedBadge = summarizeInspectorSwarmBadge([failedTicketAllDone], true);
    expect(failedBadge.isLive).toBe(false);
    expect(failedBadge.tone).toBe("err");
    expect(failedBadge.statusText).toBe("阻塞");

    const blindGatePlan = makePlan({
      status: "active",
      members: [{ ...makePlan().members![0]!, status: "done" }],
      tickets: [
        { ...makePlan().tickets[0]!, status: "done" },
        { ...makePlan().tickets[1]!, kind: "blind_review", status: "ready", blindVisibility: "isolated" },
      ],
    });
    const blindBadge = summarizeInspectorSwarmBadge([blindGatePlan], true);
    expect(blindBadge.isLive).toBe(false);
    expect(blindBadge.tone).toBe("idle");
    expect(blindBadge.statusText).toBe("待收口");

    // Project-scoped recent accepted memories strictly exclude other projects and unrelated global history
    const items: readonly MemoryItem[] = [
      { id: "mA", scope: "project", projectCwd: "/research/proj-a/", title: "Proj A Mem", content: "A", updatedAt: 10 },
      { id: "mB", scope: "project", projectCwd: "/research/proj-b", title: "Proj B Mem", content: "B", updatedAt: 20 },
      { id: "mG", scope: "global", title: "Global Mem", content: "G", updatedAt: 30 },
    ];
    expect(
      selectScopedRecentAcceptedMemories({
        sessionId: "sess-a",
        activeProjectCwd: "/research/proj-a",
        scope: "project",
        memoryItems: items,
        limit: 5,
      }).map((m) => m.id),
    ).toEqual(["mA"]);
    expect(
      selectScopedRecentAcceptedMemories({
        sessionId: "sess-b",
        activeProjectCwd: "/research/proj-b/",
        scope: "project",
        memoryItems: items,
        limit: 5,
      }).map((m) => m.id),
    ).toEqual(["mB"]);
  });
});
