import { expect, open, test } from "nsh/test";
import type { ResearchPlanSnapshot, ResearchTicketSnapshot } from "../../client";
import { applyDraftPrefill, withSwarmSlashCommand } from "../conversation/composer-slash-helpers";
import {
  buildSwarmPrompt,
  isActiveSwarmPlan,
  summarizeSwarmPlan,
  SWARM_TEMPLATES,
} from "./swarm-strings";

const HARNESS = "../../../tests/harnesses/screens/research-plan/__swarm_ux_harness__.tsx";

function makeTicket(
  overrides: Partial<ResearchTicketSnapshot> & Pick<ResearchTicketSnapshot, "id">,
): ResearchTicketSnapshot {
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

function makePlan(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "plan-1",
    title: "Test Swarm Plan",
    projectDir: "/lab/pbmc",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetUsed: 20_000,
    rootBudgetLimit: 100_000,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:10:00Z",
    tickets: [
      makeTicket({ id: "T1", status: "done", assigneeBotId: "literature" }),
      makeTicket({ id: "T2", status: "done", assigneeBotId: "dragonfly" }),
      makeTicket({ id: "T3", status: "running", assigneeBotId: "analysis" }),
      makeTicket({
        id: "T4",
        kind: "param_card",
        status: "running",
        assigneeBotId: "main",
        pendingParamCard: { cardId: "c1", studyId: "s1", parameters: { k: 1 }, excerptPointers: [] },
      }),
      makeTicket({ id: "T5", kind: "blind_review", status: "blocked", assigneeBotId: "review", blindVisibility: "isolated" }),
    ],
    ...overrides,
  };
}

test("swarm-strings helpers summarize progress, deduplicate bot members, and format /swarm prompts", () => {
  const summary = summarizeSwarmPlan(makePlan(), true);
  expect(summary.total).toBe(5);
  expect(summary.done).toBe(2);
  expect(summary.inProgress).toBe(1);
  expect(summary.awaitingConfirmation).toBe(1);
  expect(summary.blocked).toBe(1);
  expect(summary.state).toBe("blocked");

  // literature + dragonfly collapse into one dragonfly member with totalCount=2
  const botIds = summary.members.map((m) => m.botId);
  expect(botIds).toEqual(["dragonfly", "beetle", "bee", "mantis"]);
  expect(summary.members[0]!.totalCount).toBe(2);
  expect(summary.members[0]!.status).toBe("done");
  expect(summary.members[1]!.status).toBe("running");

  expect(isActiveSwarmPlan(makePlan({ status: "active" }))).toBe(true);
  expect(isActiveSwarmPlan(makePlan({ status: "blocked" }))).toBe(true);
  expect(isActiveSwarmPlan(makePlan({ status: "completed" }))).toBe(false);
  expect(isActiveSwarmPlan(makePlan({ status: "failed" }))).toBe(false);

  expect(buildSwarmPrompt("")).toBe("/swarm ");
  expect(buildSwarmPrompt("   ")).toBe("/swarm ");
  expect(buildSwarmPrompt("/swarm")).toBe("/swarm ");
  expect(buildSwarmPrompt("/SWARM   ")).toBe("/swarm ");
  expect(buildSwarmPrompt("复现实验")).toBe("/swarm 复现实验");
  expect(buildSwarmPrompt("/swarm 已有前缀")).toBe("/swarm 已有前缀");
  expect(buildSwarmPrompt("/SWARM   已有前缀  ")).toBe("/swarm 已有前缀");
  expect(buildSwarmPrompt("/swarm-v2")).toBe("/swarm /swarm-v2");
  expect(SWARM_TEMPLATES.length).toBe(3);
});

test("summarizeSwarmPlan accounts for invalidated tickets, enforces blind-draft isolation, and respects failed/blocked plan status", () => {
  const planWithInvalidated = makePlan({
    status: "active",
    tickets: [
      makeTicket({ id: "T1", status: "done", assigneeBotId: "literature" }),
      makeTicket({
        id: "T2",
        kind: "param_card",
        status: "invalidated",
        assigneeBotId: "main",
        pendingParamCard: { cardId: "c-old", studyId: "s1", parameters: { k: 1 }, excerptPointers: [] },
      }),
      makeTicket({
        id: "T3",
        kind: "blocker",
        status: "invalidated",
        assigneeBotId: "analysis",
      }),
      // Isolated blind draft with raw pendingParamCard / blocker kind must not leak attention state
      makeTicket({
        id: "T4",
        kind: "blocker",
        status: "running",
        assigneeBotId: "review",
        blindVisibility: "isolated",
        pendingParamCard: { cardId: "c-secret", studyId: "s1", parameters: { k: 2 }, excerptPointers: [] },
      }),
    ],
  });
  const s = summarizeSwarmPlan(planWithInvalidated, true);
  expect(s.total).toBe(4);
  expect(s.done).toBe(1);
  expect(s.invalidated).toBe(2);
  expect(s.inProgress).toBe(1);
  expect(s.awaitingConfirmation).toBe(0);
  expect(s.blocked).toBe(0);
  expect(s.done + s.inProgress + s.awaitingConfirmation + s.blocked + s.invalidated).toBe(s.total);
  expect(s.state).toBe("running");

  // Explicitly failed plan must not be mislabeled completed even if current tickets are done
  const failedPlan = makePlan({
    status: "failed",
    tickets: [makeTicket({ id: "T1", status: "done", assigneeBotId: "main" })],
  });
  expect(summarizeSwarmPlan(failedPlan, false).state).toBe("blocked");
});

test("withSwarmSlashCommand pins /swarm first, normalizes backend name/prefix, and applyDraftPrefill preserves unsent draft", () => {
  const cold = withSwarmSlashCommand([], true);
  expect(cold.length).toBe(1);
  expect(cold[0]!.name).toBe("swarm");
  expect(cold[0]!.source).toBe("builtin");
  expect(Boolean(cold[0]!.argumentHint?.trim())).toBe(true);

  const merged = withSwarmSlashCommand(
    [
      { name: "compact", description: "Compact", source: "builtin" },
      { name: " /SWARM ", description: "Backend swarm", source: "extension" },
      { name: "swarm", description: "Duplicate swarm", source: "builtin" },
      { name: "help", description: "Help", source: "builtin" },
    ],
    false,
  );
  expect(merged.map((c) => c.name)).toEqual(["swarm", "compact", "help"]);
  expect(merged[0]!.source).toBe("builtin");
  expect(merged[0]!.description).toBe("Backend swarm");
  // Even if backend omits argumentHint, helper guarantees non-empty hint so it never auto-sends
  expect(Boolean(merged[0]!.argumentHint?.trim())).toBe(true);

  // Draft prefill preserves unsent user draft instead of clobbering it
  expect(applyDraftPrefill("", "/swarm ")).toBe("/swarm ");
  expect(applyDraftPrefill("   ", "/swarm ")).toBe("/swarm ");
  expect(applyDraftPrefill("复现 PBMC 质控", "/swarm ")).toBe("/swarm 复现 PBMC 质控");
  expect(applyDraftPrefill("/swarm 已有目标", "/swarm ")).toBe("/swarm 已有目标");
  expect(applyDraftPrefill("/swarm", "/swarm ")).toBe("/swarm ");
  expect(applyDraftPrefill("旧草稿", "/swarm 新目标")).toBe("旧草稿\n/swarm 新目标");
});

test("Swarm UX components: OverviewBanner, QuickLaunchCard, ActiveSwarmPill, and /swarm slash menu", async () => {
  const app = await open(HARNESS);
  await app.waitFor("id:swarm-ux-harness");

    // 1. SwarmOverviewBanner renders title, status, counts, deduplicated members & launch button, without leaking isolated blind draft details
    const initialTexts = app.texts().join("\n");
    expect(initialTexts).toContain("PBMC scRNA-seq");
    expect(initialTexts).toContain("等待参数确认");
    expect(initialTexts).toContain("已完成 2");
    expect(initialTexts).toContain("待确认 1");
    expect(initialTexts).not.toContain("SECRET_BLIND_DRAFT_DO_NOT_LEAK");
    expect(initialTexts).not.toContain("SECRET_BLIND_BLOCKER_DO_NOT_LEAK");
    expect(app.shows("id:swarm-member-dragonfly")).toBe(true);
    expect(app.shows("id:swarm-member-beetle")).toBe(true);
    expect(app.shows("id:swarm-member-mantis")).toBe(true);

    await app.press("id:swarm-overview-launch-btn");
    expect(app.texts()).toContain("banner-clicks:1");

    // 2. SwarmQuickLaunchCard: goal input launch + 1-click template chip launch (template click preserves custom goal)
    await app.type("id:swarm-launch-goal-input", "验证单细胞线粒体过滤阈值");
    await app.press("id:swarm-template-literature-review");
    const afterTemplate = app.texts().join("\n");
    expect(afterTemplate).toContain("launched-last:/swarm ");
    expect(afterTemplate).toContain("launched-count:1");
    // Custom goal typed earlier is still intact and launches cleanly
    await app.press("id:swarm-launch-submit-btn");
    expect(app.texts()).toContain("launched-last:/swarm 验证单细胞线粒体过滤阈值");
    expect(app.texts()).toContain("launched-count:2");

    // 3. ActiveSwarmPill: hidden when 0 plans, appears on live active plan event & triggers nav
    expect(app.shows("id:active-swarm-pill")).toBe(false);
    await app.press("id:harness-emit-active-plan");
    await app.waitFor("id:active-swarm-pill");
    const afterPillText = app.texts().join("\n");
    expect(afterPillText).toContain("Swarm");
    expect(afterPillText).toContain("查看研究工单");
    await app.press("id:active-swarm-pill");
    expect(app.texts()).toContain("pill-clicks:1");

    // 3b. ActiveSwarmPill async race: stale fetch from previous project must NOT leak after switching project
    await app.press("id:harness-start-slow-pbmc");
    await app.waitUntil(() => app.texts().includes("pending-fetches:1"));
    await app.press("id:harness-switch-empty-other");
    await app.waitUntil(() => !app.shows("id:active-swarm-pill"));
    await app.press("id:harness-resolve-stale-fetch");
    await app.waitUntil(() => app.texts().includes("pending-fetches:0"));
    expect(app.shows("id:active-swarm-pill")).toBe(false);

    // 3c. ActiveSwarmPill in-flight refresh must NOT clobber live plan updates arriving before list resolves
    await app.press("id:harness-inflight-live-start");
    await app.waitUntil(() => app.texts().includes("pending-fetches:1"));
    await app.press("id:harness-inflight-live-emit-and-resolve");
    await app.waitUntil(() => app.texts().includes("pending-fetches:0"));
    await app.waitFor("id:active-swarm-pill");
    expect(app.texts().join("\n")).toContain("Spatial Transcriptomics");

    // 3d. Inactive toggle immediately hides pill (zero placeholder)
    await app.press("id:harness-toggle-pill-active");
    await app.waitUntil(() => !app.shows("id:active-swarm-pill"));
    expect(app.shows("id:active-swarm-pill")).toBe(false);
    await app.press("id:harness-toggle-pill-active");

    // 4. Slash menu in ResearchComposer: typing "/" shows /swarm on cold start, selecting fills "/swarm " without sending
    await app.type("id:research-composer-input", "/");
    await app.waitFor("id:composer-commands");
    await app.waitFor("id:slash-swarm");
    await app.press("id:slash-swarm");
    await app.waitUntil(() => !app.shows("id:composer-commands"));
    expect(app.texts()).toContain("composer-submits:0");

    // Typing a goal right after selecting /swarm submits "/swarm <goal>"
    await app.type("id:research-composer-input", "验证目标");
    await app.press("id:composer-submit-btn");
    expect(app.texts()).toContain("composer-submits:1");
    expect(app.texts()).toContain("composer-last:/swarm 验证目标");

    // 5. Draft prefill preserves unsent draft in ResearchComposer instead of wiping it
    await app.type("id:research-composer-input", "保留草稿目标");
    await app.press("id:harness-prefill-swarm");
    await app.press("id:composer-submit-btn");
    expect(app.texts()).toContain("composer-submits:2");
    expect(app.texts()).toContain("composer-last:/swarm 保留草稿目标");

    // 6. Bilingual toggle consistency (zh -> en)
    await app.press("id:harness-toggle-lang");
    await app.waitUntil(() => app.texts().join("\n").includes("Awaiting Confirmation"));
    const enTexts = app.texts().join("\n");
    expect(enTexts).toContain("Swarm Goal");
    expect(enTexts).toContain("Launch Multi-Bot Research Swarm");
    expect(enTexts).toContain("Systematic Literature Review & Evidence Synthesis");
});
