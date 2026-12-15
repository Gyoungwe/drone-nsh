import { createMockFixtureDriver } from "../../../tests/mocks";
import { expect, open, test } from "nsh/test";
import { createDroneClient, RustPipeDriver, type PipeTransport } from "../../client";
import { isSafeUsageKey, isValidUsageCategory, trackUsageEvent } from "../../lib/usage-telemetry";
import {
  aggregateMonthlyBuckets,
  buildDailyCalendarWeeks,
  buildHeatmapGrid,
  computeHeatmapMetrics,
  computeHeatmapWindowSummary,
  formatCompactTokens,
  formatHeatmapDateLabel,
  formatHeatmapMonthLabel,
  formatUsd,
  getDimensionValue,
  getHeatLevel,
  sliceRecentDailyBuckets,
} from "./UsageHeatmapCard";
import { formatUsageKeyLabel } from "./UsageStatsSection";

test("E2b-heatmap-ui: telemetry allowlist blocks a..b/paths/proto, formatters & Object.hasOwn protect toString", async () => {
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
  expect(isSafeUsageKey("@gyoungwe/pi-research:tool-v1")).toBe(true);
  expect(isSafeUsageKey("@org/a-package-name-longer-than-thirty-nine-characters-ok")).toBe(true);
  expect(isSafeUsageKey("@gyoungwe:skill_v1.2")).toBe(true);

  // Forbidden / unsafe keys (double-dot traversal, paths, prompts, prototype pollution, length)
  expect(isSafeUsageKey("")).toBe(false);
  expect(isSafeUsageKey("a..b")).toBe(false);
  expect(isSafeUsageKey("@gyoungwe/a..b")).toBe(false);
  expect(isSafeUsageKey("/Users/alice/secret.pdf")).toBe(false);
  expect(isSafeUsageKey("a/b/c")).toBe(false);
  expect(isSafeUsageKey("summarize this private prompt")).toBe(false);
  expect(isSafeUsageKey("__proto__")).toBe(false);
  expect(isSafeUsageKey("constructor")).toBe(false);
  expect(isSafeUsageKey("prototype")).toBe(false);
  expect(isSafeUsageKey(".")).toBe(false);
  expect(isSafeUsageKey("..")).toBe(false);
  expect(isSafeUsageKey("a".repeat(81))).toBe(false);

  // Prototype-safe label lookup (never resolves Object.prototype.toString / valueOf)
  expect(formatUsageKeyLabel("ui", "toString", true)).toBe("toString");
  expect(formatUsageKeyLabel("ui", "constructor", false)).toBe("constructor");
  expect(formatUsageKeyLabel("ui", "screen:chat", true)).toBe("对话工作台");

  // Compact token & USD formatters (including huge values and non-finite guards)
  expect(formatCompactTokens(21_400_000)).toBe("21.4M");
  expect(formatCompactTokens(380_000)).toBe("380K");
  expect(formatCompactTokens(920)).toBe("920");
  expect(formatCompactTokens(1_500_000_000_000)).toBe("1500B");
  expect(formatCompactTokens(Number.NaN)).toBe("0");
  expect(formatCompactTokens(Number.POSITIVE_INFINITY)).toBe("0");
  expect(formatUsd(14.87)).toBe("$14.87");
  expect(formatUsd(0.42)).toBe("$0.42");
  expect(formatUsd(1_234_567.89)).toBe("$1,234,568");
  expect(formatUsd(Number.NaN)).toBe("$0.00");

  // Heatmap edge cases: empty array, all-zero, NaN/Infinity, invalid calendar rollover
  expect(buildHeatmapGrid([], true).weeks).toEqual([]);
  expect(getHeatLevel(0, 0)).toBe(0);
  expect(getHeatLevel(Number.NaN, 100)).toBe(0);
  expect(getHeatLevel(100, Number.NaN)).toBe(0);
  expect(getHeatLevel(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(0);
  expect(getHeatLevel(-5, 100)).toBe(0);
  expect(formatHeatmapDateLabel("2026-02-30", true)).toBe("2026-02-30");
  const malformedPt = {
    date: "2026-12-13",
    total: Number.NaN,
    skills: -1,
    mcp: Number.NaN,
    connectors: Number.POSITIVE_INFINITY,
    plugins: 0,
    tools: 0,
    ui: 0,
    tokens: Number.NaN,
    requests: Number.NaN,
    costUsd: -5,
    sessions: 0,
    toolCalls: 0,
  };
  expect(getDimensionValue(malformedPt, "tokens")).toBe(0);
  expect(getDimensionValue(malformedPt, "cost")).toBe(0);
  expect(getDimensionValue(malformedPt, "skills")).toBe(0);
  expect(getDimensionValue(malformedPt, "mcp_connectors")).toBe(0);

  // Failing host RPC must never throw or reject unhandled
  const recorded: Array<{ category: string; key: string }> = [];
  const mockClient = createMockFixtureDriver();
  mockClient.settings.recordUsageEvent = async (input) => {
    recorded.push(input);
    throw new Error("UNKNOWN_METHOD: settings.recordUsageEvent");
  };

  expect(trackUsageEvent(mockClient, "ui", "screen:knowledge")).toBe(true);
  expect(trackUsageEvent(mockClient, "plugins", "@gyoungwe/pi-research")).toBe(true);
  expect(trackUsageEvent(mockClient, "mcp", "biomcp")).toBe(true);
  expect(trackUsageEvent(mockClient, "connectors", "zotero")).toBe(true);
  expect(trackUsageEvent(mockClient, "ui", "a..b")).toBe(false);
  expect(trackUsageEvent(mockClient, "ui", "/private/path/notes.md")).toBe(false);
  expect(trackUsageEvent(mockClient, "skills", "prompt with spaces")).toBe(false);
  expect(recorded).toEqual([
    { category: "ui", key: "screen:knowledge" },
    { category: "plugins", key: "@gyoungwe/pi-research" },
    { category: "mcp", key: "biomcp" },
    { category: "connectors", key: "zotero" },
  ]);

  // Older host without recordUsageEvent method
  const legacyClient = createMockFixtureDriver();
  delete (legacyClient.settings as { recordUsageEvent?: unknown }).recordUsageEvent;
  expect(trackUsageEvent(legacyClient, "ui", "screen:chat")).toBe(false);
});

test("E2b-heatmap-ui: mock-driver & RustPipeDriver align with Token/Request/Cost/Model host contract and reset preserves tokens", async () => {
  const mock = createMockFixtureDriver();
  const initialSkills = await mock.settings.listSkills();
  expect(initialSkills.find((s) => s.name === "nature-figure")?.usageCount).toBe(18);
  expect(initialSkills.find((s) => s.name === "kb-tidy")?.usageCount).toBe(0);

  const report = await mock.settings.getUsageStats!();
  expect(report.version).toBe(1);
  expect(report.heatmap.length).toBe(371);
  expect(report.heatmap[0]!.date < report.heatmap[370]!.date).toBe(true);
  expect(report.tokenTotals.totalTokens).toBeGreaterThan(100_000_000);
  expect(report.tokenTotals.requests).toBeGreaterThan(1000);
  expect(report.tokenTotals.costUsd).toBeGreaterThan(50);
  expect(report.models.length).toBeGreaterThanOrEqual(3);
  expect(report.models[0]!.totalTokens).toBeGreaterThanOrEqual(report.models[1]!.totalTokens);
  expect(report.heatmap[370]!.tokens).toBe(21_400_000);
  expect(report.heatmap[370]!.requests).toBe(158);
  expect(report.heatmap[370]!.costUsd).toBe(14.87);

  const todayBefore = report.heatmap[370]!;
  const inc = await mock.settings.recordUsageEvent!({ category: "mcp", key: "biomcp" });
  expect(inc.ok).toBe(true);
  expect(inc.count).toBe(25);
  const afterInc = await mock.settings.getUsageStats!();
  expect(afterInc.heatmap[370]!.mcp).toBe(todayBefore.mcp + 1);
  expect(afterInc.heatmap[370]!.total).toBe(todayBefore.total + 1);

  // Full reset clears all 6 capability categories while PRESERVING session token/request/cost/models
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
  expect(afterReset.heatmap.every((pt) => pt.total === 0)).toBe(true);
  expect(afterReset.heatmap[370]!.tokens).toBe(21_400_000);
  expect(afterReset.heatmap[370]!.requests).toBe(158);
  expect(afterReset.heatmap[370]!.costUsd).toBe(14.87);
  expect(afterReset.tokenTotals.totalTokens).toBe(report.tokenTotals.totalTokens);
  expect(afterReset.models.length).toBe(report.models.length);
  expect(afterReset.recommendations.length).toBe(0);

  // RustPipeDriver wire frames match host RPC method names & arg shapes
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

test("E2b-heatmap-ui: unified Token + 6-category 53-week heatmap, dual-line popover, model ranking & reset preserving tokens", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", { width: 1400, height: 900, platform: "macos" });
  await app.waitFor("id:settings-left-nav");

  // Switch to clean Skills page and jump via "查看热力图 →"
  await app.press("id:settings-nav-skills");
  await app.waitFor("id:settings-tab-skills");
  expect(app.shows("id:settings-usage-insights-panel")).toBe(false);
  await app.press("id:settings-open-usage-heatmap");
  await app.waitFor("id:settings-tab-usage");
  await app.waitFor("id:usage-heatmap-grid");

  // Verify Token/Requests/Cost + Skills/MCP/Plugins/UI dimension pills
  expect(app.shows("id:heatmap-dim-tokens")).toBe(true);
  expect(app.shows("id:heatmap-dim-requests")).toBe(true);
  expect(app.shows("id:heatmap-dim-cost")).toBe(true);
  expect(app.shows("id:heatmap-dim-skills")).toBe(true);
  expect(app.shows("id:heatmap-dim-mcp_connectors")).toBe(true);
  expect(app.shows("id:heatmap-dim-plugins_tools")).toBe(true);
  expect(app.shows("id:heatmap-dim-ui")).toBe(true);

  // Overview strip shows Token, Requests, Cost, Capabilities
  await app.waitFor("id:usage-total-tokens");
  await app.waitFor("id:usage-total-requests");
  await app.waitFor("id:usage-total-cost");
  await app.waitFor("id:usage-total-all");

  // Click today's cell -> floating popover shows both Token/Requests/Cost line AND capability breakdown line
  const now = new Date();
  const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await app.waitFor(`id:heatmap-cell-${todayYmd}`);
  await app.press(`id:heatmap-cell-${todayYmd}`);
  await app.waitFor("id:heatmap-popover");
  await app.waitFor("id:heatmap-popover-tokens");
  await app.waitFor("id:heatmap-popover-detail");
  const popoverText = app.texts().join("\n");
  expect(popoverText).toContain("21.4M token · 158 个请求 · $14.87");
  expect(popoverText).toContain("技能 12 · MCP/连接 8 · 插件/工具 15 · 界面");

  // Switch between Token -> Requests -> Cost -> MCP & Connectors
  await app.press("id:heatmap-dim-requests");
  await app.press("id:heatmap-dim-cost");
  await app.press("id:heatmap-dim-mcp_connectors");

  // Default leaderboard view is Model Usage Ranking
  await app.waitFor("id:usage-models-list");
  await app.waitFor("id:usage-model-row-anthropic/claude-sonnet-4-5");
  await app.waitFor("id:usage-model-row-deepseek/deepseek-flash");

  // Switch to capability tabs
  await app.press("id:usage-cat-mcp");
  await app.waitFor("id:usage-bar-row-biomcp");
  await app.press("id:usage-cat-plugins");
  await app.waitFor("id:usage-bar-row-@gyoungwe/pi-research");

  // Reset all capability stats -> confirms token preservation & keeps model leaderboard intact
  await app.press("id:usage-reset-btn");
  await app.waitFor("id:usage-reset-confirm-modal");
  expect(app.texts().join("\n")).toContain("不删除历史会话与 Token 记录");
  await app.press("id:usage-reset-scope-all");
  await app.press("id:usage-reset-confirm-btn");

  await app.waitFor("id:usage-items-empty");
  await app.waitFor("id:usage-rec-empty");
  await app.waitFor("id:settings-usage-notice");
  await app.press("id:usage-cat-models");
  await app.waitFor("id:usage-model-row-anthropic/claude-sonnet-4-5");
});

test("E2b-heatmap-ui: older host without settings.getUsageStats degrades cleanly without retry loop", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
    host: { params: { mode: "usage-unsupported", initialTab: "usage" } },
  });
  await app.waitFor("id:settings-tab-usage");
  await app.waitFor("id:usage-unsupported-hint");
  expect(app.shows("id:usage-heatmap-card")).toBe(false);
});

test("P2-2: 53-week heatmap metrics fit cleanly at 1200x832 and 1440x900 without right-edge clipping", async () => {
  // 1200x832 default desktop window: Settings content column is ~680px wide
  const m1200 = computeHeatmapMetrics(680, 53);
  expect(m1200.fitsWithoutScroll).toBe(true);
  expect(m1200.cellSize).toBeGreaterThanOrEqual(8);
  expect(m1200.totalWidth).toBeLessThanOrEqual(680 - 44);

  // 1440x900 desktop window: Settings content column is ~920px wide
  const m1440 = computeHeatmapMetrics(920, 53);
  expect(m1440.fitsWithoutScroll).toBe(true);
  expect(m1440.cellSize).toBeGreaterThanOrEqual(12);
  expect(m1440.totalWidth).toBeLessThanOrEqual(920 - 44);

  // Wide display clamps cellSize at max 15px
  const mWide = computeHeatmapMetrics(1400, 53);
  expect(mWide.fitsWithoutScroll).toBe(true);
  expect(mWide.cellSize).toBe(15);

  // Narrow viewport clamps cellSize at min 8px and enables horizontal scroll
  const mNarrow = computeHeatmapMetrics(420, 53);
  expect(mNarrow.cellSize).toBe(8);
  expect(mNarrow.fitsWithoutScroll).toBe(false);

  // Render at 1200x832 and verify all 53 weeks (including today's rightmost cell) and full KPI subline render
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1200,
    height: 832,
    platform: "macos",
    host: { params: { initialTab: "usage" } },
  });
  await app.waitFor("id:usage-heatmap-grid");
  await app.waitFor("id:usage-total-all-subline");
  const now = new Date();
  const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await app.waitFor(`id:heatmap-cell-${todayYmd}`);
  expect(app.texts().join("\n")).toContain("插件/工具");
});

test("v0.40.1-heatmap-scale: pure aggregation for month/day handles cross-year, empty, all-zero, single-day peak & calendar alignment", async () => {
  // Empty input
  expect(aggregateMonthlyBuckets([], "tokens")).toEqual([]);
  expect(sliceRecentDailyBuckets([], "tokens")).toEqual([]);
  expect(buildDailyCalendarWeeks([])).toEqual([]);
  expect(computeHeatmapWindowSummary("month", [], "tokens", true)).toEqual({
    scale: "month",
    totalValue: 0,
    activeCount: 0,
    peakLabel: null,
    peakValue: 0,
  });

  // Helper to create a daily point
  const mkDay = (date: string, tokens: number, requests = 0, costUsd = 0, skills = 0) => ({
    date,
    total: skills,
    skills,
    mcp: 0,
    connectors: 0,
    plugins: 0,
    tools: 0,
    ui: 0,
    tokens,
    requests,
    costUsd,
    sessions: 0,
    toolCalls: 0,
  });

  // All-zero input
  const allZero = [mkDay("2025-12-30", 0), mkDay("2025-12-31", 0), mkDay("2026-01-01", 0)];
  const zeroMonths = aggregateMonthlyBuckets(allZero, "tokens");
  expect(zeroMonths.length).toBe(2);
  expect(zeroMonths[0]!.monthKey).toBe("2025-12");
  expect(zeroMonths[1]!.monthKey).toBe("2026-01");
  expect(zeroMonths.every((m) => m.level === 0 && m.activeDays === 0 && m.peakDate === null)).toBe(true);
  const zeroDays = sliceRecentDailyBuckets(allZero, "tokens", 30);
  expect(zeroDays.every((d) => d.level === 0 && d.value === 0)).toBe(true);
  expect(zeroDays[2]!.isLatest).toBe(true);

  // Cross-year boundary with 14 months -> capped to latest 12 months in ascending order
  const crossYearPoints = [
    mkDay("2025-01-15", 100),
    mkDay("2025-02-15", 200),
    mkDay("2025-03-15", 300),
    mkDay("2025-04-15", 400),
    mkDay("2025-05-15", 500),
    mkDay("2025-06-15", 600),
    mkDay("2025-07-15", 700),
    mkDay("2025-08-15", 800),
    mkDay("2025-09-15", 900),
    mkDay("2025-10-15", 1000),
    mkDay("2025-11-15", 1100),
    mkDay("2025-12-20", 1200, 10, 1.5, 2),
    mkDay("2025-12-31", 2800, 20, 3.0, 4),
    mkDay("2026-01-01", 500, 5, 0.5, 1),
    mkDay("2026-02-10", 1000, 8, 1.0, 3),
  ];
  const monthly = aggregateMonthlyBuckets(crossYearPoints, "tokens", 12);
  expect(monthly.length).toBe(12);
  expect(monthly[0]!.monthKey).toBe("2025-03");
  expect(monthly[11]!.monthKey).toBe("2026-02");

  const dec = monthly.find((m) => m.monthKey === "2025-12")!;
  expect(dec.value).toBe(4000);
  expect(dec.activeDays).toBe(2);
  expect(dec.peakDate).toBe("2025-12-31");
  expect(dec.peakValue).toBe(2800);
  expect(dec.requests).toBe(30);
  expect(dec.costUsd).toBe(4.5);
  expect(dec.level).toBe(4); // max month in 12-month window
  expect(formatHeatmapMonthLabel("2025-12", true)).toBe("2025年12月");
  expect(formatHeatmapMonthLabel("2026-01", false)).toBe("Jan 2026");

  // Single-day peak in 30-day slice & Monday-first calendar weeks
  const thirtyFiveDays = Array.from({ length: 35 }, (_, idx) => {
    const d = new Date(2026, 10, 10 + idx, 12, 0, 0);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return mkDay(ymd, idx === 34 ? 9_000_000 : 0);
  });
  const recent30 = sliceRecentDailyBuckets(thirtyFiveDays, "tokens", 30);
  expect(recent30.length).toBe(30);
  expect(recent30[29]!.isLatest).toBe(true);
  expect(recent30[29]!.level).toBe(4);
  expect(recent30.slice(0, 29).every((d) => d.level === 0)).toBe(true);

  const calWeeks = buildDailyCalendarWeeks(recent30);
  expect(calWeeks.length).toBeGreaterThanOrEqual(5);
  expect(calWeeks.every((row) => row.length === 7)).toBe(true);
  const nonNullCount = calWeeks.flat().filter(Boolean).length;
  expect(nonNullCount).toBe(30);

  const daySummary = computeHeatmapWindowSummary("day", thirtyFiveDays, "tokens", true);
  expect(daySummary.totalValue).toBe(9_000_000);
  expect(daySummary.activeCount).toBe(1);
  expect(daySummary.peakValue).toBe(9_000_000);
  expect(daySummary.peakLabel).toBe("12月14日");
});

test("v0.40.1-heatmap-scale: UI switches 年 -> 月 -> 日 -> 年 with accurate subtitles and interactive selection", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1200,
    height: 832,
    platform: "macos",
    host: { params: { initialTab: "usage" } },
  });

  // Default scale is Year ("年")
  await app.waitFor("id:usage-heatmap-scale-switcher");
  await app.waitFor("id:heatmap-scale-year");
  await app.waitFor("id:heatmap-scale-month");
  await app.waitFor("id:heatmap-scale-day");
  await app.waitFor("id:usage-heatmap-grid");
  expect(app.texts().join("\n")).toContain("近 53 周");

  // Switch to Month ("月")
  await app.press("id:heatmap-scale-month");
  await app.waitFor("id:usage-heatmap-month-grid");
  expect(app.shows("id:usage-heatmap-grid")).toBe(false);
  expect(app.texts().join("\n")).toContain("近 12 个月");

  // Click current month card -> bottom summary shows monthly details
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  await app.waitFor(`id:heatmap-month-${currentMonthKey}`);
  await app.press(`id:heatmap-month-${currentMonthKey}`);
  await app.waitFor("id:heatmap-selected-summary");
  expect(app.texts().join("\n")).toContain(`${now.getFullYear()}年${now.getMonth() + 1}月`);

  // Switch to Day ("日")
  await app.press("id:heatmap-scale-day");
  await app.waitFor("id:usage-heatmap-day-grid");
  expect(app.shows("id:usage-heatmap-month-grid")).toBe(false);
  expect(app.texts().join("\n")).toContain("近 30 天");
  await app.waitFor("id:heatmap-day-today-badge");

  // Click today's day cell -> bottom summary shows exact daily token/capability details
  const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await app.waitFor(`id:heatmap-day-${todayYmd}`);
  await app.press(`id:heatmap-day-${todayYmd}`);
  await app.waitFor("id:heatmap-selected-summary");
  expect(app.texts().join("\n")).toContain("21.4M token · 158 个请求 · $14.87");

  // Switch back to Year ("年")
  await app.press("id:heatmap-scale-year");
  await app.waitFor("id:usage-heatmap-grid");
  expect(app.shows("id:usage-heatmap-day-grid")).toBe(false);
  expect(app.texts().join("\n")).toContain("近 53 周");
});

test("UsageStatsSection: long model key truncates cleanly without cache badge overlapping request metrics", async () => {
  const longKey = "Reclaude/reclaude-cli/claude-opus-5-5@personal";
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1080,
    height: 832,
    platform: "macos",
    host: { params: { mode: "usage-long-model", initialTab: "usage" } },
  });

  await app.waitFor(`id:usage-model-row-${longKey}`);
  const leftBox = app.layout(`id:usage-model-left-${longKey}`)!;
  const nameBox = app.layout(`id:usage-model-name-${longKey}`)!;
  const cacheBox = app.layout(`id:usage-model-cache-${longKey}`)!;
  const metricsBox = app.layout(`id:usage-model-metrics-${longKey}`)!;

  expect(nameBox.width).toBeGreaterThan(0);
  expect(cacheBox.width).toBeGreaterThan(0);
  expect(cacheBox.clipped).toBe(false);
  expect(metricsBox.clipped).toBe(false);
  expect(leftBox.x + leftBox.width <= metricsBox.x + 1).toBe(true);
  expect(cacheBox.x + cacheBox.width <= metricsBox.x + 1).toBe(true);
});
