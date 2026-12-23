import { describe, expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport, type UsageStatsReport } from "../../client";
import { buildTimingBreakdownSlices, buildTokenBreakdownSlices } from "./UsageBentoDonuts";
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
});
