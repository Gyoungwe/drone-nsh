import { createMockFixtureDriver } from "../../../tests/mocks";
import { open, test, expect } from "nsh/test";

test("能力签仅使用本轮已上报的调用及次数", () => {
  const call = { kind:"tool", label:"调用工具", status:"done" } as const;
  expect(badges([call]).length).toBe(0);
  const labels = badges([
    { ...call, capability: { kind:"mcp", name:"lookup", source:"papers", count:3 } },
    { ...call, status:"running", capability:{kind:"skill", name:"review",source:"research",count:1} },
  ]).map(item => item.label);
  expect(labels).toContain("加载：papers · lookup MCP ×3");
  expect(labels).toContain("正在展开：review 技能 ×1");
});

import { createReviews } from "./ReviewDialogs";
import { badges } from "./RouteBadges";
import { formatJevRouteSummary } from "./MessageRow";

test("保留路由提示和实际调用，重复工具只显示一个标签", () => {
  const run = { kind: "tool", label: "执行分析", status: "done" } as const;
  const labels = badges([
    { kind: "jev", label: "任务分配", domains: ["writing-review", "literature-web"], status: "done" },
    run, run,
  ]).map(item => item.label);
  expect(labels.join("|")).toBe("能力域 · 写作审稿|能力域 · 文献|▶ 运行");
});
import { railWidth, sessionTitle, workspaceLabel } from "./layout";
import { phase, recentSteps, receiptLabel, traceSummary, upsertTrace } from "./turn";

test("只处理当前会话的提案，采纳后回读项目或全局记忆", async () => {
  for (const scope of ["项目", "全局"]) {
    const app = await open("../../../tests/harnesses/screens/conversation/__proposal_harness__.tsx");
    await app.waitFor("采纳到" + scope);
    await app.press("采纳到" + scope);
    await app.waitFor("已写入" + scope + "记忆");
    expect(app.shows("忽略")).toBe(false);
  }
});

test("连续审批按请求去重，断开清空，恢复只展示本会话尚未处理的请求", async () => {
  const client = createMockFixtureDriver();
  const session = "sess-lung-gut-01";
  const detail = await client.sessions.get(session);
  const reviews = createReviews();
  reviews.restore(detail);
  const request = { ...detail.pendingPermission!, requestId: "second" };
  for (const sessionId of ["other", session, session])
    reviews.receive({ type: "permission_request", request: { ...request, sessionId } }, session, client);
  expect(reviews.pending().length).toBe(3);
  const first = reviews.pending()[0]!;
  await reviews.submit(first, () => client.ops.approveAction(first.requestId, "deny"));
  expect(reviews.pending()[0]!.requestId).toBe("second");
  reviews.receive({ type: "permission_resolved", requestId: "second", decision: "deny" }, session, client);
  expect(reviews.processed()).toBe(2);
  reviews.receive({ type: "connection_state", state: "disconnected" }, session, client);
  expect(reviews.pending().length).toBe(0);
  reviews.receive({ type: "connection_state", state: "connected" }, session, client);
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(reviews.pending()[0]!.requestId).toBe(detail.pendingAsk!.requestId);
});

test("子助手完成回执保留任务，旧事件不会重新激活任务", () => {
  const event = {
    type: "tool_stage", sessionId: "parent", messageId: "turn", steps: [], stage: "子助手", phase: "running",
    handoff: { childSessionId: "child", botId: "bee", title: "审核", task: "核对报告", status: "running",
      stepCount: 0, childMessages: [], summary: "", revision: 1 },
  } as const;
  const rows = upsertTrace([], event);
  const completed = upsertTrace(rows, { ...event, messageId: "next", handoff: {
    ...event.handoff, task: undefined, status: "completed", revision: 2, artifactCount: 1, checkCount: 2, verdict: "pass",
  } });
  const result = upsertTrace(completed, event);
  expect(result.length).toBe(1);
  expect(result[0]!.subagentHandoff!.task).toBe("核对报告");
  const child = result[0]!.subagentHandoff!;
  expect(receiptLabel(child)).toBe("已完成 · 结论：通过 · 产物 1 份 · 检查 2 项");
  expect(receiptLabel({...child, verdict:"issue"})).toContain("已完成 · 结论：有保留");
  expect(receiptLabel({...child, verdict:"fail"})).toContain("已完成 · 结论：不通过");
  expect(receiptLabel({...child, status:"failed", verdict:"issue"})).not.toContain("已完成");
});

test("过程按稳定 ID 合并，显示当前动作和来源数，完成折叠，错误保留", () => {
  const event = {
    type: "tool_stage",
    messageId: "turn",
    sessionId: "s",
    stage: "读取文件",
    phase: "running",
    steps: [{ id: "read", label: "读取文件", kind: "tool", status: "running", sourceCount: 2 }],
  } as const;
  const rows = upsertTrace([], event);
  expect(traceSummary(rows[0]!.processSteps!, true)).toContain("读取文件 · 2");
  for (const status of ["done", "error"] as const) {
    const steps = upsertTrace(rows, { ...event, steps: [{ ...event.steps[0], status }] })[0]!.processSteps!;
    expect(steps.length).toBe(1);
    expect(phase(steps)).toBe(status);
  }
});

test("upsertTrace 保持 jev 置顶第一行并实时更新 thinking detail", () => {
  const base = {
    type: "tool_stage",
    messageId: "turn-jev",
    sessionId: "s",
    stage: "思考中",
    phase: "running",
  } as const;
  let rows = upsertTrace([], {
    ...base,
    steps: [{ id: "think-1", kind: "thinking", label: "思考中", detail: "先检查样本批次", status: "running" }],
  });
  rows = upsertTrace(rows, {
    ...base,
    steps: [{ id: "tool-1", kind: "tool", label: "读取索引", detail: "capability-index/index.json", status: "done" }],
  });
  // Late-arriving jev step must be inserted at index 0
  rows = upsertTrace(rows, {
    ...base,
    steps: [{ id: "jev-1", kind: "jev", label: "任务分配", status: "running" }],
  });
  expect(rows[0]!.processSteps!.map((s) => s.id)).toEqual(["jev-1", "think-1", "tool-1"]);

  // Updating thinking detail and jev status preserves order and updates detail in-place
  rows = upsertTrace(rows, {
    ...base,
    steps: [
      { id: "think-1", kind: "thinking", label: "思考完成", detail: "先检查样本批次，再运行 scVI 评估", status: "done" },
      { id: "jev-1", kind: "jev", label: "任务分配", status: "done" },
    ],
  });
  const steps = rows[0]!.processSteps!;
  expect(steps.map((s) => s.id)).toEqual(["jev-1", "think-1", "tool-1"]);
  expect(steps[0]!.status).toBe("done");
  expect(steps[1]!.detail).toBe("先检查样本批次，再运行 scVI 评估");
  expect(steps[1]!.status).toBe("done");
});

test("子助手只展示最近三步", () => {
  const lines = recentSteps({
    childSessionId: "child",
    title: "资料",
    botId: "bee",
    status: "running",
    summary: "",
    stepCount: 4,
    childMessages: ["一", "二", "三", "四"].map((content) => ({
      id: content,
      content,
      role: "assistant",
      createdAt: 0,
    })),
  });
  expect(lines.join("")).toBe("二三四");
});

test("本轮记忆可由右栏打开原文",async()=>{
 const app=await open("../../../__app_harness__.tsx",{width:1600,height:950,platform:"macos"});
 await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.press("id:review-later");
 await app.waitFor("id:turn-memory");
 await app.wait(80);
 expect(app.texts("id:turn-sources-header-memory-header").join("")).toBe("本轮记忆1");
 expect(app.texts("id:turn-sources-header-knowledge-header").join("")).toBe("本轮知识库1");
 await app.press("id:turn-memory >> text:scVI 跨组织整合标准参数");
 await app.waitFor("id:source-original");
 await app.press("← 返回本轮来源");
 await app.press("id:turn-memory >> text:scVI 批次校正基准参数");
 await app.wait(50);
 expect(app.texts().join("|")).toContain("保留 condition 生物学差异");
 await app.press("← 返回本轮来源");
 await app.type("id:conversation-input", "新一轮");
 await app.press("id:composer-send-btn");
 await app.waitFor("id:turn-sources-empty");
});

test("默认标题和临时工作区", () => {
  expect(sessionTitle("Untitled session")).toBe("新会话");
  expect(workspaceLabel("/var/folders/T/nsh-test-1")).toBe("默认工作区");
});

test("拖宽右栏时阅读区最多 1040", async () => {
  expect(railWidth(0, 1300)).toBe(296);
  const app = await open("../../../__app_harness__.tsx", { width: 1800, height: 950, platform: "macos" });
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.press("id:review-later");
  await app.waitFor("id:conversation-message-list");
  const list = app.layout("id:conversation-message-list")!;
  const row = app.layout("id:conv-row-column-msg-u1")!;
  expect(list.width > 1040).toBe(true);
  // Reading width stays 1040: 1080 column minus the two 20pt scrollbar gutters.
  expect(row.width).toBe(1080);
  await app.drag("id:rail-resize", { x: -100 });
  expect(app.layout("id:conversation-rail")!.width > 350).toBe(true);
});

test("会话 List 铺满窗格全宽，滚动条贴画布外缘且不压气泡", async () => {
  const app = await open("../../../__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.press("id:review-later");
  await app.waitFor("id:conversation-message-list");
  const screen = (app.layout("id:dock-conversation-sess-lung-gut-01") ?? app.layout("id:screen-conversation"))!;
  const list = app.layout("id:conversation-message-list")!;
  const row = app.layout("id:conv-row-column-msg-u1")!;
  // The list spans the whole pane (no 16pt side inset), so its scrollbar rides the canvas edge.
  expect(list.x).toBe(screen.x);
  expect(list.width).toBe(screen.width);
  // Rows keep a ≥20pt gutter on the right: the 5pt bar never reaches a bubble.
  expect(list.x + list.width - (row.x + row.width - 20) >= 20).toBe(true);
});

test("附件失效时阻止发送，保留草稿并允许移除", async () => {
  const app = await open("../../../tests/harnesses/screens/conversation/__test_harness__.tsx");
  await app.press("id:review-later");
  await app.press("id:harness-toggle-slow");
  await app.press("id:composer-attach-btn");
  await app.type("id:conversation-input", "文件检查");
  await app.press("id:composer-send-btn");
  await app.wait(80);
  expect(app.texts().join(" ")).toContain("无法读取附件");
  expect(app.shows("id:attachment-chip-att-py")).toBe(true);
  await app.press("id:attachment-remove-att-py");
  expect(app.shows("id:conv-error-banner")).toBe(false);
});

test("InlineAskCard 完整显示多行长 prompt、支持多选全选清空并提交正确 payload", async () => {
  const app = await open("../../../tests/harnesses/screens/conversation/__ask_harness__.tsx", { width: 800, height: 820 });
  await app.waitFor("id:ask-card-ask-mcp-long");

  // Long multi-line prompt must expand naturally without 65px clipping
  const promptBox = app.layout("id:ask-prompt-q-mcp")!;
  expect(promptBox.clipped).toBe(false);
  expect(promptBox.height > 100).toBe(true);
  const fullText = app.texts().join("\n");
  expect(fullText).toContain("1. PubMed MCP");
  expect(fullText).toContain("4. AlphaFold DB MCP");

  // Select all via ask-toggle-all-<qid>
  expect(app.texts()).toContain("全选");
  await app.press("id:ask-toggle-all-q-mcp");
  expect(app.texts()).toContain("清空");
  expect(app.texts()).toContain("提交答复（已选 4 项）");

  // Clear all via ask-toggle-all-<qid>
  await app.press("id:ask-toggle-all-q-mcp");
  expect(app.texts()).toContain("全选");
  expect(app.texts()).toContain("提交答复");

  // Select all, toggle off one option, add note, and verify submitted payload
  await app.press("id:ask-toggle-all-q-mcp");
  await app.press("Ensembl 基因组坐标服务（Apache-2.0）");
  expect(app.texts()).toContain("提交答复（已选 3 项）");
  await app.type("id:ask-note-q-mcp", "仅限只读查询");
  await app.press("id:ask-submit-ask-mcp-long");
  await app.waitFor("id:ask-submitted-payload");

  const payload = JSON.parse(app.texts().find((t) => t.startsWith("{"))!);
  expect(payload).toEqual({
    requestId: "ask-mcp-long",
    answers: {
      "q-mcp": [
        "PubMed 文献检索服务（NCBI）",
        "UniProt 蛋白注释服务（EMBL-EBI）",
        "AlphaFold 结构预测库（CC BY 4.0）",
        "仅限只读查询",
      ],
    },
  });
});

test("RouteBadges 去重 tool_search 与查找工具，超 5 胶囊折叠 +N 且 Fold 不与右侧状态重叠", async () => {
  const deduped = badges([
    { kind: "tool", label: "查找工具", status: "done" },
    { kind: "tool", label: "tool_search", status: "done", capability: { kind: "extension-tool", name: "tool_search", source: "core", count: 1 } },
  ]).map((b) => b.label);
  expect(deduped).not.toContain("查找工具");
  expect(deduped).toContain("加载：tool_search 工具 ×1");

  const app = await open("../../../tests/harnesses/screens/conversation/__fold_badges_harness__.tsx", { width: 640, height: 400 });
  await app.waitFor("id:fold-route-test");
  expect(app.shows("id:turn-route-overflow")).toBe(true);
  expect(app.texts()).toContain("+3");
  expect(app.texts()).not.toContain("查找工具");

  const routeBox = app.layout("id:turn-route")!;
  const trailingBox = app.layout("id:fold-trailing-status")!;
  expect(trailingBox.clipped).toBe(false);
  expect(routeBox.x + routeBox.width <= trailingBox.x + 1).toBe(true);
});

test("#6 路由摘要可读性：无来源时隐藏 0 条来源，jev 步骤展示人话摘要", () => {
  const noSourceSteps = [
    { id: "t1", kind: "tool", label: "读取文件", status: "running" },
  ] as const;
  expect(traceSummary(noSourceSteps, true)).toBe("读取文件");
  expect(traceSummary(noSourceSteps, true)).not.toContain("0 条来源");

  const layaStep = {
    id: "jev-1",
    kind: "jev",
    label: "任务分配",
    domains: ["data-compute"],
    detail: "laya local fast-brain",
    durationMs: 58,
    status: "done",
  } as const;
  expect(formatJevRouteSummary(layaStep, [layaStep], true)).toBe(
    "命中「计算」域（Laya 快脑 · 58ms）· 已按需解锁计算工具",
  );

  const ruleWithRecall = [
    {
      id: "jev-2",
      kind: "jev",
      label: "任务分配",
      domains: ["literature-web"],
      detail: "rule fallback",
      status: "done",
    },
    { id: "kb-1", kind: "knowledge", label: "知识库", status: "done" },
  ] as const;
  expect(formatJevRouteSummary(ruleWithRecall[0], ruleWithRecall, true)).toBe(
    "命中「文献」域（规则兜底）· 已按需解锁文献工具 · 触发知识库召回",
  );
});

test("#7 单轨过程导轨在流式空档默认紧凑收起（无悬空光标与冗余执行中），手动展开不被覆盖", async () => {
  const app = await open("../../../tests/harnesses/screens/conversation/__process_fold_harness__.tsx", {
    width: 720,
    height: 760,
    platform: "macos",
  });
  await app.waitFor("id:msg-process-bar-msg-gap");

  // 1. Gap state: all steps are done, content is empty, streamingMessageId === "msg-gap"
  // Process rail defaults collapsed (compact State 1), mounts HorizonStreamBar, hides empty AssistantMarkdown, and omits redundant 执行中
  expect(app.shows("id:msg-process-steps-msg-gap")).toBe(false);
  expect(app.shows("id:msg-process-stream-bar-msg-gap")).toBe(true);
  expect(app.shows("id:msg-markdown-msg-gap")).toBe(false);
  const gapTexts = app.texts().join("\n");
  expect(gapTexts).not.toContain("执行中");
  expect(gapTexts).toContain("正在组织回复…");
  expect(gapTexts).toContain("能力域 · 计算");
  expect(gapTexts).not.toContain("0 条来源");
  // Message 2 has real handoff -> shows visual RouteInsectTrail with full a11y label "主助手 → 文献助手"
  expect(app.accessibility("id:process-route-title-msg-handoff")?.label).toBe("主助手 → 文献助手");

  // 2. User manually expands in gap state -> reveals human-readable route summary
  await app.press("id:msg-process-fold-msg-gap >> text:能力域 · 计算");
  await app.waitFor("id:msg-process-steps-msg-gap");
  expect(app.texts().join("\n")).toContain("命中「计算」域（Laya 快脑 · 58ms）· 已按需解锁计算工具");

  // 3. Content starts streaming & stream finishes -> MUST NOT overwrite manual expand
  await app.press("id:btn-start-content");
  await app.wait(40);
  expect(app.shows("id:msg-markdown-msg-gap")).toBe(true);
  expect(app.shows("id:msg-process-steps-msg-gap")).toBe(true);

  await app.press("id:btn-finish-stream");
  await app.wait(40);
  expect(app.shows("id:msg-process-steps-msg-gap")).toBe(true);
  expect(app.shows("id:msg-process-stream-bar-msg-gap")).toBe(false);

  // 4. Fresh message in gap state: defaults collapsed, user expands then collapses -> content arrival stays collapsed
  await app.press("id:btn-reset-gap");
  await app.waitFor("id:msg-process-bar-msg-gap-2");
  expect(app.shows("id:msg-process-steps-msg-gap-2")).toBe(false);
  await app.press("id:msg-process-fold-msg-gap-2 >> text:正在组织回复…");
  await app.waitFor("id:msg-process-steps-msg-gap-2");
  await app.press("id:msg-process-fold-msg-gap-2 >> text:正在组织回复…");
  await app.wait(40);
  expect(app.shows("id:msg-process-steps-msg-gap-2")).toBe(false);
  await app.press("id:btn-start-content");
  await app.wait(40);
  expect(app.shows("id:msg-process-steps-msg-gap-2")).toBe(false);
});
