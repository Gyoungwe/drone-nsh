import { expect, open, test } from "nsh/test";
import {
  createResearchPlanRpcApi,
  isResearchPlanMethodNotFound,
  isResearchPlanUpdatedEvent,
  type ResearchPlanSnapshot,
} from "../../client";
import {
  computeDagLayers,
  computeInvalidationImpact,
  formatBudgetCompact,
  formatExcerptPointer,
  mergePlanUpdate,
} from "./research-plan-helpers";

const HARNESS = "../../../tests/harnesses/screens/research-plan/__research_plan_harness__.tsx";
const SHA_A = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

function makePlanForUnitTest(): ResearchPlanSnapshot {
  return {
    planId: "plan-unit-1",
    swarmId: "swarm-unit-1",
    title: "Unit DAG Plan",
    planHash: SHA_A,
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 100_000,
    rootBudgetUsed: 25_000,
    revision: 3,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:10:00Z",
    tickets: [
      {
        ticketId: "T1", planId: "plan-unit-1", kind: "task", status: "done", title: "Extract",
        deps: [], artifactDigests: [], reworkRound: 0, maxReworkRounds: 2,
        blindVisibility: "revealed", tainted: true, createdAt: "2026-12-16T10:00:00Z", updatedAt: "2026-12-16T10:01:00Z",
      },
      {
        ticketId: "T2", planId: "plan-unit-1", kind: "task", status: "done", title: "Local KB",
        deps: [], artifactDigests: [], reworkRound: 0, maxReworkRounds: 2,
        blindVisibility: "revealed", tainted: false, createdAt: "2026-12-16T10:00:00Z", updatedAt: "2026-12-16T10:01:00Z",
      },
      {
        ticketId: "T3", planId: "plan-unit-1", kind: "param_card", status: "done", title: "Param Card",
        deps: ["T1", "T2"], artifactDigests: [], reworkRound: 0, maxReworkRounds: 2,
        blindVisibility: "revealed", tainted: false, createdAt: "2026-12-16T10:02:00Z", updatedAt: "2026-12-16T10:03:00Z",
      },
      {
        ticketId: "T4", planId: "plan-unit-1", kind: "task", status: "invalidated", title: "Compute",
        deps: ["T3"], invalidatedBy: "T3", artifactDigests: [], reworkRound: 1, maxReworkRounds: 2,
        blindVisibility: "revealed", tainted: false, createdAt: "2026-12-16T10:04:00Z", updatedAt: "2026-12-16T10:05:00Z",
      },
      {
        ticketId: "T5", planId: "plan-unit-1", kind: "blind_review", status: "running", title: "Blind Review",
        deps: ["T4"], artifactDigests: [], reworkRound: 0, maxReworkRounds: 2,
        blindVisibility: "isolated", tainted: false, createdAt: "2026-12-16T10:06:00Z", updatedAt: "2026-12-16T10:07:00Z",
      },
    ],
  };
}

test("createResearchPlanRpcApi gracefully degrades on legacy method-not-found errors", async () => {
  const api = createResearchPlanRpcApi(async () => {
    throw Object.assign(new Error("Method not found"), { code: "UNSUPPORTED_METHOD" });
  });
  expect(isResearchPlanMethodNotFound({ code: "-32601" })).toBe(true);
  expect(await api.listResearchPlans()).toEqual([]);
  expect(await api.getResearchPlan("plan-1")).toBe(null);

  const plan = makePlanForUnitTest();
  expect(isResearchPlanUpdatedEvent({ type: "researchPlan.updated", plan })).toBe(true);
  expect(isResearchPlanUpdatedEvent({ type: "other" })).toBe(false);
});

test("computeDagLayers, computeInvalidationImpact, formatters & mergePlanUpdate behave deterministically", () => {
  const plan = makePlanForUnitTest();
  const layers = computeDagLayers(plan.tickets);
  expect(layers.map((l) => l.depth)).toEqual([0, 1, 2, 3]);
  expect(layers[0]!.tickets.map((t) => t.ticketId)).toEqual(["T1", "T2"]);
  expect(layers[2]!.tickets.map((t) => t.ticketId)).toEqual(["T4"]);

  const impact = computeInvalidationImpact(plan.tickets);
  expect(impact.invalidatedIds.has("T4")).toBe(true);
  expect(impact.triggerIds.has("T3")).toBe(true);
  expect(impact.preservedDoneIds.has("T1")).toBe(true);
  expect(impact.preservedDoneIds.has("T2")).toBe(true);
  expect(impact.preservedDoneIds.has("T4")).toBe(false);

  expect(formatBudgetCompact(68_500, 200_000)).toBe("68.5k / 200.0k");
  expect(formatExcerptPointer({ sourcePath: "papers/pbmc2025.pdf", page: 14, lineStart: 22, lineEnd: 28 }))
    .toBe("pbmc2025.pdf · p.14 · L22-28");

  const stale = { ...plan, revision: 1, title: "STALE" };
  expect(mergePlanUpdate([plan], stale)[0]!.title).toBe(plan.title);
  const newer = { ...plan, revision: 4, title: "UPDATED" };
  expect(mergePlanUpdate([plan], newer)[0]!.title).toBe("UPDATED");
});

test("ResearchPlanPanel full UI: summary, param/blocker cards, blind-review redaction, DAG graph, SubagentChildView, live delta, reconnect & legacy fallback", async () => {
  const app = await open(HARNESS, { width: 1120, height: 820, platform: "macos" });

  await app.waitFor("id:research-plan-summary");
  const initialText = app.texts().join("\n");
  expect(initialText).toContain("SQLite WAL");
  expect(initialText).toContain("68.5k / 200.0k");
  expect(initialText).toContain("ev-plan-42");
  expect(initialText).toContain("pbmc2025.pdf · p.14 · L22-28");
  expect(app.shows("id:param-card-T3")).toBe(true);
  expect(app.shows("id:blocker-card-T6")).toBe(true);

  // Blind review isolation: banner shown and unrevealed draft is NEVER leaked
  expect(app.shows("id:ticket-blind-banner-T5")).toBe(true);
  expect(initialText).not.toContain("SECRET_UNREVEALED_REVIEW_DRAFT_MUST_NOT_LEAK");

  // Filter to invalidated tickets only
  await app.press("id:rp-filter-invalidated");
  expect(app.shows("id:research-ticket-row-T4")).toBe(true);
  expect(app.shows("id:research-ticket-row-T1")).toBe(false);

  // Restore all filter and switch to DAG Dependency Graph
  await app.press("id:rp-filter-all");
  await app.press("text:依赖失效图");
  await app.waitFor("id:research-dependency-graph");
  expect(app.shows("id:dag-node-T4")).toBe(true);

  await app.press("id:dag-node-T4");
  expect(app.texts().join("\n")).toContain("T3");

  // 1-click jump from DAG node to coplanar SubagentChildView and back
  await app.press("id:dag-open-session-T4");
  await app.waitFor("id:research-plan-child-view");
  await app.press("text:← 返回父会话");
  await app.waitFor("id:research-plan-summary");

  // Live incremental delta updates storage badge & budget without extra RPC
  await app.press("id:harness-emit-delta");
  const afterDelta = app.texts().join("\n");
  expect(afterDelta).toContain("JSONL");
  expect(afterDelta).toContain("120.0k / 200.0k");

  // Disconnect -> reconnect triggers full snapshot recovery
  await app.press("id:harness-reconnect");
  const afterReconnect = app.texts().join("\n");
  expect(afterReconnect).toContain("150.0k / 200.0k");

  // Legacy host missing researchPlans.* degrades cleanly to empty state
  await app.press("id:harness-switch-legacy");
  await app.waitFor("id:research-plan-empty");
  expect(app.shows("id:research-plan-error")).toBe(false);
});
