import { Storage } from "nsh";
import { expect, open, test } from "nsh/test";
import type { ChatMessage, DroneClient, DroneEvent, ResearchPlanSnapshot } from "../client";
import { setLanguage } from "../i18n";
import { PAGE } from "../theme/page";
import {
  extractPlanIdsFromMessages,
  publishSessionPlanHints,
  recordObservedSessionPlan,
  resetSessionPlanLinks,
  resolveSessionPlanLinkage,
  sessionHasSwarmActivity,
} from "./research-plan/session-plan-links";
import { pickPreferredPlanForScope } from "./research-plan/swarm-project-scope";
import { createResearchPlanSync } from "./research-plan/use-research-plan-sync";
import { createInspectorSwarmTracker, summarizeInspectorSwarmBadge } from "./shell/InspectorSwarmTab";
import {
  clampLeftSidebarWidth,
  LEFT_SIDEBAR_WIDTH_KEY,
  loadPersistedPanelWidths,
} from "./shell/layout-persistence";

function makePlan(overrides: Partial<ResearchPlanSnapshot> = {}): ResearchPlanSnapshot {
  return {
    planId: "e2e-readonly-2tickets-20261225",
    title: "e2e-readonly-2tickets-20261225",
    projectDir: "/Users/gaoyangwei/Documents/drone-nsh-test",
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

function makeFakeClient(plans: ResearchPlanSnapshot[]) {
  const listeners = new Set<(event: DroneEvent) => void>();
  const client = {
    events: {
      subscribe(fn: (event: DroneEvent) => void) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    researchPlans: {
      list: async () => ({ plans }),
      get: async (input: string | { planId: string }) => {
        const id = typeof input === "string" ? input : input.planId;
        return { plan: plans.find((p) => p.planId === id) ?? null };
      },
    },
  } as unknown as DroneClient;
  const emit = (event: DroneEvent) => {
    for (const fn of listeners) fn(event);
  };
  return { client, emit };
}

test("I613-F3 (1): legacy storage leftSidebarWidth='200' auto-clamps to safe min width with full Drone brand budget", async () => {
  expect(PAGE.sidebarMin).toBeGreaterThanOrEqual(232);
  expect(clampLeftSidebarWidth(200)).toBe(PAGE.sidebarMin);

  // macOS non-fullscreen budget: 72px traffic lights + 20px horizontal padding + 76px (✦ Drone) + 4px gap + 58px (🔍 + [|])
  const macNonFullscreenMinBudget = 72 + 20 + 76 + 4 + 58;
  expect(PAGE.sidebarMin).toBeGreaterThanOrEqual(macNonFullscreenMinBudget);

  await Storage.setItem(LEFT_SIDEBAR_WIDTH_KEY, "200");
  const loaded = await loadPersistedPanelWidths();
  expect(loaded.left).toBe(PAGE.sidebarMin);
  expect(loaded.left).toBeGreaterThanOrEqual(232);
});

test("I613-F3 (2a): D1_swarm selects completed plan linked via session research_plan tool call even when backend sessionId is missing", async () => {
  setLanguage("zh");
  resetSessionPlanLinks();

  const oldPlan = makePlan({
    planId: "legacy-plan-20261220",
    title: "历史旧计划",
    status: "completed",
    updatedAt: "2026-12-20T09:00:00Z",
    tickets: [makePlan().tickets[0]!],
  });
  const newPlan = makePlan({
    planId: "e2e-readonly-2tickets-20261225",
    title: "e2e-readonly-2tickets-20261225",
    status: "completed",
    updatedAt: "2026-12-25T11:12:00Z",
  });

  const d1Messages: ChatMessage[] = [
    { id: "u1", role: "user", content: "创建一个 2 工单只读研究计划", createdAt: 1 },
    {
      id: "a1",
      role: "assistant",
      content: "已完成计划 `e2e-readonly-2tickets-20261225`（T1/T2 均 done）。",
      createdAt: 2,
      processSteps: [
        {
          id: "step-rp-1",
          kind: "tool",
          label: "research_plan",
          detail: '{"action":"create","planId":"e2e-readonly-2tickets-20261225"}',
          status: "done",
        },
      ],
    },
  ];
  publishSessionPlanHints("sess-d1", d1Messages);

  const extracted = extractPlanIdsFromMessages(d1Messages, [oldPlan.planId, newPlan.planId]);
  expect(extracted).toEqual(["e2e-readonly-2tickets-20261225"]);
  expect(sessionHasSwarmActivity(d1Messages)).toBe(true);

  const { client } = makeFakeClient([oldPlan, newPlan]);
  const tracker = createInspectorSwarmTracker({
    getClient: () => client,
    getProjectDir: () => "/Users/gaoyangwei/Documents/drone-nsh-test",
    getSessionId: () => "sess-d1",
    getActive: () => true,
  });

  await new Promise((r) => setTimeout(r, 20));

  const badge = tracker.badge();
  expect(badge.hasPlan).toBe(true);
  expect(badge.activePlan?.planId).toBe("e2e-readonly-2tickets-20261225");
  expect(badge.statusText).toBe("已完成");
  expect(badge.progressText).toBe("2/2");

  // Ordinary non-swarm session in the same project stays idle and never force-binds historical plans
  const bioMessages: ChatMessage[] = [
    { id: "u2", role: "user", content: "检查当前生信环境路径", createdAt: 3 },
    { id: "a2", role: "assistant", content: "当前 conda 环境正常。", createdAt: 4 },
  ];
  publishSessionPlanHints("sess-bioenv", bioMessages);
  const bioLinkage = resolveSessionPlanLinkage("sess-bioenv", [oldPlan, newPlan], client);
  expect(bioLinkage.planIds).toEqual([]);
  expect(bioLinkage.hasSwarmActivity).toBe(false);

  const bioBadge = summarizeInspectorSwarmBadge([oldPlan, newPlan], true, {
    activeSessionId: "sess-bioenv",
    strictSessionScope: true,
    sessionLinkedPlanIds: bioLinkage.planIds,
    sessionHasSwarmActivity: bioLinkage.hasSwarmActivity,
  });
  expect(bioBadge.hasPlan).toBe(false);
  expect(bioBadge.activePlan).toBeNull();
  expect(bioBadge.statusText).toBe("待命");

  resetSessionPlanLinks();
});

test("I613-F3 (2c): compact ResearchPlanPanel hides blank Select & false empty label on normal session, and auto-selects D1_swarm plan", async () => {
  const app = await open(
    "../../tests/harnesses/screens/research-plan/__i613_f3_swarm_compact_harness__.tsx",
    { width: 420, height: 680, platform: "macos" },
  );
  try {
    // Ordinary non-swarm session in a project with 2 historical plans:
    // no blank unselected combo box, and accurate session-scoped empty label (not "当前项目尚无 Swarm 运行")
    await app.waitFor("id:research-plan-empty");
    expect(app.shows("id:research-plan-current-select")).toBe(false);
    const emptyText = app.texts("id:swarm-empty-project-label").join("\n");
    expect(emptyText).toContain("当前会话尚无 Swarm 运行");
    expect(emptyText).toContain("已有 2 条历史运行");
    expect(emptyText).not.toContain("当前项目「drone-nsh-test」尚无 Swarm 运行");

    // Switch to D1_swarm session (linked via research_plan tool call, missing backend sessionId, completed status):
    // auto-selects e2e-readonly-2tickets-20261225, shows summary + 看板 2 + populated switcher
    await app.press("id:switch-d1");
    await app.waitFor("id:research-plan-summary");
    expect(app.shows("id:research-plan-empty")).toBe(false);
    expect(app.shows("id:research-plan-current-select")).toBe(true);
    expect(app.texts("id:research-plan-summary").join("\n")).toContain("e2e-readonly-2tickets-20261225");
    expect(app.texts("id:rp-tab-board").join(" ")).toContain("2");
  } finally {
    app.dispose();
  }
});

test("I613-F3 (2b): D1_swarm selects unbound completed plan via tool-activity fallback or live researchPlan.updated push", async () => {
  setLanguage("zh");
  resetSessionPlanLinks();

  const oldPlan = makePlan({
    planId: "legacy-plan-20261220",
    title: "旧计划",
    status: "completed",
    updatedAt: "2026-12-20T09:00:00Z",
  });
  const newPlan = makePlan({
    planId: "e2e-readonly-2tickets-20261225",
    title: "新计划",
    status: "completed",
    updatedAt: "2026-12-25T11:12:00Z",
  });

  // Fallback when tool step only records `research_plan` without planId literal in detail
  const toolOnlyMessages: ChatMessage[] = [
    { id: "u1", role: "user", content: "/swarm 核对两项只读检查", createdAt: 1 },
    {
      id: "a1",
      role: "assistant",
      content: "全部步骤已完成。",
      createdAt: 2,
      processSteps: [{ id: "st-1", kind: "tool", label: "research_plan", status: "done" }],
    },
  ];
  publishSessionPlanHints("sess-tool-only", toolOnlyMessages);
  const toolLinkage = resolveSessionPlanLinkage("sess-tool-only", [oldPlan, newPlan]);
  expect(toolLinkage.hasSwarmActivity).toBe(true);
  expect(
    pickPreferredPlanForScope([oldPlan, newPlan], {
      activeSessionId: "sess-tool-only",
      strictSessionScope: true,
      sessionLinkedPlanIds: toolLinkage.planIds,
      sessionHasSwarmActivity: toolLinkage.hasSwarmActivity,
    })?.planId,
  ).toBe("e2e-readonly-2tickets-20261225");

  // Live researchPlan.updated push during active session binds the plan even after it finishes
  const { client, emit } = makeFakeClient([oldPlan]);
  const sync = createResearchPlanSync({
    getClient: () => client,
    getProjectDir: () => "/Users/gaoyangwei/Documents/drone-nsh-test",
    getSessionId: () => "sess-live",
    getStrictSessionScope: () => true,
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(sync.activePlan()).toBeNull();

  emit({
    type: "researchPlan.updated",
    planId: newPlan.planId,
    plan: newPlan,
  } as unknown as DroneEvent);
  await new Promise((r) => setTimeout(r, 10));

  expect(sync.activePlan()?.planId).toBe("e2e-readonly-2tickets-20261225");

  // Never hijack a plan explicitly owned by a different session
  const otherSessionPlan = makePlan({
    planId: "plan-owned-by-other",
    sessionId: "sess-other",
    status: "completed",
    updatedAt: "2026-12-25T12:00:00Z",
  });
  recordObservedSessionPlan("sess-live", otherSessionPlan.planId);
  expect(
    pickPreferredPlanForScope([otherSessionPlan], {
      activeSessionId: "sess-live",
      strictSessionScope: true,
      sessionLinkedPlanIds: [otherSessionPlan.planId],
      sessionHasSwarmActivity: true,
    }),
  ).toBeNull();

  resetSessionPlanLinks();
});

test("I613-F3 (2c): compact ResearchPlanPanel hides blank Select & false empty label on normal session, and auto-selects D1_swarm plan", async () => {
  const app = await open(
    "../../tests/harnesses/screens/research-plan/__i613_f3_swarm_compact_harness__.tsx",
    { width: 420, height: 680, platform: "macos" },
  );
  try {
    // Ordinary non-swarm session in a project with 2 historical plans:
    // no blank unselected combo box, and accurate session-scoped empty label (not "当前项目尚无 Swarm 运行")
    await app.waitFor("id:research-plan-empty");
    expect(app.shows("id:research-plan-current-select")).toBe(false);
    const emptyText = app.texts("id:swarm-empty-project-label").join("\n");
    expect(emptyText).toContain("当前会话尚无 Swarm 运行");
    expect(emptyText).toContain("已有 2 条历史运行");
    expect(emptyText).not.toContain("当前项目「drone-nsh-test」尚无 Swarm 运行");

    // Switch to D1_swarm session (linked via research_plan tool call, missing backend sessionId, completed status):
    // auto-selects e2e-readonly-2tickets-20261225, shows summary + 看板 2 + populated switcher
    await app.press("id:switch-d1");
    await app.waitFor("id:research-plan-summary");
    expect(app.shows("id:research-plan-empty")).toBe(false);
    expect(app.shows("id:research-plan-current-select")).toBe(true);
    expect(app.texts("id:research-plan-summary").join("\n")).toContain("e2e-readonly-2tickets-20261225");
    expect(app.texts("id:rp-tab-board").join(" ")).toContain("2");
  } finally {
    app.dispose();
  }
});
