import { expect, test } from "nsh/test";
import {
  normalizeResearchPlanSnapshot,
  type ResearchPlanSnapshot,
  type ResearchSwarmBoardPostSnapshot,
  type ResearchSwarmMemberSnapshot,
  type ResearchTicketSnapshot,
} from "../../client";
import { reconcilePlanDisplayStatus } from "../../client/research-swarm-normalize";
import { isActiveSwarmPlan, summarizeSwarmPlan, swarmStateLabel } from "./swarm-strings";

function makeTicket(
  overrides: Partial<ResearchTicketSnapshot> & Pick<ResearchTicketSnapshot, "id">,
): ResearchTicketSnapshot {
  return {
    title: overrides.id,
    kind: "task",
    status: "ready",
    deps: [],
    artifactDigests: [],
    reworkRound: 0,
    maxReworkRounds: 2,
    blindVisibility: "revealed",
    tainted: false,
    taintSources: [],
    updatedAt: "2026-12-23T05:12:00.262Z",
    ...overrides,
  };
}

function makeMember(
  overrides: Partial<ResearchSwarmMemberSnapshot> & Pick<ResearchSwarmMemberSnapshot, "memberId">,
): ResearchSwarmMemberSnapshot {
  return {
    displayName: overrides.memberId,
    roleSummary: "ephemeral role",
    brief: "",
    ephemeral: true,
    status: "done",
    capabilities: { exec: true, egress: false },
    spawnedAt: "2026-12-23T05:13:09Z",
    updatedAt: "2026-12-23T05:40:00Z",
    ...overrides,
  };
}

function makePost(
  seq: number,
  overrides: Partial<ResearchSwarmBoardPostSnapshot>,
): ResearchSwarmBoardPostSnapshot {
  return {
    seq,
    authorId: "coordinator",
    targetIds: [],
    kind: "progress",
    text: `post-${seq}`,
    createdAt: "2026-12-23T05:40:00Z",
    ...overrides,
  };
}

/** Mirrors ~/.pi/agent/pi-bots/plans.sqlite row `ih-q3q4-design-2026`. */
function makeIhQ3Q4LegacyPlan(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "ih-q3q4-design-2026",
    title: "婴幼儿血管瘤 Q3-Q4 研究方案设计",
    projectDir: "/Users/gaoyangwei/Documents/Drone/Projects/婴幼儿血管瘤",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 100,
    rootBudgetUsed: 0,
    createdAt: "2026-12-23T05:12:00.262Z",
    updatedAt: "2026-12-23T05:45:00Z",
    tickets: [
      makeTicket({ id: "T1-geo-data-scout", status: "ready", assigneeBotId: "ih-data-scout" }),
      makeTicket({ id: "T2-lit-gap-strategist", status: "ready", assigneeBotId: "ih-lit-strategist" }),
      makeTicket({
        id: "T3-proposal-architect",
        status: "pending",
        deps: ["T1-geo-data-scout", "T2-lit-gap-strategist"],
        assigneeBotId: "ih-protocol-architect",
      }),
    ],
    members: [
      makeMember({
        memberId: "ih-data-scout",
        currentTicketId: "T1-geo-data-scout",
        childSessionId: "01a2a151-4db8",
      }),
      makeMember({
        memberId: "ih-lit-strategist",
        currentTicketId: "T2-lit-gap-strategist",
        childSessionId: "01a2a151-4e7e",
      }),
      makeMember({
        memberId: "ih-protocol-architect",
        currentTicketId: "T3-proposal-architect",
        childSessionId: "01a2a15a-b5d8",
      }),
      makeMember({ memberId: "blind-reviewer" }),
    ],
    boardPosts: [
      makePost(8, { authorId: "ih-data-scout", kind: "handoff", ticketId: "T1-geo-data-scout" }),
      makePost(11, { kind: "decision", text: "4/4 盲审通过正式交付" }),
    ],
    ...overrides,
  };
}

test("ih-q3q4 legacy plan normalizes to completed with 3/3 done tasks and never reports running", () => {
  const raw = makeIhQ3Q4LegacyPlan();
  const normalized = normalizeResearchPlanSnapshot(raw)!;

  expect(normalized.status).toBe("completed");
  expect(normalized.tickets.map((t) => t.status)).toEqual(["done", "done", "done"]);

  const reconciled = reconcilePlanDisplayStatus(raw);
  expect(reconciled.displayStatus).toBe("completed");
  expect(reconciled.plan.status).toBe("completed");

  const summary = summarizeSwarmPlan(raw, true);
  expect(summary.state).toBe("completed");
  expect(summary.total).toBe(3);
  expect(summary.done).toBe(3);
  expect(summary.inProgress).toBe(0);
  expect(swarmStateLabel(summary.state, true)).toBe("已完成");
  expect(isActiveSwarmPlan(raw)).toBe(false);
  expect(isActiveSwarmPlan(normalized)).toBe(false);
});

test("all-done members matching every open plain task reconcile to completed even without a decision post", () => {
  const plan = makeIhQ3Q4LegacyPlan({
    boardPosts: [makePost(8, { authorId: "ih-data-scout", kind: "handoff", ticketId: "T1-geo-data-scout" })],
  });
  const reconciled = reconcilePlanDisplayStatus(plan);
  expect(reconciled.displayStatus).toBe("completed");
  expect(reconciled.plan.tickets.every((t) => t.status === "done")).toBe(true);
  expect(summarizeSwarmPlan(plan, true).done).toBe(3);
  expect(isActiveSwarmPlan(plan)).toBe(false);
});

test("all-done members with a final decision post promote only bound tasks to done (even if posts are unsorted)", () => {
  const plan = makeIhQ3Q4LegacyPlan({
    members: [
      makeMember({ memberId: "ih-data-scout", currentTicketId: "T1-geo-data-scout" }),
      makeMember({ memberId: "ih-lit-strategist", currentTicketId: "T2-lit-gap-strategist" }),
    ],
    boardPosts: [
      makePost(11, { kind: "decision", text: "final decision" }),
      makePost(9, { kind: "progress", text: "older post listed later" }),
    ],
  });
  const reconciled = reconcilePlanDisplayStatus(plan);
  expect(reconciled.displayStatus).toBe("completed");
  expect(reconciled.plan.tickets.map((t) => t.status)).toEqual(["done", "done", "pending"]);
});

test("terminal members downgrade to settled (not running, not completed) when incomplete or mixed", () => {
  // Unbound plain task and no final decision post
  const unbound = makeIhQ3Q4LegacyPlan({
    members: [
      makeMember({ memberId: "ih-data-scout", currentTicketId: "T1-geo-data-scout" }),
    ],
    boardPosts: [makePost(5, { kind: "progress" })],
  });
  const recUnbound = reconcilePlanDisplayStatus(unbound);
  expect(recUnbound.displayStatus).toBe("settled");
  expect(recUnbound.plan.status).toBe("active");
  expect(recUnbound.plan.tickets.map((t) => t.status)).toEqual(["ready", "ready", "pending"]);
  expect(summarizeSwarmPlan(unbound, true).state).toBe("settled");
  expect(swarmStateLabel("settled", true)).toBe("待收口");
  expect(isActiveSwarmPlan(unbound)).toBe(false);

  // Mixed terminal members (done + failed / stopped)
  const mixed = makeIhQ3Q4LegacyPlan({
    members: [
      makeMember({ memberId: "ih-data-scout", status: "done", currentTicketId: "T1-geo-data-scout" }),
      makeMember({ memberId: "ih-lit-strategist", status: "failed", currentTicketId: "T2-lit-gap-strategist" }),
      makeMember({ memberId: "ih-protocol-architect", status: "stopped", currentTicketId: "T3-proposal-architect" }),
    ],
  });
  expect(reconcilePlanDisplayStatus(mixed).displayStatus).toBe("settled");
  expect(summarizeSwarmPlan(mixed, true).state).toBe("settled");
  expect(isActiveSwarmPlan(mixed)).toBe(false);
});

test("reconcilePlanDisplayStatus never bypasses open blind_review, param_card, blocker, or failed/in-flight tickets", () => {
  const withBlindGate = makeIhQ3Q4LegacyPlan({
    tickets: [
      makeTicket({ id: "T1-geo-data-scout", status: "ready" }),
      makeTicket({ id: "T_BLIND", kind: "blind_review", status: "pending", blindVisibility: "isolated" }),
    ],
  });
  const recBlind = reconcilePlanDisplayStatus(withBlindGate);
  expect(recBlind.displayStatus).toBe("settled");
  expect(recBlind.plan.tickets[1]!.status).toBe("pending");

  const withParamCard = makeIhQ3Q4LegacyPlan({
    tickets: [
      makeTicket({ id: "T1-geo-data-scout", status: "ready" }),
      makeTicket({
        id: "T_PARAM",
        kind: "param_card",
        status: "pending",
        pendingParamCard: { cardId: "c1", studyId: "s1", parameters: { k: 1 }, excerptPointers: [] },
      }),
    ],
  });
  expect(reconcilePlanDisplayStatus(withParamCard).displayStatus).toBe("settled");
  expect(summarizeSwarmPlan(withParamCard, true).state).toBe("awaiting_confirmation");

  const withRunningTicket = makeIhQ3Q4LegacyPlan({
    tickets: [
      makeTicket({ id: "T1-geo-data-scout", status: "running" }),
      makeTicket({ id: "T2-lit-gap-strategist", status: "ready" }),
    ],
  });
  expect(reconcilePlanDisplayStatus(withRunningTicket).displayStatus).toBe("active");
  expect(summarizeSwarmPlan(withRunningTicket, true).state).toBe("running");

  const withEmptyTicketsNoDecision = makeIhQ3Q4LegacyPlan({
    tickets: [],
    boardPosts: [makePost(1, { kind: "progress" })],
  });
  expect(reconcilePlanDisplayStatus(withEmptyTicketsNoDecision).displayStatus).toBe("settled");
});

test("summarizeSwarmPlan strictly separates running/claimed/working from ready/pending/parked", () => {
  const waitingOnly = makeIhQ3Q4LegacyPlan({
    members: [makeMember({ memberId: "ih-data-scout", status: "waiting" })],
    tickets: [
      makeTicket({ id: "T1", status: "ready" }),
      makeTicket({ id: "T2", status: "pending" }),
      makeTicket({ id: "T3", status: "parked" }),
    ],
  });
  const waitSummary = summarizeSwarmPlan(waitingOnly, true);
  expect(waitSummary.inProgress).toBe(0);
  expect(waitSummary.state).toBe("settled");

  const workingMember = makeIhQ3Q4LegacyPlan({
    members: [makeMember({ memberId: "ih-data-scout", status: "working" })],
    tickets: [makeTicket({ id: "T1", status: "ready" })],
  });
  const workSummary = summarizeSwarmPlan(workingMember, true);
  expect(workSummary.inProgress).toBe(0);
  expect(workSummary.state).toBe("running");
  expect(isActiveSwarmPlan(workingMember)).toBe(true);

  const claimedTicket = makeIhQ3Q4LegacyPlan({
    members: [],
    tickets: [makeTicket({ id: "T1", status: "claimed" }), makeTicket({ id: "T2", status: "ready" })],
  });
  const claimedSummary = summarizeSwarmPlan(claimedTicket, true);
  expect(claimedSummary.inProgress).toBe(1);
  expect(claimedSummary.state).toBe("running");

  const decomposing = makeIhQ3Q4LegacyPlan({ members: [], tickets: [], boardPosts: [] });
  expect(summarizeSwarmPlan(decomposing, true).state).toBe("running");
  expect(isActiveSwarmPlan(decomposing)).toBe(true);
});

test("reconcilePlanDisplayStatus clears stale running tickets and working members on terminal completed/failed plans", () => {
  const failedWithStaleRunning = makeIhQ3Q4LegacyPlan({
    status: "failed",
    tickets: [makeTicket({ id: "T1", status: "running", assigneeBotId: "bot1" })],
    members: [makeMember({ memberId: "bot1", status: "working", currentTicketId: "T1" })],
  });
  const recFailed = reconcilePlanDisplayStatus(failedWithStaleRunning);
  expect(recFailed.displayStatus).toBe("failed");
  expect(recFailed.plan.tickets[0]?.status).toBe("failed");
  expect(recFailed.plan.members?.[0]?.status).toBe("stopped");
  expect(summarizeSwarmPlan(failedWithStaleRunning, true).state).toBe("blocked");

  const completedWithStaleRunning = makeIhQ3Q4LegacyPlan({
    status: "completed",
    tickets: [makeTicket({ id: "T1", status: "running", assigneeBotId: "bot1" })],
    members: [makeMember({ memberId: "bot1", status: "working", currentTicketId: "T1" })],
  });
  const recDone = reconcilePlanDisplayStatus(completedWithStaleRunning);
  expect(recDone.displayStatus).toBe("completed");
  expect(recDone.plan.tickets[0]?.status).toBe("done");
  expect(recDone.plan.members?.[0]?.status).toBe("done");
});
