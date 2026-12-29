import { expect, open, test } from "nsh/test";
import type {
  AskRequest,
  ChatMessage,
  PermissionRequest,
  SubagentHandoffSnapshot,
} from "../../client";
import { LIGHT_GLASS_PALETTE, WARM_ALABASTER_PALETTE } from "../../theme/tokens";
import { resolveSessionDisplayActivity } from "../../app/session-activity-store";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { resolveVisibleStageSummary } from "../shell/InspectorTaskCard";
import { resolveReceiptSummary } from "./receipt-reducer";
import { formatRunningHeartbeat } from "./stage-heartbeat";
import { recentSteps } from "./turn";
import {
  deriveStageSnapshot,
  deriveTurnPhase,
  humanizeToolName,
  resolveActiveTurnMessage,
  resolveTurnPhaseVisual,
  sameStageSnapshot,
  type TurnPhaseKind,
} from "./turn-phase-model";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const PERM_MCP: PermissionRequest = {
  requestId: "p-1",
  sessionId: "s-1",
  action: "tool",
  subject: "mcp__tooluniverse__pubmed_search",
  risk: "medium",
};

const PERM_BASH: PermissionRequest = {
  requestId: "p-2",
  sessionId: "s-1",
  action: "command",
  subject: "bash: rm -rf tmp/",
  risk: "high",
};

const ASK_REQ: AskRequest = {
  requestId: "a-1",
  sessionId: "s-1",
  title: "确认参考基因组",
  questions: [{ id: "q1", prompt: "选择版本", options: ["GRCh38", "mm10"] }],
};

const RUNNING_BOT: SubagentHandoffSnapshot = {
  childSessionId: "c-1",
  botId: "dragonfly",
  roleName: "文献助手",
  title: "检索综述",
  status: "running",
  summary: "检索中",
  stepCount: 1,
  childMessages: [],
};

function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m-1",
    role: "assistant",
    content: "",
    createdAt: 1,
    ...overrides,
  };
}

test("humanizeToolName cleans MCP identifiers and never leaks raw mcp__ prefixes", () => {
  expect(humanizeToolName("mcp__tooluniverse__pubmed_search")).toEqual({
    displayName: "tooluniverse",
    isMcp: true,
    serverName: "tooluniverse",
  });
  expect(humanizeToolName("mcp:github:list_issues")).toEqual({
    displayName: "github",
    isMcp: true,
    serverName: "github",
  });
  expect(
    humanizeToolName("search", { kind: "mcp", name: "magpie", source: "mcp", count: 1 }),
  ).toEqual({
    displayName: "magpie",
    isMcp: true,
    serverName: "magpie",
  });
  expect(humanizeToolName("bash")).toEqual({
    displayName: "bash",
    isMcp: false,
  });
});

test("deriveTurnPhase enforces strict 8-state priority order and bilingual copy", () => {
  const stuckWaiting = { phase: "running" as const, label: "等待模型响应...", rawStage: "等待模型响应..." };
  const allActiveMsg = makeMsg({
    content: "已经开始回复正文",
    processSteps: [
      { id: "t1", kind: "thinking", label: "思考中", detail: 'I am scrutinizing "D" and "W"...', status: "running" },
      { id: "c1", kind: "tool", label: "bash", status: "running" },
    ],
  });

  // 1. awaiting_approval beats ask_user, compacting, tool, subagent, thinking, streaming
  const p1Zh = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "处理研究任务", rawStage: "compacting" },
    pendingReviews: [ASK_REQ, PERM_MCP],
    activeSubagents: [RUNNING_BOT],
    activeMessage: allActiveMsg,
    zh: true,
  })!;
  expect(p1Zh.kind).toBe("awaiting_approval");
  expect(p1Zh.badge).toBe("等待审批");
  expect(p1Zh.detail).toBe("有 1 项操作待您确认（tooluniverse）");
  expect(p1Zh.detail).not.toContain("mcp__");
  expect(p1Zh.streamActive).toBe(false);

  const p1MultiEn = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [PERM_MCP, PERM_BASH],
    activeSubagents: [],
    activeMessage: null,
    zh: false,
  })!;
  expect(p1MultiEn.kind).toBe("awaiting_approval");
  expect(p1MultiEn.badge).toBe("Approval needed");
  expect(p1MultiEn.detail).toBe("2 actions awaiting your confirmation");
  expect(p1MultiEn.streamActive).toBe(false);

  // 2. awaiting_question beats compacting, tool, subagent, thinking, streaming
  const p2Zh = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "整理上下文", rawStage: "compacting" },
    pendingReviews: [ASK_REQ],
    activeSubagents: [RUNNING_BOT],
    activeMessage: allActiveMsg,
    zh: true,
  })!;
  expect(p2Zh.kind).toBe("awaiting_question");
  expect(p2Zh.badge).toBe("等待回复");
  expect(p2Zh.detail).toBe("助手正在等待您的选择");
  expect(p2Zh.streamActive).toBe(false);

  const p2En = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [ASK_REQ],
    activeSubagents: [],
    activeMessage: null,
    zh: false,
  })!;
  expect(p2En.badge).toBe("Awaiting reply");
  expect(p2En.detail).toBe("Assistant is waiting for your choice");
  expect(p2En.streamActive).toBe(false);

  // 3. compacting beats tool, subagent, thinking, streaming
  const p3Zh = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "处理研究任务", rawStage: "compacting" },
    pendingReviews: [],
    activeSubagents: [RUNNING_BOT],
    activeMessage: allActiveMsg,
    zh: true,
  })!;
  expect(p3Zh.kind).toBe("compacting");
  expect(p3Zh.badge).toBe("整理上下文");
  expect(p3Zh.detail).toBe("正在压缩对话历史…");
  expect(p3Zh.streamActive).toBe(true);

  const p3En = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "Compacting context", rawStage: "compacting" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: false,
  })!;
  expect(p3En.badge).toBe("Compacting context");
  expect(p3En.detail).toBe("Compacting conversation history…");

  // 4. tool_running beats subagent, thinking, streaming (normal tool, MCP tool, parallel tools)
  const p4Bash = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [RUNNING_BOT],
    activeMessage: allActiveMsg,
    zh: true,
  })!;
  expect(p4Bash.kind).toBe("tool_running");
  expect(p4Bash.badge).toBe("执行工具");
  expect(p4Bash.detail).toBe("正在运行 bash");
  expect(p4Bash.streamActive).toBe(true);

  const p4Mcp = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({
      processSteps: [{ id: "m1", kind: "tool", label: "mcp__tooluniverse__get_gene", status: "running" }],
    }),
    zh: true,
  })!;
  expect(p4Mcp.kind).toBe("tool_running");
  expect(p4Mcp.badge).toBe("调用 MCP");
  expect(p4Mcp.detail).toBe("调用 tooluniverse");
  expect(p4Mcp.detail).not.toContain("mcp__");

  const p4ParallelEn = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({
      processSteps: [
        { id: "c1", kind: "tool", label: "bash", status: "running" },
        { id: "c2", kind: "tool", label: "read_file", status: "running" },
        { id: "c3", kind: "tool", label: "grep", status: "running" },
      ],
    }),
    zh: false,
  })!;
  expect(p4ParallelEn.kind).toBe("tool_running");
  expect(p4ParallelEn.badge).toBe("Running tools");
  expect(p4ParallelEn.detail).toBe("Running 3 tools in parallel");

  // 5. subagent_running beats thinking & streaming
  const p5Zh = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [RUNNING_BOT, { ...RUNNING_BOT, childSessionId: "c-2" }],
    activeMessage: makeMsg({
      content: "草稿",
      processSteps: [{ id: "t1", kind: "thinking", label: "思考中", status: "running" }],
    }),
    zh: true,
  })!;
  expect(p5Zh.kind).toBe("subagent_running");
  expect(p5Zh.badge).toBe("子助手协作");
  expect(p5Zh.detail).toBe("2 个子助手正在执行");
  expect(p5Zh.streamActive).toBe(true);

  // 6. thinking beats streaming & stuck "等待模型响应..." stage (screenshot bug regression!)
  const p6Zh = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({
      processSteps: [
        {
          id: "t1",
          kind: "thinking",
          label: "思考中",
          detail: 'I am scrutinizing the enigmatic "D" and "W" prefixes...',
          status: "running",
        },
      ],
    }),
    zh: true,
  })!;
  expect(p6Zh.kind).toBe("thinking");
  expect(p6Zh.badge).toBe("深度思考");
  expect(p6Zh.detail).toContain('I am scrutinizing the enigmatic "D" and "W" prefixes');
  expect(p6Zh.streamActive).toBe(true);

  const p6InlineThink = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "<think>\nChecking differential expression matrix..." }),
    zh: false,
  })!;
  expect(p6InlineThink.kind).toBe("thinking");
  expect(p6InlineThink.badge).toBe("Deep thinking");
  expect(p6InlineThink.detail).toBe("Checking differential expression matrix...");

  // 7. streaming_text beats waiting_model once正文 arrives (even if stuck waiting stage lingers)
  const p7Zh = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "差异表达分析显示 TNF-α 通路显著上调。" }),
    zh: true,
  })!;
  expect(p7Zh.kind).toBe("streaming_text");
  expect(p7Zh.badge).toBe("正在回复");
  expect(p7Zh.detail).toBe("正在撰写回答…");
  expect(p7Zh.streamActive).toBe(true);

  const p7En = deriveTurnPhase({
    running: true,
    activeStage: null,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "<think>done</think>\nFinal answer." }),
    zh: false,
  })!;
  expect(p7En.kind).toBe("streaming_text");
  expect(p7En.badge).toBe("Responding");
  expect(p7En.detail).toBe("Writing response…");

  // 8. waiting_model only when truly idle waiting for model first token / between rounds
  const p8Zh = deriveTurnPhase({
    running: true,
    activeStage: stuckWaiting,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(p8Zh.kind).toBe("waiting_model");
  expect(p8Zh.badge).toBe("连接模型");
  expect(p8Zh.detail).toBe("等待模型响应…");
  expect(p8Zh.streamActive).toBe(true);

  const p8Startup = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "正在启动 Antigravity CLI 并建立会话…" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(p8Startup.kind).toBe("waiting_model");
  expect(p8Startup.detail).toBe("正在启动 Antigravity CLI 并建立会话…");
});

test("resolveActiveTurnMessage & deriveStageSnapshot handle idle, error, done, and new user turns safely", () => {
  const history: readonly ChatMessage[] = [
    makeMsg({ id: "a-old", content: "上一轮回答" }),
    { id: "u-new", role: "user", content: "新一轮提问", createdAt: 2 },
  ];
  expect(resolveActiveTurnMessage(history, null, true)).toBeNull();
  expect(resolveActiveTurnMessage(history, "a-old", true)?.id).toBe("a-old");

  expect(
    deriveStageSnapshot({
      running: false,
      activeStage: null,
      pendingReviews: [PERM_MCP],
      activeSubagents: [],
      activeMessage: null,
      zh: true,
    }),
  ).toBeNull();

  const errSnap = deriveStageSnapshot({
    running: false,
    activeStage: { phase: "error", label: "连接中断" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  });
  expect(errSnap?.phase).toBe("error");
  expect(errSnap?.label).toBe("连接中断");
});

test("resolveTurnPhaseVisual uses only warm palette tokens with zero cold blue across both presets", () => {
  const kinds: readonly TurnPhaseKind[] = [
    "awaiting_approval",
    "awaiting_question",
    "compacting",
    "tool_running",
    "subagent_running",
    "thinking",
    "streaming_text",
    "waiting_model",
  ];
  for (const pal of [WARM_ALABASTER_PALETTE, LIGHT_GLASS_PALETTE]) {
    for (const kind of kinds) {
      const v = resolveTurnPhaseVisual(kind, pal);
      const allColors = [
        v.dotColor,
        v.labelColor,
        v.surfaceColor,
        v.borderColor,
        v.shimmerColor,
        v.trackColor,
        v.barColors.mid,
        v.barColors.head,
        v.barColors.core,
      ].join(" ");
      expect(allColors).not.toMatch(/#2563EB|#007AFF|#3B82F6/i);
      if (kind === "awaiting_approval" || kind === "awaiting_question") {
        expect(v.streamActive).toBe(false);
      } else {
        expect(v.streamActive).toBe(true);
      }
    }
    expect(resolveTurnPhaseVisual("awaiting_approval", pal).surfaceColor).toBe(pal.warnSurface);
    expect(resolveTurnPhaseVisual("awaiting_question", pal).surfaceColor).toBe(pal.infoSurface);
    expect(resolveTurnPhaseVisual("thinking", pal).dotColor).toBe(pal.warn);
    expect(resolveTurnPhaseVisual("streaming_text", pal).dotColor).toBe(pal.ok);
  }
});

test("StageProgressCard UI renders differentiated badges, details, running vs paused progress bar, and continuous timer", async () => {
  const app = await open(
    "../../../tests/harnesses/screens/conversation/__turn_phase_harness__.tsx",
    { width: 820, height: 320, platform: "macos" },
  );

  // 1. waiting_model
  await app.waitFor("id:stage-phase-waiting_model");
  expect(app.shows("id:stage-progress-running")).toBe(true);
  expect(app.texts().join("\n")).toContain("连接模型");
  expect(app.texts().join("\n")).toContain("等待模型响应…");

  // 2. thinking (overrides stuck waiting stage with real reasoning excerpt)
  await app.press("id:scenario-thinking");
  await app.waitFor("id:stage-phase-thinking");
  expect(app.shows("id:stage-progress-running")).toBe(true);
  expect(app.texts().join("\n")).toContain("深度思考");
  expect(app.texts().join("\n")).toContain('I am scrutinizing the enigmatic "D" and "W" prefixes');

  // 3. tool_running (bash, MCP, parallel)
  await app.press("id:scenario-tool_bash");
  await app.waitFor("id:stage-phase-tool_running");
  expect(app.texts().join("\n")).toContain("执行工具");
  expect(app.texts().join("\n")).toContain("正在运行 bash");

  await app.press("id:scenario-tool_mcp");
  await wait(30);
  expect(app.texts().join("\n")).toContain("调用 MCP");
  expect(app.texts().join("\n")).toContain("调用 tooluniverse");
  expect(app.texts().join("\n")).not.toContain("mcp__tooluniverse");

  await app.press("id:scenario-tool_parallel");
  await wait(30);
  expect(app.texts().join("\n")).toContain("并行执行 3 个工具");

  // 4. subagent_running
  await app.press("id:scenario-subagent_running");
  await app.waitFor("id:stage-phase-subagent_running");
  expect(app.shows("id:stage-progress-running")).toBe(true);
  expect(app.texts().join("\n")).toContain("子助手协作");
  expect(app.texts().join("\n")).toContain("2 个子助手正在执行");

  // 5. compacting
  await app.press("id:scenario-compacting");
  await app.waitFor("id:stage-phase-compacting");
  expect(app.shows("id:stage-progress-running")).toBe(true);
  expect(app.texts().join("\n")).toContain("整理上下文");
  expect(app.texts().join("\n")).toContain("正在压缩对话历史…");

  // 6. streaming_text
  await app.press("id:scenario-streaming_text");
  await app.waitFor("id:stage-phase-streaming_text");
  expect(app.shows("id:stage-progress-running")).toBe(true);
  expect(app.texts().join("\n")).toContain("正在回复");
  expect(app.texts().join("\n")).toContain("正在撰写回答…");

  // 7. awaiting_question -> progress bar PAUSED
  await app.press("id:scenario-awaiting_question");
  await app.waitFor("id:stage-phase-awaiting_question");
  expect(app.shows("id:stage-progress-paused")).toBe(true);
  expect(app.shows("id:stage-progress-running")).toBe(false);
  expect(app.texts().join("\n")).toContain("等待回复");
  expect(app.texts().join("\n")).toContain("助手正在等待您的选择");

  // 8. awaiting_approval -> progress bar PAUSED & beats ask_user
  await app.press("id:scenario-awaiting_approval");
  await app.waitFor("id:stage-phase-awaiting_approval");
  expect(app.shows("id:stage-progress-paused")).toBe(true);
  expect(app.shows("id:stage-progress-running")).toBe(false);
  expect(app.texts().join("\n")).toContain("等待审批");
  expect(app.texts().join("\n")).toContain("有 1 项操作待您确认（tooluniverse）");

  // Bilingual switch -> English copy
  await app.press("id:toggle-lang");
  await wait(30);
  expect(app.texts().join("\n")).toContain("Approval needed");
  expect(app.texts().join("\n")).toContain("1 action awaiting your confirmation (tooluniverse)");

  // Elapsed timer stays alive across phase switches (total elapsed >= 1s)
  await wait(1050);
  expect(app.shows("id:stage-elapsed-heartbeat")).toBe(true);

  // Idle hides status bar completely
  await app.press("id:scenario-idle");
  await app.waitUntil(() => !app.shows("id:phase-status-bar"));
  expect(app.shows("id:phase-status-bar")).toBe(false);
});

test("review regressions: host lifecycle rawStage mapping, active-turn isolation, closed think guard, and snapshot equality", () => {
  // 1. Host lifecycle stage tokens must map to proper semantic phases without leaking snake_case
  const thinkingStart = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "处理研究任务", rawStage: "thinking_start" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(thinkingStart.kind).toBe("thinking");
  expect(thinkingStart.badge).toBe("深度思考");
  expect(thinkingStart.detail).not.toContain("thinking_start");

  const thinkingZh = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "思考过程", rawStage: "思考过程" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(thinkingZh.kind).toBe("thinking");

  const genericTool = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "处理研究任务", rawStage: "tool_execution_start" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(genericTool.kind).toBe("tool_running");
  expect(genericTool.detail).toBe("正在执行工具…");
  expect(genericTool.detail).not.toContain("tool_execution_start");

  const subagentStage = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "子助手运行中", rawStage: "subagent" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(subagentStage.kind).toBe("subagent_running");
  expect(subagentStage.detail).toBe("子助手正在执行…");

  const waitingUnderscore = deriveTurnPhase({
    running: true,
    activeStage: { phase: "running", label: "处理研究任务", rawStage: "waiting_for_model" },
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: null,
    zh: true,
  })!;
  expect(waitingUnderscore.kind).toBe("waiting_model");
  expect(waitingUnderscore.detail).toBe("等待模型响应…");

  // 2. resolveActiveTurnMessage never leaks a prior message when streamingMessageId is not yet inserted or tail is finalized
  const finishedHistory: readonly ChatMessage[] = [
    makeMsg({ id: "a-prev", content: "上一轮已完成回答", durationMs: 2400 }),
  ];
  expect(resolveActiveTurnMessage(finishedHistory, "a-new-pending", true)).toBeNull();
  expect(resolveActiveTurnMessage(finishedHistory, null, true)).toBeNull();
  const inProgressHistory: readonly ChatMessage[] = [
    makeMsg({ id: "a-live", content: "进行中" }),
  ];
  expect(resolveActiveTurnMessage(inProgressHistory, null, true)?.id).toBe("a-live");

  // 3. Closed <think>...</think> with no visible answer prose yet stays waiting_model (not streaming_text)
  const closedThinkOnly = deriveTurnPhase({
    running: true,
    activeStage: null,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "<think>checking matrix</think>\n   " }),
    zh: true,
  })!;
  expect(closedThinkOnly.kind).toBe("waiting_model");

  // 4. sameStageSnapshot deduplicates structurally identical snapshots across streaming deltas
  const snapA = deriveStageSnapshot({
    running: true,
    activeStage: null,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "chunk 1" }),
    zh: true,
    timerKey: "s1:1",
  });
  const snapB = deriveStageSnapshot({
    running: true,
    activeStage: null,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "chunk 1 + chunk 2" }),
    zh: true,
    timerKey: "s1:1",
  });
  expect(sameStageSnapshot(snapA, snapB)).toBe(true);
  expect(sameStageSnapshot(snapA, { ...snapB!, timerKey: "s1:2" })).toBe(false);
});

test("review regressions UI: rapid 50ms phase detail updates never starve elapsed timer & narrow viewport stays unclipped", async () => {
  const app = await open(
    "../../../tests/harnesses/screens/conversation/__turn_phase_harness__.tsx",
    { width: 360, height: 320, platform: "macos" },
  );

  // Rapid 50ms thinking detail updates for > 1.2s MUST still advance the 1s heartbeat timer
  await app.press("id:start-rapid-pulse");
  await app.waitFor("id:stage-phase-thinking");
  await app.waitFor("id:stage-elapsed-heartbeat", { timeout: 2200 });
  expect(app.shows("id:stage-elapsed-heartbeat")).toBe(true);
  expect(app.texts().join("\n")).toMatch(/Reasoning step #\d+/);

  // Narrow 360px viewport: badge and timer stay inside bounds without horizontal overflow
  await app.press("id:scenario-awaiting_approval");
  await app.waitFor("id:stage-phase-awaiting_approval");
  await app.press("id:toggle-lang");
  await wait(30);
  const badgeBox = app.layout("id:stage-phase-badge")!;
  const detailBox = app.layout("id:stage-phase-detail")!;
  expect(badgeBox.x >= 0 && badgeBox.x + badgeBox.width <= 360).toBe(true);
  expect(detailBox.x + detailBox.width <= 360).toBe(true);
});

test("review regressions E2E: ConversationScreen clears stale step-less stage on steps/stream_delta and ignores late tool_stage(done)", async () => {
  const app = await open(
    "../../../tests/harnesses/screens/conversation/__turn_phase_harness__.tsx",
    { width: 960, height: 720, platform: "macos" },
  );

  await app.press("id:mode-live-session");
  await app.waitFor("id:conversation-message-list");
  await wait(40);

  // 1. Step-less compacting stage -> shows compacting
  await app.press("id:live-emit-compacting");
  await app.waitFor("id:stage-phase-compacting");
  expect(app.texts().join("\n")).toContain("整理上下文");

  // 2. Subsequent tool_stage with thinking steps clears stale compacting footer stage and hands off to single-track MessageProcessCard
  await app.press("id:live-emit-thinking-step");
  await app.waitFor("id:msg-process-bar-m-e2e-1");
  await app.waitUntil(() => !app.shows("id:stage-phase-compacting"));
  expect(app.shows("id:conv-active-stage")).toBe(false);
  expect(app.shows("id:stage-phase-thinking")).toBe(false);
  expect(app.texts().join("\n")).toContain("Inspecting cohort matrix");

  // 3. Step-less compacting stage followed by stream_delta prose clears stale stage -> switches to streaming_text
  await app.press("id:live-emit-stream-text");
  await app.waitFor("id:stage-phase-streaming_text");
  expect(app.texts().join("\n")).toContain("正在回复");

  // 4. stream_delta(done) + late tool_stage(done: thinking_end) cleanly hides footer card with zero leftover Fold
  await app.press("id:live-emit-done-late-stage");
  await app.waitUntil(() => !app.shows("id:conv-active-stage"));
  await wait(60);
  expect(app.shows("id:conv-active-stage")).toBe(false);
});

test("stripInlineMarkdown & deriveTurnPhase strip Markdown in thinking summaries while preserving math/filenames", () => {
  // Paired inline Markdown
  expect(stripInlineMarkdown("**Presenting missing PDF findings**")).toBe("Presenting missing PDF findings");
  expect(stripInlineMarkdown("__title__")).toBe("title");
  expect(stripInlineMarkdown("*title*")).toBe("title");
  expect(stripInlineMarkdown("_title_")).toBe("title");
  expect(stripInlineMarkdown("`foo.pdf`")).toBe("foo.pdf");
  expect(stripInlineMarkdown("~~old~~")).toBe("old");

  // Streaming unclosed markers
  expect(stripInlineMarkdown("**Presenting missing")).toBe("Presenting missing");
  expect(stripInlineMarkdown("**Presenting missing*")).toBe("Presenting missing");
  expect(stripInlineMarkdown("__Presenting missing")).toBe("Presenting missing");
  expect(stripInlineMarkdown("~~Presenting missing")).toBe("Presenting missing");
  expect(stripInlineMarkdown("`paper.pdf")).toBe("paper.pdf");
  expect(stripInlineMarkdown("*Presenting missing")).toBe("Presenting missing");
  expect(stripInlineMarkdown("**")).toBe("");
  expect(stripInlineMarkdown("### ")).toBe("");
  expect(stripInlineMarkdown("> ")).toBe("");
  expect(stripInlineMarkdown("- ")).toBe("");

  // Block prefixes & links & mixed syntax
  expect(stripInlineMarkdown("### Heading")).toBe("Heading");
  expect(stripInlineMarkdown("> quote")).toBe("quote");
  expect(stripInlineMarkdown("- item")).toBe("item");
  expect(stripInlineMarkdown("[Title](https://example.com)")).toBe("Title");
  expect(stripInlineMarkdown("**Step 1**: reading `paper.pdf` & [ref](https://x)")).toBe(
    "Step 1: reading paper.pdf & ref",
  );

  // Protect normal math expressions & snake_case filenames
  expect(stripInlineMarkdown("a_b_c.pdf")).toBe("a_b_c.pdf");
  expect(stripInlineMarkdown("2 * 3 = 6")).toBe("2 * 3 = 6");
  expect(stripInlineMarkdown("Checking a_b_c.pdf with 2 * 3 = 6")).toBe(
    "Checking a_b_c.pdf with 2 * 3 = 6",
  );

  const runThinking = (label: string, detail?: string, zh = true) =>
    deriveTurnPhase({
      running: true,
      activeStage: null,
      pendingReviews: [],
      activeSubagents: [],
      activeMessage: makeMsg({
        processSteps: [{ id: "t-md", kind: "thinking", label, detail, status: "running" }],
      }),
      zh,
    })!;

  // Screenshot bug: **Presenting missing PDF findings** in detail or label
  const boldDetail = runThinking("思考中", "**Presenting missing PDF findings**\nChecking missing files...");
  expect(boldDetail.kind).toBe("thinking");
  expect(boldDetail.detail).toBe("Presenting missing PDF findings");
  expect(boldDetail.detail).not.toContain("**");

  const boldLabel = runThinking("**Presenting missing PDF findings**");
  expect(boldLabel.detail).toBe("Presenting missing PDF findings");
  expect(boldLabel.detail).not.toContain("**");

  // Streaming unclosed bold marker in thinking detail & inline <think>
  const unclosedDetail = runThinking("思考中", "**Presenting missing");
  expect(unclosedDetail.detail).toBe("Presenting missing");
  expect(unclosedDetail.detail).not.toContain("**");

  const unclosedInline = deriveTurnPhase({
    running: true,
    activeStage: null,
    pendingReviews: [],
    activeSubagents: [],
    activeMessage: makeMsg({ content: "<think>\n**Presenting missing" }),
    zh: true,
  })!;
  expect(unclosedInline.kind).toBe("thinking");
  expect(unclosedInline.detail).toBe("Presenting missing");
  expect(unclosedInline.detail).not.toContain("**");

  // Mixed inline Markdown
  const mixed = runThinking("思考中", "**Step 1**: reading `paper.pdf` & [ref](https://x)");
  expect(mixed.detail).toBe("Step 1: reading paper.pdf & ref");

  // Protected math & snake_case filenames
  const protectedText = runThinking("思考中", "Verifying a_b_c.pdf where 2 * 3 = 6");
  expect(protectedText.detail).toBe("Verifying a_b_c.pdf where 2 * 3 = 6");

  // Markdown-only tokens fall back to default stage copy (zh & en)
  expect(runThinking("思考中", "**", true).detail).toBe("正在推演分析…");
  expect(runThinking("思考中", "### ", true).detail).toBe("正在推演分析…");
  expect(runThinking("thinking", "**", false).detail).toBe("Reasoning through the problem…");
  expect(runThinking("thinking", "### ", false).detail).toBe("Reasoning through the problem…");

  // ProcessHeader running heartbeat also strips raw Markdown from thinking label
  const hb = formatRunningHeartbeat(
    [{ id: "t-hb", kind: "thinking", label: "**Presenting missing PDF findings**", status: "running" }],
    false,
    102,
    true,
  );
  expect(hb).toBe("Presenting missing PDF findings · 1m 42s");
  expect(hb).not.toContain("**");

  const hbEmpty = formatRunningHeartbeat(
    [{ id: "t-hb2", kind: "thinking", label: "**", status: "running" }],
    false,
    5,
    true,
  );
  expect(hbEmpty).not.toContain("**");
  expect(hbEmpty).toContain("5s");
});

test("I678 review regressions: strict O(N) adversarial inputs, balanced-paren links, globs, and full-chain fallbacks", () => {
  // 1. Strict O(N) zero-ReDoS verification (< 200ms per 20k+ adversarial payload; warmed up for CI VMs)
  const adversarialPayloads = [
    "*".repeat(20_000),
    "_".repeat(20_000),
    "[".repeat(20_000),
    "`".repeat(20_000),
    " ".repeat(20_000),
    "- ".repeat(10_000),
    "[a](x".repeat(4_000),
  ];
  stripInlineMarkdown("**warmup** [a](x)");
  for (const payload of adversarialPayloads) {
    const t0 = performance.now();
    stripInlineMarkdown(payload);
    expect(performance.now() - t0 < 200).toBe(true);
  }

  // 2. CJK punctuation, balanced-paren links inside parens, globs, filenames, half-closed streaming tails
  expect(stripInlineMarkdown("**分析基因表达**，准备输出")).toBe("分析基因表达，准备输出");
  expect(stripInlineMarkdown("**Step 1**：检查")).toBe("Step 1：检查");
  expect(stripInlineMarkdown("See ([paper](https://example.com/a))")).toBe("See (paper)");
  expect(stripInlineMarkdown("See ([paper](https://en.wikipedia.org/wiki/Gene_(biology)))")).toBe(
    "See (paper)",
  );
  expect(stripInlineMarkdown("（[标题](https://example.com/a_(b))）")).toBe("（标题）");
  expect(stripInlineMarkdown("RNA_seq_v2.csv")).toBe("RNA_seq_v2.csv");
  expect(stripInlineMarkdown("*.fastq")).toBe("*.fastq");
  expect(stripInlineMarkdown("Match *.fastq, log*")).toBe("Match *.fastq, log*");
  expect(stripInlineMarkdown("Checking *.fastq (3*)")).toBe("Checking *.fastq (3*)");
  expect(stripInlineMarkdown("**Checking** match log*")).toBe("Checking match log*");
  expect(stripInlineMarkdown("__Presenting missing_")).toBe("Presenting missing");
  expect(stripInlineMarkdown("*Checking")).toBe("Checking");

  // 3. recentSteps never leaks raw "**" or empty lines
  const stepLines = recentSteps({
    childSessionId: "c-md",
    title: "t",
    botId: "bee",
    status: "running",
    summary: "",
    stepCount: 2,
    childMessages: [
      {
        id: "m1",
        role: "assistant",
        content: "",
        createdAt: 0,
        processSteps: [{ id: "p1", kind: "thinking", label: "**", status: "running" }],
      },
      { id: "m2", role: "assistant", content: "**\n**Checking RNA_seq_v2.csv**", createdAt: 1 },
      { id: "m3", role: "assistant", content: "### ", createdAt: 2 },
    ],
  });
  expect(stepLines.length).toBe(2);
  expect(stepLines[0]).not.toContain("**");
  expect(stepLines[1]).toBe("Checking RNA_seq_v2.csv");

  // 4. Hydrated session.liveActivity strips raw Markdown & falls back on empty
  const hydratedBold = resolveSessionDisplayActivity(
    {
      id: "sess-md-1",
      title: "S1",
      cwd: "/tmp",
      botId: "dragonfly",
      messageCount: 1,
      updatedAt: 1,
      running: true,
      liveActivity: { kind: "thinking", label: "**Presenting missing PDF findings**" },
    },
    null,
  );
  expect(hydratedBold?.label).toBe("Presenting missing PDF findings");
  const hydratedEmpty = resolveSessionDisplayActivity(
    {
      id: "sess-md-2",
      title: "S2",
      cwd: "/tmp",
      botId: "dragonfly",
      messageCount: 1,
      updatedAt: 1,
      running: true,
      liveActivity: { kind: "thinking", label: "**" },
    },
    null,
  );
  expect(hydratedEmpty?.label.length).toBeGreaterThan(0);
  expect(hydratedEmpty?.label).not.toContain("**");

  // 5. SubBotReceiptRow collapsed summary strips Markdown & falls through on "**"
  const receiptSummary = resolveReceiptSummary(
    {
      childSessionId: "c-r1",
      title: "t",
      botId: "bee",
      status: "completed",
      summary: "**结论**：已完成 `RNA_seq_v2.csv` 核对",
      stepCount: 1,
      childMessages: [],
    },
    true,
  );
  expect(receiptSummary).toBe("结论：已完成 RNA_seq_v2.csv 核对");
  const receiptFallback = resolveReceiptSummary(
    {
      childSessionId: "c-r2",
      title: "",
      botId: "bee",
      status: "completed",
      summary: "**",
      task: "### ",
      stepCount: 1,
      childMessages: [],
    },
    true,
  );
  expect(receiptFallback).toBe("子任务");

  // 6. InspectorTaskCard rejects orphan progress separator after Markdown-only stage
  expect(resolveVisibleStageSummary("** · 50%", true)).toBeUndefined();
  expect(resolveVisibleStageSummary("**分析基因表达** · 50%", true)).toBe("分析基因表达 · 50%");
});
