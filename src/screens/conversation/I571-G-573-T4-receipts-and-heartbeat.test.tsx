import { expect, open, test } from "nsh/test";
import type { ChatMessage, SubBotReceipt, SubagentHandoffSnapshot } from "../../client";
import { formatJevRouteSummary } from "./MessageProcessCard";
import {
  deriveReceiptKey,
  isPureReceiptRow,
  resolveReceiptBody,
  resolveReceiptDisplayName,
  resolveReceiptSummary,
  upsertSubBotReceipt,
} from "./receipt-reducer";
import { badges, domainDisplayName } from "./RouteBadges";
import { createElapsedTicker, formatHeartbeatDuration, formatRunningHeartbeat } from "./stage-heartbeat";
import { resolveSafeReceiptArtifactPath } from "./SubBotReceiptRow";
import { childEvent, receiptLabel, upsertHandoff, upsertTrace } from "./turn";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function makeReceipt(overrides: Partial<SubBotReceipt> = {}): SubBotReceipt {
  return {
    receiptKey: "sess-1:run-a:handoff-1",
    parentSessionId: "sess-1",
    runId: "run-a",
    handoffId: "handoff-1",
    parentMessageId: "parent-msg-1",
    childSessionId: "child-a",
    botId: "ops-guard",
    botDisplayName: "Drone Ops 工单值守",
    revision: 2,
    createdAt: 1_734_930_060_000,
    outcome: "succeeded",
    verdict: "pass",
    subject: "Item #567 + #568 核验",
    summary: "Re: Item #567 + #568 三条已过审分支核验通过",
    body: "## 核验完成\n全部门禁通过。",
    artifacts: [{ path: "reports/verify.md", kind: "report" }],
    isUnreported: false,
    verification: "signed",
    ...overrides,
  };
}

function makeHandoff(overrides: Partial<SubagentHandoffSnapshot> = {}): SubagentHandoffSnapshot {
  const receipt = overrides.receipt;
  return {
    childSessionId: receipt?.childSessionId ?? "child-a",
    runId: receipt?.runId,
    botId: "beetle",
    roleName: receipt?.botDisplayName ?? "Drone Ops 工单值守",
    title: "任务标题",
    task: "原始派发任务文案",
    status: "completed",
    summary: receipt?.summary ?? "快照摘要",
    stepCount: 3,
    childMessages: [],
    revision: receipt?.revision ?? 2,
    ...overrides,
  };
}

test("I571-G reducer: 3 parallel sub-bots under same parentMessageId get 3 distinct rows and preserve parent prose", () => {
  const parentRow: ChatMessage = {
    id: "parent-msg-1",
    role: "assistant",
    botId: "bee",
    content: "主助手正在汇总三路子任务结果。",
    createdAt: 1_734_930_000_000,
  };
  let rows: readonly ChatMessage[] = [parentRow];

  const runs = [
    { runId: "run-1", handoffId: "h-1", child: "c-1", name: "文献侦察", createdAt: 1_734_930_010_000 },
    { runId: "run-2", handoffId: "h-2", child: "c-2", name: "单细胞分析", createdAt: 1_734_930_020_000 },
    { runId: "run-3", handoffId: "h-3", child: "c-3", name: "盲审核查", createdAt: 1_734_930_030_000 },
  ];

  for (const r of runs) {
    const receipt = makeReceipt({
      receiptKey: `sess-1:${r.runId}:${r.handoffId}`,
      runId: r.runId,
      handoffId: r.handoffId,
      childSessionId: r.child,
      botDisplayName: r.name,
      createdAt: r.createdAt,
      summary: `${r.name}已完成回执`,
    });
    rows = upsertHandoff(rows, {
      type: "subagent_handoff",
      sessionId: "sess-1",
      messageId: "parent-msg-1",
      handoff: makeHandoff({ receipt }),
    });
  }

  expect(rows.length).toBe(4);
  expect(rows[0]!.id).toBe("parent-msg-1");
  expect(rows[0]!.content).toBe("主助手正在汇总三路子任务结果。");
  expect(rows[0]!.subagentHandoff).toBeUndefined();
  expect(rows.slice(1).map((m) => m.id)).toEqual([
    "sess-1:run-1:h-1",
    "sess-1:run-2:h-2",
    "sess-1:run-3:h-3",
  ]);
  for (const row of rows.slice(1)) {
    expect(isPureReceiptRow(row)).toBe(true);
  }
});

test("I571-G reducer: revision/terminal priority, system notice dedup, custom name, and summary priority", () => {
  const runningHandoff = makeHandoff({
    runId: "run-rev",
    childSessionId: "child-rev",
    status: "running",
    revision: 1,
    summary: "正在运行",
  });
  const finalReceipt = makeReceipt({
    receiptKey: "sess-1:run-rev:h-final",
    runId: "run-rev",
    handoffId: "h-final",
    childSessionId: "child-rev",
    revision: 2,
    createdAt: 1_734_930_090_000,
    botDisplayName: "Drone Ops 工单值守",
    summary: "正式汇报摘要优先显示",
    subject: "回执主题",
  });
  const finalHandoff = makeHandoff({ receipt: finalReceipt, status: "completed", revision: 2 });

  // Start with running snapshot + system wake notice
  let rows: readonly ChatMessage[] = [
    {
      id: "sys-wake-run-rev",
      role: "system",
      content: "子助手回执已送达（run-rev · 已完成），已自动唤醒主助手汇总",
      createdAt: 1_734_930_085_000,
    },
    {
      id: "sys-unrelated",
      role: "system",
      content: "子助手回执已送达（run-other · 已完成），已自动唤醒主助手汇总",
      createdAt: 1_734_930_086_000,
    },
  ];
  rows = upsertTrace(rows, {
    type: "tool_stage",
    sessionId: "sess-1",
    messageId: "parent-1",
    stage: "子助手运行中",
    phase: "running",
    steps: [],
    handoff: runningHandoff,
  });
  // Before formal receipt arrives, system wake notice stays untouched
  expect(rows.some((m) => m.id === "sys-wake-run-rev")).toBe(true);

  // Formal receipt upgrades row, updates timestamp to delivery time, and deduplicates matching system notice only
  rows = upsertSubBotReceipt(rows, {
    sessionId: "sess-1",
    handoff: finalHandoff,
    messageId: "parent-1",
  });
  expect(rows.some((m) => m.id === "sys-wake-run-rev")).toBe(false);
  expect(rows.some((m) => m.id === "sys-unrelated")).toBe(true);

  // Stale lower-revision event must be rejected
  const afterStale = upsertSubBotReceipt(rows, {
    sessionId: "sess-1",
    handoff: runningHandoff,
    messageId: "parent-1",
  });
  const receiptRow = afterStale.find((m) => m.id === "sess-1:run-rev:h-final")!;
  expect(receiptRow.subagentHandoff?.status).toBe("completed");
  expect(receiptRow.createdAt).toBe(1_734_930_090_000);
  expect(resolveReceiptDisplayName(receiptRow.subagentHandoff!, true)).toBe("Drone Ops 工单值守");
  expect(resolveReceiptSummary(receiptRow.subagentHandoff!, true)).toBe("正式汇报摘要优先显示");
  expect(resolveReceiptBody(receiptRow.subagentHandoff!, true)).toContain("全部门禁通过");

  // Legacy fallback without receipt
  const legacy: SubagentHandoffSnapshot = {
    childSessionId: "legacy-child",
    botId: "mantis",
    roleName: "custom-reviewer",
    title: "旧标题",
    task: "旧任务",
    status: "completed",
    summary: "",
    stepCount: 1,
    childMessages: [{ id: "cm1", role: "assistant", content: "旧正文", createdAt: 1 }],
  };
  expect(deriveReceiptKey("sess-1", legacy)).toBe("legacy:sess-1:legacy-child");
  expect(resolveReceiptDisplayName(legacy, true)).toBe("custom-reviewer");
  expect(resolveReceiptSummary(legacy, true)).toBe("旧任务");
  expect(resolveReceiptBody(legacy, true)).toBe("旧正文");
});

test("I573-T4 domains & heartbeat formatting: lab-engineering + all canonical domains + elapsed stages", () => {
  expect(domainDisplayName("lab-engineering", true)).toBe("实验平台与工程");
  expect(domainDisplayName("lab-engineering", false)).toBe("Lab Engineering");

  const missingCanonical = [
    "lab-engineering",
    "chem-protein-drug",
    "imaging-medical",
    "physics-geo-materials",
    "external-apps",
  ] as const;
  for (const id of missingCanonical) {
    const out = badges([{ kind: "jev", label: "任务分配", domains: [id], status: "done" }], true);
    expect(out.length).toBe(1);
    expect(out[0]!.label).toContain("能力域 · ");
  }

  const jevStep = {
    id: "jev-lab",
    kind: "jev" as const,
    label: "任务分配",
    domains: ["lab-engineering"],
    detail: "laya local fast-brain",
    durationMs: 4646,
    status: "done" as const,
  };
  const routeSummary = formatJevRouteSummary(jevStep, [jevStep], true);
  expect(routeSummary).toContain("实验平台与工程");
  expect(routeSummary).not.toContain("已完成任务路由");

  expect(formatHeartbeatDuration(18)).toBe("18s");
  expect(formatHeartbeatDuration(65)).toBe("1m 05s");
  expect(formatHeartbeatDuration(3720)).toBe("1h 02m");

  expect(formatRunningHeartbeat([{ id: "j", kind: "jev", label: "任务分配", status: "done" }], true, 0, true)).toBe(
    "正在组织回复…",
  );
  expect(formatRunningHeartbeat([{ id: "j", kind: "jev", label: "任务分配", status: "done" }], true, 18, true)).toBe(
    "等待模型响应 · 18s",
  );
  expect(
    formatRunningHeartbeat([{ id: "t", kind: "thinking", label: "思考中", status: "running" }], false, 12, true),
  ).toBe("深度思考中 · 12s");
  expect(
    formatRunningHeartbeat(
      [{ id: "c", kind: "tool", label: "执行代码", detail: "ssh upload.sh", status: "running" }],
      false,
      34,
      true,
    ),
  ).toBe("执行代码 (ssh) · 34s");
  expect(
    formatRunningHeartbeat([{ id: "r", kind: "tool", label: "网络重连 (2/3)", status: "running" }], false, 4, true),
  ).toBe("网络重连 (2/3) · 4s");
});

test("I571-G UI: pure receipt strip expands inline with MarkdownBody wide table, artifact preview, and child view", async () => {
  const app = await open("../../../tests/harnesses/screens/conversation/__i571g_573t4_harness__.tsx", {
    width: 900,
    height: 820,
    platform: "macos",
  });
  const receiptId = "sess-i571g:run-ops-571:handoff-ops-1";
  await app.waitFor(`id:msg-subagent-card-${receiptId}`);

  // 1. Assistant message itself renders WideTable via AssistantMarkdown -> MarkdownBody
  expect(app.shows("id:msg-row-msg-parent-a1")).toBe(true);
  expect(app.shows("id:wide-table")).toBe(true);
  expect(app.texts().join("\n")).toContain("7 列 · 2 行");

  // 2. Pure receipt row skips assistant footer (msg-meta-*) and displays real botDisplayName + summary + ›
  expect(app.shows(`id:msg-meta-${receiptId}`)).toBe(false);
  expect(app.shows(`id:subbot-receipt-detail-${receiptId}`)).toBe(false);
  const collapsedTexts = app.texts().join("\n");
  expect(collapsedTexts).toContain("Drone Ops 工单值守");
  expect(collapsedTexts).toContain("Re: Item #567 + #568");
  expect(app.shows(`id:subbot-receipt-chevron-${receiptId}`)).toBe(true);

  // 3. Click row -> expands in-place with verification badge, MarkdownBody wide table, clickable artifact, and open-child button
  await app.press(`id:msg-subagent-card-${receiptId}`);
  await app.waitFor(`id:subbot-receipt-detail-${receiptId}`);
  expect(app.shows(`id:subbot-receipt-body-${receiptId} >> id:wide-table`)).toBe(true);
  const expandedTexts = app.texts().join("\n");
  expect(expandedTexts).toContain("已验签");
  expect(expandedTexts).toContain("热更新核验报告");
  expect(expandedTexts).toContain("打开子会话");

  // 4. Click artifact link -> triggers authorized onOpenAttachment with cwd-resolved path
  await app.press(`id:subbot-receipt-artifact-${receiptId}-0`);
  await wait(30);
  expect(app.texts().join("\n")).toContain("preview:/research/drone-ops/reports/hot-channel-verify.md");

  // 5. Click "打开子会话" -> opens coplanar SubagentChildView
  await app.press(`id:subbot-receipt-open-child-${receiptId}`);
  await app.waitFor("id:subagent-child-view");
  expect(app.texts().join("\n")).toContain("全部 4 项检查通过");
  await app.press("id:subagent-back-btn");
  await app.waitFor("id:conversation-message-list");
});

test("I573-T4 UI: early tool_stage race binds streamingMessageId, live heartbeat ticks, and disconnect/error show 1-click retry", async () => {
  const app = await open("../../../tests/harnesses/screens/conversation/__i571g_573t4_harness__.tsx", {
    width: 900,
    height: 820,
    platform: "macos",
  });
  await app.waitFor("id:conversation-input");

  // 1. Race condition: drone-route-hint (lab-engineering, done) arrives BEFORE sessions.send returns
  await app.press("id:harness-mode-race");
  await app.type("id:conversation-input", "继续排查实验平台脚本");
  await app.press("id:composer-send-btn");
  await app.waitFor("id:msg-process-bar-msg-race-1");
  await wait(60);

  // streamingMessageId MUST be bound: stop button stays active, single-track process rail stays compact (no duplicate footer stage & no redundant "执行中")
  expect(app.shows("id:composer-stop-btn")).toBe(true);
  expect(app.shows("id:conv-active-stage")).toBe(false);
  expect(app.shows("id:msg-process-steps-msg-race-1")).toBe(false);
  expect(app.shows("id:msg-process-stream-bar-msg-race-1")).toBe(true);
  const raceTexts = app.texts().join("\n");
  expect(raceTexts).toContain("实验平台与工程");
  expect(raceTexts).not.toContain("执行中");
  expect(raceTexts).not.toContain("已完成任务路由");

  // Wait > 1.1s for live 1s heartbeat ticker to show elapsed waiting seconds (`等待模型响应 · 1s`)
  await wait(1150);
  expect(app.texts().join("\n")).toContain("等待模型响应 ·");

  // Clicking the header expands step timeline in-place with human-readable route summary
  await app.press("id:msg-process-fold-msg-race-1");
  await app.waitFor("id:msg-process-steps-msg-race-1");
  expect(app.texts().join("\n")).toContain("命中「实验平台与工程」域");

  // Finish the race turn cleanly
  await app.press("id:harness-finish-race");
  await app.waitUntil(() => !app.shows("id:composer-stop-btn"));
  expect(app.texts().join("\n")).toContain("竞态绑定修复验证完成。");

  // 2. Host disconnect while running -> immediately terminates fake running state + shows error & 1-click retry
  await app.press("id:harness-mode-disconnect");
  await app.type("id:conversation-input", "测试断连恢复指令");
  await app.press("id:composer-send-btn");
  await app.waitFor("id:conv-error-banner");
  expect(app.shows("id:composer-stop-btn")).toBe(false);
  expect(app.texts().join("\n")).toContain("ECONNRESET");
  expect(app.shows("id:conv-retry-btn")).toBe(true);

  // Clicking 1-click retry resends original prompt and succeeds
  await app.press("id:conv-retry-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("已成功完成重试：测试断连恢复指令"));
  expect(app.shows("id:conv-error-banner")).toBe(false);

  // 3. Stage error without steps while running -> terminates running state + exposes 1-click retry
  await app.press("id:harness-mode-stage-err");
  await app.type("id:conversation-input", "测试超时重试指令");
  await app.press("id:composer-send-btn");
  await app.waitFor("id:conv-error-banner");
  expect(app.shows("id:composer-stop-btn")).toBe(false);
  expect(app.texts().join("\n")).toContain("重试 3 次后连接超时");
  expect(app.shows("id:conv-retry-btn")).toBe(true);
});

test("I571-G security & correctness regressions: safe artifact paths, unreported->formal dedup, terminal/blocked guards, and heartbeat reset", async () => {
  // 1. Artifact path validation fails closed on traversal, URI schemes, and out-of-workspace absolute paths
  expect(resolveSafeReceiptArtifactPath("reports/verify.md", "/research/proj")).toBe("/research/proj/reports/verify.md");
  expect(resolveSafeReceiptArtifactPath("/research/proj/out/a.tsv", "/research/proj")).toBe("/research/proj/out/a.tsv");
  expect(resolveSafeReceiptArtifactPath("../../.ssh/id_rsa", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("/Applications/Calculator.app", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("/etc/passwd", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("file:///etc/passwd", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("javascript:alert(1)", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("../../secret.txt")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("/etc/passwd")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("reports/ok.md")).toBe("reports/ok.md");

  // 2. Unreported -> formal receipt upgrade with different handoffId must update in-place without duplicates
  const unreported = makeHandoff({
    runId: "run-u",
    childSessionId: "c-u",
    status: "completed",
    receipt: makeReceipt({
      receiptKey: "sess-1:run-u:unreported",
      runId: "run-u",
      handoffId: "unreported",
      childSessionId: "c-u",
      isUnreported: true,
      revision: 1,
    }),
  });
  const formal = makeHandoff({
    runId: "run-u",
    childSessionId: "c-u",
    status: "completed",
    receipt: makeReceipt({
      receiptKey: "sess-1:run-u:h-formal",
      runId: "run-u",
      handoffId: "h-formal",
      childSessionId: "c-u",
      isUnreported: false,
      revision: 2,
      summary: "正式回执已升级",
    }),
  });
  let rows = upsertSubBotReceipt([], { sessionId: "sess-1", handoff: unreported, messageId: "p1" });
  rows = upsertSubBotReceipt(rows, { sessionId: "sess-1", handoff: formal, messageId: "p1" });
  expect(rows.length).toBe(1);
  expect(rows[0]!.id).toBe("sess-1:run-u:h-formal");

  // 3. Same-revision blocked receipt must NOT overwrite succeeded terminal receipt
  const sameRevBlocked = makeHandoff({
    runId: "run-u",
    childSessionId: "c-u",
    status: "blocked",
    receipt: makeReceipt({
      receiptKey: "sess-1:run-u:h-formal",
      runId: "run-u",
      handoffId: "h-formal",
      childSessionId: "c-u",
      outcome: "blocked",
      revision: 2,
    }),
  });
  const afterSameRevBlocked = upsertSubBotReceipt(rows, { sessionId: "sess-1", handoff: sameRevBlocked, messageId: "p1" });
  expect(afterSameRevBlocked[0]!.subagentHandoff?.receipt?.outcome).toBe("succeeded");

  // 4. Late straggler child stream event must NOT flip completed formal receipt back to running
  const afterLate = childEvent(formal, {
    type: "stream_delta",
    sessionId: "c-u",
    messageId: "cm-late",
    delta: "late chunk",
    done: false,
  });
  expect(afterLate.status).toBe("completed");
  expect(receiptLabel(makeHandoff({ status: "completed", receipt: makeReceipt({ outcome: "cancelled" }) }))).toContain("任务未完成");

  // 5. createElapsedTicker resets anchor when active flips true -> false -> true (1-click retry)
  let active = true;
  const elapsed = createElapsedTicker(() => active, () => "connecting", 20);
  expect(elapsed()).toBe(0);
  await wait(1050);
  expect(elapsed()).toBeGreaterThanOrEqual(1);
  active = false;
  expect(elapsed()).toBe(0);
  active = true;
  expect(elapsed()).toBe(0);
});
