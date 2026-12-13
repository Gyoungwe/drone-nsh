import { expect, open, test } from "nsh/test";
import { createDroneClient, RustPipeDriver, type PipeTransport } from "../../client";
import { isSafeUsageKey, isValidUsageCategory, trackUsageEvent } from "../../lib/usage-telemetry";

test("E2b-heatmap-ui: usage-telemetry validates all 6 categories, scoped package keys, and silently swallows RPC failures", async () => {
  // All 6 categories valid
  for (const cat of ["skills", "mcp", "connectors", "plugins", "tools", "ui"] as const) {
    expect(isValidUsageCategory(cat)).toBe(true);
  }
  expect(isValidUsageCategory("unknown")).toBe(false);

  // Valid keys (including scoped npm package names)
  expect(isSafeUsageKey("nature-figure")).toBe(true);
  expect(isSafeUsageKey("screen:chat")).toBe(true);
  expect(isSafeUsageKey("tab:settings:usage")).toBe(true);
  expect(isSafeUsageKey("@gyoungwe/pi-research")).toBe(true);
  expect(isSafeUsageKey("@gyoungwe:skill_v1.2")).toBe(true);

  // Forbidden / unsafe keys (paths, prompts, prototype pollution, length)
  expect(isSafeUsageKey("")).toBe(false);
  expect(isSafeUsageKey("/Users/alice/secret.pdf")).toBe(false);
  expect(isSafeUsageKey("a/b/c")).toBe(false);
  expect(isSafeUsageKey("summarize this private prompt")).toBe(false);
  expect(isSafeUsageKey("__proto__")).toBe(false);
  expect(isSafeUsageKey("constructor")).toBe(false);
  expect(isSafeUsageKey("prototype")).toBe(false);
  expect(isSafeUsageKey(".")).toBe(false);
  expect(isSafeUsageKey("..")).toBe(false);
  expect(isSafeUsageKey("a".repeat(81))).toBe(false);

  // Failing host RPC must never throw or reject unhandled
  const recorded: Array<{ category: string; key: string }> = [];
  const mockClient = createDroneClient({ kind: "mock" });
  mockClient.settings.recordUsageEvent = async (input) => {
    recorded.push(input);
    throw new Error("UNKNOWN_METHOD: settings.recordUsageEvent");
  };

  expect(trackUsageEvent(mockClient, "ui", "screen:knowledge")).toBe(true);
  expect(trackUsageEvent(mockClient, "plugins", "@gyoungwe/pi-research")).toBe(true);
  expect(trackUsageEvent(mockClient, "mcp", "biomcp")).toBe(true);
  expect(trackUsageEvent(mockClient, "connectors", "zotero")).toBe(true);
  expect(trackUsageEvent(mockClient, "ui", "/private/path/notes.md")).toBe(false);
  expect(trackUsageEvent(mockClient, "skills", "prompt with spaces")).toBe(false);
  expect(recorded).toEqual([
    { category: "ui", key: "screen:knowledge" },
    { category: "plugins", key: "@gyoungwe/pi-research" },
    { category: "mcp", key: "biomcp" },
    { category: "connectors", key: "zotero" },
  ]);

  // Older host without recordUsageEvent method
  const legacyClient = createDroneClient({ kind: "mock" });
  delete (legacyClient.settings as { recordUsageEvent?: unknown }).recordUsageEvent;
  expect(trackUsageEvent(legacyClient, "ui", "screen:chat")).toBe(false);
});

test("E2b-heatmap-ui: mock-driver and RustPipeDriver implement 6-category + 53-week (371-day) heatmap RPC contract", async () => {
  // 1. Mock driver: 371-day ascending heatmap, 6-category totals, live increment, partial & full reset
  const mock = createDroneClient({ kind: "mock" });
  const initialSkills = await mock.settings.listSkills();
  expect(initialSkills.find((s) => s.name === "nature-figure")?.usageCount).toBe(18);
  expect(initialSkills.find((s) => s.name === "kb-tidy")?.usageCount).toBe(0);

  const report = await mock.settings.getUsageStats!();
  expect(report.version).toBe(1);
  expect(report.heatmap.length).toBe(371);
  expect(report.heatmap[0]!.date < report.heatmap[370]!.date).toBe(true);
  expect(report.totals.all).toBe(
    report.totals.skills +
      report.totals.mcp +
      report.totals.connectors +
      report.totals.plugins +
      report.totals.tools +
      report.totals.ui,
  );
  expect(report.mcp.some((m) => m.key === "biomcp")).toBe(true);
  expect(report.connectors.some((c) => c.key === "zotero")).toBe(true);
  expect(report.plugins.some((p) => p.key === "@gyoungwe/pi-research")).toBe(true);
  expect(report.tools.some((t) => t.key === "literature_search")).toBe(true);
  expect(report.recommendations.some((r) => r.kind === "promote" && r.key === "nature-figure")).toBe(true);
  expect(report.recommendations.some((r) => r.kind === "retire_candidate" && r.key === "kb-tidy")).toBe(true);

  const todayBefore = report.heatmap[370]!;
  const inc = await mock.settings.recordUsageEvent!({ category: "mcp", key: "biomcp" });
  expect(inc.ok).toBe(true);
  expect(inc.count).toBe(25);
  const afterInc = await mock.settings.getUsageStats!();
  expect(afterInc.heatmap[370]!.mcp).toBe(todayBefore.mcp + 1);
  expect(afterInc.heatmap[370]!.total).toBe(todayBefore.total + 1);

  // Partial category reset
  const afterMcpReset = await mock.settings.resetUsageStats!({ category: "mcp" });
  expect(afterMcpReset.totals.mcp).toBe(0);
  expect(afterMcpReset.totals.skills).toBeGreaterThan(0);
  expect(afterMcpReset.heatmap.every((pt) => pt.mcp === 0)).toBe(true);

  // Full reset
  const afterReset = await mock.settings.resetUsageStats!({ category: "all" });
  expect(afterReset.totals).toEqual({
    all: 0,
    skills: 0,
    mcp: 0,
    connectors: 0,
    plugins: 0,
    tools: 0,
    ui: 0,
  });
  expect(afterReset.heatmap.length).toBe(371);
  expect(afterReset.heatmap.every((pt) => pt.total === 0)).toBe(true);
  expect(afterReset.recommendations.length).toBe(0);

  // 2. RustPipeDriver wire frames match host RPC method names & arg shapes
  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) {
      onLineFn = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 42 })),
        );
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })),
        );
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
  await driver.connect();
  await driver.settings.getUsageStats!();
  await driver.settings.recordUsageEvent!({ category: "plugins", key: "@gyoungwe/pi-research" });
  await driver.settings.resetUsageStats!({ category: "mcp" });
  driver.disconnect();

  expect(sentFrames).toEqual([
    { method: "settings.getUsageStats", args: [] },
    { method: "settings.recordUsageEvent", args: [{ category: "plugins", key: "@gyoungwe/pi-research" }] },
    { method: "settings.resetUsageStats", args: [{ category: "mcp" }] },
  ]);
});

test("E2b-heatmap-ui: clean Skills page links to dedicated Usage Stats 53-week heatmap, popover, filters & reset", async () => {
  const app = await open("./__s3_32b_harness__.tsx", { width: 1400, height: 900, platform: "macos" });
  await app.waitFor("id:settings-left-nav");

  // 6-domain left nav includes dedicated "使用统计"
  expect(app.shows("id:settings-nav-models")).toBe(true);
  expect(app.shows("id:settings-nav-skills")).toBe(true);
  expect(app.shows("id:settings-nav-integrations")).toBe(true);
  expect(app.shows("id:settings-nav-usage")).toBe(true);
  expect(app.shows("id:settings-nav-fastbrain")).toBe(true);
  expect(app.shows("id:settings-nav-sync")).toBe(true);

  // Switch to Skills & Extensions -> clean layout without old inline UsageInsightsPanel
  await app.press("id:settings-nav-skills");
  await app.waitFor("id:settings-tab-skills");
  await app.waitFor("id:settings-skill-usage-skill-nature-figure");
  expect(app.shows("id:settings-usage-insights-toggle")).toBe(false);
  expect(app.shows("id:settings-usage-insights-panel")).toBe(false);
  expect(app.shows("id:settings-open-usage-heatmap")).toBe(true);

  // Inline heat badges & sort toggle preserved
  expect(app.texts().join("\n")).toContain("18 次");
  await app.press("id:settings-skill-select-skill-nature-figure");
  await app.waitUntil(() => app.texts().join("\n").includes("19 次"));

  await app.press("id:settings-skills-sort-usage");
  await app.waitFor("id:settings-skills-usage-list");
  const usageTexts = app.texts().join("\n");
  expect(usageTexts.indexOf("nature-figure")).toBeLessThan(usageTexts.indexOf("scvi-batch-qc"));

  // Click "查看热力图 →" -> navigates directly to dedicated Usage Stats page
  await app.press("id:settings-open-usage-heatmap");
  await app.waitFor("id:settings-tab-usage");
  await app.waitFor("id:usage-heatmap-card");
  await app.waitFor("id:usage-heatmap-grid");
  await app.waitFor("id:usage-heatmap-months");
  await app.waitFor("id:usage-heatmap-weekdays");
  await app.waitFor("id:heatmap-legend");

  // Verify 53-week heatmap header & segmented dimension pills
  const pageText = app.texts().join("\n");
  expect(pageText).toContain("使用频次热力图");
  expect(pageText).toContain("最近 53 周的每日使用频次");
  expect(app.shows("id:heatmap-dim-all")).toBe(true);
  expect(app.shows("id:heatmap-dim-skills")).toBe(true);
  expect(app.shows("id:heatmap-dim-mcp_connectors")).toBe(true);
  expect(app.shows("id:heatmap-dim-plugins_tools")).toBe(true);
  expect(app.shows("id:heatmap-dim-ui")).toBe(true);

  // Click today's active heatmap cell -> white floating popover card displays date + breakdown
  const now = new Date();
  const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await app.waitFor(`id:heatmap-cell-${todayYmd}`);
  await app.press(`id:heatmap-cell-${todayYmd}`);
  await app.waitFor("id:heatmap-popover");
  await app.waitFor("id:heatmap-popover-date");
  await app.waitFor("id:heatmap-popover-detail");
  const popoverText = app.texts().join("\n");
  expect(popoverText).toContain(`${now.getFullYear()}年`);
  expect(popoverText).toContain("技能");
  expect(popoverText).toContain("MCP/连接");
  expect(popoverText).toContain("插件/工具");

  // Switch heatmap dimension to MCP & Connectors
  await app.press("id:heatmap-dim-mcp_connectors");
  await app.waitFor("id:heatmap-dim-mcp_connectors");

  // Switch 6-category leaderboard filters
  await app.press("id:usage-cat-mcp");
  await app.waitFor("id:usage-bar-row-biomcp");
  await app.press("id:usage-cat-connectors");
  await app.waitFor("id:usage-bar-row-zotero");
  await app.press("id:usage-cat-plugins");
  await app.waitFor("id:usage-bar-row-@gyoungwe/pi-research");
  await app.press("id:usage-cat-tools");
  await app.waitFor("id:usage-bar-row-literature_search");
  await app.press("id:usage-cat-ui");
  await app.waitFor("id:usage-bar-row-screen:chat");

  // Recommendations section shows both promote & retire_candidate
  await app.waitFor("id:usage-recommendations-section");
  await app.waitFor("id:usage-rec-promote-nature-figure");
  await app.waitFor("id:usage-rec-retire_candidate-kb-tidy");

  // Reset stats via secondary confirmation modal (choose "清空全部 6 类统计")
  await app.press("id:usage-reset-btn");
  await app.waitFor("id:usage-reset-confirm-modal");
  await app.press("id:usage-reset-scope-all");
  await app.press("id:usage-reset-confirm-btn");

  await app.waitFor("id:usage-items-empty");
  await app.waitFor("id:usage-rec-empty");
  await app.waitFor("id:settings-usage-notice");
  expect(app.texts().join("\n")).toContain("已清空本机使用频次统计");
});
