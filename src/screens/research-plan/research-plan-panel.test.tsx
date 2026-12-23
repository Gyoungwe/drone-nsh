import { expect, open, test } from "nsh/test";
import {
  createResearchPlanRpcApi,
  isBlindDraftIsolated,
  isResearchPlanMethodNotFound,
  isResearchPlanUpdatedEvent,
  normalizeResearchPlanSnapshot,
  parseResearchPlanUpdatedEvent,
  type ResearchPlanSnapshot,
  type ResearchTicketSnapshot,
} from "../../client";
import {
  buildParamCardRows,
  computeDagLayers,
  computeInvalidationImpact,
  formatBudgetCompact,
  formatExcerptPointer,
  mergePlanUpdate,
  reconcilePlanRefresh,
  shortSha,
  truncateText,
} from "./research-plan-helpers";

const HARNESS = "../../../tests/harnesses/screens/research-plan/__research_plan_harness__.tsx";
const SHA_A = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

function makeTicket(overrides: Partial<ResearchTicketSnapshot> & Pick<ResearchTicketSnapshot, "id">): ResearchTicketSnapshot {
  return {
    title: overrides.id,
    kind: "task",
    status: "done",
    deps: [],
    artifactDigests: [],
    reworkRound: 0,
    maxReworkRounds: 2,
    blindVisibility: "revealed",
    tainted: false,
    taintSources: [],
    updatedAt: "2026-12-16T10:00:00Z",
    ...overrides,
  };
}

function makePlanForUnitTest(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "plan-unit-1",
    title: "Unit DAG Plan",
    projectDir: "/lab/pbmc",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 100_000,
    rootBudgetUsed: 25_000,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:10:00Z",
    tickets: [
      makeTicket({ id: "T1", title: "Extract", tainted: true }),
      makeTicket({ id: "T2", title: "Local KB" }),
      makeTicket({ id: "T3", kind: "param_card", title: "Param Card", deps: ["T1", "T2"] }),
      makeTicket({ id: "T4", status: "invalidated", title: "Compute", deps: ["T3"], invalidatedBy: "T3", reworkRound: 1 }),
      makeTicket({ id: "T5", kind: "blind_review", status: "running", title: "Blind Review", deps: ["T4"], blindVisibility: "isolated" }),
      makeTicket({ id: "T_SIDE", status: "done", title: "Unaffected Side Branch", deps: [] }),
    ],
    ...overrides,
  };
}

test("createResearchPlanRpcApi matches Drone host protocol, unwraps results & degrades on legacy hosts", async () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const hostPlan = makePlanForUnitTest({ status: "blocked" });
  const api = createResearchPlanRpcApi(async (method, args) => {
    calls.push({ method, args });
    if (method === "researchPlans.list") return { plans: [hostPlan] } as never;
    if (method === "researchPlans.get") return { plan: hostPlan } as never;
    throw new Error("unexpected");
  });

  const listed = await api.listResearchPlans({ projectDir: "   " });
  expect(listed.length).toBe(1);
  expect(listed[0]!.status).toBe("blocked");
  expect(calls[0]).toEqual({ method: "researchPlans.list", args: [] });

  const fetched = await api.getResearchPlan("plan-unit-1");
  expect(fetched?.planId).toBe("plan-unit-1");
  expect(calls[1]).toEqual({ method: "researchPlans.get", args: [{ planId: "plan-unit-1" }] });

  const legacyApi = createResearchPlanRpcApi(async () => {
    throw Object.assign(new Error("Unknown RPC method"), { code: "METHOD_NOT_FOUND" });
  });
  expect(isResearchPlanMethodNotFound({ code: "-32601" })).toBe(true);
  expect(isResearchPlanMethodNotFound({ code: "METHOD_NOT_FOUND" })).toBe(true);
  expect(await legacyApi.listResearchPlans()).toEqual([]);
  expect(await legacyApi.getResearchPlan("plan-1")).toBe(null);

  const parsedEvent = parseResearchPlanUpdatedEvent({
    type: "researchPlan.updated",
    planId: hostPlan.planId,
    plan: hostPlan,
  });
  expect(parsedEvent?.planId).toBe("plan-unit-1");
  expect(isResearchPlanUpdatedEvent({ type: "other" })).toBe(false);
});

test("blind-review redaction strips all draft fields for isolated non-done tickets of any kind", () => {
  const raw = {
    planId: "plan-blind",
    title: "Blind Plan",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetUsed: 10,
    rootBudgetLimit: 100,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:05:00Z",
    tickets: [
      {
        id: "B1",
        title: "Isolated running task",
        kind: "task",
        status: "running",
        deps: [],
        blindVisibility: "isolated",
        tainted: false,
        taintSources: ["secret-source"],
        artifactDigests: [{ path: "drafts/secret.md", sha256: SHA_A }],
        summary: "SECRET_SUMMARY",
        retryReason: "SECRET_RETRY",
        blockerReason: "SECRET_BLOCKER",
        childSessionId: "secret-child",
        pendingParamCard: { cardId: "c1", studyId: "s1", parameters: { k: 1 }, excerptPointers: [] },
        updatedAt: "2026-12-16T10:05:00Z",
      },
      {
        id: "B2",
        title: "Completed isolated review",
        kind: "blind_review",
        status: "done",
        deps: [],
        blindVisibility: "isolated",
        tainted: false,
        taintSources: [],
        artifactDigests: [{ path: "reviews/final.md", sha256: SHA_A }],
        summary: "REVEALED_AFTER_DONE",
        childSessionId: "child-b2",
        updatedAt: "2026-12-16T10:05:00Z",
      },
    ],
  };

  const normalized = normalizeResearchPlanSnapshot(raw)!;
  const b1 = normalized.tickets[0]!;
  expect(isBlindDraftIsolated(b1)).toBe(true);
  expect(b1.summary).toBeUndefined();
  expect(b1.retryReason).toBeUndefined();
  expect(b1.blockerReason).toBeUndefined();
  expect(b1.childSessionId).toBeUndefined();
  expect(b1.pendingParamCard).toBeUndefined();
  expect(b1.artifactDigests).toEqual([]);
  expect(b1.taintSources).toEqual([]);

  const b2 = normalized.tickets[1]!;
  expect(isBlindDraftIsolated(b2)).toBe(false);
  expect(b2.summary).toBe("REVEALED_AFTER_DONE");
  expect(b2.childSessionId).toBe("child-b2");
  expect(b2.artifactDigests.length).toBe(1);
});

test("computeDagLayers handles isolated nodes, multi-in-degree convergence, self-loops & cycles without hanging", () => {
  const plan = makePlanForUnitTest();
  const layers = computeDagLayers(plan.tickets);
  expect(layers.map((l) => l.depth)).toEqual([0, 1, 2, 3]);
  expect(layers[0]!.tickets.map((t) => t.id)).toEqual(["T1", "T2", "T_SIDE"]);
  expect(layers[2]!.tickets.map((t) => t.id)).toEqual(["T4"]);

  // Multi-in-degree + self-loop + 3-node cycle
  const cyclic = [
    makeTicket({ id: "ISO", deps: [] }),
    makeTicket({ id: "SELF", deps: ["SELF"] }),
    makeTicket({ id: "C1", deps: ["C3", "ISO"] }),
    makeTicket({ id: "C2", deps: ["C1"] }),
    makeTicket({ id: "C3", deps: ["C2"] }),
    makeTicket({ id: "JOIN", deps: ["ISO", "SELF", "MISSING"] }),
  ];
  const cyclicLayers = computeDagLayers(cyclic);
  const allPlaced = cyclicLayers.flatMap((col) => col.tickets.map((t) => t.id));
  expect(allPlaced.length).toBe(cyclic.length);
  expect(new Set(allPlaced).size).toBe(cyclic.length);

  // Trigger T3 must NOT be counted as preservedDone
  const impact = computeInvalidationImpact(plan.tickets);
  expect(impact.invalidatedIds.has("T4")).toBe(true);
  expect(impact.triggerIds.has("T3")).toBe(true);
  expect(impact.preservedDoneIds.has("T3")).toBe(false);
  expect(impact.preservedDoneIds.has("T1")).toBe(true);
  expect(impact.preservedDoneIds.has("T_SIDE")).toBe(true);
  expect(impact.preservedDoneIds.has("T4")).toBe(false);

  // Isolated blind invalidated ticket must NOT leak invalidatedBy into triggerIds
  const isolatedImpact = computeInvalidationImpact([
    makeTicket({ id: "T_UP", status: "done" }),
    makeTicket({
      id: "T_ISO_INV",
      status: "invalidated",
      blindVisibility: "isolated",
      invalidatedBy: "T_UP",
      deps: [],
    }),
  ]);
  expect(isolatedImpact.invalidatedIds.has("T_ISO_INV")).toBe(true);
  expect(isolatedImpact.triggerIds.has("T_UP")).toBe(false);
  expect(isolatedImpact.preservedDoneIds.has("T_UP")).toBe(true);
});

test("mergePlanUpdate, reconcilePlanRefresh & formatting guards prevent stale overwrite and overflow", () => {
  const newer = makePlanForUnitTest({ title: "NEWER", updatedAt: "2026-12-16T10:20:00Z" });
  const older = makePlanForUnitTest({ title: "OLDER", updatedAt: "2026-12-16T10:05:00Z" });
  expect(mergePlanUpdate([newer], older)[0]!.title).toBe("NEWER");

  // Reconcile must not let an older full refresh overwrite a newer live-pushed snapshot
  const reconciled = reconcilePlanRefresh([newer], [older], new Set([newer.planId]));
  expect(reconciled[0]!.title).toBe("NEWER");

  expect(formatBudgetCompact(68_500, 200_000)).toBe("68.5k / 200.0k");
  expect(formatBudgetCompact(Number.NaN, -5)).toBe("0 / 0");
  expect(shortSha("  abcdef123456  ")).toBe("abcdef12");
  expect(shortSha("   ")).toBe("");
  expect(truncateText("a".repeat(50), 10).length).toBe(10);
  expect(formatExcerptPointer({ path: "papers/pbmc2025.pdf", page: 14, lineStart: 22, lineEnd: 28 }))
    .toBe("pbmc2025.pdf · p.14 · L22-28");

  const rows = buildParamCardRows({
    cardId: "c1",
    studyId: "s1",
    parameters: { resolution: 0.8 },
    excerptPointers: [{ path: "paper.pdf", lineStart: 120, lineEnd: 128 }],
    conventionDiffs: [{ key: "resolution", paperValue: "0.8", localValue: "0.5", rationale: "paper_override" }],
  });
  expect(rows.length).toBe(1);
  expect(rows[0]!.differs).toBe(true);
  expect(rows[0]!.excerptText).toBe("paper.pdf · L120-128");
});

test("ResearchPlanPanel full UI: host protocol, blind redaction, DAG graph, SubagentChildView, stale-guard, reconnect, legacy & unmount cleanup", async () => {
  const app = await open(HARNESS, { width: 1120, height: 820, platform: "macos" });

  await app.waitFor("id:research-plan-summary");
  await app.waitFor("id:swarm-overview-banner");
  const initialText = app.texts().join("\n");
  expect(app.shows("id:research-plan-live-badge")).toBe(false);
  expect(app.shows("id:research-plan-status-chip")).toBe(true);
  expect(initialText).toContain("阻塞");
  for (const jargon of ["SQLite", "JSONL", "tainted", "流水线", "运行时", "管道"]) {
    expect(initialText).not.toContain(jargon);
  }
  expect(initialText).toContain("共 6 项步骤 · 3 项已完成 · 2 项正在推进");
  // Blocked steps are pinned for a decision; finished param cards fold into the completed bar.
  expect(app.shows("id:blocker-card-T6")).toBe(true);
  expect(app.shows("id:param-card-T3")).toBe(false);
  expect(app.shows("id:research-ticket-row-T6")).toBe(true);
  expect(app.shows("id:research-ticket-row-T4")).toBe(false);

  // Blind review isolation: banner shown and NO draft/reason/artifact secret leaks
  expect(app.shows("id:ticket-blind-banner-T5")).toBe(true);
  expect(initialText).toContain("独立核验进行中，全部完成后自动公开结果。");
  expect(initialText).not.toContain("SECRET_UNREVEALED_REVIEW_DRAFT_MUST_NOT_LEAK");
  expect(initialText).not.toContain("SECRET_BLIND_RETRY_REASON_MUST_NOT_LEAK");
  expect(initialText).not.toContain("SECRET_BLIND_BLOCKER_MUST_NOT_LEAK");
  expect(initialText).not.toContain("SECRET_ARTIFACT_MUST_NOT_LEAK");

  // Completed bar expands to the settled steps (done + superseded), still leak-free
  await app.press("id:research-plan-completed-toggle");
  await app.waitFor("id:research-plan-completed-list");
  expect(app.shows("id:research-ticket-row-T4")).toBe(true);
  expect(app.shows("id:research-ticket-row-T1")).toBe(true);
  expect(app.texts().join("\n")).not.toContain("SECRET_");
  await app.press("id:research-plan-completed-toggle");
  await app.waitUntil(() => !app.shows("id:research-plan-completed-list"));

  // Swarm status page (stage flow)
  await app.press("id:rp-tab-graph");
  await app.waitFor("id:research-dependency-graph");
  expect(app.shows("id:dag-node-T4")).toBe(true);

  // Clicking isolated blind node T5 in DAG must NOT expose child-session jump button nor its secrets
  await app.press("id:dag-node-T5");
  expect(app.shows("id:dag-open-session-T5")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("SECRET_");

  // Clicking invalidated node T4 exposes 1-click jump to SubagentChildView and back
  await app.press("id:dag-node-T4");
  expect(app.texts().join("\n")).toContain("参数卡升级至 v2，等待重跑聚类");
  await app.press("id:dag-open-session-T4");
  await app.waitFor("id:research-plan-child-view");
  await app.press("text:← 返回父会话");
  await app.waitFor("id:research-plan-summary");

  // Live delta, a stale (older) delta and a reconnect all keep the newest snapshot on screen
  await app.press("id:harness-emit-delta");
  await app.waitUntil(() => app.texts().join("\n").includes("第二版"));
  expect(app.texts().join("\n")).not.toContain("JSONL");
  await app.press("id:harness-emit-stale");
  expect(app.texts().join("\n")).toContain("第二版");
  expect(app.texts().join("\n")).not.toContain("STALE_DELTA_MUST_NOT_SHOW");
  await app.press("id:harness-reconnect");
  await app.waitUntil(() => app.texts().join("\n").includes("第三版"));

  // Switching projectDir clears old project plans immediately, rejects old-project pushes,
  // and preserves in-flight live pushes (newer updates & newly created plans) when stale list resolves
  await app.press("id:harness-switch-project-deferred");
  await app.waitFor("id:research-plan-empty");
  expect(app.texts().join("\n")).not.toContain("PBMC scRNA-seq");

  await app.press("id:harness-emit-inflight-pushes");
  await app.waitFor("id:research-plan-summary");
  expect(app.texts().join("\n")).not.toContain("OLD_PROJECT_MUST_NOT_LEAK");
  expect(app.shows("id:research-plan-select-plan-beta-1")).toBe(true);
  expect(app.shows("id:research-plan-select-plan-beta-live")).toBe(true);

  await app.press("id:harness-resolve-deferred-list");
  await app.press("id:research-plan-select-plan-beta-1");
  const afterDeferredList = app.texts().join("\n");
  expect(afterDeferredList).toContain("Beta Primary Plan");
  expect(afterDeferredList).not.toContain("STALE_LIST_MUST_NOT_SHOW");
  expect(app.shows("id:research-plan-select-plan-beta-live")).toBe(true);
  expect(afterDeferredList).not.toContain("OLD_PROJECT_MUST_NOT_LEAK");

  // Direct UI defense-in-depth: unredacted isolated ParameterCardView must hide frozenPlanRef, studyId, domain, cardId & rows
  await app.press("id:harness-show-isolated-param-card");
  await app.waitFor("id:param-card-blind-banner-T_ISO_PARAM");
  expect(app.shows("id:param-card-freeze-badge-T_ISO_PARAM")).toBe(false);
  expect(app.shows("id:param-card-open-session-T_ISO_PARAM")).toBe(false);
  const isolatedParamText = app.texts().join("\n");
  expect(isolatedParamText).toContain("隔离态参数卡标题");
  expect(isolatedParamText).not.toContain("ev-secret-99");
  expect(isolatedParamText).not.toContain("deadbeef");
  expect(isolatedParamText).not.toContain("card-secret-99");
  expect(isolatedParamText).not.toContain("study-secret-99");
  expect(isolatedParamText).not.toContain("domain-secret-99");
  expect(isolatedParamText).not.toContain("secret_param");
  expect(isolatedParamText).not.toContain("secret_paper.pdf");
  expect(isolatedParamText).not.toContain("secret_rationale_99");

  // Legacy host missing researchPlans.* degrades cleanly to empty state
  await app.press("id:harness-switch-legacy");
  await app.waitFor("id:research-plan-empty");
  expect(app.shows("id:research-plan-error")).toBe(false);

  // Unmounting panel cleans up event subscription with zero listener leaks
  await app.press("id:harness-unmount");
  expect(app.texts().join("\n")).toContain("listeners:0");
});
