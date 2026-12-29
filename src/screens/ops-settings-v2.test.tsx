import { expect, open, test } from "nsh/test";
import { countDocStats } from "./ops";
import { validateWebdavUrl } from "./settings";

test("Item #402: validateWebdavUrl accepts only absolute http(s) endpoints without credentials", () => {
  expect(validateWebdavUrl("https://dav.lab.edu/research/drone-kb", true)).toBe(null);
  expect(validateWebdavUrl("  http://10.0.0.5:8080/dav  ", true)).toBe(null);
  expect(validateWebdavUrl("https://[::1]:8443/dav", true)).toBe(null);
  expect(validateWebdavUrl("", false)).toBe(null);
  expect(validateWebdavUrl("   ", true)).toBe("required");
  expect(validateWebdavUrl("ftp://dav.lab.edu/vault", true)).toBe("invalid");
  expect(validateWebdavUrl("dav.lab.edu/vault", true)).toBe("invalid");
  expect(validateWebdavUrl("https://", true)).toBe("invalid");
  expect(validateWebdavUrl("https://user:pass@dav.lab.edu/vault", true)).toBe("invalid");
  expect(validateWebdavUrl("https://dav lab.edu/vault", false)).toBe("invalid");
  expect(validateWebdavUrl("javascript:alert(1)", true)).toBe("invalid");
});

test("countDocStats computes accurate line and character counts", () => {
  expect(countDocStats("")).toEqual({ lines: 0, chars: 0 });
  expect(countDocStats("hello\nworld\n")).toEqual({ lines: 2, chars: 12 });
  expect(countDocStats("# Bee\n第一行\n第二行")).toEqual({ lines: 3, chars: 13 });
});

test("SquadronScheduleScreen: Bots tab edits SOUL/MEMORY with live line/char counts, displays runs & handoffs", async () => {
  const app = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", { width: 1120, height: 820 });
  await app.waitFor("id:ops-bot-row-bee");

  // 1. Default selected bot (bee) shows SOUL.md & MEMORY.md stats, recent runs, and handoffs
  const initialText = app.texts().join("\n");
  expect(initialText).toContain("角色说明");
  expect(initialText).toContain("记忆");
  expect(initialText).toContain("肺肠轴 12 万细胞 Harmony vs scVI 基准对比");
  expect(initialText).toContain("4m 12s");
  expect(initialText).toContain("核验 scVI 稀有亚群保真引文");

  // 2. Open SOUL.md inline editor, edit text, verify live line/char stats update, and save
  await app.press("id:ops-bot-doc-soul");
  await app.waitFor("id:ops-bot-doc-editor");
  const statsBefore = app.texts().join("\n");
  expect(statsBefore).toContain("行 ·");

  await app.type("id:ops-bot-doc-textarea", "\n- 新增严谨统计约束");
  await app.press("id:ops-bot-doc-save-btn");
  await app.waitFor("id:ops-bot-doc-saved-banner");
  expect(app.texts().join("\n")).toContain("已保存 SOUL.md");

  // 3. Switch to beetle and verify its handoff to mantis + chat button
  await app.press("id:ops-bot-row-beetle");
  await app.waitFor("id:ops-bot-detail-beetle");
  expect(app.texts().join("\n")).toContain("移交拟批量 DESeq2 协变量矩阵复核");
  await app.press("id:ops-bot-chat-btn");
  expect(app.texts()).toContain("bot:beetle");
});

test("SquadronScheduleScreen: Schedules tab creates, triggers now, edits rhythm, toggles, and deletes schedules", async () => {
  const app = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", { width: 1120, height: 820 });
  await app.waitFor("id:squadron-screen-tabs");

  await app.press("日程");
  await app.waitFor("id:ops-schedules-tab");
  await app.waitFor("id:calendar-week");
  expect(app.texts().join("\n")).toContain("每日 pubmed 肺肠轴新文献巡航");

  await app.press("id:calendar-event-sch-1-" + new Date().getDate());
  await app.waitFor("id:ops-schedule-trigger-sch-1");
  await app.press("id:schedule-view-month");
  await app.waitFor("id:calendar-month");
  await app.press("id:schedule-view-list");
  // 1. Create a new schedule via unified modal
  await app.press("id:ops-schedule-new-btn");
  await app.waitFor("id:schedule-editor-modal");
  await app.press("id:ops-schedule-bot-mantis");
  await app.type("id:schedule-editor-title", "每周统计红线自动复核");
  await app.clear("id:ops-schedule-rhythm-input");
  await app.type("id:ops-schedule-rhythm-input", "每周一 09:00");
  await app.press("id:schedule-editor-save");
  await app.waitUntil(() => app.texts().join("\n").includes("每周统计红线自动复核"));

  // 2. Trigger sch-1 immediately
  await app.press("id:ops-schedule-trigger-sch-1");
  await app.waitUntil(() => app.texts().join("\n").includes("刚刚已触发"));

  // 3. Edit sch-1 rhythm via unified modal
  await app.press("id:ops-schedule-edit-btn-sch-1");
  await app.waitFor("id:schedule-editor-modal");
  await app.clear("id:ops-schedule-rhythm-input");
  await app.type("id:ops-schedule-rhythm-input", "每天 07:45");
  await app.press("id:schedule-editor-save");
  await app.waitUntil(() => app.texts().join("\n").includes("每天 07:45"));

  // 4. Delete sch-2 (with inline two-step confirmation)
  await app.press("id:ops-schedule-delete-sch-2");
  await app.waitFor("id:ops-schedule-delete-confirm-sch-2");
  await app.press("id:ops-schedule-delete-confirm-sch-2");
  await app.waitUntil(() => !app.shows("id:ops-schedule-row-sch-2"));
});

test("SquadronScheduleScreen: Compute tab omits CPU/MEM charts, tests/adds hosts, shows commands, views logs, and cancels jobs", async () => {
  const app = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", { width: 1120, height: 820 });
  await app.waitFor("id:squadron-screen-tabs");

  await app.press("算力");
  await app.waitFor("id:ops-compute-tab");

  // Harness has no active projectDir -> fail-closed empty list until user explicitly opts into "全部"
  expect(app.shows("id:ops-job-row-job-4821")).toBe(false);
  await app.press("id:ops-jobs-scope-all");
  await app.waitFor("id:ops-job-row-job-4821");

  // 1. Strictly NO ComputeMetricsPlot and NO CPU%/MEM% text
  expect(app.shows("id:ops-compute-plot")).toBe(false);
  const text = app.texts().join("\n");
  expect(text).not.toContain("CPU 64%");
  expect(text).not.toContain("内存 72%");
  expect(text).not.toContain("主机资源占用");

  // 2. Host status, add host, and test connection
  expect(text).toContain("BioHPC · Slurm GPU");
  expect(text).toContain("hpc01.lab.edu");
  await app.press("id:ops-host-test-host-hpc-01");
  await app.waitFor("id:ops-host-test-result-host-hpc-01");
  expect(app.texts().join("\n")).toContain("38 ms");

  await app.press("id:ops-host-add-toggle");
  await app.waitFor("id:ops-host-add-form");
  await app.type("id:ops-host-label-input", "BioHPC · A100 Node 03");
  await app.type("id:ops-host-address-input", "hpc03.lab.edu");
  await app.press("id:ops-host-add-submit");
  await app.waitUntil(() => app.texts().join("\n").includes("BioHPC · A100 Node 03"));

  // 3. Job command display, view log, and cancel job
  expect(app.texts().join("\n")).toContain("sbatch --gres=gpu:a100:4 scripts/scvi_lung_gut_v3.sbatch");
  await app.press("id:ops-job-log-btn-job-4821");
  await app.waitFor("id:ops-job-log-panel-job-4821");
  expect(app.texts().join("\n")).toContain("Epoch 170/250");

  await app.press("id:ops-job-cancel-btn-job-4821");
  await app.waitUntil(() => app.texts().join("\n").includes("已取消"));
});

test("ExtensionsSettingsScreen: 5-domain configuration center covers models/quota/sync, skills/extensions, ACP/MCP, fastbrain/session, and link/WebDAV", async () => {
  const app = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", { width: 1120, height: 820 });
  await app.press("id:v2-open-settings");
  await app.waitFor("id:settings-tab-models");

  // DOMAIN 1: Models & Providers (merged)
  const modelsText = app.texts().join("\n");
  expect(modelsText).toContain("Gyoungwe");
  expect(modelsText).toContain("78%");
  expect(modelsText).toContain("42%");
  expect(modelsText).toContain("Anthropic");
  expect(modelsText).not.toContain("Pi OAuth");
  expect(app.texts().join(" ")).toContain("仅已勾选模型会出现在首页、对话、助手和文献翻译选择器中");
  expect(app.shows("id:settings-translation-model-select")).toBe(true);

  await app.press("id:provider-collapse-deepseek");
  await app.waitFor("id:settings-model-toggle-deepseek-r1");
  await app.press("上下文 128K");
  await app.clear("label:上下文窗口");
  await app.type("label:上下文窗口", "64000");
  await app.press("保存");
  await app.waitFor("上下文 64K");

  // Toggle deepseek-r1 off -> enabled count drops from 3 to 2
  await app.press("id:settings-model-toggle-deepseek-r1");
  await app.waitUntil(() => app.texts().includes("models-enabled:2"));

  // Inline test provider & sync upstream models (zero secondary modal)
  await app.press("id:settings-test-provider-btn");
  await app.waitFor("id:settings-test-result-banner");
  expect(app.texts().join("\n")).toContain("142 ms");

  await app.press("id:settings-sync-models-anthropic");
  await app.waitFor("id:settings-sync-banner-anthropic");
  expect(app.texts().join("\n")).toContain("Claude Sonnet 4.6");
  expect(app.texts().includes("models-enabled:2")).toBe(true);

  // DOMAIN 2: Skills & Extensions now live in 资源库
  await app.press("id:v2-open-resources");
  await app.press("id:resources-tab-extensions");
  await app.waitFor("id:settings-tab-extensions");
  const extText = app.texts().join("\n");
  expect(extText).not.toContain("@gyoungwe/drone-harness");
  // Update builtin extension version (1.8.2 -> 1.8.3)
  await app.press("id:builtin-ext-update-ext-research");
  await app.waitUntil(() => app.texts().join("\n").includes("v1.8.3"));

  // Skill shelf: every repo group starts folded; open one, preview inline summary & update (2.3.1 -> 2.3.2)
  await app.press("id:resources-tab-skill");
  await app.waitFor("id:settings-tab-skills");
  expect(app.shows("id:settings-skill-select-skill-nature-figure")).toBe(false);
  expect(app.texts().join(" ")).toContain("drone-bio/bio-skills");
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  expect(app.texts().join(" ")).toContain("drone-lab/knowledge-skills");
  await app.press("id:settings-skill-select-skill-nature-figure");
  await app.waitFor("id:resources-skill-inspector");
  expect(app.texts().join("\n")).toContain("支持 Python/Matplotlib 与 R/ggplot2 双链路");
  await app.press("id:settings-skill-update-skill-nature-figure");
  await app.waitFor("id:skill-update-preview-confirm-btn");
  await app.press("id:skill-update-preview-confirm-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("v2.3.2"));

  // DOMAIN 3: ACP shelf, then MCP shelf (servers + connectors)
  await app.press("id:resources-tab-acp");
  await app.waitFor("id:settings-section-acp");
  expect(app.texts().join("\n")).toContain("Claude Code");
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-tab-mcp");
  await app.press("id:settings-mcp-tools-int-mcp-pubmed");
  await app.waitFor("int-mcp-pubmed.search");
  await app.press("id:settings-mcp-remove-int-mcp-pubmed");
  await app.waitFor("id:settings-mcp-remove-confirm-modal");
  await app.press("id:settings-mcp-remove-confirm-btn");
  await app.waitUntil(() => !app.shows("id:settings-integration-switch-int-mcp-pubmed"));
  await app.press("id:settings-integration-switch-int-mcp-slurm");
  await app.waitFor("id:settings-tab-connections");
  await app.waitFor("GitHub");

  // DOMAIN 4: General & Task Assistance (back in settings)
  await app.press("id:v2-open-settings");
  await app.press("id:settings-nav-about");
  await app.waitFor("id:settings-tab-about");
  await app.waitFor("id:assistance-mode");
  await app.press("id:assistance-mode >> 关闭");
  await app.waitUntil(() => app.texts().includes("fb:off"));
  await app.press("id:settings-nav-appearance");
  await app.waitFor("id:settings-language-seg");
  await app.press("English");
  await app.waitUntil(() => app.texts().includes("lang:en"));
  await app.press("简体中文");
  await app.waitUntil(() => app.texts().includes("lang:zh"));

  // DOMAIN 5: Link & Sync (Mobile Link + WebDAV)
  await app.press("id:settings-nav-sync");
  await app.waitFor("id:settings-tab-sync");
  await app.waitFor("id:settings-mobile-link-card");
  await app.waitFor("id:settings-webdav-card");
  await app.clear("id:settings-webdav-url-input");
  await app.type("id:settings-webdav-url-input", "https://dav.lab.edu/research/lung-gut-v2");
  await app.press("id:settings-webdav-save-btn");
  await app.waitFor("id:settings-webdav-saved-banner");
  expect(app.texts().join("\n")).toContain("已保存 WebDAV 同步配置");

  // Item #402: invalid endpoint is rejected with an inline error and never reported as saved
  await app.clear("id:settings-webdav-url-input");
  await app.type("id:settings-webdav-url-input", "ftp://dav.lab.edu/vault");
  await app.press("id:settings-webdav-save-btn");
  await app.waitFor("id:settings-webdav-error-banner");
  expect(app.shows("id:settings-webdav-saved-banner")).toBe(false);
  expect(app.texts().join("\n")).toContain("WebDAV 地址须为 http(s):// 开头的完整地址");
});

test("missing and rejected assistant model settings use readable feedback", async () => {
  for (const modelService of ["missing", "error"]) {
    const app = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", {
      width: 1200, height: 840, platform: "macos", host: { params: { modelService } },
    });
    await app.waitFor("id:bot-model-select");
    if (modelService === "error") {
      await app.press("id:bot-model-select");
      await app.press("Study model");
    }
    await app.waitFor("id:bot-model-note");
    expect(app.texts().join(" ")).toContain(modelService === "error" ? "未能确认" : "暂不支持");
    expect(app.texts()).toContain("跟随默认模型");
    expect(app.texts().join(" ")).not.toContain("ops.setBotModel");
  }
});

async function openAssistance(assistance = "installed") {
  const app = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", {
    width: 1120, height: 820, platform: "macos", host: { params: { assistance } },
  });
  await app.press("id:v2-open-settings");
  await app.press("id:settings-nav-about");
  await app.waitFor("id:settings-tab-about");
  return app;
}

test("optional task assistance is absent without hiding session preferences", async () => {
  const app = await openAssistance("missing");
  await app.waitFor("id:assistance-missing");
  expect(app.texts().join(" ")).toContain("可选扩展");
  expect(app.texts().join(" ").toLowerCase()).not.toContain("fastbrain");
  expect(app.shows("id:assistance-mode")).toBe(false);
  expect(app.shows("id:assistance-key")).toBe(false);
  // Session preferences live under 外观 and stay available without task assistance.
  await app.press("id:settings-nav-appearance");
  await app.waitFor("id:settings-section-session");
});

test("Jev accepts a key on submit, shows only its presence, and clears it independently of mode", async () => {
  const app = await openAssistance();
  await app.waitFor("id:assistance-mode");
  await app.press("id:assistance-mode >> Jev 密钥");
  await app.waitFor("id:assistance-key");
  expect(app.accessibility("id:assistance-key")?.label).toBe("输入 Jev 密钥");
  await app.type("id:assistance-key", " ");
  await app.submit("id:assistance-key");
  await app.waitFor("id:assistance-error");
  expect(app.accessibility("id:assistance-error")?.role).toBe("alert");
  await app.type("id:assistance-key", "test-key-91");
  await app.submit("id:assistance-key");
  await app.waitFor("id:assistance-key-set");
  expect(app.shows("id:assistance-key")).toBe(false);
  expect(app.texts().join(" ")).not.toContain("test-key-91");
  await app.press("id:assistance-mode >> 关闭");
  await app.waitUntil(() => app.texts().includes("fb:off"));
  expect(app.shows("id:assistance-key-set")).toBe(false);
  await app.press("id:assistance-mode >> 本地模型 (Laya)");
  await app.waitUntil(() => app.texts().includes("fb:on"));
  expect(app.shows("id:assistance-key")).toBe(false);
  await app.press("id:assistance-mode >> Jev 密钥");
  await app.waitFor("id:assistance-key-set");
  await app.press("id:assistance-key-clear");
  await app.waitFor("id:assistance-key");
  expect(app.value("id:assistance-key")).toBe("");
  expect(app.shows("id:assistance-key-set")).toBe(false);
  await app.press("id:settings-nav-sync");
  await app.press("id:settings-nav-about");
  await app.waitFor("id:assistance-key");
  expect(app.value("id:assistance-key")).toBe("");
});

test("a rejected Jev credential is neither retained nor echoed in error feedback", async () => {
  const app = await openAssistance("reject");
  await app.waitFor("id:assistance-mode");
  await app.press("id:assistance-mode >> Jev 密钥");
  await app.waitFor("id:assistance-key");
  await app.type("id:assistance-key", "sample-rejected-credential");
  await app.submit("id:assistance-key");
  await app.waitFor("id:assistance-error");
  expect(app.texts().join(" ")).not.toContain("sample-rejected-credential");
  expect(app.value("id:assistance-key")).toBe("");
});
