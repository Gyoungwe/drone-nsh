import { expect, open, test } from "nsh/test";
import type { ChatMessage, ProcessTraceStep } from "../../client";
import {
  buildProcessSummary,
  extractThinkingTailPreview,
  formatThinkingStepTitle,
  hasMountedProcessCard,
  isGenericThinkingLabel,
  resolveProcessDotTone,
  resolveUnifiedTimerKey,
  shouldSuppressFooterStage,
} from "./process-stream-model";
import { deriveStageSnapshot } from "./turn-phase-model";

const HARNESS =
  "../../../tests/harnesses/screens/conversation/__single_track_thinking_harness__.tsx";

function makeAssistant(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m-a",
    role: "assistant",
    content: "",
    createdAt: 1,
    ...overrides,
  };
}

test("process-stream-model enforces Single Source of Truth, tail preview, unified timerKey, and zero generic noise", () => {
  const thinkingStep: ProcessTraceStep = {
    id: "t-1",
    kind: "thinking",
    label: "思考中",
    detail: "Line 1\n**Line 2**: checking `grants.json`\nLine 3: OpenAlex active",
    status: "running",
  };
  const activeWithSteps = makeAssistant({ processSteps: [thinkingStep] });
  const activeWithoutSteps = makeAssistant({ processSteps: [] });

  // Single Source of Truth: mounted MessageProcessCard suppresses duplicate footer StageProgressCard
  expect(hasMountedProcessCard(activeWithSteps)).toBe(true);
  expect(hasMountedProcessCard(activeWithoutSteps)).toBe(false);
  expect(hasMountedProcessCard(null)).toBe(false);

  const thinkingStage = deriveStageSnapshot({
    running: true,
    activeStage: null,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: activeWithSteps,
    zh: true,
    timerKey: "s1:3",
  });
  expect(shouldSuppressFooterStage(thinkingStage, activeWithSteps)).toBe(true);

  // Cold-start waiting (before first step) and compacting MUST still show in footer
  const coldStartStage = deriveStageSnapshot({
    running: true,
    activeStage: { phase: "running", label: "等待模型响应..." },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
    timerKey: "s1:3",
  });
  expect(shouldSuppressFooterStage(coldStartStage, null)).toBe(false);

  const compactingStage = deriveStageSnapshot({
    running: true,
    activeStage: { phase: "running", label: "整理上下文", rawStage: "compacting" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: activeWithSteps,
    zh: true,
    timerKey: "s1:3",
  });
  expect(shouldSuppressFooterStage(compactingStage, activeWithSteps)).toBe(false);

  // Tail preview keeps the last 2 cleaned lines without raw Markdown
  const preview = extractThinkingTailPreview([thinkingStep]);
  expect(preview).toBe("Line 2: checking grants.json Line 3: OpenAlex active");
  expect(preview).not.toContain("**");
  expect(preview).not.toContain("`");
  expect(extractThinkingTailPreview([{ ...thinkingStep, status: "done" }])).toBeNull();

  // Generic thinking placeholders are stripped so zero "[思考] 思考中" redundancy renders
  expect(isGenericThinkingLabel("思考中")).toBe(true);
  expect(isGenericThinkingLabel("Thinking")).toBe(true);
  expect(formatThinkingStepTitle(thinkingStep)).toBeNull();
  expect(formatThinkingStepTitle({ ...thinkingStep, label: "**核查凭据注入**" })).toBe("核查凭据注入");

  // Unified turnGen timer key takes priority over per-step fallback
  expect(resolveUnifiedTimerKey("sess-1:7", [thinkingStep], false)).toBe("sess-1:7");
  expect(resolveUnifiedTimerKey(undefined, [thinkingStep], false)).toContain("thinking:t-1");

  // Dot tone & completed summary
  expect(resolveProcessDotTone([thinkingStep], true, false)).toBe("thinking");
  expect(resolveProcessDotTone([{ id: "b", kind: "tool", label: "bash", status: "running" }], true, false)).toBe("active");
  expect(resolveProcessDotTone([{ id: "b", kind: "tool", label: "bash", status: "error" }], false, true)).toBe("error");
  expect(resolveProcessDotTone([{ ...thinkingStep, status: "done" }], false, false)).toBe("none");

  const doneSummary = buildProcessSummary(
    [
      { id: "t1", kind: "thinking", label: "思考中", durationMs: 5_000, status: "done" },
      { id: "c1", kind: "tool", label: "bash", status: "done" },
      { id: "c2", kind: "tool", label: "read_file", status: "done" },
    ],
    false,
    true,
  );
  expect(doneSummary).toBe("思考 5.0s · 调用 2 工具");
});

test("UI E2E: Single Source of Truth, zero floating caret & running divider, and 3-state frameless rail flow", async () => {
  const app = await open(HARNESS, { width: 920, height: 780, platform: "macos" });
  await app.waitFor("id:msg-row-m-hist-a1");

  // 1. Cold-start waiting & compacting render footer StageProgressCard before steps arrive
  await app.press("id:st-cold-start");
  await app.waitFor("id:stage-phase-waiting_model");
  expect(app.shows("id:conv-active-stage")).toBe(true);

  await app.press("id:st-compacting");
  await app.waitFor("id:stage-phase-compacting");
  expect(app.shows("id:conv-active-stage")).toBe(true);

  // 2. State 1 (Streaming thinking): MessageProcessCard mounts -> footer StageProgressCard disappears (Single Source of Truth!)
  await app.press("id:st-thinking");
  await app.waitFor("id:msg-process-bar-m-live-1");
  await app.waitUntil(() => !app.shows("id:conv-active-stage"));
  expect(app.shows("id:conv-active-stage")).toBe(false);

  // Frameless outer bar (no heavy box), compact collapsed by default, 1.5px left rail + 1-2 line tail preview + HorizonStreamBar
  const barStyle = app.viewStyle("id:msg-process-bar-m-live-1");
  expect(barStyle?.borderWidths ?? null).toBeNull();
  expect(barStyle?.backgroundColor ?? null).toBeNull();
  const railWidths = app.viewStyle("id:msg-process-rail-m-live-1")?.borderWidths;
  expect(railWidths?.slice(0, 3)).toEqual([0, 0, 0]);
  expect((railWidths?.[3] ?? 0) >= 1).toBe(true);
  expect(app.shows("id:msg-process-steps-m-live-1")).toBe(false);
  expect(app.shows("id:msg-thinking-preview-m-live-1")).toBe(true);
  expect(app.shows("id:msg-process-stream-bar-m-live-1")).toBe(true);
  expect(app.texts("id:msg-thinking-preview-m-live-1").join("")).toContain("checking plugin runtime env injection.");

  // Zero floating streamingCaret (AssistantMarkdown not mounted when content is empty) & zero running bottom divider
  expect(app.shows("id:msg-markdown-m-live-1")).toBe(false);
  const runningBodyStyle = app.viewStyle("id:msg-assistant-body-m-live-1");
  expect(runningBodyStyle?.borderWidths ?? null).toBeNull();
  // Historical non-last assistant message still retains its 1px bottom divider
  expect(app.viewStyle("id:msg-assistant-body-m-hist-a1")?.borderWidths?.[2]).toBe(1);

  // Zero 4x redundant copy ("执行中" / "思考中")
  const state1Texts = app.texts("id:msg-process-bar-m-live-1");
  expect(state1Texts.join("\n")).toContain("深度思考中");
  expect(state1Texts.join("\n")).not.toContain("执行中");
  expect(state1Texts.includes("思考中")).toBe(false);

  // 3. State 2 (Click to expand + thinking & tool interleaved on single 1.5px rail)
  await app.press("id:msg-process-fold-m-live-1");
  await app.waitFor("id:msg-process-steps-m-live-1");
  expect(app.shows("id:msg-thinking-preview-m-live-1")).toBe(false);
  const expandedRailWidths = app.viewStyle("id:msg-process-steps-m-live-1")?.borderWidths;
  expect(expandedRailWidths?.slice(0, 3)).toEqual([0, 0, 0]);
  expect((expandedRailWidths?.[3] ?? 0) >= 1).toBe(true);
  // Expanded thinking stream uses ScrollArea(maxHeight: 240, edgeFade: "bottom", fadeTone: "canvas")
  await app.waitFor("id:msg-thinking-scroll-m-live-1-think-1-fade-bottom");
  const thinkScrollFrame = app.layout("id:msg-thinking-scroll-m-live-1-think-1-frame")!;
  expect(thinkScrollFrame.height).toBeLessThanOrEqual(240);
  expect(app.viewStyle("id:msg-thinking-scroll-m-live-1-think-1-fade-bottom")?.opacity).toBe(1);

  await app.press("id:st-tool");
  await app.wait(40);
  expect(app.shows("id:conv-active-stage")).toBe(false);
  const state2Texts = app.texts("id:msg-process-bar-m-live-1");
  expect(state2Texts.join("\n")).toContain("bash · openalex_cli.py");
  expect(state2Texts.join("\n")).toContain("4.8s");
  expect(state2Texts.join("\n")).not.toContain("执行中");
  expect(state2Texts.includes("思考中")).toBe(false);

  // Collapse back before completion so State 3 auto-converges to 1-line summary
  await app.press("id:msg-process-fold-m-live-1");
  await app.wait(40);
  expect(app.shows("id:msg-process-steps-m-live-1")).toBe(false);

  // 4. State 3 (Completed): HorizonStreamBar & preview unmount, converges to frameless 1-line summary, markdown mounts
  await app.press("id:st-done");
  await app.waitFor("id:msg-markdown-m-live-1");
  expect(app.shows("id:msg-process-stream-bar-m-live-1")).toBe(false);
  expect(app.shows("id:msg-process-rail-m-live-1")).toBe(false);
  expect(app.shows("id:msg-thinking-preview-m-live-1")).toBe(false);
  expect(app.shows("id:msg-process-steps-m-live-1")).toBe(false);
  expect(app.shows("id:conv-active-stage")).toBe(false);
  // Last visible message still suppresses trailing bottom divider
  expect(app.viewStyle("id:msg-assistant-body-m-live-1")?.borderWidths ?? null).toBeNull();

  const foldBox = app.layout("id:msg-process-fold-m-live-1")!;
  expect(foldBox.height).toBeGreaterThanOrEqual(28);
  const state3Texts = app.texts("id:msg-process-bar-m-live-1").join("\n");
  expect(state3Texts).toContain("思考 4.8s · 调用 2 工具");
  expect(state3Texts).not.toContain("执行中");
  expect(state3Texts).not.toContain("已完成");

  // 5. Error step auto-expands and keeps subtle destructive error badge
  await app.press("id:st-error");
  await app.waitFor("id:msg-process-steps-m-err-1");
  expect(app.texts("id:process-status-chip-m-err-1").join("")).toContain("异常");
});
