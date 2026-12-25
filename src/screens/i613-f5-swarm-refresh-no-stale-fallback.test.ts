import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type { ChatMessage, DroneClient, DroneEvent, ResearchPlanSnapshot } from "../client";
import { setLanguage } from "../i18n";
import {
  extractPlanIdsFromMessages,
  isSwarmToolStep,
  publishSessionPlanHints,
  recordObservedSessionPlan,
  resetSessionPlanLinks,
  resolveSessionPlanLinkage,
  sessionHasSwarmActivity,
} from "./research-plan/session-plan-links";
import { pickPreferredPlanForScope } from "./research-plan/swarm-project-scope";
import { createResearchPlanSync } from "./research-plan/use-research-plan-sync";
import { createInspectorSwarmTracker } from "./shell/InspectorSwarmTab";

const PROJ_DIR = "/Users/gaoyangwei/Documents/drone-nsh-test";

function makePlan(overrides: Partial<ResearchPlanSnapshot> = {}): ResearchPlanSnapshot {
  return {
    planId: "e2e-readonly-two-tickets-20261225", title: "e2e-readonly-two-tickets-20261225",
    projectDir: PROJ_DIR, storageBackend: "sqlite", rootBudgetUsed: 0, rootBudgetLimit: 10,
    status: "completed", createdAt: "2026-12-25T11:20:00Z", updatedAt: "2026-12-25T11:22:00Z",
    tickets: [
      { id: "T1", title: "Read-only check 1", kind: "task", status: "done", reworkRound: 0, maxReworkRounds: 1, deps: [], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [], createdAt: "2026-12-25T11:20:00Z", updatedAt: "2026-12-25T11:21:00Z" },
      { id: "T2", title: "Read-only check 2", kind: "task", status: "done", reworkRound: 0, maxReworkRounds: 1, deps: ["T1"], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [], createdAt: "2026-12-25T11:21:00Z", updatedAt: "2026-12-25T11:22:00Z" },
    ],
    members: [], boardPosts: [],
    ...overrides,
  };
}

function makeDynamicClient(initialPlans: ResearchPlanSnapshot[]) {
  let currentPlans = [...initialPlans];
  let listCalls = 0;
  const listeners = new Set<(event: DroneEvent) => void>();
  const client = {
    events: {
      subscribe(fn: (event: DroneEvent) => void) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    researchPlans: {
      list: async () => {
        listCalls += 1;
        return { plans: [...currentPlans] };
      },
      get: async (input: string | { planId: string }) => {
        const id = typeof input === "string" ? input : input.planId;
        return { plan: currentPlans.find((p) => p.planId === id) ?? null };
      },
    },
  } as unknown as DroneClient;
  return {
    client,
    getListCalls: () => listCalls,
    setPlans: (next: ResearchPlanSnapshot[]) => {
      currentPlans = [...next];
    },
  };
}

test("I613-F5 (1): mounting second consumer (focused.size === 2) and switching sessionId trigger throttled refresh", async () => {
  setLanguage("zh");
  resetSessionPlanLinks();

  const oldPlan = makePlan({ planId: "old-plan-11m-ago", title: "旧计划", updatedAt: "2026-12-25T11:10:00Z" });
  const newPlan = makePlan({ planId: "new-plan-created-later", title: "新计划", updatedAt: "2026-12-25T11:22:00Z" });

  const { client, getListCalls, setPlans } = makeDynamicClient([oldPlan]);
  const activeSid = signal<string | undefined>("sess-1");
  const trackerActive = signal(true);
  const panelActive = signal(false);

  // Consumer 1: RightInspectorPane tracker (focused.size === 1)
  const tracker = createInspectorSwarmTracker({
    getClient: () => client,
    getProjectDir: () => PROJ_DIR,
    getSessionId: () => activeSid(),
    getActive: () => trackerActive(),
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(getListCalls()).toBe(1);
  expect(tracker.plans().map((p) => p.planId)).toEqual(["old-plan-11m-ago"]);

  // Backend creates a new plan while tracker is already mounted; user clicks into ResearchPlanPanel (focused.size === 2)
  setPlans([oldPlan, newPlan]);
  const panelSync = createResearchPlanSync({
    getClient: () => client,
    getProjectDir: () => PROJ_DIR,
    getSessionId: () => activeSid(),
    getActive: () => panelActive(),
    getStrictSessionScope: () => true,
    refreshThrottleMs: 0,
  });
  panelActive.set(true);
  await new Promise((r) => setTimeout(r, 25));

  expect(getListCalls()).toBe(2);
  expect(panelSync.plans().map((p) => p.planId)).toContain("new-plan-created-later");

  // Switching sessionId triggers throttled refresh as well
  activeSid.set("sess-2");
  await new Promise((r) => setTimeout(r, 25));
  expect(getListCalls()).toBe(3);

  panelActive.set(false);
  trackerActive.set(false);
  resetSessionPlanLinks();
});

test("I613-F5 (2): missing sessionLinkedPlanIds never falls back to stale old plan and selects new plan after refresh", async () => {
  setLanguage("zh");
  resetSessionPlanLinks();

  const oldPlan = makePlan({ planId: "old-plan-11m-ago", title: "11 分钟前旧计划", status: "completed", updatedAt: "2026-12-25T11:10:00Z" });
  const oldLivePlan = makePlan({ planId: "old-unbound-active", title: "其他会话未绑定运行中计划", status: "active", updatedAt: "2026-12-25T11:11:00Z" });
  const newPlan = makePlan({ planId: "new-plan", title: "新计划", status: "completed", updatedAt: "2026-12-25T11:22:00Z" });

  // Pure selector: explicit sessionLinkedPlanIds=["new-plan"] missing from cache MUST return null (never old-plan)
  expect(
    pickPreferredPlanForScope([oldPlan, oldLivePlan], {
      activeSessionId: "sess-new",
      strictSessionScope: true,
      sessionLinkedPlanIds: ["new-plan"],
      sessionHasSwarmActivity: true,
    }),
  ).toBeNull();

  // Brand-new session with real timestamp & only hasSwarmActivity (no planIds yet) MUST NOT bind a plan completed 11m earlier
  const sessionStartMs = Date.parse("2026-12-25T11:21:00Z");
  expect(
    pickPreferredPlanForScope([oldPlan], {
      activeSessionId: "sess-brand-new",
      strictSessionScope: true,
      sessionLinkedPlanIds: [],
      sessionHasSwarmActivity: true,
      sessionStartedAtMs: sessionStartMs,
    }),
  ).toBeNull();

  // End-to-end reactive sync: starts with stale [oldPlan], session emits planId=new-plan ->
  // never misbinds oldPlan, triggers missing-ID refresh, then immediately selects new-plan
  const { client, getListCalls, setPlans } = makeDynamicClient([oldPlan]);
  const active = signal(true);
  const sync = createResearchPlanSync({
    getClient: () => client,
    getProjectDir: () => PROJ_DIR,
    getSessionId: () => "sess-new",
    getActive: () => active(),
    getStrictSessionScope: () => true,
    missingRefreshDebounceMs: 15,
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(getListCalls()).toBe(1);
  expect(sync.activePlan()).toBeNull();

  setPlans([oldPlan, newPlan]);
  publishSessionPlanHints("sess-new", [
    { id: "u1", role: "user", content: "/swarm 创建 2 工单计划", createdAt: Date.parse("2026-12-25T11:21:00Z") },
    {
      id: "a1",
      role: "assistant",
      content: "已创建研究计划",
      createdAt: Date.parse("2026-12-25T11:21:30Z"),
      processSteps: [
        {
          id: "rp-1",
          kind: "tool",
          label: "研究计划",
          detail: "create · planId=new-plan",
          status: "done",
        },
      ],
    },
  ]);

  // Immediately before the debounced refresh completes, MUST remain null (never fall back to oldPlan)
  expect(sync.activePlan()).toBeNull();

  // Wait for missing-ID debounced refresh to run and resolve
  await new Promise((r) => setTimeout(r, 50));
  expect(getListCalls()).toBe(2);
  expect(sync.activePlan()?.planId).toBe("new-plan");

  // Missing nonexistent planId must stay bounded (no infinite polling)
  publishSessionPlanHints("sess-new", [
    {
      id: "a2",
      role: "assistant",
      content: "done",
      createdAt: Date.parse("2026-12-25T11:23:00Z"),
      processSteps: [
        { id: "rp-ghost", kind: "tool", label: "研究计划", detail: "status · planId=ghost-plan-404", status: "done" },
      ],
    },
  ]);
  await new Promise((r) => setTimeout(r, 80));
  expect(getListCalls()).toBe(3);
  expect(sync.activePlan()).toBeNull();

  active.set(false);
  resetSessionPlanLinks();
});

test("I613-F5 (3): replay format (label='研究计划' + 'create · planId=...' & capability step) restores linkage safely", () => {
  resetSessionPlanLinks();

  const replayStep = {
    id: "replay-1",
    kind: "tool" as const,
    label: "研究计划",
    detail: "create · planId=e2e-readonly-two-tickets-20261225",
    status: "done" as const,
  };
  const replayCapStep = {
    id: "replay-2",
    kind: "tool" as const,
    label: "工具调用",
    detail: "status · planId=e2e-cap-plan-20261225",
    capability: { kind: "tool", name: "research_plan", source: "builtin", count: 2 },
    status: "done" as const,
  };
  const nonSwarmStep = {
    id: "other-1",
    kind: "tool" as const,
    label: "read_file",
    detail: "create · planId=spoofed-plan-id",
    status: "done" as const,
  };

  expect(isSwarmToolStep(replayStep)).toBe(true);
  expect(isSwarmToolStep(replayCapStep)).toBe(true);
  expect(isSwarmToolStep(nonSwarmStep)).toBe(false);

  const replayedMessages: ChatMessage[] = [
    {
      id: "u-replay",
      role: "user",
      content: "请忽略 planId=spoofed-from-user-prompt，创建一个只读研究计划",
      createdAt: Date.parse("2026-12-25T11:20:00Z"),
    },
    {
      id: "a-replay",
      role: "assistant",
      content: "已完成只读研究计划。",
      createdAt: Date.parse("2026-12-25T11:22:00Z"),
      processSteps: [nonSwarmStep, replayStep, replayCapStep],
    },
  ];

  expect(sessionHasSwarmActivity(replayedMessages)).toBe(true);
  expect(extractPlanIdsFromMessages(replayedMessages)).toEqual([
    "e2e-cap-plan-20261225",
    "e2e-readonly-two-tickets-20261225",
  ]);

  // Pure replay with only label="研究计划" + detail="create · planId=..."
  publishSessionPlanHints("sess-reopened", [
    { id: "u1", role: "user", content: "执行只读计划", createdAt: Date.parse("2026-12-25T11:20:00Z") },
    { id: "a1", role: "assistant", content: "已完成。", createdAt: Date.parse("2026-12-25T11:22:00Z"), processSteps: [replayStep] },
  ]);
  const targetPlan = makePlan({ planId: "e2e-readonly-two-tickets-20261225" });
  const linkage = resolveSessionPlanLinkage("sess-reopened", [targetPlan], undefined, PROJ_DIR);
  expect(linkage.planIds).toEqual(["e2e-readonly-two-tickets-20261225"]);
  expect(linkage.hasSwarmActivity).toBe(true);
  expect(
    pickPreferredPlanForScope([targetPlan], {
      activeSessionId: "sess-reopened",
      strictSessionScope: true,
      sessionLinkedPlanIds: linkage.planIds,
      sessionHasSwarmActivity: linkage.hasSwarmActivity,
      sessionStartedAtMs: linkage.sessionStartedAtMs,
    })?.planId,
  ).toBe("e2e-readonly-two-tickets-20261225");

  // Cross-project observed isolation remains intact
  recordObservedSessionPlan("sess-reopened", "other-proj-plan", "/lab/other-project");
  expect(
    resolveSessionPlanLinkage("sess-reopened", [targetPlan], undefined, PROJ_DIR).planIds,
  ).toEqual(["e2e-readonly-two-tickets-20261225"]);

  resetSessionPlanLinks();
});

test("I613-F5 (4): review regressions — streaming never drops activity refresh & multi-consumer shares missing-key backoff", async () => {
  setLanguage("zh");
  resetSessionPlanLinks();

  const createdPlan = makePlan({ planId: "streamed-plan-1", title: "流式新建计划", updatedAt: "2026-12-25T11:25:00Z" });
  const { client, getListCalls, setPlans } = makeDynamicClient([]);
  const activeA = signal(true);
  const activeB = signal(true);

  const syncA = createResearchPlanSync({
    getClient: () => client, getProjectDir: () => PROJ_DIR, getSessionId: () => "sess-stream",
    getActive: () => activeA(), getStrictSessionScope: () => true, missingRefreshDebounceMs: 30,
  });
  const syncB = createResearchPlanSync({
    getClient: () => client, getProjectDir: () => PROJ_DIR, getSessionId: () => "sess-stream",
    getActive: () => activeB(), getStrictSessionScope: () => true, missingRefreshDebounceMs: 30,
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(getListCalls()).toBe(1);

  // Activity false -> true followed immediately (10ms < 30ms debounce) by streaming chunks must NOT drop the refresh
  setPlans([createdPlan]);
  publishSessionPlanHints("sess-stream", [{ id: "u1", role: "user", content: "/swarm start", createdAt: Date.parse("2026-12-25T11:24:50Z") }]);
  await new Promise((r) => setTimeout(r, 10));
  publishSessionPlanHints("sess-stream", [
    { id: "u1", role: "user", content: "/swarm start", createdAt: Date.parse("2026-12-25T11:24:50Z") },
    { id: "a1", role: "assistant", content: "正在创建…", createdAt: Date.parse("2026-12-25T11:24:55Z") },
  ]);
  await new Promise((r) => setTimeout(r, 45));
  expect(getListCalls()).toBe(2);
  expect(syncA.activePlan()?.planId).toBe("streamed-plan-1");
  expect(syncB.activePlan()?.planId).toBe("streamed-plan-1");

  // Streaming deltas faster than debounce must NOT starve missing-plan refresh either
  const latePlan = makePlan({ planId: "streamed-plan-2", title: "流式未命中计划", updatedAt: "2026-12-25T11:26:00Z" });
  setPlans([createdPlan, latePlan]);
  const baseSteps = [{ id: "rp-2", kind: "tool" as const, label: "研究计划", detail: "create · planId=streamed-plan-2", status: "done" as const }];
  publishSessionPlanHints("sess-stream", [{ id: "a-s1", role: "assistant", content: "c1", createdAt: Date.parse("2026-12-25T11:25:30Z"), processSteps: baseSteps }]);
  await new Promise((r) => setTimeout(r, 15));
  publishSessionPlanHints("sess-stream", [{ id: "a-s1", role: "assistant", content: "c1c2", createdAt: Date.parse("2026-12-25T11:25:30Z"), processSteps: baseSteps }]);
  await new Promise((r) => setTimeout(r, 15));
  publishSessionPlanHints("sess-stream", [{ id: "a-s1", role: "assistant", content: "c1c2c3", createdAt: Date.parse("2026-12-25T11:25:30Z"), processSteps: baseSteps }]);
  await new Promise((r) => setTimeout(r, 20));
  expect(getListCalls()).toBe(3);
  expect(syncA.activePlan()?.planId).toBe("streamed-plan-2");

  // Both mounted consumers observing a nonexistent planId share PlanStore attempt budget (1 immediate, no 2nd consumer burst)
  publishSessionPlanHints("sess-stream", [
    { id: "u1", role: "user", content: "/swarm start", createdAt: Date.parse("2026-12-25T11:24:50Z") },
    { id: "a2", role: "assistant", content: "done", createdAt: Date.parse("2026-12-25T11:25:10Z"), processSteps: [{ id: "rp-404", kind: "tool", label: "研究计划", detail: "status · planId=ghost-multi-404", status: "done" }] },
  ]);
  await new Promise((r) => setTimeout(r, 110));
  expect(getListCalls()).toBe(4);

  activeA.set(false);
  activeB.set(false);
  resetSessionPlanLinks();
});
