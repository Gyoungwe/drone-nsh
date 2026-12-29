import { describe, expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport, type UsageDailyPoint, type UsageStatsReport } from "../../client";
import { computeDotMatrix } from "../../primitives";
import { RADIUS, SPACE } from "../../theme";
import { buildTimingBreakdownSlices, buildTokenBreakdownSlices } from "./UsageBentoDonuts";
import {
  buildUsageKpiCards,
  computePeriodDelta,
  resolveKpiGridColumns,
} from "./usage-bento-kpi-model";
import { formatElapsedDuration } from "./usage-format";
import { formatCurrency } from "./UsageHeatmapCard";

function makeBaseReport(overrides: Partial<UsageStatsReport> = {}): UsageStatsReport {
  return {
    version: 1,
    updatedAt: "2026-12-16T00:00:00.000Z",
    totals: { all: 42, skills: 12, mcp: 8, connectors: 2, plugins: 5, tools: 10, ui: 5 },
    tokenTotals: {
      totalTokens: 10_000_000,
      inputTokens: 7_500_000,
      outputTokens: 2_500_000,
      cacheReadTokens: 4_000_000,
      requests: 120,
      costUsd: 12.5,
    },
    heatmap: [],
    skills: [{ key: "nature-figure", count: 12, lastUsedAt: "2026-12-16T00:00:00.000Z" }],
    mcp: [{ key: "biomcp", count: 8, lastUsedAt: "2026-12-16T00:00:00.000Z" }],
    connectors: [],
    plugins: [],
    tools: [{ key: "bash", count: 10, lastUsedAt: "2026-12-16T00:00:00.000Z" }],
    ui: [],
    models: [],
    recommendations: [],
    ...overrides,
  };
}

describe("Wave 3 Usage Bento Dashboard", () => {
  test("formatCurrency converts USD/CNY and formatElapsedDuration formats ms cleanly", () => {
    expect(formatCurrency(10, "USD")).toBe("$10.00");
    expect(formatCurrency(10, "CNY")).toBe("¥72.50");
    expect(formatCurrency(Number.NaN, "CNY")).toBe("¥0.00");
    expect(formatCurrency(200, "CNY")).toBe("¥1,450");

    expect(formatElapsedDuration(0)).toBe("0s");
    expect(formatElapsedDuration(4200)).toBe("4.2s");
    expect(formatElapsedDuration(45_000)).toBe("45s");
    expect(formatElapsedDuration(125_000)).toBe("2m 5s");
    expect(formatElapsedDuration(4_500_000)).toBe("1h 15m");
  });

  test("Token breakdown donut: 5 estimated segments with ≈ vs honest 2-segment fallback on legacy host", () => {
    const rich = makeBaseReport({
      tokenBreakdown: {
        estimatedBreakdown: true,
        totalTokens: 10_000_000,
        toolCallsAndResults: 4_000_000,
        modelThinking: 1_500_000,
        systemAndTools: 1_000_000,
        userAndContext: 2_000_000,
        modelReply: 1_500_000,
      },
    });
    const resRich = buildTokenBreakdownSlices(rich, true);
    expect(resRich.estimated).toBe(true);
    expect(resRich.slices.length).toBe(5);
    expect(resRich.slices[0]!.displayValue.startsWith("≈")).toBe(true);
    expect(resRich.slices[0]!.pct).toBe(40);

    // Legacy host without tokenBreakdown falls back honestly to Input / Output without crashing
    const legacy = makeBaseReport({ tokenBreakdown: undefined });
    const resLegacy = buildTokenBreakdownSlices(legacy, true);
    expect(resLegacy.estimated).toBe(false);
    expect(resLegacy.slices.length).toBe(2);
    expect(resLegacy.slices[0]!.key).toBe("input");
    expect(resLegacy.slices[1]!.key).toBe("output");
    expect(resLegacy.slices[0]!.displayValue.startsWith("≈")).toBe(false);
  });

  test("Timing breakdown donut: honest 3-segment legacy vs 6-segment granular & missing-timing fallback", () => {
    // Historical sessions (granular: false) -> strictly 3 segments, never fabricated
    const legacyTiming = makeBaseReport({
      timing: {
        granular: false,
        activeDurationMs: 600_000,
        modelRequests: 48,
        modelTotalMs: 420_000,
        toolExecMs: 120_000,
        otherMs: 60_000,
        avgOutputTokPerSec: 64.5,
      },
    });
    const res3 = buildTimingBreakdownSlices(legacyTiming, true);
    expect(res3.granular).toBe(false);
    expect(res3.slices.length).toBe(3);
    expect(res3.slices.map((s) => s.key)).toEqual(["modelTotalMs", "toolExecMs", "otherMs"]);
    expect(res3.tokPerSec).toBe(64.5);

    // New sessions (granular: true) -> full 6 segments
    const granularTiming = makeBaseReport({
      timing: {
        granular: true,
        activeDurationMs: 600_000,
        modelRequests: 48,
        modelTotalMs: 420_000,
        toolExecMs: 120_000,
        otherMs: 60_000,
        avgOutputTokPerSec: 88.2,
        firstTokenMs: 50_000,
        thinkingMs: 170_000,
        outputMs: 140_000,
        toolArgsMs: 60_000,
      },
    });
    const res6 = buildTimingBreakdownSlices(granularTiming, true);
    expect(res6.granular).toBe(true);
    expect(res6.slices.length).toBe(6);
    expect(res6.slices.map((s) => s.key)).toEqual([
      "firstTokenMs",
      "thinkingMs",
      "outputMs",
      "toolArgsMs",
      "toolExecMs",
      "otherMs",
    ]);

    // Older host without timing field -> empty slices, zero crash
    const noTiming = buildTimingBreakdownSlices(makeBaseReport({ timing: undefined }), true);
    expect(noTiming.slices).toEqual([]);
    expect(noTiming.activeMs).toBe(0);
  });

  test("RustPipeDriver sends UsageStatsQuery { range, date } cleanly on wire", async () => {
    const sent: Array<{ method?: string; args?: unknown[] }> = [];
    let onLineFn!: (line: string) => void;
    const fakePipe: PipeTransport = {
      listen(onLine) {
        onLineFn = onLine;
      },
      write(text) {
        const frame = JSON.parse(text.trim());
        if (frame.type === "hello") {
          queueMicrotask(() =>
            onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 99 })),
          );
        } else if (frame.type === "invoke") {
          sent.push({ method: frame.method, args: frame.args });
          queueMicrotask(() =>
            onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: makeBaseReport() })),
          );
        }
      },
      close() {},
    };

    const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
    await driver.connect();
    await driver.settings.getUsageStats!({ range: "7d" });
    await driver.settings.getUsageStats!({ range: "30d", date: "2026-12-16" });
    await driver.settings.getUsageStats!({ range: "all" });
    driver.disconnect();

    expect(sent).toEqual([
      { method: "settings.getUsageStats", args: [{ range: "7d" }] },
      { method: "settings.getUsageStats", args: [{ range: "30d", date: "2026-12-16" }] },
      { method: "settings.getUsageStats", args: [{ range: "all" }] },
    ]);
  });

  test("Bento UI: range segmented (7d/30d/all), USD/CNY currency switch, compact heatmap dim toggle & 3 viewport widths", async () => {
    const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { initialTab: "usage" } },
    });

    await app.waitFor("id:usage-top-control-bar");
    await app.waitFor("id:usage-range-segmented");
    await app.waitFor("id:usage-currency-toggle");
    await app.waitFor("id:usage-bento-row1");
    await app.waitFor("id:usage-bento-row2");
    await app.waitFor("id:usage-bento-row3");
    await app.waitFor("id:usage-bento-row4");

    // Default USD shows $242.45; switching to CNY converts displayed cost to ¥
    expect(app.texts().join("\n")).toContain("$242.45");
    await app.press("id:usage-currency-cny");
    await app.waitUntil(() => app.texts().join("\n").includes("¥1,758"));
    await app.press("id:usage-currency-usd");
    await app.waitUntil(() => app.texts().join("\n").includes("$242.45"));

    // Time range segmented switches cleanly: 7d -> all -> 30d
    await app.press("id:usage-range-7d");
    await app.press("id:usage-range-all");
    await app.press("id:usage-range-30d");

    // Compact 12w heatmap quick toggles: Token -> Sessions -> Tools
    await app.press("id:compact-dim-sessions");
    await app.press("id:compact-dim-tools");
    await app.press("id:compact-dim-tokens");

    // Narrow 390px and Medium 960px render cleanly without crash
    const appMed = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 960,
      height: 820,
      platform: "macos",
      host: { params: { initialTab: "usage" } },
    });
    await appMed.waitFor("id:usage-bento-row1");
    await appMed.waitFor("id:usage-bento-row4");

    const appNarrow = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 390,
      height: 820,
      platform: "macos",
      host: { params: { initialTab: "usage" } },
    });
    await appNarrow.waitFor("id:usage-bento-row1");
    await appNarrow.waitFor("id:usage-bento-row4");
  });

  test("4 subtracted KPI cards model: normal data, full audit preservation, empty & all-zero sparkline degradation", () => {
    const mkPoint = (day: number, tokens: number, costUsd: number, sessions: number, requests = 10): UsageDailyPoint => ({
      date: `2026-12-${String(day).padStart(2, "0")}`,
      total: sessions,
      skills: 0,
      mcp: 0,
      connectors: 0,
      plugins: 0,
      tools: sessions * 2,
      ui: 0,
      tokens,
      requests,
      costUsd,
      sessions,
      toolCalls: sessions * 2,
    });

    // 14 days: previous 7d = 100k/day, trailing 7d = 150k/day (+50% delta)
    const heatmap14 = Array.from({ length: 14 }, (_, i) =>
      mkPoint(i + 1, i < 7 ? 100_000 : 150_000, i < 7 ? 1.0 : 1.5, i < 7 ? 2 : 3, i < 7 ? 10 : 15),
    );
    const rich = makeBaseReport({
      heatmap: heatmap14,
      sessions: { total: 42, archived: 9, turns: 168, pricedSessions: 38 },
      toolsSummary: { calls: 214, execDurationMs: 142_000, errors: 2 },
      timing: {
        granular: false,
        activeDurationMs: 5_400_000,
        modelRequests: 196,
        modelTotalMs: 3_100_000,
        toolExecMs: 142_000,
        otherMs: 2_158_000,
        avgOutputTokPerSec: 64.5,
      },
      models: [
        {
          key: "anthropic/claude-sonnet-4-5",
          requests: 90,
          inputTokens: 6_000_000,
          outputTokens: 2_000_000,
          cacheReadTokens: 3_200_000,
          totalTokens: 8_000_000,
          costUsd: 10.0,
          lastUsedAt: "2026-12-16T00:00:00.000Z",
        },
        {
          key: "deepseek/deepseek-flash",
          requests: 30,
          inputTokens: 1_500_000,
          outputTokens: 500_000,
          cacheReadTokens: 800_000,
          totalTokens: 2_000_000,
          costUsd: 2.5,
          lastUsedAt: "2026-12-16T00:00:00.000Z",
        },
      ],
    });

    const cards = buildUsageKpiCards(rich, "USD", true);
    expect(cards.map((c) => c.id)).toEqual(["tokens", "cost", "cache", "sessions"]);

    // Tokens card: +50% delta, 14-day sparkline with peak highlight, full input/output/cache/avg audit
    const tokensCard = cards[0]!;
    expect(tokensCard.formattedValue).toBe("10M");
    expect(tokensCard.deltaLabel).toBe("+50%");
    expect(tokensCard.sparklineValues.length).toBe(14);
    expect(tokensCard.highlightMode).toBe("peak");
    const tokenMatrix = computeDotMatrix(tokensCard.sparklineValues, { highlightMode: tokensCard.highlightMode });
    expect(tokenMatrix.maxValue).toBe(150_000);
    expect(tokenMatrix.highlightedIndices).toEqual([13]);
    expect(tokensCard.auditRows.map((r) => r.id)).toEqual([
      "in",
      "out",
      "cache-read",
      "uncached",
      "daily-avg",
      "per-sess",
      "reqs",
    ]);
    expect(tokensCard.auditRows.find((r) => r.id === "in")?.value).toBe("7.5M");
    expect(tokensCard.auditRows.find((r) => r.id === "out")?.value).toBe("2.5M");

    // Cost card: top model cost share & dual-currency equivalent preserved
    const costCard = cards[1]!;
    expect(costCard.formattedValue).toBe("$12.50");
    expect(costCard.deltaLabel).toBe("+50%");
    expect(costCard.auditRows.find((r) => r.id === "priced")?.value).toBe("38/42");
    expect(costCard.auditRows.find((r) => r.id === "alt-cur")?.value).toBe("¥90.63");
    expect(costCard.auditRows.find((r) => r.id === "model-cost-0")?.value).toBe("$10.00 (80%)");

    // Cache card: accent delta tone at >= 30% hit rate & tok/s preserved
    const cacheCard = cards[2]!;
    expect(cacheCard.formattedValue).toBe("40%");
    expect(cacheCard.deltaTone).toBe("default");
    expect(cacheCard.highlightMode).toBe("last");
    expect(cacheCard.auditRows.find((r) => r.id === "speed")?.value).toBe("65 tok/s");

    // Sessions card: preserves tools & active testIDs in quiet footer and complete execution audit
    const sessCard = cards[3]!;
    expect(sessCard.formattedValue).toBe("42");
    expect(sessCard.footerParts.map((p) => p.testID)).toEqual(["usage-kpi-tools", "usage-kpi-active"]);
    expect(sessCard.auditRows.find((r) => r.id === "archived")?.value).toBe("9");
    expect(sessCard.auditRows.find((r) => r.id === "turns")?.value).toBe("168");
    expect(sessCard.auditRows.find((r) => r.id === "tools")?.value).toBe("214");
    expect(sessCard.auditRows.find((r) => r.id === "tool-err")?.value).toBe("2");
    expect(sessCard.auditRows.find((r) => r.id === "active")?.value).toBe("1h 30m");

    // Empty report (null) degrades cleanly without NaN/Infinity and suppresses sessions delta when total === 0
    const emptyCards = buildUsageKpiCards(null, "USD", false);
    expect(emptyCards.length).toBe(4);
    expect(emptyCards.map((c) => c.formattedValue)).toEqual(["0", "$0.00", "0%", "0"]);
    expect(emptyCards[3]!.deltaLabel).toBeNull();
    for (const c of emptyCards) {
      expect(c.sparklineValues).toEqual([]);
      const m = computeDotMatrix(c.sparklineValues, { highlightMode: c.highlightMode });
      expect(m.columns).toEqual([]);
      expect(m.maxValue).toBe(0);
    }

    // Sessions card suppresses delta badge when sessions.total === 0 even if heatmap has positive tool activity
    const zeroSessWithTools = buildUsageKpiCards(
      makeBaseReport({
        sessions: { total: 0, archived: 0, turns: 0, pricedSessions: 0 },
      }),
      "USD",
      true,
    );
    expect(zeroSessWithTools[3]!.formattedValue).toBe("0");
    expect(zeroSessWithTools[3]!.deltaLabel).toBeNull();

    // All-zero heatmap degrades cleanly to zero-lit dot-matrix columns
    const zeroHeatmap = Array.from({ length: 14 }, (_, i) => mkPoint(i + 1, 0, 0, 0, 0));
    const zeroCards = buildUsageKpiCards(
      makeBaseReport({
        heatmap: zeroHeatmap,
        tokenTotals: { totalTokens: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, requests: 0, costUsd: 0 },
      }),
      "CNY",
      true,
    );
    expect(zeroCards[0]!.deltaLabel).toBe("近 7 天 0%");
    const zeroMatrix = computeDotMatrix(zeroCards[0]!.sparklineValues, { highlightMode: "peak" });
    expect(zeroMatrix.maxValue).toBe(0);
    expect(zeroMatrix.columns.length).toBe(14);
    expect(zeroMatrix.columns.every((col) => col.litDots === 0 && !col.highlighted)).toBe(true);

    // Period delta & responsive column thresholds
    expect(computePeriodDelta([])).toEqual({ pct: null, currentSum: 0, previousSum: 0 });
    expect(computePeriodDelta([-5, Number.NaN, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual({
      pct: null,
      currentSum: 0,
      previousSum: 0,
    });

    // Extreme values (MAX_VALUE sums, subnormal-to-huge ratios, MAX_VALUE CNY conversion, inconsistent model cost)
    const overflowSumDelta = computePeriodDelta(Array.from({ length: 14 }, () => Number.MAX_VALUE));
    expect(overflowSumDelta.pct).toBeNull();
    expect(Number.isFinite(overflowSumDelta.currentSum)).toBe(true);
    expect(Number.isFinite(overflowSumDelta.previousSum)).toBe(true);

    const overflowRatioDelta = computePeriodDelta([1e-308, 0, 0, 0, 0, 0, 0, 1e20, 0, 0, 0, 0, 0, 0]);
    expect(overflowRatioDelta.pct).toBeNull();
    expect(Number.isFinite(overflowRatioDelta.currentSum)).toBe(true);

    expect(formatCurrency(Number.MAX_VALUE, "CNY").includes("Infinity")).toBe(false);
    expect(formatCurrency(Number.MAX_VALUE, "CNY").includes("NaN")).toBe(false);
    expect(formatCurrency(1e-308, "USD")).toBe("$0.00");

    const extremeHeatmap = Array.from({ length: 14 }, (_, i) =>
      mkPoint(i + 1, i < 7 ? 1e-308 : 1e20, Number.MAX_VALUE, i < 7 ? 0 : 1, Number.MAX_VALUE),
    );
    const extremeCards = buildUsageKpiCards(
      makeBaseReport({
        heatmap: extremeHeatmap,
        sessions: { total: 0, archived: 0, turns: 0, pricedSessions: 0 },
        tokenTotals: {
          totalTokens: Number.MAX_VALUE,
          inputTokens: Number.MAX_VALUE,
          outputTokens: 1e-308,
          cacheReadTokens: Number.MAX_VALUE,
          requests: Number.POSITIVE_INFINITY,
          costUsd: Number.MAX_VALUE,
        },
        models: [
          {
            key: "anthropic/extreme",
            requests: 1,
            inputTokens: 1,
            outputTokens: 1,
            cacheReadTokens: 0,
            totalTokens: 2,
            costUsd: Number.MAX_VALUE,
            lastUsedAt: "2026-12-16T00:00:00.000Z",
          },
        ],
      }),
      "CNY",
      true,
    );
    for (const c of extremeCards) {
      expect(Number.isFinite(c.numericValue)).toBe(true);
      expect(c.formattedValue).not.toContain("NaN");
      expect(c.formattedValue).not.toContain("Infinity");
      if (c.deltaLabel !== null) {
        expect(c.deltaLabel).not.toContain("NaN");
        expect(c.deltaLabel).not.toContain("Infinity");
      }
      for (const row of c.auditRows) {
        expect(row.value).not.toContain("NaN");
        expect(row.value).not.toContain("Infinity");
      }
    }
    const inconsistentCostCards = buildUsageKpiCards(
      makeBaseReport({
        tokenTotals: {
          totalTokens: 100,
          inputTokens: 50,
          outputTokens: 50,
          cacheReadTokens: 0,
          requests: 1,
          costUsd: 1e-308,
        },
        models: [
          {
            key: "anthropic/skewed",
            requests: 1,
            inputTokens: 50,
            outputTokens: 50,
            cacheReadTokens: 0,
            totalTokens: 100,
            costUsd: Number.MAX_VALUE,
            lastUsedAt: "2026-12-16T00:00:00.000Z",
          },
        ],
      }),
      "USD",
      false,
    );
    expect(inconsistentCostCards[1]!.auditRows.find((r) => r.id === "model-cost-0")?.value).not.toContain("Infinity");
    expect(resolveKpiGridColumns(1440)).toBe(4);
    expect(resolveKpiGridColumns(840)).toBe(4);
    expect(resolveKpiGridColumns(839)).toBe(2);
    expect(resolveKpiGridColumns(600)).toBe(2);
    expect(resolveKpiGridColumns(360)).toBe(2);
    expect(resolveKpiGridColumns(358)).toBe(1);
    expect(resolveKpiGridColumns(Number.NaN)).toBe(4);
  });

  test("UI: 4 equal-height KPI cards, DotMatrixSparkline, TrayCard audit drilldown, InlineCount & zero boxShadow/off-grid spacing", async () => {
    const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 1440,
      height: 1100,
      platform: "macos",
      host: { params: { initialTab: "usage" } },
    });

    const cardIds = [
      "usage-kpi-card-tokens",
      "usage-kpi-card-cost",
      "usage-kpi-card-cache",
      "usage-kpi-card-sessions",
    ] as const;
    const sparkIds = [
      "usage-sparkline-tokens",
      "usage-sparkline-cost",
      "usage-sparkline-cache",
      "usage-sparkline-sessions",
    ] as const;

    for (const id of cardIds) await app.waitFor(`id:${id}`);
    for (const id of sparkIds) await app.waitFor(`id:${id}`);

    // All 4 cards sit on 1 wide row with equal height, RADIUS.panel, zero boxShadow, and 4px-grid padding/gap
    const FORBIDDEN_SPACING = new Set([1, 3, 5, 7, 9, 11, 13, 14, 15, 17, 18, 19]);
    const boxes = cardIds.map((id) => app.layout(`id:${id}`)!);
    for (const box of boxes) {
      expect(Math.abs(box.y - boxes[0]!.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(box.height - boxes[0]!.height)).toBeLessThanOrEqual(2);
    }
    for (const id of cardIds) {
      const st = app.viewStyle(`id:${id}`) as Record<string, unknown> | null;
      expect(st).not.toBeNull();
      expect(st?.boxShadow).toBeUndefined();
      if (typeof st?.borderRadius === "number") expect(st.borderRadius).toBe(RADIUS.panel);
      if (typeof st?.padding === "number") expect(FORBIDDEN_SPACING.has(st.padding)).toBe(false);
      if (typeof st?.gap === "number") expect(FORBIDDEN_SPACING.has(st.gap)).toBe(false);
    }

    // Click Tokens card -> opens concentric TrayCard audit drawer with full Input/Output/Cache/Avg breakdown
    expect(app.shows("id:usage-kpi-audit-drawer")).toBe(false);
    await app.press("id:usage-kpi-card-tokens");
    await app.waitFor("id:usage-kpi-audit-drawer");
    await app.waitFor("id:usage-kpi-audit-row-in");
    await app.waitFor("id:usage-kpi-audit-row-out");
    await app.waitFor("id:usage-kpi-audit-row-cache-read");
    await app.waitFor("id:usage-kpi-audit-row-daily-avg");

    const drawerOuter = app.viewStyle("id:usage-kpi-audit-drawer") as Record<string, unknown> | null;
    const drawerInner = app.viewStyle("id:usage-kpi-audit-drawer-body") as Record<string, unknown> | null;
    expect(drawerOuter?.boxShadow).toBeUndefined();
    expect(drawerInner?.boxShadow).toBeUndefined();
    expect(drawerOuter?.backgroundColor).not.toBe(drawerInner?.backgroundColor);
    const outerLayout = app.layout("id:usage-kpi-audit-drawer")!;
    const innerLayout = app.layout("id:usage-kpi-audit-drawer-body")!;
    expect(innerLayout.x - outerLayout.x).toBe(SPACE.smOptical + 1);
    expect(outerLayout.width - innerLayout.width).toBe((SPACE.smOptical + 1) * 2);

    // Switch drawer to Cost & Sessions cards, then close
    await app.press("id:usage-kpi-card-cost");
    await app.waitFor("id:usage-kpi-audit-row-priced");
    await app.waitFor("id:usage-kpi-audit-row-model-cost-0");
    await app.press("id:usage-kpi-card-sessions");
    await app.waitFor("id:usage-kpi-audit-row-tools");
    await app.waitFor("id:usage-kpi-audit-row-active");
    await app.press("id:usage-kpi-audit-close");
    expect(app.shows("id:usage-kpi-audit-drawer")).toBe(false);

    // InlineCount replaces static CountBadge pills on rankings & model leaderboard
    await app.waitFor("id:usage-rank-projects-count");
    await app.waitFor("id:usage-rank-skills-count");
    await app.waitFor("id:usage-rank-tools-count");
    await app.waitFor("id:usage-rank-commands-count");
    await app.waitFor("id:usage-models-count");

    // Medium viewport (768x1024) wraps cleanly into a 2x2 grid
    const appTablet = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 768,
      height: 1024,
      platform: "macos",
      host: { params: { initialTab: "usage" } },
    });
    for (const id of cardIds) await appTablet.waitFor(`id:${id}`);
    const tBoxes = cardIds.map((id) => appTablet.layout(`id:${id}`)!);
    expect(Math.abs(tBoxes[0]!.y - tBoxes[1]!.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(tBoxes[2]!.y - tBoxes[3]!.y)).toBeLessThanOrEqual(2);
    expect(tBoxes[2]!.y).toBeGreaterThan(tBoxes[0]!.y + 40);
  });
});
