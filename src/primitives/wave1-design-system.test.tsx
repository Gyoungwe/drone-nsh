import { expect, open, test } from "nsh/test";
import type { AskRequest } from "../client";
import { shouldShowAskCardTitle } from "../screens/conversation/InlineAskCard";
import { goalHeadline, isSlugLikePlanTitle } from "../screens/research-plan/research-plan-receipts";
import { RADIUS } from "../theme";
import { resolvePressableRowActiveStyle } from "./PressableRow";

const WAVE1_HARNESS = "../../tests/harnesses/screens/primitives/__wave1_design_system_harness__.tsx";

test("PressableRow provides +1px press damping by default and omits it for popup triggers", () => {
  const normal = resolvePressableRowActiveStyle({});
  expect(normal?.transform).toEqual([{ translateY: 1 }]);

  const popupTrigger = resolvePressableRowActiveStyle({ disablePressOffset: true });
  expect(popupTrigger?.transform).toBe(undefined);

  const disabled = resolvePressableRowActiveStyle({ disabled: true });
  expect(disabled).toBe(undefined);
  expect(RADIUS.swatch).toBe(2);
});

test("goalHeadline preserves valid plan.title over playbook briefs and falls back only for slugs", () => {
  expect(isSlugLikePlanTitle("基因组挂载")).toBe(false);
  expect(isSlugLikePlanTitle("Genome assembly")).toBe(false);
  expect(isSlugLikePlanTitle("e2e-readonly-2tickets")).toBe(true);
  expect(isSlugLikePlanTitle("")).toBe(true);

  const posts = [
    {
      seq: 1,
      authorId: "coordinator",
      targetIds: [],
      kind: "brief" as const,
      text: "## Built-in Playbook\nLong template instructions...",
      createdAt: "2026-12-25T00:00:00Z",
    },
  ];
  expect(goalHeadline("差异表达双工单只读核验", posts, [])).toBe("差异表达双工单只读核验");
  expect(goalHeadline("e2e-readonly-2tickets", posts, [])).toBe("Built-in Playbook");

  // Security & boundary hardening: strip BiDi override / control / zero-width chars, collapse newlines, cap length
  expect(isSlugLikePlanTitle("\u202E\u200B  ")).toBe(true);
  expect(isSlugLikePlanTitle("e2e-readonly-2tickets\u202E")).toBe(true);
  expect(goalHeadline("e2e-readonly-2tickets\u202E", posts, [])).toBe("Built-in Playbook");
  expect(goalHeadline("  差异表达\n\t\u202E核验\u0007任务  ", posts, [])).toBe("差异表达 核验任务");
  const overlong = "甲".repeat(160);
  const bounded = goalHeadline(overlong, posts, []);
  expect(bounded.length).toBe(120);
  expect(bounded.endsWith("…")).toBe(true);
  expect(goalHeadline("   \u200B  ", [], [])).toBe("");
});

test("ResearchPlanOverviewSection handles all-done, 0/0 empty, and all-failed/blocked states accurately", async () => {
  const app = await open(WAVE1_HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "swarm_done", theme: "light" } },
  });
  await app.waitFor("id:swarm-overview-goal");
  const texts = app.texts().join("\n");
  expect(texts).toContain("差异表达双工单只读核验");
  expect(texts).not.toContain("BUILT-IN PLAYBOOK TEMPLATE");
  expect(app.shows("id:research-plan-ticket-list")).toBe(false);
  expect(texts).not.toContain("当前所有步骤均已执行完毕");
  expect(texts).toContain("2 / 2 项步骤已完成");

  const emptyApp = await open(WAVE1_HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "swarm_empty", theme: "light" } },
  });
  await emptyApp.waitFor("id:research-plan-ticket-list");
  expect(emptyApp.texts().join("\n")).toContain("当前暂无待执行步骤");

  const failedApp = await open(WAVE1_HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "swarm_failed", theme: "light" } },
  });
  await failedApp.waitFor("id:research-plan-ticket-list");
  expect(failedApp.shows("id:research-ticket-row-T1")).toBe(true);
  expect(failedApp.shows("id:research-ticket-row-T2")).toBe(true);
  expect(failedApp.texts().join("\n")).toContain("需处理");
});

test("InlineAskCard skips duplicate title when request.title matches questions[0].prompt", async () => {
  const dupReq: AskRequest = {
    requestId: "ask-dup-1",
    sessionId: "sess-1",
    title: "是否继续执行只读双工单？",
    questions: [{ id: "q1", prompt: "  是否继续执行只读双工单？ ", options: ["继续", "取消"], multiSelect: false }],
  };
  expect(shouldShowAskCardTitle(dupReq)).toBe(false);
  expect(shouldShowAskCardTitle({ ...dupReq, title: "   \u200B  " })).toBe(false);
  expect(shouldShowAskCardTitle({ ...dupReq, title: "是否继续执行只读双工单?" })).toBe(false);
  expect(shouldShowAskCardTitle({ ...dupReq, title: "是否继续执行只读双工单" })).toBe(false);
  expect(
    shouldShowAskCardTitle({
      ...dupReq,
      title: "Confirm Execution?",
      questions: [{ id: "q1", prompt: "confirm   execution", options: ["Yes", "No"], multiSelect: false }],
    }),
  ).toBe(false);
  expect(shouldShowAskCardTitle({ ...dupReq, title: "???" })).toBe(true);
  expect(shouldShowAskCardTitle({ ...dupReq, title: "参数确认" })).toBe(true);
  expect(
    shouldShowAskCardTitle({
      ...dupReq,
      title: "实验参数确认",
      questions: [
        { id: "q1", prompt: "选择物种", options: ["Human", "Mouse"], multiSelect: false },
        { id: "q2", prompt: "选择基因组版本", options: ["GRCh38", "GRCm39"], multiSelect: false },
      ],
    }),
  ).toBe(true);

  const dupApp = await open(WAVE1_HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "ask_dup", theme: "light" } },
  });
  await dupApp.waitFor("id:ask-prompt-q1");
  expect(dupApp.shows("id:ask-card-title")).toBe(false);

  const distinctApp = await open(WAVE1_HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "ask_distinct", theme: "light" } },
  });
  await distinctApp.waitFor("id:ask-card-title");
  expect(distinctApp.shows("id:ask-card-title")).toBe(true);
});

test("Ghost buttons, PressableRow, and ArtifactPreviewHeaderBar icon buttons render cleanly", async () => {
  const app = await open(WAVE1_HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "ghost_icons", theme: "light" } },
  });
  await app.waitFor("id:demo-pressable-row");
  expect(app.shows("id:ghost-rename")).toBe(true);
  expect(app.shows("id:ghost-uninstall")).toBe(true);
  expect(app.shows("id:artifact-preview-copy-path")).toBe(true);
  expect(app.shows("id:artifact-preview-reveal-folder")).toBe(true);
});
