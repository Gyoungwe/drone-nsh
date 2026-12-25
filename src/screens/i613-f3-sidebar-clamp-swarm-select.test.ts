import { signal, Storage } from "nsh";
import { expect, open, test } from "nsh/test";
import type { ChatMessage, DroneClient, DroneEvent, ResearchPlanSnapshot } from "../client";
import { setLanguage } from "../i18n";
import { PAGE } from "../theme/page";
import {
  canSessionAdoptObservedPlan,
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
    planId: "e2e-readonly-2tickets-20261225", title: "e2e-readonly-2tickets-20261225",
    projectDir: "/Users/gaoyangwei/Documents/drone-nsh-test", storageBackend: "sqlite",
    rootBudgetUsed: 0, rootBudgetLimit: 10, status: "completed",
    createdAt: "2026-12-25T11:10:00Z", updatedAt: "2026-12-25T11:12:00Z",
    tickets: [
      { id: "T1", title: "Read-only check 1", kind: "task", status: "done", reworkRound: 0, maxReworkRounds: 1, deps: [], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [], createdAt: "2026-12-25T11:10:00Z", updatedAt: "2026-12-25T11:11:00Z" },
      { id: "T2", title: "Read-only check 2", kind: "task", status: "done", reworkRound: 0, maxReworkRounds: 1, deps: ["T1"], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [], createdAt: "2026-12-25T11:11:00Z", updatedAt: "2026-12-25T11:12:00Z" },
    ],
    members: [], boardPosts: [],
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

  // Live researchPlan.updated push during active Swarm session binds the plan even after it finishes
  publishSessionPlanHints("sess-live", [
    { id: "u-live", role: "user", content: "/swarm 核对两项只读检查", createdAt: 10 },
  ]);
  const { client, emit } = makeFakeClient([oldPlan]);
  const sync = createResearchPlanSync({
    getClient: () => client,
    getProjectDir: () => "/Users/gaoyangwei/Documents/drone-nsh-test",
    getSessionId: () => "sess-live",
    getStrictSessionScope: () => true,
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(sync.activePlan()?.planId).toBe("legacy-plan-20261220");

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

test("I613-F3 review security & multi-session regressions: no background push hijack, no untrusted text/tool spoofing, no stale latch", async () => {
  setLanguage("zh");
  resetSessionPlanLinks();

  const projDir = "/Users/gaoyangwei/Documents/drone-nsh-test";
  const oldPlan = makePlan({ planId: "legacy-plan-20261220", title: "旧计划", status: "completed", updatedAt: "2026-12-20T09:00:00Z", tickets: [makePlan().tickets[0]!] });
  const newPlan = makePlan({ planId: "e2e-readonly-2tickets-20261225", title: "新计划", status: "completed", updatedAt: "2026-12-25T11:12:00Z" });

  // 1. Untrusted user/assistant prose & non-Swarm tools mentioning planId / 研究计划 / 蜂群 must NOT hijack ordinary sessions
  const spoofedMessages: ChatMessage[] = [
    { id: "u1", role: "user", content: '日志里有 planId: "legacy-plan-20261220" 和 e2e-readonly-2tickets-20261225', createdAt: 1 },
    {
      id: "a1", role: "assistant", content: "已查阅 docs/研究计划.md 中的 e2e-readonly-2tickets-20261225。", createdAt: 2,
      processSteps: [
        { id: "s1", kind: "tool", label: "read_file", detail: '{"path":"docs/研究计划.md","planId":"legacy-plan-20261220"}', status: "done" },
        { id: "s2", kind: "tool", label: "bash", detail: "grep -rn research_plan src/ # 蜂群", status: "done" },
      ],
    },
  ];
  expect(sessionHasSwarmActivity(spoofedMessages)).toBe(false);
  expect(extractPlanIdsFromMessages(spoofedMessages, [oldPlan.planId, newPlan.planId])).toEqual([]);

  // Explicit regex ignores identifier prefix (my_planId) and never swallows trailing sentence punctuation
  const punctSwarm: ChatMessage[] = [
    { id: "u2", role: "user", content: "/swarm check", createdAt: 3 },
    {
      id: "a2", role: "assistant", content: "my_planId: fake-id. planId: e2e-readonly-2tickets-20261225.", createdAt: 4,
      processSteps: [{ id: "s3", kind: "tool", label: "research_plan", detail: '{"action":"status"}', status: "done" }],
    },
  ];
  expect(extractPlanIdsFromMessages(punctSwarm, [newPlan.planId])).toEqual(["e2e-readonly-2tickets-20261225"]);

  // 2. Background unbound researchPlan.updated must NOT pollute ordinary E1_bioenv or unloaded sessions
  publishSessionPlanHints("sess-bioenv", spoofedMessages);
  const activeSid = signal<string | undefined>("sess-bioenv");
  const { client, emit } = makeFakeClient([oldPlan]);
  const tracker = createInspectorSwarmTracker({
    getClient: () => client, getProjectDir: () => projDir, getSessionId: () => activeSid(), getActive: () => true,
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(tracker.badge().hasPlan).toBe(false);
  expect(canSessionAdoptObservedPlan("sess-bioenv", newPlan.planId, client, projDir)).toBe(false);
  expect(canSessionAdoptObservedPlan("sess-unloaded", newPlan.planId, client, projDir)).toBe(false);

  // Unbound active push shows transiently while active, then returns to idle once completed (no stale latch or observed hijack)
  const liveBgPlan = makePlan({ planId: "bg-swarm-plan", status: "active", updatedAt: "2026-12-25T11:30:00Z" });
  emit({ type: "researchPlan.updated", planId: liveBgPlan.planId, plan: liveBgPlan } as unknown as DroneEvent);
  await new Promise((r) => setTimeout(r, 10));
  expect(tracker.badge().activePlan?.planId).toBe("bg-swarm-plan");

  emit({ type: "researchPlan.updated", planId: liveBgPlan.planId, plan: { ...liveBgPlan, status: "completed", updatedAt: "2026-12-25T11:31:00Z" } } as unknown as DroneEvent);
  await new Promise((r) => setTimeout(r, 10));
  expect(tracker.badge().hasPlan).toBe(false);
  expect(tracker.badge().statusText).toBe("待命");

  // 3. Late session hint overrides fallback pick (no stale latch) & manual select keeps badge synced
  publishSessionPlanHints("sess-late", [{ id: "ul", role: "user", content: "/swarm start", createdAt: 5 }]);
  activeSid.set("sess-late");
  await new Promise((r) => setTimeout(r, 10));
  expect(tracker.badge().activePlan?.planId).toBe("bg-swarm-plan");

  publishSessionPlanHints("sess-late", [
    { id: "ul", role: "user", content: "/swarm start", createdAt: 5 },
    { id: "al", role: "assistant", content: "done", createdAt: 6, processSteps: [{ id: "sr", kind: "tool", label: "research_plan", detail: '{"planId":"legacy-plan-20261220"}', status: "done" }] },
  ]);
  expect(tracker.badge().activePlan?.planId).toBe("legacy-plan-20261220");
  expect(tracker.badge().progressText).toBe("1/1");

  // Manual plan switch via tracker.selectedPlanId updates badge immediately & cross-project observed isolation holds
  tracker.selectedPlanId.set("bg-swarm-plan");
  expect(tracker.badge().activePlan?.planId).toBe("bg-swarm-plan");
  expect(tracker.badge().progressText).toBe("2/2");

  recordObservedSessionPlan("sess-xproj", "shared-plan-id", "/lab/project-a");
  expect(resolveSessionPlanLinkage("sess-xproj", [makePlan({ planId: "shared-plan-id", projectDir: "/lab/project-b" })], undefined, "/lab/project-b").planIds).toEqual([]);
  expect(resolveSessionPlanLinkage("sess-xproj", [makePlan({ planId: "shared-plan-id", projectDir: "/lab/project-a" })], undefined, "/lab/project-a").planIds).toEqual(["shared-plan-id"]);

  resetSessionPlanLinks();
});
