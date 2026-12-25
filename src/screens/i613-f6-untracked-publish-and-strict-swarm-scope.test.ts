import { effect, signal } from "nsh";
import { expect, test } from "nsh/test";
import {
  publishSessionRecentArtifacts,
  resetSessionRecentArtifacts,
  sessionRecentArtifactsFor,
} from "../app/i576-inspector-wiring";
import type { ChatMessage, ResearchPlanSnapshot } from "../client";
import {
  publishSessionPlanHints,
  recordObservedSessionPlan,
  resetSessionPlanLinks,
  resolveSessionPlanLinkage,
} from "./research-plan/session-plan-links";
import { pickPreferredPlanForScope } from "./research-plan/swarm-project-scope";

const PROJ_DIR = "/Users/gaoyangwei/Documents/drone-nsh-test";

function makePlan(overrides: Partial<ResearchPlanSnapshot> = {}): ResearchPlanSnapshot {
  return {
    planId: "plan-base", title: "Base Plan", projectDir: PROJ_DIR, storageBackend: "sqlite",
    rootBudgetUsed: 0, rootBudgetLimit: 10, status: "active",
    createdAt: "2026-12-25T11:00:00Z", updatedAt: "2026-12-25T11:05:00Z",
    tickets: [{
      id: "T1", title: "Step 1", kind: "task", status: "running", reworkRound: 0, maxReworkRounds: 1,
      deps: [], artifactDigests: [], blindVisibility: "revealed", tainted: false, taintSources: [],
      createdAt: "2026-12-25T11:00:00Z", updatedAt: "2026-12-25T11:05:00Z",
    }],
    members: [], boardPosts: [],
    ...overrides,
  };
}

function makeSessionMessages(planId = "plan-live-1"): ChatMessage[] {
  return [
    { id: "u1", role: "user", content: "/swarm 运行分析并生成报告", createdAt: Date.parse("2026-12-25T12:00:00Z") },
    {
      id: "a1", role: "assistant", content: `已完成，产物路径：${PROJ_DIR}/report.md`,
      createdAt: Date.parse("2026-12-25T12:00:30Z"),
      processSteps: [{ id: "st-1", kind: "tool", label: "研究计划", detail: `create · planId=${planId}`, status: "done" }],
    },
  ];
}

test("I613-F6 (P0): dual-mounted publish effects for the same sessionId never loop and converge writes", () => {
  resetSessionPlanLinks();
  resetSessionRecentArtifacts();

  const sid = "sess-dual-mount";
  // Distinct array references and distinct ChatMessage object instances with identical semantic content
  const msgs1 = signal<readonly ChatMessage[]>(makeSessionMessages("plan-dual-1"));
  const msgs2 = signal<readonly ChatMessage[]>(makeSessionMessages("plan-dual-1"));
  expect(msgs1()).not.toBe(msgs2());

  let publisher1Runs = 0;
  let publisher2Runs = 0;
  let planObserverRuns = 0;
  let artifactObserverRuns = 0;

  const targetPlan = makePlan({ planId: "plan-dual-1" });
  const active = signal(true);

  // Two independent reactive observers subscribed to the published signals
  effect(() => {
    if (!active()) return;
    planObserverRuns += 1;
    resolveSessionPlanLinkage(sid, [targetPlan], undefined, PROJ_DIR);
  });
  effect(() => {
    if (!active()) return;
    artifactObserverRuns += 1;
    sessionRecentArtifactsFor(sid, undefined, PROJ_DIR);
  });

  // Two concurrent publisher effects for the exact same sessionId (keepalive-conversation + Dock tab)
  let caughtError: unknown = null;
  try {
    effect(() => {
      if (!active()) return;
      publisher1Runs += 1;
      const m = msgs1();
      publishSessionRecentArtifacts(sid, m, PROJ_DIR);
      publishSessionPlanHints(sid, m);
      recordObservedSessionPlan(sid, "plan-dual-1", PROJ_DIR);
    });
    effect(() => {
      if (!active()) return;
      publisher2Runs += 1;
      const m = msgs2();
      publishSessionRecentArtifacts(sid, m, PROJ_DIR);
      publishSessionPlanHints(sid, m);
      recordObservedSessionPlan(sid, "plan-dual-1", PROJ_DIR);
    });
  } catch (err) {
    caughtError = err;
  }

  expect(caughtError).toBeNull();
  // Neither publisher subscribes to the signals it writes -> exactly 1 run each
  expect(publisher1Runs).toBe(1);
  expect(publisher2Runs).toBe(1);

  // Pushing a semantically identical new array reference into msgs2 must not re-notify observers
  const planRunsBeforeDup = planObserverRuns;
  const artRunsBeforeDup = artifactObserverRuns;
  msgs2.set(makeSessionMessages("plan-dual-1"));
  expect(publisher1Runs).toBe(1);
  expect(publisher2Runs).toBe(2);
  expect(planObserverRuns).toBe(planRunsBeforeDup);
  expect(artifactObserverRuns).toBe(artRunsBeforeDup);

  // Real content change updates observers once without triggering publisher2
  msgs1.set(makeSessionMessages("plan-dual-2"));
  expect(publisher1Runs).toBe(2);
  expect(publisher2Runs).toBe(2);
  expect(planObserverRuns).toBe(planRunsBeforeDup + 1);
  expect(
    resolveSessionPlanLinkage(sid, [targetPlan, makePlan({ planId: "plan-dual-2" })], undefined, PROJ_DIR).planIds,
  ).toContain("plan-dual-2");

  active.set(false);
  resetSessionPlanLinks();
  resetSessionRecentArtifacts();
});

test("I613-F6 (P1): strictSessionScope ordinary non-swarm session returns null even with unbound active/blocked/zombie plans", () => {
  const baseTicket = makePlan().tickets[0]!;
  const unboundActive = makePlan({ planId: "hist-unbound-active", status: "active", updatedAt: "2026-12-25T11:10:00Z" });
  const unboundBlocked = makePlan({ planId: "hist-unbound-blocked", status: "blocked", updatedAt: "2026-12-25T11:15:00Z" });
  const zombieActiveAllFailed = makePlan({
    planId: "hist-zombie-active", status: "active", updatedAt: "2026-12-25T12:05:00Z",
    tickets: [{ ...baseTicket, id: "T1", status: "failed" }, { ...baseTicket, id: "T2", status: "failed" }],
  });
  const sessionStartMs = Date.parse("2026-12-25T12:00:00Z");

  // Ordinary non-swarm session (false or omitted) MUST strictly return null
  expect(pickPreferredPlanForScope([unboundActive, unboundBlocked, zombieActiveAllFailed], {
    activeSessionId: "sess-ordinary", strictSessionScope: true, sessionLinkedPlanIds: [],
    sessionHasSwarmActivity: false, sessionStartedAtMs: sessionStartMs,
  })).toBeNull();
  expect(pickPreferredPlanForScope([unboundActive, unboundBlocked], {
    activeSessionId: "sess-ordinary-2", strictSessionScope: true,
  })).toBeNull();

  // Real Swarm session with sessionStartedAtMs ignores historical unbound active/blocked plans outside the grace window
  expect(pickPreferredPlanForScope([unboundActive, unboundBlocked], {
    activeSessionId: "sess-swarm-new", strictSessionScope: true, sessionLinkedPlanIds: [],
    sessionHasSwarmActivity: true, sessionStartedAtMs: sessionStartMs,
  })).toBeNull();

  // Real Swarm session prefers a genuinely live unbound plan in-window over a newer zombie active plan (all tickets failed)
  const realLiveInWindow = makePlan({
    planId: "swarm-live-real", status: "active", updatedAt: "2026-12-25T12:01:00Z",
    tickets: [{ ...baseTicket, id: "T1", status: "running" }],
  });
  expect(pickPreferredPlanForScope([zombieActiveAllFailed, realLiveInWindow], {
    activeSessionId: "sess-swarm-live", strictSessionScope: true, sessionLinkedPlanIds: [],
    sessionHasSwarmActivity: true, sessionStartedAtMs: sessionStartMs,
  })?.planId).toBe("swarm-live-real");

  // Explicit sessionId or sessionLinkedPlanIds still selects the session's own plan
  const boundPlan = makePlan({
    planId: "swarm-bound-plan", sessionId: "sess-swarm-bound", status: "completed", updatedAt: "2026-12-25T10:00:00Z",
  });
  expect(pickPreferredPlanForScope([unboundActive, boundPlan], {
    activeSessionId: "sess-swarm-bound", strictSessionScope: true, sessionHasSwarmActivity: false,
  })?.planId).toBe("swarm-bound-plan");
  expect(pickPreferredPlanForScope([unboundActive, unboundBlocked], {
    activeSessionId: "sess-swarm-linked", strictSessionScope: true,
    sessionLinkedPlanIds: ["hist-unbound-active"], sessionHasSwarmActivity: true,
  })?.planId).toBe("hist-unbound-active");

  // Zombie active/blocked plans (including protocol `invalidated` terminal tickets) must NOT leak via unboundNewest fallback
  const zombieInvalidated = makePlan({
    planId: "hist-zombie-invalidated", status: "blocked", updatedAt: "2026-12-25T12:06:00Z",
    tickets: [{ ...baseTicket, id: "T1", status: "done" }, { ...baseTicket, id: "T2", status: "invalidated" }],
  });
  const completedInWindow = makePlan({
    planId: "swarm-completed-in-window", status: "completed", updatedAt: "2026-12-25T12:02:00Z",
    tickets: [{ ...baseTicket, id: "T1", status: "done" }],
  });
  expect(pickPreferredPlanForScope([zombieActiveAllFailed, zombieInvalidated], {
    activeSessionId: "sess-swarm-zombie-only", strictSessionScope: true,
    sessionHasSwarmActivity: true, sessionStartedAtMs: sessionStartMs,
  })).toBeNull();
  expect(pickPreferredPlanForScope([zombieInvalidated, completedInWindow], {
    activeSessionId: "sess-swarm-vs-completed", strictSessionScope: true,
    sessionHasSwarmActivity: true, sessionStartedAtMs: sessionStartMs,
  })?.planId).toBe("swarm-completed-in-window");

  // Empty-ticket decomposing active plan & exact grace boundary (sessionStartMs - 60_000 inclusive, - 60_001 exclusive)
  const atGraceBoundary = makePlan({ planId: "swarm-at-grace", status: "active", updatedAt: "2026-12-25T11:59:00.000Z", tickets: [] });
  const beforeGraceBoundary = makePlan({ planId: "swarm-before-grace", status: "active", updatedAt: "2026-12-25T11:58:59.999Z", tickets: [] });
  const invalidTimestampPlan = makePlan({ planId: "swarm-invalid-ts", status: "active", updatedAt: "not-a-date", tickets: [] });
  expect(pickPreferredPlanForScope([beforeGraceBoundary, invalidTimestampPlan], {
    activeSessionId: "sess-swarm-grace", strictSessionScope: true,
    sessionHasSwarmActivity: true, sessionStartedAtMs: sessionStartMs,
  })).toBeNull();
  expect(pickPreferredPlanForScope([beforeGraceBoundary, atGraceBoundary], {
    activeSessionId: "sess-swarm-grace", strictSessionScope: true,
    sessionHasSwarmActivity: true, sessionStartedAtMs: sessionStartMs,
  })?.planId).toBe("swarm-at-grace");
});
