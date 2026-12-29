import type { UsageDailyPoint, UsageModelItem, UsageStatsReport, UsageTokenTotals } from "../../client";
import type { DotMatrixHighlightMode } from "../../primitives";
import { SPLIT_PANE_GEOMETRY, WINDOW_BREAKPOINTS } from "../../theme";
import { cacheHitPct, formatElapsedDuration, safePos } from "./usage-format";
import { usageBentoTFor, type UsageBentoStringKey } from "./usage-bento-strings";
import { convertCurrencyAmount, formatCompactTokens, formatCurrency, type CurrencyCode } from "./usage-heatmap-model";

export type UsageKpiCardId = "tokens" | "cost" | "cache" | "sessions";
export interface UsageKpiAuditRow { readonly id: string; readonly label: string; readonly value: string; }
export interface UsageKpiFooterPart { readonly text: string; readonly testID?: string; }
export interface PeriodDeltaResult { readonly pct: number | null; readonly currentSum: number; readonly previousSum: number; }

export interface UsageKpiCardModel {
  readonly id: UsageKpiCardId;
  readonly cardTestID: string;
  readonly metricTestID: string;
  readonly sparklineTestID: string;
  readonly sublineTestID: string;
  readonly label: string;
  readonly numericValue: number;
  readonly formattedValue: string;
  readonly deltaLabel: string | null;
  readonly deltaTone: "default" | "accent" | "info";
  readonly sparklineValues: readonly number[];
  readonly highlightMode: DotMatrixHighlightMode;
  readonly sparklineAriaLabel: string;
  readonly footerParts: readonly UsageKpiFooterPart[];
  readonly tooltipSummary: string;
  readonly auditTitle: string;
  readonly auditRows: readonly UsageKpiAuditRow[];
}

const EMPTY_TOKENS: UsageTokenTotals = {
  totalTokens: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, requests: 0, costUsd: 0,
};
const SPARKLINE_DAYS = 14;
const DELTA_WINDOW_DAYS = 7;

const safeInt = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

function shortModelName(key: string): string {
  const last = key.split("/").pop() ?? key;
  return last.length > 22 ? `${last.slice(0, 21)}…` : last;
}

/** Responsive column count for the 4 single-KPI cards (M3/HIG thresholds: 4 -> 2×2 -> 1). */
export function resolveKpiGridColumns(contentWidth: number): 1 | 2 | 4 {
  const w = Number.isFinite(contentWidth) ? contentWidth : WINDOW_BREAKPOINTS.largeMin;
  if (w >= WINDOW_BREAKPOINTS.expandedMin) return 4;
  if (w >= SPLIT_PANE_GEOMETRY.stage.min) return 2;
  return 1;
}

/** Compare trailing 7 days vs preceding 7 days deterministically. */
export function computePeriodDelta(values: readonly number[]): PeriodDeltaResult {
  if (!Array.isArray(values) || values.length === 0) {
    return { pct: null, currentSum: 0, previousSum: 0 };
  }
  const clean = values.map((v) => safePos(v));
  const curSlice = clean.slice(-DELTA_WINDOW_DAYS);
  const prevEnd = Math.max(0, clean.length - DELTA_WINDOW_DAYS);
  const prevSlice = clean.slice(Math.max(0, prevEnd - DELTA_WINDOW_DAYS), prevEnd);
  const rawCurrent = curSlice.reduce((s, v) => s + v, 0);
  const rawPrevious = prevSlice.reduce((s, v) => s + v, 0);
  const currentSum = Number.isFinite(rawCurrent) ? rawCurrent : Number.MAX_VALUE;
  const previousSum = Number.isFinite(rawPrevious) ? rawPrevious : Number.MAX_VALUE;
  if (!Number.isFinite(rawCurrent) || !Number.isFinite(rawPrevious) || previousSum <= 0) {
    return { pct: null, currentSum, previousSum: rawPrevious > 0 ? previousSum : 0 };
  }
  const rawPct = ((currentSum - previousSum) / previousSum) * 100;
  if (!Number.isFinite(rawPct)) return { pct: null, currentSum, previousSum };
  return { pct: Math.round(rawPct), currentSum, previousSum };
}

function formatDeltaBadge(delta: PeriodDeltaResult, fallbackFormatted: string, zh: boolean): string {
  if (delta.pct !== null && Number.isFinite(delta.pct)) return `${delta.pct > 0 ? "+" : ""}${delta.pct}%`;
  if (delta.currentSum > 0) return usageBentoTFor(zh, "deltaSevenDays", { value: fallbackFormatted });
  return usageBentoTFor(zh, "deltaNoChange");
}

function extractSeries(heatmap: readonly UsageDailyPoint[], pick: (pt: UsageDailyPoint) => number): readonly number[] {
  return heatmap.length === 0 ? [] : heatmap.slice(-SPARKLINE_DAYS).map((pt) => safePos(pick(pt)));
}

function countActiveDays(heatmap: readonly UsageDailyPoint[], pick: (pt: UsageDailyPoint) => number): number {
  let n = 0;
  for (const pt of heatmap) if (safePos(pick(pt)) > 0) n++;
  return n;
}

function topModelsByCost(models: readonly UsageModelItem[], totalCostUsd: number, currency: CurrencyCode): readonly UsageKpiAuditRow[] {
  return [...models]
    .filter((m) => safePos(m.costUsd) > 0)
    .sort((a, b) => safePos(b.costUsd) - safePos(a.costUsd))
    .slice(0, 2)
    .map((m, idx) => {
      const rawShare = totalCostUsd > 0 ? (safePos(m.costUsd) / totalCostUsd) * 100 : 0;
      const share = Number.isFinite(rawShare) ? Math.min(100, Math.max(0, Math.round(rawShare))) : 100;
      return { id: `model-cost-${idx}`, label: shortModelName(m.key), value: `${formatCurrency(m.costUsd, currency)} (${share}%)` };
    });
}

const buildTooltipSummary = (rows: readonly UsageKpiAuditRow[]): string =>
  rows.slice(0, 4).map((r) => `${r.label} ${r.value}`).join(" · ");

/**
 * Pure builder for the 4 subtracted single-KPI cards (`DESIGN.md` §6.5):
 * 1 primary metric + 1 restrained delta tag + 1 `<DotMatrixSparkline>` per card,
 * while preserving 100% of scientific audit metrics for hover tooltip & click drilldown.
 */
export function buildUsageKpiCards(
  report: UsageStatsReport | null,
  currency: CurrencyCode,
  zh: boolean,
): readonly UsageKpiCardModel[] {
  const t = (key: UsageBentoStringKey, vars?: Record<string, string | number>) => usageBentoTFor(zh, key, vars);
  const tt = report?.tokenTotals ?? EMPTY_TOKENS;
  const sess = report?.sessions;
  const toolsSum = report?.toolsSummary;
  const timing = report?.timing;
  const heatmap = report?.heatmap ?? [];

  const totalTokens = safePos(tt.totalTokens);
  const inputTokens = safePos(tt.inputTokens);
  const outputTokens = safePos(tt.outputTokens);
  const cacheReadTokens = safePos(tt.cacheReadTokens);
  const uncachedInput = Math.max(0, inputTokens - cacheReadTokens);
  const costUsd = safePos(tt.costUsd);
  const hitPct = cacheHitPct(totalTokens, cacheReadTokens);

  const totalSess = safeInt(sess?.total);
  const archivedSess = safeInt(sess?.archived);
  const totalTurns = safeInt(sess?.turns);
  const pricedSess = safeInt(sess?.pricedSessions);
  const toolCalls = toolsSum ? safeInt(toolsSum.calls) : safeInt(report?.totals?.tools);
  const toolExecMs = safePos(toolsSum?.execDurationMs);
  const toolErrors = safeInt(toolsSum?.errors);
  const activeMs = safePos(timing?.activeDurationMs);
  const modelReqs = timing ? safeInt(timing.modelRequests) : safeInt(tt.requests);
  const avgTokPerSec = safePos(timing?.avgOutputTokPerSec);

  const tokenSeries = extractSeries(heatmap, (pt) => pt.tokens);
  const costSeries = extractSeries(heatmap, (pt) => pt.costUsd);
  const requestSeries = extractSeries(heatmap, (pt) => pt.requests || pt.tokens);
  const sessionSeries = extractSeries(heatmap, (pt) => safeInt(pt.sessions) || safeInt(pt.toolCalls) || safeInt(pt.tools));

  const tokenDelta = computePeriodDelta(tokenSeries);
  const costDelta = computePeriodDelta(costSeries);
  const sessionDelta = computePeriodDelta(sessionSeries);

  const activeTokenDays = countActiveDays(heatmap, (pt) => pt.tokens);
  const activeCostDays = countActiveDays(heatmap, (pt) => pt.costUsd);
  const dailyAvgTokens = activeTokenDays > 0 ? totalTokens / activeTokenDays : 0;
  const perSessionTokens = totalSess > 0 ? totalTokens / totalSess : 0;
  const dailyAvgCostUsd = activeCostDays > 0 ? costUsd / activeCostDays : 0;
  const perSessionCostUsd = pricedSess > 0 ? costUsd / pricedSess : totalSess > 0 ? costUsd / totalSess : 0;
  const altCurrency: CurrencyCode = currency === "CNY" ? "USD" : "CNY";

  const tokenAuditRows: UsageKpiAuditRow[] = [
    { id: "in", label: t("auditInputTokens"), value: formatCompactTokens(inputTokens) },
    { id: "out", label: t("auditOutputTokens"), value: formatCompactTokens(outputTokens) },
    { id: "cache-read", label: t("auditCacheReadTokens"), value: formatCompactTokens(cacheReadTokens) },
    { id: "uncached", label: t("auditUncachedInput"), value: formatCompactTokens(uncachedInput) },
    { id: "daily-avg", label: t("auditDailyAvgTokens"), value: formatCompactTokens(dailyAvgTokens) },
    { id: "per-sess", label: t("auditPerSessionTokens"), value: formatCompactTokens(perSessionTokens) },
    { id: "reqs", label: t("auditModelRequests"), value: modelReqs.toLocaleString("en-US") },
  ];
  const costAuditRows: UsageKpiAuditRow[] = [
    { id: "priced", label: t("auditPricedSessions"), value: `${pricedSess}/${totalSess}` },
    { id: "daily-cost", label: t("auditDailyAvgCost"), value: formatCurrency(dailyAvgCostUsd, currency) },
    { id: "sess-cost", label: t("auditPerSessionCost"), value: formatCurrency(perSessionCostUsd, currency) },
    { id: "alt-cur", label: t("auditAltCurrency", { code: altCurrency }), value: formatCurrency(costUsd, altCurrency) },
    ...topModelsByCost(report?.models ?? [], costUsd, currency),
  ];
  const cacheAuditRows: UsageKpiAuditRow[] = [
    { id: "hit-rate", label: t("auditCacheHitRate"), value: `${hitPct}%` },
    { id: "cache-read", label: t("auditCacheReadTokens"), value: formatCompactTokens(cacheReadTokens) },
    { id: "uncached", label: t("auditUncachedInput"), value: formatCompactTokens(uncachedInput) },
    { id: "input-total", label: t("auditInputTokens"), value: formatCompactTokens(inputTokens) },
    { id: "reqs", label: t("auditModelRequests"), value: safeInt(tt.requests).toLocaleString("en-US") },
    { id: "speed", label: t("auditOutputSpeed"), value: avgTokPerSec > 0 ? `${Math.round(avgTokPerSec)} tok/s` : "—" },
  ];
  const sessionsAuditRows: UsageKpiAuditRow[] = [
    { id: "total-sess", label: t("auditTotalSessions"), value: totalSess.toLocaleString("en-US") },
    { id: "archived", label: t("auditArchivedSessions"), value: archivedSess.toLocaleString("en-US") },
    { id: "turns", label: t("auditTotalTurns"), value: totalTurns.toLocaleString("en-US") },
    { id: "tools", label: t("auditToolCalls"), value: toolCalls.toLocaleString("en-US") },
    { id: "tool-exec", label: t("auditToolExecTime"), value: formatElapsedDuration(toolExecMs) },
    { id: "tool-err", label: t("auditToolErrors"), value: toolErrors.toLocaleString("en-US") },
    { id: "active", label: t("auditActiveTime"), value: formatElapsedDuration(activeMs) },
    { id: "model-reqs", label: t("auditModelRequests"), value: modelReqs.toLocaleString("en-US") },
  ];

  return [
    {
      id: "tokens",
      cardTestID: "usage-kpi-card-tokens",
      metricTestID: "usage-total-tokens",
      sparklineTestID: "usage-sparkline-tokens",
      sublineTestID: "usage-total-tokens-subline",
      label: t("kpiTokensLabel"),
      numericValue: totalTokens,
      formattedValue: formatCompactTokens(totalTokens),
      deltaLabel: formatDeltaBadge(tokenDelta, formatCompactTokens(tokenDelta.currentSum), zh),
      deltaTone: "default",
      sparklineValues: tokenSeries,
      highlightMode: "peak",
      sparklineAriaLabel: t("sparklineTokensAria"),
      footerParts: [{ text: t("footerTokens", { inVal: formatCompactTokens(inputTokens), outVal: formatCompactTokens(outputTokens) }) }],
      tooltipSummary: buildTooltipSummary(tokenAuditRows),
      auditTitle: t("auditTitleTokens"),
      auditRows: tokenAuditRows,
    },
    {
      id: "cost",
      cardTestID: "usage-kpi-card-cost",
      metricTestID: "usage-total-cost",
      sparklineTestID: "usage-sparkline-cost",
      sublineTestID: "usage-total-cost-subline",
      label: t("kpiCostLabel"),
      numericValue: convertCurrencyAmount(costUsd, currency),
      formattedValue: formatCurrency(costUsd, currency),
      deltaLabel: formatDeltaBadge(costDelta, formatCurrency(costDelta.currentSum, currency), zh),
      deltaTone: "default",
      sparklineValues: costSeries,
      highlightMode: "peak",
      sparklineAriaLabel: t("sparklineCostAria"),
      footerParts: [{ text: t("footerCost", { priced: pricedSess, total: totalSess }) }],
      tooltipSummary: buildTooltipSummary(costAuditRows),
      auditTitle: t("auditTitleCost"),
      auditRows: costAuditRows,
    },
    {
      id: "cache",
      cardTestID: "usage-kpi-card-cache",
      metricTestID: "usage-kpi-cache",
      sparklineTestID: "usage-sparkline-cache",
      sublineTestID: "usage-kpi-cache-subline",
      label: t("kpiCacheLabel"),
      numericValue: hitPct,
      formattedValue: `${hitPct}%`,
      deltaLabel: cacheReadTokens > 0 ? t("deltaCacheRead", { value: formatCompactTokens(cacheReadTokens) }) : t("deltaCacheIdle"),
      deltaTone: "default",
      sparklineValues: requestSeries,
      highlightMode: "last",
      sparklineAriaLabel: t("sparklineCacheAria"),
      footerParts: [{ text: t("footerCache", { read: formatCompactTokens(cacheReadTokens) }) }],
      tooltipSummary: buildTooltipSummary(cacheAuditRows),
      auditTitle: t("auditTitleCache"),
      auditRows: cacheAuditRows,
    },
    {
      id: "sessions",
      cardTestID: "usage-kpi-card-sessions",
      metricTestID: "usage-kpi-sessions",
      sparklineTestID: "usage-sparkline-sessions",
      sublineTestID: "usage-kpi-sessions-subline",
      label: t("kpiSessionsLabel"),
      numericValue: totalSess,
      formattedValue: totalSess.toLocaleString("en-US"),
      deltaLabel:
        totalSess === 0
          ? null
          : sessionDelta.pct !== null
            ? formatDeltaBadge(sessionDelta, String(Math.round(sessionDelta.currentSum)), zh)
            : activeMs > 0
              ? t("deltaActive", { value: formatElapsedDuration(activeMs) })
              : t("deltaNoChange"),
      deltaTone: "default",
      sparklineValues: sessionSeries,
      highlightMode: "last",
      sparklineAriaLabel: t("sparklineSessionsAria"),
      footerParts: [
        { testID: "usage-kpi-tools", text: t("footerTools", { count: toolCalls.toLocaleString("en-US") }) },
        { testID: "usage-kpi-active", text: t("footerActive", { duration: formatElapsedDuration(activeMs) }) },
      ],
      tooltipSummary: buildTooltipSummary(sessionsAuditRows),
      auditTitle: t("auditTitleSessions"),
      auditRows: sessionsAuditRows,
    },
  ];
}
