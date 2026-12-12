import { expect, open, test } from "nsh/test";
import { buildCommandCatalog, filterCommands } from "./command";

test("OpsDrawer switches 4 tabs, omits ComputeMetricsPlot, and live-updates job_updated progress", async () => {
  const app = await open("./ops/__harness__.tsx", { width: 960, height: 760, host: {} });

  await app.press("id:open-ops-btn");
  await app.waitFor("id:ops-bot-row-bee");

  // 1. Bot Squadron tab: verify 5 insects & focus selection
  const botsText = app.texts().join("\n");
  expect(botsText).toContain("蜜蜂 · 主助手");
  expect(botsText).toContain("蜻蜓 · 文献");
  expect(botsText).toContain("独角仙 · 分析");
  await app.press("id:ops-bot-row-dragonfly");
  expect(app.texts()).toContain("ops-bot:dragonfly");

  // 2. Projects tab: verify cwd & click to set workspace
  await app.press("项目");
  await app.waitFor("id:ops-projects-tab");
  expect(app.texts().join("\n")).toContain("/research/lung-gut-atlas");
  await app.press("id:ops-project-row-proj-1");
  expect(app.texts()).toContain("ops-project:/research/lung-gut-atlas");

  // 3. Schedules tab: verify schedule entry & toggle switch
  await app.press("日程");
  await app.waitFor("id:ops-schedules-tab");
  expect(app.texts().join("\n")).toContain("每日 pubmed 肺肠轴新文献巡航");
  await app.press("id:ops-schedule-switch-sch-1");

  // 4. Compute tab: verify CPU/MEM plot removed & initial 68% job progress, then live job_updated -> 92%
  await app.press("算力");
  await app.waitFor("id:ops-compute-tab");
  expect(app.shows("id:ops-compute-plot")).toBe(false);
  expect(app.texts().join("\n")).toContain("BioHPC · Slurm GPU");
  expect(app.texts().join("\n")).toContain("68%");
  expect(app.shows("id:ops-job-stream-job-4821")).toBe(true);

  await app.host.send("emit_job_update", null);
  await app.waitUntil(() => app.texts().join("\n").includes("92%"));
  expect(app.texts().join("\n")).toContain("31m 05s");
});

test("SettingsSheet enforces Paper Light only, switches language, adds local extension, toggles Fast-Brain, tests provider, and hot-switches driver", async () => {
  const app = await open("./ops/__harness__.tsx", { width: 960, height: 760, host: {} });

  await app.press("id:open-settings-btn");
  await app.waitFor("id:settings-test-provider-btn");

  // 1. Pure Paper Light (no dark theme controls) + Models tab connectivity test
  expect(app.texts()).toContain("theme:light");
  expect(app.shows("id:settings-theme-segmented")).toBe(false);
  await app.press("id:settings-test-provider-btn");
  await app.waitFor("id:settings-test-result-banner");
  const joined = app.texts().join("\n");
  expect(joined).toContain("142 ms");
  expect(joined).toContain("anthropic 连通正常");

  // 2. Extensions & Skills tab -> Local extension hot-load add
  await app.press("扩展与技能");
  await app.waitFor("id:settings-local-ext-input");
  await app.type("id:settings-local-ext-input", "~/dev/my-rnaseq-ext");
  await app.press("id:settings-local-ext-add-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("my-rnaseq-ext"));

  // 3. Fast-Brain & Session tab -> Language switch & Fast-Brain switch
  await app.press("快脑与会话");
  await app.waitFor("id:settings-fastbrain-switch");
  await app.press("English");
  expect(app.texts()).toContain("lang:en");
  expect(app.texts()).toContain("Extensions & Settings");
  await app.press("简体中文");
  expect(app.texts()).toContain("lang:zh");
  await app.press("id:settings-fastbrain-switch");
  await app.waitUntil(() => app.texts().join("\n").includes("快脑 OFF"));

  // 4. Link & Sync tab -> Switch to Mobile Gateway driver, fill Origin & masked Token, submit
  await app.press("互联与同步");
  await app.waitFor("id:settings-section-driver");
  await app.press("Mobile Gateway");
  await app.waitFor("id:settings-gateway-form");
  await app.clear("id:settings-gateway-origin-input");
  await app.type("id:settings-gateway-origin-input", "http://127.0.0.1:4190");
  await app.type("id:settings-device-token-input", "tok_live_secret_99");
  await app.press("id:settings-connect-live-btn");

  expect(app.texts()).toContain("driver:mobile-gateway|http://127.0.0.1:4190|tok_live_secret_99");

  // Switch back to Mock Demo
  await app.press("本地演示");
  await app.waitFor("id:settings-switch-mock-btn");
  await app.press("id:settings-switch-mock-btn");
  expect(app.texts()).toContain("driver:mock");
});

test("CommandPalette fuzzy-filters bilingual aliases (lit/slurm/200, zero dark commands) and executes then auto-closes", async () => {
  // Pure catalog alias filter checks
  const catalog = buildCommandCatalog({});
  expect(filterCommands(catalog, "lit").some((c) => c.id === "nav:literature")).toBe(true);
  expect(filterCommands(catalog, "文献").some((c) => c.id === "nav:literature")).toBe(true);
  expect(filterCommands(catalog, "slurm").some((c) => c.id === "ops:compute")).toBe(true);
  expect(filterCommands(catalog, "算力").some((c) => c.id === "ops:compute")).toBe(true);
  expect(filterCommands(catalog, "dark").length).toBe(0);
  expect(filterCommands(catalog, "暗色").length).toBe(0);
  expect(filterCommands(catalog, "200").some((c) => c.id === "bench:stress-200")).toBe(true);
  expect(filterCommands(catalog, "压测").some((c) => c.id === "bench:stress-200")).toBe(true);

  // Interactive headless CommandPalette test
  const app = await open("./ops/__harness__.tsx", { width: 960, height: 760, host: {} });

  await app.press("id:open-cmd-btn");
  await app.waitFor("id:command-palette-modal");
  await app.waitFor("id:command-palette-root");

  // Type "200" to filter to 200-turn stress benchmark and execute
  await app.type("id:command-palette-root", "200");
  expect(app.texts().join("\n")).toContain("运行 200 轮流式性能压测");
  await app.press("运行 200 轮流式性能压测");

  // Auto-closed and callback executed
  expect(app.texts()).toContain("cmd-stress:200");
  expect(app.shows("id:command-palette-root")).toBe(false);

  // Re-open, filter "slurm" -> execute Ops Compute
  await app.press("id:open-cmd-btn");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "slurm");
  await app.press("查看算力主机与 Slurm 作业");
  expect(app.texts()).toContain("cmd-ops:compute");
  await app.waitFor("id:ops-compute-tab");
});

test("Settings selects Rust spawn and Unix socket, validates input and returns to Mock", async () => {
  const app = await open("./ops/__harness__.tsx", { width: 960, height: 760, host: {} });
  await app.press("id:open-settings-btn");
  await app.press("互联与同步");
  await app.press("本地原生管道 (Rust nshm)");
  await app.waitFor("id:settings-pipe-command");
  await app.type("id:settings-pipe-args", "invalid");
  await app.press("id:settings-connect-pipe-btn");
  await app.waitFor("id:settings-pipe-error");
  await app.clear("id:settings-pipe-args");
  await app.type("id:settings-pipe-args", '["host.js"]');
  await app.press("id:settings-connect-pipe-btn");
  await app.press("本地演示");
  await app.press("id:settings-switch-mock-btn");
  await app.press("本地原生管道 (Rust nshm)");
  await app.press("Unix Socket");
  await app.type("id:settings-pipe-socket", "/tmp/host.sock");
  await app.type("id:settings-pipe-token", "test-only");
  await app.press("id:settings-connect-pipe-btn");
  await app.press("本地演示");
  await app.waitFor("id:settings-switch-mock-btn");
  await app.press("id:settings-switch-mock-btn");
  expect(app.texts()).toContain("driver:mock");
});
