import { expect, open, test } from "nsh/test";
import { badges } from "./conversation/RouteBadges";
import {
  type FlushedStreamBatch,
  StreamDeltaBatcher,
} from "./conversation/stream-buffer";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("StreamDeltaBatcher coalesces high-frequency chunks in 50ms window and tracks telemetry", async () => {
  const batches: FlushedStreamBatch[] = [];
  const batcher = new StreamDeltaBatcher({
    flushIntervalMs: 50,
    onFlush: (b) => batches.push(b),
  });

  // Push 15 rapid token chunks within the same 50ms window
  for (let i = 0; i < 15; i++) {
    batcher.push({
      sessionId: "sess-1",
      messageId: "msg-1",
      delta: `tok${i} `,
    });
  }

  // Nothing flushed synchronously before the 50ms timer fires
  expect(batches.length).toBe(0);
  expect(batcher.getMetrics().pendingBuffers).toBe(1);

  await wait(70);

  expect(batches.length).toBe(1);
  expect(batches[0]!.chunkCount).toBe(15);
  expect(batches[0]!.done).toBe(false);
  expect(batches[0]!.delta).toContain("tok0 tok1 ");
  expect(batches[0]!.delta).toContain("tok14 ");

  // Pushing `done: true` flushes immediately without waiting 50ms
  batcher.push({
    sessionId: "sess-1",
    messageId: "msg-1",
    delta: "END",
    done: true,
  });

  expect(batches.length).toBe(2);
  expect(batches[1]!.done).toBe(true);
  expect(batches[1]!.delta).toBe("END");

  const metrics = batcher.getMetrics();
  expect(metrics.receivedChunks).toBe(16);
  expect(metrics.flushedBatches).toBe(2);
  expect(metrics.avgBatchSize).toBe(8);
  expect(metrics.maxBatchSize).toBe(15);
  expect(metrics.pendingBuffers).toBe(0);

  // Dispose cancels any pending timers and blocks further flushes
  batcher.push({ sessionId: "sess-2", messageId: "msg-2", delta: "orphan" });
  batcher.dispose();
  await wait(70);
  expect(batches.length).toBe(2);
  expect(batcher.getMetrics().pendingBuffers).toBe(0);
});

test("ConversationScreen removes redundant header/stress button, streams with 50ms batching, and supports abort", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  // Redundant big title header & visible 200-turn stress button are removed
  expect(app.shows("id:conv-stress-200-btn")).toBe(false);
  expect(app.shows("id:conv-status-chip")).toBe(false);
  const initialText = app.texts().join("\n");
  expect(initialText).not.toContain("200 轮压测");
  expect(initialText).toContain("批次校正综合评估");

  // Send a prompt and verify batched stream completes
  await app.type("id:conversation-input", "核查 IL17A 亚群批次校正");
  await app.press("id:composer-send-btn");
  await wait(220);

  const afterStream = app.texts().join("\n");
  expect(afterStream).toContain("核查 IL17A 亚群批次校正");
  expect(afterStream).toContain("IL17A");
  expect(afterStream).not.toContain("batches:0");

  // Trigger a slow stream and abort it
  await app.press("id:harness-toggle-slow");
  await app.type("id:conversation-input", "启动长耗时聚类任务");
  await app.press("id:composer-send-btn");
  await wait(70);

  expect(app.shows("id:composer-stop-btn")).toBe(true);
  await app.press("id:composer-stop-btn");
  await wait(40);

  const afterAbort = app.texts().join("\n");
  expect(afterAbort).toContain("aborts:1");
  expect(app.shows("id:composer-stop-btn")).toBe(false);
});

test("MessageRow renders merged 1-line process bar (expand/collapse), turn-end meta row, and fork callback", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1250, height: 1200, platform: "macos" });
  await app.press("id:review-later");
  await wait(40);

  // Merged 1-line process bar is collapsed by default when steps are done
  expect(app.shows("id:msg-process-bar-msg-a1")).toBe(true);
  const beforeExpand = app.texts().join("\n");
  expect(app.shows("id:turn-route")).toBe(true);
  expect(beforeExpand).toContain("◇ 记忆");
  expect(beforeExpand).toContain("任务分配 · 思考 1.2s · 召回 2 条记忆/知识 · 调用 1 工具");

  // Click summary text to expand Fold and reveal step details & timings
  await app.press("任务分配 · 思考 1.2s · 召回 2 条记忆/知识 · 调用 1 工具");
  await wait(30);
  const expanded = app.texts().join("\n");
  expect(expanded).toContain("▤ 知识");
  expect(expanded).not.toContain("Jev");
  expect(expanded).not.toContain("intent=scRNA_batch_benchmark (12ms)");
  expect(expanded).toContain("protocols/scvi-integration.md");

  // Click again to collapse
  await app.press("任务分配 · 思考 1.2s · 召回 2 条记忆/知识 · 调用 1 工具");
  await wait(30);

  // Turn-end quiet 1-line metadata row: Copy, Fork, duration · tokens · cost
  expect(app.shows("id:msg-meta-msg-a1")).toBe(true);
  expect(app.texts().join("\n")).toContain("4.8s · 1,842 tok · $0.0184");

  for (const label of ["复制", "重发", "分叉"]) {
    expect(app.shows("label:" + label)).toBe(true);
    expect(app.texts().includes(label)).toBe(false);
  }
  await app.press("id:msg-copy-msg-a1");
  await app.wait(60);
  expect(app.clipboard()).toContain("批次校正综合评估（124,860 细胞）");
  // The macOS test also checks the transient glyph after a confirmed write.
  await app.press("id:msg-fork-msg-a1");
  await wait(20);
  expect(app.texts().join("\n")).toContain("forked:msg-a1");
});

test("Subagent handoff card opens coplanar SubagentChildView, supports sendToChild interject, and returns to parent", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  // Minimal 1-line subagent receipt row rendered under assistant response (summary prioritized over title)
  expect(app.shows("id:msg-subagent-card-msg-a1")).toBe(true);
  expect(app.texts().join("\n")).toContain("已核验 Xu 2021");
  expect(app.shows("id:subbot-receipt-chevron-msg-a1")).toBe(true);

  // Click row -> expands inline; click "打开子会话" -> coplanar SubagentChildView replaces parent message list
  await app.press("id:msg-subagent-card-msg-a1");
  await app.waitFor("id:subbot-receipt-open-child-msg-a1");
  await app.press("id:subbot-receipt-open-child-msg-a1");
  await wait(40);
  expect(app.shows("id:subagent-child-view")).toBe(true);
  expect(app.shows("id:conversation-message-list")).toBe(false);
  expect(app.texts().join("\n")).toContain("Xu et al. (2021, MSB)");

  // Interject directly to sub-bot via client.sessions.sendToChild and see refreshed reply
  await app.type("id:subagent-input", "补充核查 Luecken 2022 的 cLISI 数值");
  await app.press("id:subagent-send-btn");
  await wait(60);
  const afterInterject = app.texts().join("\n");
  expect(afterInterject).toContain("补充核查 Luecken 2022 的 cLISI 数值");
  expect(afterInterject).toContain("已收到补充指令");
  expect(afterInterject).toContain("5 步");

  // Return coplanar to parent conversation
  await app.press("id:subagent-back-btn");
  await wait(30);
  expect(app.shows("id:subagent-child-view")).toBe(false);
  expect(app.shows("id:conversation-message-list")).toBe(true);
});

test("ConversationComposer model selector filters out disabled models (enabled === false)", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  expect(app.shows("id:conversation-bot-select")).toBe(true);
  expect(app.shows("id:conversation-model-select")).toBe(true);

  const initialText = app.texts().join("\n");
  expect(initialText).toContain("Claude Sonnet 4");
  expect(initialText).not.toContain("Disabled Legacy v1");
});

test("approval precedes questions, submission advances once and preserves the draft on Escape", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 820 });
  await app.waitFor("id:review-dialog");
  expect(app.texts()).toContain("第 1/2 条");
  await app.press("id:perm-session-perm-slurm-01");
  await app.waitFor("id:ask-submit-ask-scvi-01");
  expect(app.texts()).toContain("第 2/2 条");
  await app.press("DESeq2 (~ batch + condition)");
  await app.keyboard.press("escape");
  await app.press("id:review-resume");
  await app.press("id:ask-submit-ask-scvi-01");
  await app.waitUntil(() => !app.shows("id:review-dialog"));
});

test("Escape defers without granting and returning restores the outstanding approval", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.waitFor("id:review-dialog");
  await app.keyboard.press("escape");
  await app.waitFor("id:review-resume");
  await app.press("id:harness-switch-session");
  await wait(50);
  expect(app.shows("id:review-dialog")).toBe(false);
  expect(app.shows("id:review-resume")).toBe(false);
  await app.press("id:harness-switch-session");
  await app.waitFor("id:perm-deny-perm-slurm-01");
  await app.press("id:perm-deny-perm-slurm-01");
  await app.waitFor("id:ask-card-ask-scvi-01");
});

test("PendingQueueBar supports up-to-3 queueing, cap warning, recall, remove, and steer", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  // Enter slow-stream mode so the session stays running
  await app.press("id:harness-toggle-slow");
  await app.type("id:conversation-input", "主任务：全图谱 scVI 训练");
  await app.press("id:composer-send-btn");
  await wait(60);

  // Enqueue 3 follow-ups
  await app.type("id:conversation-input", "排队任务一");
  await app.press("id:composer-send-btn");
  await app.type("id:conversation-input", "排队任务二");
  await app.press("id:composer-send-btn");
  await app.type("id:conversation-input", "排队任务三");
  await app.press("id:composer-send-btn");
  await wait(30);

  const queuedText = app.texts().join("\n");
  expect(queuedText).toContain("1. 排队任务一");
  expect(queuedText).toContain("2. 排队任务二");
  expect(queuedText).toContain("3. 排队任务三");
  expect(queuedText).toContain("3/3");

  // 4th enqueue hits the max-3 cap and shows warning banner
  await app.type("id:conversation-input", "超限任务四");
  await app.press("id:composer-send-btn");
  await wait(30);
  expect(app.texts().join("\n")).toContain("队列已满（最多 3 条）");

  // Recall the first queued item — press first "取回编辑"
  await app.press("取回编辑 >> nth=0");
  await wait(30);
  expect(app.texts().join("\n")).toContain("2/3");

  // Remove the next queued item
  await app.press("移除 >> nth=0");
  await wait(30);
  expect(app.texts().join("\n")).toContain("1/3");

  // Steer the remaining item: aborts slow stream and sends immediately
  await app.press("插话优先 >> nth=0");
  await wait(220);

  const afterSteer = app.texts().join("\n");
  expect(afterSteer).toContain("aborts:1");
  expect(afterSteer).toContain("排队任务三");
});

test("ConversationScreen shows failure banner with 1-click retry and attachment preview", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  // Attach a file chip and click it to trigger onOpenAttachment preview callback
  await app.press("id:composer-attach-btn");
  await wait(20);
  await app.press("id:attachment-chip-att-py");
  await wait(20);
  expect(app.texts().join("\n")).toContain("preview:/research/lung-gut-atlas/scripts/run_scvi.py");

  // Simulate send failure -> error banner + Retry -> succeeds
  await app.press("id:harness-toggle-fail");
  await app.type("id:conversation-input", "失败重试测试指令");
  await app.press("id:composer-send-btn");
  await wait(40);

  const failedText = app.texts().join("\n");
  expect(failedText).toContain("消息发送或回复失败");
  expect(failedText).not.toContain("Simulated network timeout (504)");
  expect(failedText).toContain("等待时间过长，请稍后重试。");

  await app.press("id:conv-retry-btn");
  await wait(220);

  const retriedText = app.texts().join("\n");
  expect(retriedText).not.toContain("Simulated network timeout (504)");
  expect(retriedText).toContain("IL17A");
});

test("ConversationScreen 200-turn stress test via stressTrigger loads 400 formula/code messages without errors", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  // Triggered externally via stressTrigger (simulating Cmd+K)
  await app.press("id:harness-trigger-stress");
  await wait(80);

  const text = app.texts().join("\n");
  expect(text).toContain("压测 400 条");
  expect(text).toContain("stress:200:400:");

  // Scroll the virtualized <List> to verify smooth recycling under 400 rows
  await app.scroll("id:conversation-message-list", -400);
  await wait(40);
  await app.scroll("id:conversation-message-list", 400);
  await wait(40);

  expect(app.texts().join("\n")).toContain("压测 400 条");
});

test("ConversationScreen isolates session switch, avoids tool_stage error deadlock, and guards IME composition", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await wait(40);

  // 1. IME composition blocks submission on ConversationComposer and allows submit after ending
  await app.type("id:conversation-input", "验证中文输入法守卫");
  await app.compose("id:conversation-input", "shuru");
  await app.submit("id:conversation-input");
  await wait(30);
  expect(app.shows("id:composer-stop-btn")).toBe(false);
  await app.compose("id:conversation-input", "");
  await app.clear("id:conversation-input");

  // 2. tool_stage: error arriving while a stream_delta is buffered must NOT re-lock running=true
  await app.press("id:harness-stage-error-race");
  await wait(90);
  const afterStageErr = app.texts().join("\n");
  expect(afterStageErr).toContain("工具执行异常中断");
  expect(app.shows("id:composer-stop-btn")).toBe(false);

  // 3. Session switch clears pending queue and blocks buffered Session A chunks from cross-writing Session B
  await app.press("id:harness-toggle-slow");
  await app.type("id:conversation-input", "会话A主任务");
  await app.press("id:composer-send-btn");
  await wait(20);
  await app.type("id:conversation-input", "会话A排队项");
  await app.press("id:composer-send-btn");
  await wait(10);
  expect(app.texts().join("\n")).toContain("1. 会话A排队项");

  // Switch immediately to Session B while Session A has buffered/active state
  await app.press("id:harness-switch-session");
  await wait(100);
  const sessionBText = app.texts().join("\n");
  expect(sessionBText).toContain("CheckV");
  expect(sessionBText).not.toContain("会话A排队项");
  expect(sessionBText).not.toContain("慢速流式分析开始");
});

test("shared composer omits approval placeholder and offers quote commands", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(60);
  expect(app.shows("id:composer-permission")).toBe(false);
  expect(app.shows("id:approval-explanation")).toBe(false);
  await app.type("id:conversation-input", "/");
  await app.press("id:slash-quote");
  expect(app.shows("id:composer-commands")).toBe(false);
});

test("slash command palette merges backend & local commands, filters by substring, fills parameterized skills, and runs immediate builtins", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(80);

  // Typing "/" shows backend commands alongside local quick commands
  await app.type("id:conversation-input", "/");
  await wait(30);
  expect(app.shows("id:composer-commands")).toBe(true);
  expect(app.shows("id:slash-compact")).toBe(true);
  expect(app.shows("id:slash-bot")).toBe(true);
  expect(app.shows("id:slash-quote")).toBe(true);

  // Substring filter "/cap" matches /skill:capability-request; clicking fills trailing space without sending
  await app.clear("id:conversation-input");
  await app.type("id:conversation-input", "/cap");
  await wait(30);
  expect(app.shows("id:slash-skill:capability-request")).toBe(true);
  expect(app.shows("id:slash-compact")).toBe(false);
  await app.press("id:slash-skill:capability-request");
  await wait(30);
  expect(app.shows("id:composer-commands")).toBe(false);

  // Substring filter "/comp" matches /compact; clicking immediately dispatches in conversation mode
  await app.clear("id:conversation-input");
  await app.type("id:conversation-input", "/comp");
  await wait(30);
  expect(app.shows("id:slash-compact")).toBe(true);
  await app.press("id:slash-compact");
  await wait(220);
  expect(app.texts().join("\n")).toContain("/compact");
});

test("narrow review dialog keeps choices within the window over a visible composer", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 420, height: 780 });
  await app.waitFor("id:review-dialog");
  const visible = (id: string) => {
    const action = app.layout("id:" + id)!;
    expect(action.clipped).toBe(false);
    expect(action.x + action.width <= 420 && action.y >= 0 && action.y + action.height <= 780).toBe(true);
  };
  visible("conversation-input");
  for (const decision of ["deny", "once", "session"]) visible("perm-" + decision + "-perm-slurm-01");
  await app.press("id:perm-once-perm-slurm-01");
  await app.waitFor("id:ask-submit-ask-scvi-01");
  visible("ask-submit-ask-scvi-01");
  expect(app.texts().join(" ")).toContain("MAST");
});

test("assistant picker and inline child session use the original portraits", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 1080 });
  await app.press("id:review-later");
  await wait(50);
  expect(app.shows("id:avatar-dragonfly")).toBe(true);
  await app.press("id:conversation-bot-select");
  expect(app.shows("id:avatar-mantis")).toBe(true);
  await app.press("审核助手");
  await app.press("id:msg-subagent-card-msg-a1");
  await app.waitFor("id:subbot-receipt-open-child-msg-a1");
  await app.press("id:subbot-receipt-open-child-msg-a1");
  expect(app.shows("id:avatar-dragonfly")).toBe(true);
});

test("running sub-bot lives only in bottom running pill and appears as 1-line receipt row once completed", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(40);

  // Spawn running sub-bot -> appears in bottom running pill, NOT in conversation stream
  await app.press("id:harness-spawn-running-bot");
  await app.waitFor("id:session-tasks-pill");
  expect(app.texts().join("")).toContain("1 个运行中");
  expect(app.shows("id:msg-subagent-card-msg-live-bot")).toBe(false);
  expect(app.shows("id:msg-row-msg-live-bot")).toBe(false);

  // Expand pill -> running sub-bot is visible in tray
  await app.press("id:session-tasks-pill");
  await app.waitFor("id:active-child-child-live-01");
  expect(app.shows("id:msg-subagent-card-msg-live-bot")).toBe(false);

  // Transition sub-bot to completed -> disappears from pill, appears as 1-line receipt row in stream
  await app.press("id:harness-finish-running-bot");
  await app.waitUntil(() => !app.shows("id:session-tasks-pill"));
  expect(app.shows("id:active-child-child-live-01")).toBe(false);
  await app.waitFor("id:msg-subagent-card-msg-live-bot");
  const finishedText = app.texts().join("\n");
  expect(finishedText).toContain("已核验全部引文");
  expect(finishedText).toContain("已完成");
});

test("sessions.send immediately refreshes and syncs onContextUsageChange and shows Antigravity startup stage before first delta", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(40);

  const beforeSync = app.texts().find((t) => t.startsWith("ctx:")) ?? "";
  expect(beforeSync.startsWith("ctx:1:")).toBe(true);

  // Switch to Antigravity model with delayed first delta
  await app.press("id:harness-ag-pending");
  await app.type("id:conversation-input", "继续");
  await app.press("id:composer-send-btn");
  await app.waitFor("id:conv-active-stage");

  // Immediately shows Antigravity CLI startup stage before first stream_delta arrives
  expect(app.shows("id:conv-active-stage")).toBe(true);
  expect(app.texts().join("\n")).toContain("正在启动 Antigravity CLI 并建立会话…");

  // Context usage is refreshed immediately after sessions.send resolves (before stream_delta done)
  await app.waitUntil(() => {
    const label = app.texts().find((t) => t.startsWith("ctx:")) ?? "";
    return label.startsWith("ctx:2:") && label !== beforeSync;
  });

  // Once stream_delta arrives, startup stage clears cleanly
  await wait(360);
  expect(app.shows("id:conv-active-stage")).toBe(false);
  expect(app.texts().join("\n")).toContain("Antigravity 已连接并开始回复。");
});

test("scrolling up in conversation reveals floating jump-to-latest button and clicking returns to bottom", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 760 });
  await app.press("id:review-later");
  await wait(40);

  // Load 200-turn dataset so list is tall and scrollable
  await app.press("id:harness-trigger-stress");
  await app.waitFor("id:conv-stress-badge");
  await wait(60);

  // Scroll upward away from bottom -> floating button appears
  await app.scroll("id:conversation-message-list", -800);
  await app.waitFor("id:conv-jump-latest-btn");
  expect(app.shows("id:conv-jump-latest-btn")).toBe(true);
  expect(app.texts().join("\n")).toContain("↓ 回到底部");

  // Click floating button -> scrolls back to latest and hides button
  await app.press("id:conv-jump-latest-btn");
  await app.waitUntil(() => !app.shows("id:conv-jump-latest-btn"));
  expect(app.shows("id:conv-jump-latest-btn")).toBe(false);
});

test("slash command palette supports ArrowDown/ArrowUp navigation and Tab quick fill into input", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(60);

  await app.type("id:conversation-input", "/");
  await app.waitFor("id:composer-commands");
  expect(app.shows("id:composer-commands-hint")).toBe(true);
  expect(app.texts().join("\n")).toContain("Tab 快速填入 · ↑↓ 切换");

  // Navigate to second item and press Tab to fill "/<cmd> " into input
  await app.keyboard.press("down");
  await wait(20);
  await app.keyboard.press("tab");
  await app.waitUntil(() => !app.shows("id:composer-commands"));
  expect(app.shows("id:composer-commands")).toBe(false);

  // Typing additional args and sending confirms Tab filled the slash command with trailing space
  await app.type("id:conversation-input", "arg1");
  await app.press("id:composer-send-btn");
  await wait(120);
  expect(app.texts().join("\n")).toContain("arg1");
});

test("composer bottom bar uses fit-content 30px controls and RouteBadges maps all 15 Laya domains", async () => {
  // 1. All 15 canonical Laya domains produce distinct badges
  const all15Domains = [
    "literature-web",
    "writing-review",
    "stats-ml",
    "knowledge-base",
    "data-compute",
    "single-cell-omics",
    "genomics",
    "bio-databases",
    "research-planning",
    "figures-presentation",
    "proteomics",
    "structural-bio",
    "drug-discovery",
    "clinical-epidemiology",
    "lab-protocols",
  ] as const;

  for (const domain of all15Domains) {
    const result = badges([{ kind: "jev", label: "任务分配", domains: [domain], status: "done" }]);
    expect(result.length).toBe(1);
    expect(result[0]!.label.length).toBeGreaterThan(0);
  }

  // 2. Home composer selects fit content tightly (no fixed 208px/140px void) and align on a 30px height baseline
  const homeApp = await open("../../tests/harnesses/screens/shell/__test_harness.tsx", {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop" } },
  });
  await homeApp.waitFor("id:composer-model-select");

  const homeModelBox = homeApp.layout("id:composer-model-select")!;
  const homeBotBox = homeApp.layout("id:composer-bot-select")!;
  const homeSubmitBox = homeApp.layout("id:composer-submit-btn")!;

  expect(homeModelBox.width).toBeLessThan(208);
  expect(homeModelBox.height).toBe(30);
  expect(homeBotBox.height).toBe(32);
  expect(homeSubmitBox.height).toBe(30);

  if (homeApp.shows("id:composer-project-select")) {
    const projectBox = homeApp.layout("id:composer-project-select")!;
    expect(projectBox.width).toBeLessThan(140);
    expect(projectBox.height).toBe(30);
  }

  // 3. Conversation composer model, thinking, attach, and send controls all align at 30px height with fit-content width
  const convApp = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", {
    width: 1280,
    height: 900,
    platform: "macos",
  });
  await convApp.press("id:review-later");
  await wait(40);

  const convModelBox = convApp.layout("id:conversation-model-select")!;
  const convThinkingBox = convApp.layout("id:composer-thinking-select")!;
  const convAttachBox = convApp.layout("id:composer-attach-btn")!;
  const convSendBox = convApp.layout("id:composer-send-btn")!;

  expect(convModelBox.width).toBeLessThan(208);
  expect(convModelBox.height).toBe(30);
  expect(convThinkingBox.width).toBeLessThan(120);
  expect(convThinkingBox.height).toBe(30);
  expect(convAttachBox.height).toBe(30);
  expect(convSendBox.height).toBe(30);
});

test("ConversationScreen syncs context maxTokens on model switch (1M), empty session fallback, and models update", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(40);

  // Initial model is Claude Sonnet 4 (200k)
  expect(app.texts()).toContain("ctxMax:200000");

  // 1. Switching model in composer to Gemini 4 Neon (1M) immediately updates maxTokens to 1_000_000
  await app.press("id:conversation-model-select");
  await app.press("Gemini 4 Neon");
  await app.waitUntil(() => app.texts().includes("ctxMax:1000000"));
  expect(app.texts()).toContain("ctxMax:1000000");

  // 2. Empty session returning maxTokens: 0 falls back to selected model's 1_000_000 (not 200_000)
  await app.press("id:harness-empty-zero-ctx");
  await wait(50);
  expect(app.texts()).toContain("ctxMax:1000000");

  // 3. Switch back to Claude Sonnet 4 (200k), then simulate Settings updating its contextWindow to 1M
  await app.press("id:conversation-model-select");
  await app.press("Claude Sonnet 4");
  await app.waitUntil(() => app.texts().includes("ctxMax:200000"));
  expect(app.texts()).toContain("ctxMax:200000");

  await app.press("id:harness-update-model-ctx-1m");
  await app.waitUntil(() => app.texts().includes("ctxMax:1000000"));
  expect(app.texts()).toContain("ctxMax:1000000");
});

test("idle conversation seamlessly takes over backend-initiated wake-up tool_stage and stream_delta", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(40);

  // Session starts idle
  expect(app.shows("id:composer-stop-btn")).toBe(false);
  expect(app.shows("id:msg-row-a-wake-1")).toBe(false);

  // Backend pushes tool_stage (thinking: running) for brand-new messageId without frontend sessions.send
  await app.press("id:harness-wake-idle-stage");
  await app.waitFor("id:msg-row-a-wake-1");
  expect(app.shows("id:msg-row-a-wake-1")).toBe(true);
  expect(app.shows("id:msg-process-bar-a-wake-1")).toBe(true);
  expect(app.shows("id:composer-stop-btn")).toBe(true);
  expect(app.texts().join("\n")).toContain("汇总子助手回执");

  // Backend follows up with stream_delta chunks and done: true
  await app.press("id:harness-wake-idle-stream");
  await app.waitUntil(() => app.texts().join("\n").includes("已确认 3 处关键指标一致。"));
  await app.waitUntil(() => !app.shows("id:composer-stop-btn"));

  const finalText = app.texts().join("\n");
  expect(finalText).toContain("子助手回执汇总：已确认 3 处关键指标一致。");
  expect(app.shows("id:composer-stop-btn")).toBe(false);
});

test("backend wake-up after user abort is not swallowed while stale tail of aborted message stays ignored", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(40);

  // Start a slow stream and abort it so streamTerminated = true and terminatedMessageId is recorded
  await app.press("id:harness-toggle-slow");
  await app.type("id:conversation-input", "触发可中止的长任务");
  await app.press("id:composer-send-btn");
  await wait(70);
  expect(app.shows("id:composer-stop-btn")).toBe(true);

  await app.press("id:composer-stop-btn");
  await wait(40);
  expect(app.shows("id:composer-stop-btn")).toBe(false);

  // Stale tail chunk for the aborted messageId must be ignored
  await app.press("id:harness-emit-stale-tail");
  await wait(80);
  expect(app.texts().join("\n")).not.toContain("旧流残余尾包不应出现");
  expect(app.shows("id:composer-stop-btn")).toBe(false);

  // Backend wakes up with a different messageId (a-wake-2) via tool_stage + stream_delta
  await app.press("id:harness-wake-after-abort");
  await app.waitFor("id:msg-row-a-wake-2");
  await app.waitUntil(() => app.texts().join("\n").includes("子助手结果已完整送达。"));
  await app.waitUntil(() => !app.shows("id:composer-stop-btn"));

  const afterWake2 = app.texts().join("\n");
  expect(afterWake2).toContain("中止后新唤醒回复：子助手结果已完整送达。");
  expect(afterWake2).not.toContain("旧流残余尾包不应出现");

  // Also verify direct stream_delta-only wake-up after a second abort (a-wake-3)
  await app.press("id:harness-toggle-slow");
  await app.type("id:conversation-input", "第二次中止测试");
  await app.press("id:composer-send-btn");
  await wait(70);
  await app.press("id:composer-stop-btn");
  await wait(40);
  expect(app.shows("id:composer-stop-btn")).toBe(false);

  await app.press("id:harness-emit-stale-tail");
  await wait(80);
  expect(app.texts().join("\n")).not.toContain("旧流残余尾包不应出现");

  await app.press("id:harness-wake-delta-only");
  await app.waitUntil(() => app.texts().join("\n").includes("未经 tool_stage 也正常接管。"));
  await app.waitUntil(() => !app.shows("id:composer-stop-btn"));
  expect(app.texts().join("\n")).toContain("纯流式唤醒正文：未经 tool_stage 也正常接管。");
});

test("system wake-up notice in history renders as centered system MetaTag rather than a user bubble", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__test_harness__.tsx", { width: 1280, height: 900 });
  await app.press("id:review-later");
  await wait(40);

  await app.press("id:harness-system-wake-session");
  await app.waitFor("id:msg-row-sys-wake-1");

  const texts = app.texts();
  expect(texts.join("\n")).toContain("子助手回执已送达（run-123 · 已完成），已自动唤醒主助手汇总");
  // Not rendered as a user bubble (no user label, no copy/resend buttons, no assistant meta row)
  expect(texts).not.toContain("你");
  expect(app.shows("id:msg-copy-sys-wake-1")).toBe(false);
  expect(app.shows("id:msg-resend-sys-wake-1")).toBe(false);
  expect(app.shows("id:msg-meta-sys-wake-1")).toBe(false);
});
