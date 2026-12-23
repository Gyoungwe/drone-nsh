import type { UsageDailyPoint } from "../../client";
import { HEATMAP_SCALE } from "../../theme";

export type HeatmapDimension =
  | "tokens"
  | "requests"
  | "cost"
  | "skills"
  | "mcp_connectors"
  | "plugins_tools"
  | "ui";

export type HeatmapScale = "year" | "month" | "day";
export type CurrencyCode = "USD" | "CNY";

export const CNY_PER_USD = 7.25;
export const HEATMAP_PALETTE = HEATMAP_SCALE;

export interface PositionedCell {
  readonly point: UsageDailyPoint;
  readonly col: number;
  readonly row: number;
}

export interface HeatmapGridModel {
  readonly weeks: readonly (readonly (UsageDailyPoint | null)[])[];
  readonly monthLabels: readonly { readonly col: number; readonly label: string }[];
  readonly cellByDate: ReadonlyMap<string, PositionedCell>;
}

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAY_ROWS = ["0", "1", "2", "3", "4", "5", "6"] as const;
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export interface HeatmapLayoutMetrics {
  readonly cellSize: number;
  readonly cellGap: number;
  readonly cellPitch: number;
  readonly weekdayLabelWidth: number;
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly totalWidth: number;
  readonly fitsWithoutScroll: boolean;
}

const MIN_CELL_SIZE = 8;
const MAX_CELL_SIZE = 15;
const CARD_HORIZONTAL_CHROME = 44;

export function computeHeatmapMetrics(availableCardWidth: number, colCount: number): HeatmapLayoutMetrics {
  const cols = Math.max(1, colCount);
  const innerWidth = Math.max(240, availableCardWidth - CARD_HORIZONTAL_CHROME);
  const weekdayLabelWidth = innerWidth < 680 ? 28 : 34;
  const gridBudget = Math.max(0, innerWidth - weekdayLabelWidth);
  let cellGap = innerWidth >= 980 ? 4 : innerWidth >= 760 ? 3 : 2;
  let cellSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, Math.floor((gridBudget - (cols - 1) * cellGap) / cols)));
  if (cols * cellSize + (cols - 1) * cellGap > gridBudget && cellGap > 2) {
    cellGap = 2;
    cellSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, Math.floor((gridBudget - (cols - 1) * cellGap) / cols)));
  }
  const cellPitch = cellSize + cellGap;
  const gridWidth = Math.max(cellSize, cols * cellPitch - cellGap);
  const gridHeight = 7 * cellSize + 6 * cellGap;
  const totalWidth = weekdayLabelWidth + gridWidth;
  return { cellSize, cellGap, cellPitch, weekdayLabelWidth, gridWidth, gridHeight, totalWidth, fitsWithoutScroll: totalWidth <= innerWidth };
}

export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000_000) {
    const v = tokens / 1_000_000_000;
    return `${v >= 100 ? Math.round(v) : Number(v.toFixed(1))}B`;
  }
  if (tokens >= 1_000_000) {
    const v = tokens / 1_000_000;
    return `${v >= 100 ? Math.round(v) : Number(v.toFixed(1))}M`;
  }
  if (tokens >= 1_000) {
    const v = tokens / 1_000;
    return `${v >= 100 ? Math.round(v) : Number(v.toFixed(1))}K`;
  }
  return String(Math.round(tokens));
}

export function formatUsd(costUsd: number): string {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return "$0.00";
  if (costUsd >= 1000) return `$${Math.round(costUsd).toLocaleString("en-US")}`;
  return `$${costUsd.toFixed(2)}`;
}

export function formatCurrency(costUsd: number, currency: CurrencyCode = "USD"): string {
  const safe = Number.isFinite(costUsd) && costUsd > 0 ? costUsd : 0;
  const val = currency === "CNY" ? safe * CNY_PER_USD : safe;
  const sym = currency === "CNY" ? "¥" : "$";
  if (val >= 1000) return `${sym}${Math.round(val).toLocaleString("en-US")}`;
  return `${sym}${val.toFixed(2)}`;
}

export function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 60) return remSec > 0 ? `${totalMin}m ${remSec}s` : `${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
}

function safeNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function getDimensionValue(point: UsageDailyPoint, dim: HeatmapDimension): number {
  switch (dim) {
    case "tokens": return safeNonNeg(point.tokens);
    case "requests": return safeNonNeg(point.requests);
    case "cost": return safeNonNeg(point.costUsd);
    case "skills": return safeNonNeg(point.skills);
    case "mcp_connectors": return safeNonNeg(point.mcp) + safeNonNeg(point.connectors);
    case "plugins_tools": return safeNonNeg(point.plugins) + safeNonNeg(point.tools);
    case "ui": return safeNonNeg(point.ui);
    default: return safeNonNeg(point.tokens);
  }
}

export function getHeatLevel(value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(value) || !Number.isFinite(maxValue) || value <= 0 || maxValue <= 0) return 0;
  const ratio = value / maxValue;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function parseYmdParts(ymd: string): { year: number; month: number; day: number; dow: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const d = new Date(year, month - 1, day, 12, 0, 0);
  if (!Number.isFinite(d.getTime()) || d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return { year, month, day, dow: d.getDay() };
}

export function formatHeatmapDateLabel(ymd: string, zh: boolean): string {
  const parts = parseYmdParts(ymd);
  if (!parts) return ymd;
  return zh
    ? `${parts.year}年${parts.month}月${parts.day}日 ${WEEKDAYS_ZH[parts.dow]}`
    : `${WEEKDAYS_EN[parts.dow]}, ${MONTHS_EN[parts.month - 1]} ${parts.day}, ${parts.year}`;
}

export function formatHeatmapMonthLabel(monthKey: string, zh: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const year = Number(m[1]), month = Number(m[2]);
  if (month < 1 || month > 12) return monthKey;
  return zh ? `${year}年${month}月` : `${MONTHS_EN[month - 1]} ${year}`;
}

function formatShortMonthDay(ymd: string, zh: boolean): string {
  const parts = parseYmdParts(ymd);
  if (!parts) return ymd;
  return zh ? `${parts.month}月${parts.day}日` : `${MONTHS_EN[parts.month - 1]} ${parts.day}`;
}

export interface MonthlyHeatmapBucket {
  readonly monthKey: string;
  readonly year: number;
  readonly month: number;
  readonly value: number;
  readonly level: 0 | 1 | 2 | 3 | 4;
  readonly activeDays: number;
  readonly totalDays: number;
  readonly peakDate: string | null;
  readonly peakValue: number;
  readonly tokens: number;
  readonly requests: number;
  readonly costUsd: number;
  readonly skills: number;
  readonly mcp: number;
  readonly connectors: number;
  readonly plugins: number;
  readonly tools: number;
  readonly ui: number;
  readonly total: number;
}

export function aggregateMonthlyBuckets(
  points: readonly UsageDailyPoint[],
  dim: HeatmapDimension,
  maxMonths = 12,
): readonly MonthlyHeatmapBucket[] {
  if (points.length === 0) return [];
  const cap = Math.max(1, Math.floor(maxMonths));
  type Acc = Omit<MonthlyHeatmapBucket, "level"> & { level?: 0 | 1 | 2 | 3 | 4 };
  const byMonth = new Map<string, { -readonly [K in keyof Acc]: Acc[K] }>();
  for (const pt of points) {
    const parts = parseYmdParts(pt.date);
    if (!parts) continue;
    const monthKey = `${parts.year}-${String(parts.month).padStart(2, "0")}`;
    let acc = byMonth.get(monthKey);
    if (!acc) {
      acc = {
        monthKey, year: parts.year, month: parts.month, value: 0, activeDays: 0, totalDays: 0,
        peakDate: null, peakValue: 0, tokens: 0, requests: 0, costUsd: 0,
        skills: 0, mcp: 0, connectors: 0, plugins: 0, tools: 0, ui: 0, total: 0,
      };
      byMonth.set(monthKey, acc);
    }
    const v = getDimensionValue(pt, dim);
    acc.value += v;
    acc.totalDays += 1;
    if (v > 0) {
      acc.activeDays += 1;
      if (v > acc.peakValue || (v === acc.peakValue && acc.peakDate !== null && pt.date > acc.peakDate)) {
        acc.peakValue = v;
        acc.peakDate = pt.date;
      }
    }
    acc.tokens += safeNonNeg(pt.tokens);
    acc.requests += safeNonNeg(pt.requests);
    acc.costUsd += safeNonNeg(pt.costUsd);
    acc.skills += safeNonNeg(pt.skills);
    acc.mcp += safeNonNeg(pt.mcp);
    acc.connectors += safeNonNeg(pt.connectors);
    acc.plugins += safeNonNeg(pt.plugins);
    acc.tools += safeNonNeg(pt.tools);
    acc.ui += safeNonNeg(pt.ui);
    acc.total += safeNonNeg(pt.total);
  }
  const sorted = [...byMonth.values()].sort((a, b) => a.monthKey.localeCompare(b.monthKey)).slice(-cap);
  let maxVal = 0;
  for (const b of sorted) if (b.value > maxVal) maxVal = b.value;
  return sorted.map((b) => ({ ...b, level: getHeatLevel(b.value, maxVal) }));
}

export interface DailyHeatmapBucket {
  readonly point: UsageDailyPoint;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly dow: number;
  readonly value: number;
  readonly level: 0 | 1 | 2 | 3 | 4;
  readonly isLatest: boolean;
}

export function sliceRecentDailyBuckets(
  points: readonly UsageDailyPoint[],
  dim: HeatmapDimension,
  days = 30,
): readonly DailyHeatmapBucket[] {
  if (points.length === 0) return [];
  const cap = Math.max(1, Math.floor(days));
  const valid: Array<{ point: UsageDailyPoint; parts: { year: number; month: number; day: number; dow: number } }> = [];
  for (const pt of points) {
    const parts = parseYmdParts(pt.date);
    if (parts) valid.push({ point: pt, parts });
  }
  if (valid.length === 0) return [];
  valid.sort((a, b) => a.point.date.localeCompare(b.point.date));
  const recent = valid.slice(-cap);
  let maxVal = 0;
  const values = recent.map(({ point }) => {
    const v = getDimensionValue(point, dim);
    if (v > maxVal) maxVal = v;
    return v;
  });
  return recent.map(({ point, parts }, idx) => ({
    point, year: parts.year, month: parts.month, day: parts.day, dow: parts.dow,
    value: values[idx]!, level: getHeatLevel(values[idx]!, maxVal), isLatest: idx === recent.length - 1,
  }));
}

export function buildDailyCalendarWeeks(
  buckets: readonly DailyHeatmapBucket[],
): readonly (readonly (DailyHeatmapBucket | null)[])[] {
  if (buckets.length === 0) return [];
  const leadingPad = (buckets[0]!.dow + 6) % 7;
  const padded: (DailyHeatmapBucket | null)[] = Array(leadingPad).fill(null);
  for (const b of buckets) padded.push(b);
  while (padded.length % 7 !== 0) padded.push(null);
  const rows: (DailyHeatmapBucket | null)[][] = [];
  for (let i = 0; i < padded.length; i += 7) rows.push(padded.slice(i, i + 7));
  return rows;
}

export interface HeatmapWindowSummary {
  readonly scale: HeatmapScale;
  readonly totalValue: number;
  readonly activeCount: number;
  readonly peakLabel: string | null;
  readonly peakValue: number;
}

export function computeHeatmapWindowSummary(
  scale: HeatmapScale,
  points: readonly UsageDailyPoint[],
  dim: HeatmapDimension,
  zh: boolean,
): HeatmapWindowSummary {
  if (scale === "month") {
    const months = aggregateMonthlyBuckets(points, dim, 12);
    let totalValue = 0, activeCount = 0, peakValue = 0;
    let peakMonthKey: string | null = null;
    for (const m of months) {
      totalValue += m.value;
      if (m.value > 0) {
        activeCount += 1;
        if (m.value > peakValue || (m.value === peakValue && peakMonthKey !== null && m.monthKey > peakMonthKey)) {
          peakValue = m.value;
          peakMonthKey = m.monthKey;
        }
      }
    }
    return { scale, totalValue, activeCount, peakLabel: peakMonthKey ? formatHeatmapMonthLabel(peakMonthKey, zh) : null, peakValue };
  }
  const scoped = scale === "day" ? sliceRecentDailyBuckets(points, dim, 30).map((b) => b.point) : points;
  let totalValue = 0, activeCount = 0, peakValue = 0;
  let peakDate: string | null = null;
  for (const pt of scoped) {
    if (!parseYmdParts(pt.date)) continue;
    const v = getDimensionValue(pt, dim);
    totalValue += v;
    if (v > 0) {
      activeCount += 1;
      if (v > peakValue || (v === peakValue && peakDate !== null && pt.date > peakDate)) {
        peakValue = v;
        peakDate = pt.date;
      }
    }
  }
  return { scale, totalValue, activeCount, peakLabel: peakDate ? formatShortMonthDay(peakDate, zh) : null, peakValue };
}

export function buildHeatmapGrid(points: readonly UsageDailyPoint[], zh: boolean): HeatmapGridModel {
  const cellByDate = new Map<string, PositionedCell>();
  if (points.length === 0) return { weeks: [], monthLabels: [], cellByDate };
  const firstParts = parseYmdParts(points[0]!.date);
  const leadingPad = firstParts ? (firstParts.dow + 6) % 7 : 0;
  const padded: (UsageDailyPoint | null)[] = Array(leadingPad).fill(null);
  for (const pt of points) padded.push(pt);
  while (padded.length % 7 !== 0) padded.push(null);
  const weeks: (UsageDailyPoint | null)[][] = [];
  const monthLabels: { col: number; label: string }[] = [];
  let lastMonth = -1, lastLabelCol = -10;
  const colCount = padded.length / 7;
  for (let col = 0; col < colCount; col++) {
    const colCells: (UsageDailyPoint | null)[] = [];
    let firstPt: UsageDailyPoint | null = null;
    for (let row = 0; row < 7; row++) {
      const pt = padded[col * 7 + row] ?? null;
      colCells.push(pt);
      if (pt) {
        if (!firstPt) firstPt = pt;
        cellByDate.set(pt.date, { point: pt, col, row });
      }
    }
    weeks.push(colCells);
    if (firstPt) {
      const parts = parseYmdParts(firstPt.date);
      if (parts && parts.month !== lastMonth) {
        if (col - lastLabelCol >= 3 && col <= colCount - 3) {
          monthLabels.push({ col, label: zh ? `${parts.month}月` : MONTHS_EN[parts.month - 1]! });
          lastLabelCol = col;
        }
        lastMonth = parts.month;
      }
    }
  }
  return { weeks, monthLabels, cellByDate };
}
