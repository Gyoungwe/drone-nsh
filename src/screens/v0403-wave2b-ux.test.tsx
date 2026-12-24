import { expect, open, test } from "nsh/test";
import { upsertHandoff } from "./conversation/turn";

test("Wave2B #2: ComputeTab allows single delete and clear-finished on ended jobs while forbidding delete on running/queued jobs", async () => {
  const app = await open("../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx", {
    width: 1180,
    height: 820,
    platform: "macos",
    host: { params: { mode: "ops-jobs" } },
  });

  await app.waitFor("id:ops-compute-jobs-card");
  // Harness has no active projectDir -> fail-closed empty list until user explicitly opts into "全部"
  expect(app.shows("id:ops-job-row-job-4821")).toBe(false);
  await app.press("id:ops-jobs-scope-all");
  await app.waitFor("id:ops-job-row-job-4821"); // running
  await app.waitFor("id:ops-job-row-job-4819"); // succeeded

  // Running job MUST NOT show delete button
  expect(app.shows("id:ops-job-delete-btn-job-4821")).toBe(false);
  // Finished job MUST show delete button
  expect(app.shows("id:ops-job-delete-btn-job-4819")).toBe(true);
  expect(app.shows("id:ops-jobs-clear-finished-btn")).toBe(true);

  // Single delete removes finished job
  await app.press("id:ops-job-delete-btn-job-4819");
  await app.waitUntil(() => !app.shows("id:ops-job-row-job-4819"));
  expect(app.shows("id:ops-job-row-job-4821")).toBe(true);

  // Cancel running job so it becomes finished, then clear all finished jobs
  await app.press("id:ops-job-log-btn-job-4821");
  await app.waitFor("id:ops-job-cancel-btn-job-4821");
  await app.press("id:ops-job-cancel-btn-job-4821");
  await app.waitFor("id:ops-job-delete-btn-job-4821");

  await app.press("id:ops-jobs-clear-finished-btn");
  await app.waitUntil(() => !app.shows("id:ops-job-row-job-4821"));
});

test("Wave2B #4: ResourceSkillMasterDetail supports global checkSkillRepoUpdates and per-repo updateSkillRepo", async () => {
  const app = await open("../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx", {
    width: 1120,
    height: 800,
    platform: "macos",
    host: { params: { mode: "skills" } },
  });

  await app.waitFor("id:settings-skills-check-updates-btn");

  // Global check updates
  await app.press("id:settings-skills-check-updates-btn");
  await app.waitFor("id:settings-skills-notice");
  const afterCheck = app.texts().join("\n");
  expect(afterCheck).toContain("检测到 1 个技能仓库有可用更新");

  // Open the folded repo group, select a skill to open its inspector, and run per-repo batch update
  await app.press("id:settings-repo-toggle-Gyoungwe/drone-plugins");
  await app.waitFor("id:settings-skill-select-sk-nature-fig");
  await app.press("id:settings-skill-select-sk-nature-fig");
  await app.waitFor("id:settings-repo-update-Gyoungwe/drone-plugins");
  await app.press("id:settings-repo-update-Gyoungwe/drone-plugins");
  await app.waitUntil(() => app.texts().join("\n").includes("已更新 1 项技能"));
  const afterUpdate = app.texts().join("\n");
  expect(afterUpdate).toContain("9f3d1c8");
  expect(afterUpdate).toContain("v1.2.1");
});

test("Wave2B #5: ResourceMcpMasterDetail shows server default exposure once, fixes HTTPS/HTTP conflict, renders descriptions, and supports refresh/ping", async () => {
  const app = await open("../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx", {
    width: 1120,
    height: 800,
    platform: "macos",
    host: { params: { mode: "mcp" } },
  });

  await app.waitFor("id:settings-integration-row-mcp-biomcp");

  // No HTTPS vs "HTTP · codemode" conflict; real URL is shown in inspector
  const initialTexts = app.texts().join("\n");
  expect(initialTexts).toContain("HTTPS");
  expect(initialTexts).toContain("https://biomcp.lab.edu/mcp");
  expect(initialTexts).not.toContain("HTTP · codemode");

  // Refresh / ping surfaces latency ms and tool count
  await app.press("id:settings-mcp-refresh-mcp-biomcp");
  await app.waitFor("id:settings-mcp-ping-status-mcp-biomcp");
  const afterPing = app.texts().join("\n");
  expect(afterPing).toContain("37 ms");
  expect(afterPing).toContain("发现 5 个工具");

  // Expand tools -> shows count (5), descriptions, and ONLY exception badge (not 5x repeated codemode pills)
  await app.press("id:settings-mcp-tools-mcp-biomcp");
  await app.waitFor("id:settings-mcp-tools-list-mcp-biomcp");
  const expandedTexts = app.texts().join("\n");
  expect(expandedTexts).toContain("收起工具");
  expect(expandedTexts).toContain("暴露工具 (5)");
  expect(expandedTexts).toContain("检索 PubMed 论文并提取 DOI 与摘要。");
  // Default codemode tools render only their name without exception label; hidden exception renders its badge
  expect(expandedTexts).not.toContain("biomcp.search_pubmed ·");
  expect(expandedTexts).not.toContain("biomcp.get_gene ·");
  expect(expandedTexts).toContain("biomcp.admin_write · 已隐藏 (hidden)");
});

test("Wave2B #8: TaskAssistance installed state shows source/version/SHA and supports dual-channel model updates", async () => {
  const app = await open("../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx", {
    width: 1080,
    height: 780,
    platform: "macos",
    host: { params: { mode: "laya" } },
  });

  await app.waitFor("id:settings-local-laya-panel");
  await app.waitFor("id:laya-check-update-btn");
  await app.waitFor("id:laya-update-local-btn");

  // Source & version visible on main surface; SHA-256 & path tucked inside 技术详情 fold (Wave 3-5)
  const readyTexts = app.texts().join("\n");
  expect(readyTexts).toContain("HF 公开版");
  expect(readyTexts).toContain("v1.0.0");
  expect(readyTexts).not.toContain("sha256:a1b2c3d4");

  // Expand 技术详情 to inspect SHA-256
  await app.press("id:laya-tech-details-trigger");
  await app.waitFor("id:laya-sha-tag");
  expect(app.texts().join("\n")).toContain("sha256:a1b2c3d4");

  // Channel 1: Check public update -> shows version/SHA diff -> apply update
  await app.press("id:laya-check-update-btn");
  await app.waitFor("id:laya-update-available-panel");
  expect(app.texts().join("\n")).toContain("v1.0.0 (a1b2c3d4) → v1.1.0 (e5f6a7b8)");

  await app.press("id:laya-apply-update-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("v1.1.0") && !app.shows("id:laya-update-available-panel"));
  expect(app.texts().join("\n")).toContain("sha256:e5f6a7b8");

  // Channel 2: In-place local weights switch without uninstalling
  await app.press("id:laya-update-local-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("本地自训"));
  expect(app.texts().join("\n")).toContain("sha256:f9e8d7c6");
});

test("Wave2B #9: SessionTasks renders compact single-container subagent tray with role, task, live step, timer, and click-to-open", async () => {
  // Unit verify upsertHandoff preserves roleName, task, currentStep, startedAt
  const startedAt = Date.now() - 12_000;
  const rows = upsertHandoff([], {
    type: "subagent_handoff",
    sessionId: "sess-1",
    handoff: {
      childSessionId: "child-1",
      botId: "dragonfly",
      roleName: "文献助手",
      title: "子助手",
      task: "检索肺肠轴核心论文",
      currentStep: "正在调用 literature_search…",
      summary: "",
      startedAt,
      status: "running",
      stepCount: 1,
      childMessages: [],
    },
  });
  expect(rows.length).toBe(1);
  expect(rows[0]!.subagentHandoff?.roleName).toBe("文献助手");
  expect(rows[0]!.subagentHandoff?.currentStep).toBe("正在调用 literature_search…");
  expect(rows[0]!.subagentHandoff?.startedAt).toBe(startedAt);

  // Transition to blocked/completed with currentStep omitted clears stale running step
  const blockedRows = upsertHandoff(rows, {
    type: "subagent_handoff",
    sessionId: "sess-1",
    handoff: {
      childSessionId: "child-1",
      botId: "dragonfly",
      roleName: "文献助手",
      title: "文献助手",
      summary: "等待确认",
      status: "blocked",
      stepCount: 2,
      childMessages: [],
    },
  });
  expect(blockedRows[0]!.subagentHandoff?.status).toBe("blocked");
  expect(blockedRows[0]!.subagentHandoff?.currentStep).toBeUndefined();

  // UI verify compact Orca-style tray
  const app = await open("../../tests/harnesses/screens/__v0403_wave2b_harness__.tsx", {
    width: 1080,
    height: 760,
    platform: "macos",
    host: { params: { mode: "subagent-tray" } },
  });

  await app.waitFor("id:session-tasks-pill");
  await app.press("id:session-tasks-pill");
  await app.waitFor("id:session-subagents-compact-tray");
  await app.waitFor("id:active-child-child-lit-01");
  await app.waitFor("id:active-child-child-rev-02");

  const trayText = app.texts().join("\n");
  // Specific role names (never generic "子助手")
  expect(trayText).toContain("文献助手");
  expect(trayText).toContain("审核助手");
  expect(trayText).not.toContain("子助手");
  // Real task summaries
  expect(trayText).toContain("检索 2024-2026 肺肠轴单细胞关键文献并汇总方法差异");
  expect(trayText).toContain("核对表 1 统计检验与样本量一致性");
  // Live current steps
  expect(trayText).toContain("正在调用 knowledge_search…");
  expect(trayText).toContain("正在核查 p 值与置信区间…");
  // Elapsed M:SS timer rendered
  expect(app.shows("id:active-child-timer-child-lit-01")).toBe(true);
  expect(trayText).toMatch(/\d+:\d{2}/);

  // Clicking single row opens subagent detail
  await app.press("id:active-child-child-lit-01");
  await app.waitFor("id:opened-subagent-child-lit-01");
});
