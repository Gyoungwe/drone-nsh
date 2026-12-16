import { expect, open, test } from "nsh/test";
import type { ResearchPlanSnapshot, ResearchTicketSnapshot } from "../../client";
import { withSwarmSlashCommand } from "../conversation/composer-slash-helpers";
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
  expect(buildSwarmPrompt("复现实验")).toBe("/swarm 复现实验");
  expect(buildSwarmPrompt("/swarm 已有前缀")).toBe("/swarm 已有前缀");
  expect(SWARM_TEMPLATES.length).toBe(3);
});

test("withSwarmSlashCommand pins /swarm first on cold start and deduplicates backend entry", () => {
  const cold = withSwarmSlashCommand([], true);
  expect(cold.length).toBe(1);
  expect(cold[0]!.name).toBe("swarm");
  expect(cold[0]!.source).toBe("builtin");
  expect(Boolean(cold[0]!.argumentHint?.trim())).toBe(true);

  const merged = withSwarmSlashCommand(
    [
      { name: "compact", description: "Compact", source: "builtin" },
      { name: "swarm", description: "Backend swarm", source: "builtin" },
      { name: "help", description: "Help", source: "builtin" },
    ],
    false,
  );
  expect(merged.map((c) => c.name)).toEqual(["swarm", "compact", "help"]);
  expect(merged[0]!.description).toBe("Backend swarm");
  // Even if backend omits argumentHint, helper guarantees non-empty hint so it never auto-sends
  expect(Boolean(merged[0]!.argumentHint?.trim())).toBe(true);
});

test("Swarm UX components: OverviewBanner, QuickLaunchCard, ActiveSwarmPill, and /swarm slash menu", async () => {
  const app = await open(HARNESS);
  await app.waitFor("id:swarm-ux-harness");

    // 1. SwarmOverviewBanner renders title, status, counts, deduplicated members & launch button
    const initialTexts = app.texts().join("\n");
    expect(initialTexts).toContain("PBMC scRNA-seq");
    expect(initialTexts).toContain("等待参数确认");
    expect(initialTexts).toContain("已完成 2");
    expect(initialTexts).toContain("待确认 1");
    expect(app.shows("id:swarm-member-dragonfly")).toBe(true);
    expect(app.shows("id:swarm-member-beetle")).toBe(true);
    expect(app.shows("id:swarm-member-mantis")).toBe(true);

    await app.press("id:swarm-overview-launch-btn");
    expect(app.texts()).toContain("banner-clicks:1");

    // 2. SwarmQuickLaunchCard: goal input launch + 1-click template chip launch
    await app.type("id:swarm-launch-goal-input", "验证单细胞线粒体过滤阈值");
    await app.press("id:swarm-launch-submit-btn");
    expect(app.texts()).toContain("launched-last:/swarm 验证单细胞线粒体过滤阈值");

    await app.press("id:swarm-template-literature-review");
    const afterTemplate = app.texts().join("\n");
    expect(afterTemplate).toContain("launched-last:/swarm ");
    expect(afterTemplate).toContain("launched-count:2");

    // 3. ActiveSwarmPill: hidden when 0 plans, appears on live active plan event & triggers nav
    expect(app.shows("id:active-swarm-pill")).toBe(false);
    await app.press("id:harness-emit-active-plan");
    await app.waitFor("id:active-swarm-pill");
    const afterPillText = app.texts().join("\n");
    expect(afterPillText).toContain("Swarm");
    expect(afterPillText).toContain("查看研究工单");
    await app.press("id:active-swarm-pill");
    expect(app.texts()).toContain("pill-clicks:1");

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
});
