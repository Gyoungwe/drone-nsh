import { computed, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import type { UsageDailyPoint } from "../../client";
import { language } from "../../i18n";
import { palette, TYPOGRAPHY } from "../../theme";
import { settingsT } from "./strings";

export type HeatmapDimension =
  | "tokens"
  | "requests"
  | "cost"
  | "skills"
  | "mcp_connectors"
  | "plugins_tools"
  | "ui";

export type HeatmapScale = "year" | "month" | "day";

export const HEATMAP_PALETTE = [
  "#EFF1F6",
  "#C7CBF5",
  "#979EED",
  "#6972E2",
  "#4349CC",
] as const;

export interface UsageHeatmapCardProps {
  readonly heatmap: readonly UsageDailyPoint[];
  readonly dimension: HeatmapDimension;
  readonly onDimensionChange: (next: HeatmapDimension) => void;
  readonly initialSelectedDate?: string | null;
  readonly initialScale?: HeatmapScale;
  readonly scale?: HeatmapScale;
  readonly onScaleChange?: (next: HeatmapScale) => void;
  readonly availableWidth?: number;
}

interface PositionedCell {
  readonly point: UsageDailyPoint;
  readonly col: number;
  readonly row: number;
}

interface HeatmapGridModel {
  readonly weeks: readonly (readonly (UsageDailyPoint | null)[])[];
  readonly monthLabels: readonly { readonly col: number; readonly label: string }[];
  readonly cellByDate: ReadonlyMap<string, PositionedCell>;
}

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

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
const CARD_HORIZONTAL_CHROME = 44; // 20px padding * 2 + 2px border + 2px margin

/**
 * Computes responsive cell & gap dimensions for the 53-week heatmap matrix
 * (clamped between 8px and 15px cells so default 1200x832 and 1440x900 desktop
 * windows display all 53 weeks and month labels with zero right-edge clipping,
 * while very narrow viewports clamp at 8px and scroll horizontally).
 */
export function computeHeatmapMetrics(
  availableCardWidth: number,
  colCount: number,
): HeatmapLayoutMetrics {
  const cols = Math.max(1, colCount);
  const innerWidth = Math.max(240, availableCardWidth - CARD_HORIZONTAL_CHROME);
  const weekdayLabelWidth = innerWidth < 680 ? 28 : 34;
  const gridBudget = Math.max(0, innerWidth - weekdayLabelWidth);

  let cellGap = innerWidth >= 980 ? 4 : innerWidth >= 760 ? 3 : 2;
  const rawCell = Math.floor((gridBudget - (cols - 1) * cellGap) / cols);
  let cellSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, rawCell));

  if (cols * cellSize + (cols - 1) * cellGap > gridBudget && cellGap > 2) {
    cellGap = 2;
    const retryCell = Math.floor((gridBudget - (cols - 1) * cellGap) / cols);
    cellSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, retryCell));
  }

  const cellPitch = cellSize + cellGap;
  const gridWidth = Math.max(cellSize, cols * cellPitch - cellGap);
  const gridHeight = 7 * cellSize + 6 * cellGap;
  const totalWidth = weekdayLabelWidth + gridWidth;
  return {
    cellSize,
    cellGap,
    cellPitch,
    weekdayLabelWidth,
    gridWidth,
    gridHeight,
    totalWidth,
    fitsWithoutScroll: totalWidth <= innerWidth,
  };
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

function safeNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function getDimensionValue(point: UsageDailyPoint, dim: HeatmapDimension): number {
  switch (dim) {
    case "tokens":
      return safeNonNeg(point.tokens);
    case "requests":
      return safeNonNeg(point.requests);
    case "cost":
      return safeNonNeg(point.costUsd);
    case "skills":
      return safeNonNeg(point.skills);
    case "mcp_connectors":
      return safeNonNeg(point.mcp) + safeNonNeg(point.connectors);
    case "plugins_tools":
      return safeNonNeg(point.plugins) + safeNonNeg(point.tools);
    case "ui":
      return safeNonNeg(point.ui);
    default:
      return safeNonNeg(point.tokens);
  }
}

export function getHeatLevel(value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(value) || !Number.isFinite(maxValue) || value <= 0 || maxValue <= 0) {
    return 0;
  }
  const ratio = value / maxValue;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function parseYmdParts(ymd: string): { year: number; month: number; day: number; dow: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day, 12, 0, 0);
  if (
    !Number.isFinite(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day, dow: d.getDay() };
}

export function formatHeatmapDateLabel(ymd: string, zh: boolean): string {
  const parts = parseYmdParts(ymd);
  if (!parts) return ymd;
  if (zh) {
    return `${parts.year}年${parts.month}月${parts.day}日 ${WEEKDAYS_ZH[parts.dow]}`;
  }
  return `${WEEKDAYS_EN[parts.dow]}, ${MONTHS_EN[parts.month - 1]} ${parts.day}, ${parts.year}`;
}

export function formatHeatmapMonthLabel(monthKey: string, zh: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return monthKey;
  return zh ? `${year}年${month}月` : `${MONTHS_EN[month - 1]} ${year}`;
}

function formatShortMonthDay(ymd: string, zh: boolean): string {
  const parts = parseYmdParts(ymd);
  if (!parts) return ymd;
  return zh
    ? `${parts.month}月${parts.day}日`
    : `${MONTHS_EN[parts.month - 1]} ${parts.day}`;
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

/**
 * Aggregates daily heatmap points by `YYYY-MM` into the most recent `maxMonths`
 * chronological buckets (default 12), computing per-month totals, active days,
 * peak day, and 5-level heat intensity for the active dimension.
 */
export function aggregateMonthlyBuckets(
  points: readonly UsageDailyPoint[],
  dim: HeatmapDimension,
  maxMonths = 12,
): readonly MonthlyHeatmapBucket[] {
  if (points.length === 0) return [];
  const cap = Math.max(1, Math.floor(maxMonths));

  type MutableBucket = {
    monthKey: string;
    year: number;
    month: number;
    value: number;
    activeDays: number;
    totalDays: number;
    peakDate: string | null;
    peakValue: number;
    tokens: number;
    requests: number;
    costUsd: number;
    skills: number;
    mcp: number;
    connectors: number;
    plugins: number;
    tools: number;
    ui: number;
    total: number;
  };

  const byMonth = new Map<string, MutableBucket>();
  for (const pt of points) {
    const parts = parseYmdParts(pt.date);
    if (!parts) continue;
    const monthKey = `${parts.year}-${String(parts.month).padStart(2, "0")}`;
    let acc = byMonth.get(monthKey);
    if (!acc) {
      acc = {
        monthKey,
        year: parts.year,
        month: parts.month,
        value: 0,
        activeDays: 0,
        totalDays: 0,
        peakDate: null,
        peakValue: 0,
        tokens: 0,
        requests: 0,
        costUsd: 0,
        skills: 0,
        mcp: 0,
        connectors: 0,
        plugins: 0,
        tools: 0,
        ui: 0,
        total: 0,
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

  const sorted = [...byMonth.values()]
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .slice(-cap);

  let maxVal = 0;
  for (const b of sorted) {
    if (b.value > maxVal) maxVal = b.value;
  }

  return sorted.map((b) => ({
    ...b,
    level: getHeatLevel(b.value, maxVal),
  }));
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

/**
 * Slices the most recent `days` valid daily points (default 30) in chronological
 * order and computes per-day values, 5-level heat intensity, and latest-day marker.
 */
export function sliceRecentDailyBuckets(
  points: readonly UsageDailyPoint[],
  dim: HeatmapDimension,
  days = 30,
): readonly DailyHeatmapBucket[] {
  if (points.length === 0) return [];
  const cap = Math.max(1, Math.floor(days));

  const valid: Array<{
    point: UsageDailyPoint;
    parts: { year: number; month: number; day: number; dow: number };
  }> = [];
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

  return recent.map(({ point, parts }, idx) => {
    const value = values[idx]!;
    return {
      point,
      year: parts.year,
      month: parts.month,
      day: parts.day,
      dow: parts.dow,
      value,
      level: getHeatLevel(value, maxVal),
      isLatest: idx === recent.length - 1,
    };
  });
}

/**
 * Arranges chronological daily buckets into Monday-first 7-column calendar rows.
 */
export function buildDailyCalendarWeeks(
  buckets: readonly DailyHeatmapBucket[],
): readonly (readonly (DailyHeatmapBucket | null)[])[] {
  if (buckets.length === 0) return [];
  const leadingPad = (buckets[0]!.dow + 6) % 7;
  const padded: (DailyHeatmapBucket | null)[] = [];
  for (let i = 0; i < leadingPad; i++) padded.push(null);
  for (const b of buckets) padded.push(b);
  while (padded.length % 7 !== 0) padded.push(null);

  const rows: (DailyHeatmapBucket | null)[][] = [];
  for (let i = 0; i < padded.length; i += 7) {
    rows.push(padded.slice(i, i + 7));
  }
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
    let totalValue = 0;
    let activeCount = 0;
    let peakMonthKey: string | null = null;
    let peakValue = 0;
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
    return {
      scale,
      totalValue,
      activeCount,
      peakLabel: peakMonthKey ? formatHeatmapMonthLabel(peakMonthKey, zh) : null,
      peakValue,
    };
  }

  const scoped =
    scale === "day"
      ? sliceRecentDailyBuckets(points, dim, 30).map((b) => b.point)
      : points;

  let totalValue = 0;
  let activeCount = 0;
  let peakDate: string | null = null;
  let peakValue = 0;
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
  return {
    scale,
    totalValue,
    activeCount,
    peakLabel: peakDate ? formatShortMonthDay(peakDate, zh) : null,
    peakValue,
  };
}

function chunkItems<T>(items: readonly T[], cols: number): readonly (readonly (T | null)[])[] {
  const size = Math.max(1, cols);
  const rows: (T | null)[][] = [];
  for (let i = 0; i < items.length; i += size) {
    const row: (T | null)[] = items.slice(i, i + size);
    while (row.length < size) row.push(null);
    rows.push(row);
  }
  return rows;
}

export function buildHeatmapGrid(points: readonly UsageDailyPoint[], zh: boolean): HeatmapGridModel {
  const cellByDate = new Map<string, PositionedCell>();
  if (points.length === 0) {
    return { weeks: [], monthLabels: [], cellByDate };
  }

  const firstParts = parseYmdParts(points[0]!.date);
  // Monday-first row index: Mon=0 .. Sun=6
  const leadingPad = firstParts ? (firstParts.dow + 6) % 7 : 0;

  const padded: (UsageDailyPoint | null)[] = [];
  for (let i = 0; i < leadingPad; i++) padded.push(null);
  for (const pt of points) padded.push(pt);
  while (padded.length % 7 !== 0) padded.push(null);

  const weeks: (UsageDailyPoint | null)[][] = [];
  const monthLabels: { col: number; label: string }[] = [];
  let lastMonth = -1;
  let lastLabelCol = -10;

  const colCount = padded.length / 7;
  for (let col = 0; col < colCount; col++) {
    const colCells: (UsageDailyPoint | null)[] = [];
    let firstPointInCol: UsageDailyPoint | null = null;
    for (let row = 0; row < 7; row++) {
      const pt = padded[col * 7 + row] ?? null;
      colCells.push(pt);
      if (pt) {
        if (!firstPointInCol) firstPointInCol = pt;
        cellByDate.set(pt.date, { point: pt, col, row });
      }
    }
    weeks.push(colCells);

    if (firstPointInCol) {
      const parts = parseYmdParts(firstPointInCol.date);
      if (parts && parts.month !== lastMonth) {
        if (col - lastLabelCol >= 3 && col <= colCount - 3) {
          monthLabels.push({
            col,
            label: zh ? `${parts.month}月` : MONTHS_EN[parts.month - 1]!,
          });
          lastLabelCol = col;
        }
        lastMonth = parts.month;
      }
    }
  }

  return { weeks, monthLabels, cellByDate };
}

const EMPTY_HEATMAP_GRID: HeatmapGridModel = {
  weeks: [],
  monthLabels: [],
  cellByDate: new Map(),
};

export function UsageHeatmapCard(props: UsageHeatmapCardProps) {
  const isZh = () => language() === "zh";
  const internalScale = signal<HeatmapScale>(props.initialScale ?? "year");
  const activeScale = computed<HeatmapScale>(() => props.scale ?? internalScale());

  const hoveredDate = signal<string | null>(null);
  const selectedDate = signal<string | null>(props.initialSelectedDate ?? null);
  const hoveredMonth = signal<string | null>(null);
  const selectedMonth = signal<string | null>(null);

  const activeDateKey = computed<string | null>(() => hoveredDate() ?? selectedDate());
  const activeMonthKey = computed<string | null>(() => hoveredMonth() ?? selectedMonth());

  const handleScaleChange = (next: HeatmapScale) => {
    if (next === activeScale()) return;
    hoveredDate.set(null);
    hoveredMonth.set(null);
    internalScale.set(next);
    props.onScaleChange?.(next);
  };

  // Lazily compute only the active scale's derived structures so switching or mounting
  // never pays O(N^2) work across inactive views or per-cell reactive reads.
  const grid = computed<HeatmapGridModel>(() =>
    activeScale() === "year" ? buildHeatmapGrid(props.heatmap, isZh()) : EMPTY_HEATMAP_GRID,
  );
  const monthlyBuckets = computed<readonly MonthlyHeatmapBucket[]>(() =>
    activeScale() === "month" ? aggregateMonthlyBuckets(props.heatmap, props.dimension, 12) : [],
  );
  const recentDailyBuckets = computed<readonly DailyHeatmapBucket[]>(() =>
    activeScale() === "day" ? sliceRecentDailyBuckets(props.heatmap, props.dimension, 30) : [],
  );
  const dailyCalendarWeeks = computed<readonly (readonly (DailyHeatmapBucket | null)[])[]>(() =>
    activeScale() === "day" ? buildDailyCalendarWeeks(recentDailyBuckets()) : [],
  );

  const yearLevelByDate = computed<ReadonlyMap<string, 0 | 1 | 2 | 3 | 4>>(() => {
    if (activeScale() !== "year") return new Map();
    const dim = props.dimension;
    let max = 0;
    const rawValues: Array<readonly [string, number]> = [];
    for (const pt of props.heatmap) {
      const v = getDimensionValue(pt, dim);
      if (v > max) max = v;
      rawValues.push([pt.date, v]);
    }
    const levels = new Map<string, 0 | 1 | 2 | 3 | 4>();
    for (const [date, v] of rawValues) {
      levels.set(date, getHeatLevel(v, max));
    }
    return levels;
  });

  const activeCell = computed<PositionedCell | null>(() => {
    if (activeScale() !== "year") return null;
    const dateKey = activeDateKey();
    if (!dateKey) return null;
    return grid().cellByDate.get(dateKey) ?? null;
  });

  const activeDayBucket = computed<DailyHeatmapBucket | null>(() => {
    if (activeScale() !== "day") return null;
    const dateKey = activeDateKey();
    if (!dateKey) return null;
    return recentDailyBuckets().find((b) => b.point.date === dateKey) ?? null;
  });

  const activeMonthBucket = computed<MonthlyHeatmapBucket | null>(() => {
    if (activeScale() !== "month") return null;
    const monthKey = activeMonthKey();
    if (!monthKey) return null;
    return monthlyBuckets().find((b) => b.monthKey === monthKey) ?? null;
  });

  const scaleOptions = (): readonly { readonly id: HeatmapScale; readonly label: string }[] => [
    { id: "year", label: settingsT("usageHeatmapScaleYear") },
    { id: "month", label: settingsT("usageHeatmapScaleMonth") },
    { id: "day", label: settingsT("usageHeatmapScaleDay") },
  ];

  const tokenDimensions = (): readonly { readonly id: HeatmapDimension; readonly label: string }[] => [
    { id: "tokens", label: settingsT("usageHeatmapDimTokens") },
    { id: "requests", label: settingsT("usageHeatmapDimRequests") },
    { id: "cost", label: settingsT("usageHeatmapDimCost") },
  ];

  const capabilityDimensions = (): readonly { readonly id: HeatmapDimension; readonly label: string }[] => [
    { id: "skills", label: settingsT("usageHeatmapDimSkills") },
    { id: "mcp_connectors", label: settingsT("usageHeatmapDimMcpConn") },
    { id: "plugins_tools", label: settingsT("usageHeatmapDimPluginTool") },
    { id: "ui", label: settingsT("usageHeatmapDimUi") },
  ];

  const effectiveCardWidth = computed<number>(() =>
    props.availableWidth ?? Math.max(360, windowSize().width - 520),
  );
  const metrics = computed<HeatmapLayoutMetrics>(() =>
    computeHeatmapMetrics(effectiveCardWidth(), grid().weeks.length),
  );
  const gridWidth = () => metrics().gridWidth;
  const gridHeight = () => metrics().gridHeight;

  const monthCols = computed<number>(() => (effectiveCardWidth() >= 540 ? 4 : 3));
  const monthRows = computed<readonly (readonly (MonthlyHeatmapBucket | null)[])[]>(() =>
    activeScale() === "month" ? chunkItems(monthlyBuckets(), monthCols()) : [],
  );

  const weekdayRowLabels = (): readonly string[] =>
    isZh()
      ? ["周一", "", "周三", "", "周五", "", "周日"]
      : ["Mon", "", "Wed", "", "Fri", "", "Sun"];

  const weekdayColHeaders = (): readonly string[] =>
    isZh()
      ? ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
      : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  const formatMetricWithUnit = (val: number, dim: HeatmapDimension): string => {
    switch (dim) {
      case "tokens":
        return settingsT("usageHeatmapUnitTokens", { tokens: formatCompactTokens(val) });
      case "requests":
        return settingsT("usageHeatmapUnitReqs", { count: Math.round(val).toLocaleString("en-US") });
      case "cost":
        return formatUsd(val);
      default:
        return settingsT("usageHeatmapUnitCalls", { count: Math.round(val).toLocaleString("en-US") });
    }
  };

  const formatCompactCellValue = (val: number, dim: HeatmapDimension): string => {
    if (!Number.isFinite(val) || val <= 0) return "—";
    switch (dim) {
      case "tokens":
        return formatCompactTokens(val);
      case "cost":
        return formatUsd(val);
      default:
        return Math.round(val).toLocaleString("en-US");
    }
  };

  const windowSummary = computed<HeatmapWindowSummary>(() =>
    computeHeatmapWindowSummary(activeScale(), props.heatmap, props.dimension, isZh()),
  );

  const windowSubtitle = computed<string>(() => {
    const scale = activeScale();
    const summary = windowSummary();
    const windowName =
      scale === "year"
        ? settingsT("usageHeatmapWindowYear")
        : scale === "month"
          ? settingsT("usageHeatmapWindowMonth")
          : settingsT("usageHeatmapWindowDay");
    if (summary.activeCount === 0 || !summary.peakLabel) {
      return settingsT("usageHeatmapSummaryEmpty", { window: windowName });
    }
    const total = formatMetricWithUnit(summary.totalValue, props.dimension);
    if (scale === "month") {
      return settingsT("usageHeatmapSummaryMonth", {
        window: windowName,
        total,
        active: summary.activeCount,
        peak: summary.peakLabel,
      });
    }
    return settingsT("usageHeatmapSummaryYearDay", {
      window: windowName,
      total,
      active: summary.activeCount,
      peak: summary.peakLabel,
    });
  });

  const formatTokenSummary = (pt: { tokens: number; requests: number; costUsd: number }): string =>
    settingsT("usageHeatmapTokenSummary", {
      tokens: formatCompactTokens(safeNonNeg(pt.tokens)),
      requests: Math.floor(safeNonNeg(pt.requests)),
      cost: formatUsd(safeNonNeg(pt.costUsd)),
    });

  const formatCapDetail = (pt: {
    skills: number;
    mcp: number;
    connectors: number;
    plugins: number;
    tools: number;
    ui: number;
  }): string =>
    settingsT("usageHeatmapDaySummary", {
      skills: Math.floor(safeNonNeg(pt.skills)),
      mcpConn: Math.floor(safeNonNeg(pt.mcp) + safeNonNeg(pt.connectors)),
      pluginTool: Math.floor(safeNonNeg(pt.plugins) + safeNonNeg(pt.tools)),
      ui: Math.floor(safeNonNeg(pt.ui)),
    });

  const formatMonthSummaryLine = (bucket: MonthlyHeatmapBucket): string => {
    const base = `${formatHeatmapMonthLabel(bucket.monthKey, isZh())} · ${settingsT("usageHeatmapMonthActiveDays", { days: bucket.activeDays })} · ${formatTokenSummary(bucket)}`;
    if (!bucket.peakDate) return base;
    return `${base} · ${settingsT("usageHeatmapMonthPeak", { date: formatShortMonthDay(bucket.peakDate, isZh()) })}`;
  };

  const popoverCoords = () => {
    const cell = activeCell();
    if (!cell) return null;
    const m = metrics();
    const estWidth = 344;
    const estHeight = 84;
    const cellCenterX = cell.col * m.cellPitch + m.cellSize / 2;
    const left = Math.max(0, Math.min(Math.max(0, m.gridWidth - estWidth), Math.round(cellCenterX - estWidth / 2)));
    const showBelow = cell.row <= 2;
    const top = showBelow
      ? cell.row * m.cellPitch + m.cellSize + 8
      : Math.max(0, cell.row * m.cellPitch - estHeight - 8);
    return { left, top };
  };

  const renderDimButton = (opt: () => { readonly id: HeatmapDimension; readonly label: string }) => {
    const active = () => props.dimension === opt().id;
    return (
      <Button
        testID={`heatmap-dim-${opt().id}`}
        selected={active()}
        onPress={() => props.onDimensionChange(opt().id)}
        style={{
          paddingHorizontal: 9,
          paddingVertical: 5,
          borderRadius: 7,
          backgroundColor: active() ? "#FFFFFF" : "transparent",
          boxShadow: active()
            ? [{ x: 0, y: 1, blur: 3, color: "rgba(15, 23, 42, 0.08)" }]
            : undefined,
        }}
      >
        <Text
          style={{
            fontSize: 11.5,
            fontWeight: active() ? "600" : "500",
            color: active() ? palette().ink : "#64748B",
            numberOfLines: 1,
          }}
        >
          {opt().label}
        </Text>
      </Button>
    );
  };

  const footerSummaryText = (): string | null => {
    const scale = activeScale();
    if (scale === "month") {
      const m = activeMonthBucket();
      return m ? formatMonthSummaryLine(m) : null;
    }
    if (scale === "day") {
      const d = activeDayBucket();
      if (!d) return null;
      return `${formatHeatmapDateLabel(d.point.date, isZh())} · ${formatTokenSummary(d.point)} · ${formatCapDetail(d.point)}`;
    }
    const cell = activeCell();
    if (!cell) return null;
    return `${formatHeatmapDateLabel(cell.point.date, isZh())} · ${formatTokenSummary(cell.point)} · ${formatCapDetail(cell.point)}`;
  };

  const footerEmptyHint = (): string =>
    activeScale() === "month"
      ? settingsT("usageHeatmapMonthHoverHint")
      : settingsT("usageHeatmapHoverHint");

  return (
    <View
      testID="usage-heatmap-card"
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 20,
        gap: 14,
      }}
    >
      {/* Top Bar: Title + Dynamic Window Summary (left) & Year/Month/Day Scale Switcher (right) */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <View style={{ flex: 1, gap: 3, minWidth: 200 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: palette().ink }}>
            {settingsT("usageHeatmapTitle")}
          </Text>
          <Text
            testID="usage-heatmap-subtitle"
            style={{
              fontSize: 12,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {windowSubtitle()}
          </Text>
        </View>

        <View
          testID="usage-heatmap-scale-switcher"
          role="tablist"
          accessibilityLabel={settingsT("usageHeatmapScaleAria")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#F1F2F6",
            borderRadius: 9,
            padding: 3,
            gap: 2,
          }}
        >
          <Each of={scaleOptions()} key={(opt) => opt.id}>
            {(opt) => {
              const active = () => activeScale() === opt().id;
              return (
                <Button
                  testID={`heatmap-scale-${opt().id}`}
                  role="tab"
                  selected={active()}
                  onPress={() => handleScaleChange(opt().id)}
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 4,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: active() ? "#E2E5EE" : "transparent",
                    backgroundColor: active() ? "#FFFFFF" : "transparent",
                    boxShadow: active()
                      ? [{ x: 0, y: 1, blur: 3, color: "rgba(15, 23, 42, 0.08)" }]
                      : undefined,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: active() ? "600" : "500",
                      color: active() ? palette().ink : "#64748B",
                      numberOfLines: 1,
                    }}
                  >
                    {opt().label}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </View>

      {/* Secondary Controls Row: Two-Group Dimension Pill Switcher */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-start",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <View
          testID="usage-heatmap-dimension-switcher"
          accessibilityLabel={settingsT("usageHeatmapDimAria")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            backgroundColor: "#F1F2F6",
            borderRadius: 10,
            padding: 3,
            gap: 2,
          }}
        >
          <Each of={tokenDimensions()} key={(opt) => opt.id}>
            {(opt) => renderDimButton(opt)}
          </Each>
          <View
            style={{
              width: 1,
              height: 14,
              backgroundColor: "#D8DCE6",
              marginHorizontal: 3,
            }}
          />
          <Each of={capabilityDimensions()} key={(opt) => opt.id}>
            {(opt) => renderDimButton(opt)}
          </Each>
        </View>
      </View>

      {/* Scale Panel 1: Year — 53-Week × 7-Day Matrix */}
      <If when={activeScale() === "year"}>
        <View role="tabpanel" testID="usage-heatmap-year-panel">
          <Scroll
            horizontal={true}
            testID="usage-heatmap-scroll"
            style={{ width: "100%" }}
            contentStyle={{ paddingVertical: 4, paddingRight: 8 }}
          >
            <View style={{ gap: 6 }}>
              {/* Month Labels Row */}
              <View
                testID="usage-heatmap-months"
                style={{
                  marginLeft: metrics().weekdayLabelWidth,
                  width: gridWidth() + 12,
                  height: 16,
                  position: "relative",
                }}
              >
                <Each of={grid().monthLabels} key={(m) => `${m.col}-${m.label}`}>
                  {(m) => (
                    <Text
                      style={{
                        position: "absolute",
                        left: m().col * metrics().cellPitch,
                        top: 0,
                        fontSize: 10.5,
                        color: palette().inkSubtle,
                        numberOfLines: 1,
                      }}
                    >
                      {m().label}
                    </Text>
                  )}
                </Each>
              </View>

              {/* Weekday Labels + 53-Column Tile Matrix */}
              <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                <View
                  testID="usage-heatmap-weekdays"
                  style={{
                    width: metrics().weekdayLabelWidth,
                    gap: metrics().cellGap,
                    paddingRight: 6,
                  }}
                >
                  <Each of={weekdayRowLabels()} key={(_, idx) => `wd-${idx}`}>
                    {(label) => (
                      <View
                        style={{
                          height: metrics().cellSize,
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 10.5, color: palette().inkSubtle }}>
                          {label()}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>

                <View
                  testID="usage-heatmap-grid"
                  style={{
                    position: "relative",
                    width: gridWidth(),
                    height: gridHeight(),
                    flexDirection: "row",
                    gap: metrics().cellGap,
                  }}
                >
                  <Each of={grid().weeks} key={(_, wIdx) => `week-${wIdx}`}>
                    {(week) => (
                      <View style={{ flexDirection: "column", gap: metrics().cellGap }}>
                        <Each of={week()} key={(cell, rIdx) => (cell ? cell.date : `empty-${rIdx}`)}>
                          {(cell) => {
                            const pt = () => cell();
                            const level = () => {
                              const p = pt();
                              return p ? (yearLevelByDate().get(p.date) ?? 0) : 0;
                            };
                            const isActive = () => {
                              const p = pt();
                              return p !== null && activeDateKey() === p.date;
                            };

                            return (
                              <View
                                testID={pt() ? `heatmap-cell-${pt()!.date}` : undefined}
                                accessibilityLabel={pt()?.date}
                                onMouseEnter={
                                  pt()
                                    ? () => hoveredDate.set(pt()!.date)
                                    : undefined
                                }
                                onMouseLeave={
                                  pt()
                                    ? () => {
                                        if (hoveredDate() === pt()!.date) {
                                          hoveredDate.set(null);
                                        }
                                      }
                                    : undefined
                                }
                                onPress={
                                  pt()
                                    ? () => {
                                        const d = pt()!.date;
                                        selectedDate.set(selectedDate() === d ? null : d);
                                      }
                                    : undefined
                                }
                                style={{
                                  width: metrics().cellSize,
                                  height: metrics().cellSize,
                                  borderRadius: metrics().cellSize >= 12 ? 3.5 : 2.5,
                                  backgroundColor: pt() ? HEATMAP_PALETTE[level()] : "transparent",
                                  borderWidth: isActive() ? 1.5 : 0,
                                  borderColor: isActive() ? "#1E1B4B" : "transparent",
                                }}
                              />
                            );
                          }}
                        </Each>
                      </View>
                    )}
                  </Each>

                  {/* Floating White Popover Card on Hover / Click */}
                  <If when={activeCell() !== null && popoverCoords() !== null}>
                    <View
                      testID="heatmap-popover"
                      style={{
                        position: "absolute",
                        left: popoverCoords()!.left,
                        top: popoverCoords()!.top,
                        zIndex: 30,
                        backgroundColor: "#FFFFFF",
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: "#E5E7EB",
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        gap: 4,
                        boxShadow: [
                          { x: 0, y: 8, blur: 24, color: "rgba(15, 23, 42, 0.14)" },
                          { x: 0, y: 2, blur: 6, color: "rgba(15, 23, 42, 0.06)" },
                        ],
                      }}
                    >
                      <Text
                        testID="heatmap-popover-date"
                        style={{
                          fontSize: 13,
                          fontWeight: "700",
                          color: palette().ink,
                        }}
                      >
                        {formatHeatmapDateLabel(activeCell()!.point.date, isZh())}
                      </Text>
                      <Text
                        testID="heatmap-popover-tokens"
                        style={{
                          fontSize: 12,
                          fontWeight: "500",
                          color: "#334155",
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
                      >
                        {formatTokenSummary(activeCell()!.point)}
                      </Text>
                      <Text
                        testID="heatmap-popover-detail"
                        style={{
                          fontSize: 11,
                          color: "#64748B",
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
                      >
                        {formatCapDetail(activeCell()!.point)}
                      </Text>
                    </View>
                  </If>
                </View>
              </View>
            </View>
          </Scroll>
        </View>
      </If>

      {/* Scale Panel 2: Month — Last 12 Months Aggregated Intensity Grid */}
      <If when={activeScale() === "month"}>
        <View role="tabpanel" testID="usage-heatmap-month-grid" style={{ gap: 8 }}>
          <Each of={monthRows()} key={(_, rIdx) => `m-row-${rIdx}`}>
            {(row) => (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Each of={row()} key={(cell, cIdx) => (cell ? cell.monthKey : `m-empty-${cIdx}`)}>
                  {(cell) => {
                    const bucket = () => cell();
                    const isDarkFill = () => (bucket()?.level ?? 0) >= 3;
                    const isActive = () =>
                      bucket() !== null && activeMonthBucket()?.monthKey === bucket()!.monthKey;

                    return (
                      <View
                        testID={bucket() ? `heatmap-month-${bucket()!.monthKey}` : undefined}
                        accessibilityLabel={
                          bucket()
                            ? `${formatHeatmapMonthLabel(bucket()!.monthKey, isZh())} ${formatMetricWithUnit(bucket()!.value, props.dimension)}`
                            : undefined
                        }
                        onMouseEnter={
                          bucket()
                            ? () => hoveredMonth.set(bucket()!.monthKey)
                            : undefined
                        }
                        onMouseLeave={
                          bucket()
                            ? () => {
                                if (hoveredMonth() === bucket()!.monthKey) {
                                  hoveredMonth.set(null);
                                }
                              }
                            : undefined
                        }
                        onPress={
                          bucket()
                            ? () => {
                                const mk = bucket()!.monthKey;
                                selectedMonth.set(selectedMonth() === mk ? null : mk);
                              }
                            : undefined
                        }
                        style={{
                          flex: 1,
                          minWidth: 0,
                          borderRadius: 10,
                          paddingHorizontal: 11,
                          paddingVertical: 9,
                          gap: 4,
                          backgroundColor: bucket()
                            ? HEATMAP_PALETTE[bucket()!.level]
                            : "transparent",
                          borderWidth: 1.5,
                          borderColor: !bucket()
                            ? "transparent"
                            : isActive()
                              ? "#1E1B4B"
                              : bucket()!.level === 0
                                ? "#E2E6F0"
                                : "transparent",
                        }}
                      >
                        <If when={bucket() !== null}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 4,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: "600",
                                color: isDarkFill() ? "#FFFFFF" : "#1E293B",
                                numberOfLines: 1,
                              }}
                            >
                              {formatHeatmapMonthLabel(bucket()!.monthKey, isZh())}
                            </Text>
                            <Text
                              style={{
                                fontSize: 10,
                                fontWeight: "500",
                                color: isDarkFill() ? "rgba(255,255,255,0.84)" : "#475569",
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                                numberOfLines: 1,
                              }}
                            >
                              {isZh() ? `${bucket()!.activeDays}天` : `${bucket()!.activeDays}d`}
                            </Text>
                          </View>

                          <Text
                            testID={`heatmap-month-val-${bucket()!.monthKey}`}
                            style={{
                              fontSize: 15,
                              fontWeight: "700",
                              color: isDarkFill() ? "#FFFFFF" : palette().ink,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              numberOfLines: 1,
                            }}
                          >
                            {formatCompactCellValue(bucket()!.value, props.dimension)}
                          </Text>

                          <Text
                            style={{
                              fontSize: 10,
                              color: isDarkFill() ? "rgba(255,255,255,0.82)" : "#64748B",
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              numberOfLines: 1,
                            }}
                          >
                            {bucket()!.peakDate
                              ? settingsT("usageHeatmapMonthPeak", {
                                  date: formatShortMonthDay(bucket()!.peakDate!, isZh()),
                                })
                              : settingsT("usageHeatmapMonthNoActivity")}
                          </Text>
                        </If>
                      </View>
                    );
                  }}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </If>

      {/* Scale Panel 3: Day — Recent 30-Day Calendar Heatmap Matrix */}
      <If when={activeScale() === "day"}>
        <View role="tabpanel" testID="usage-heatmap-day-grid" style={{ gap: 6 }}>
          {/* Weekday Column Header */}
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Each of={weekdayColHeaders()} key={(label, idx) => `day-hd-${idx}-${label}`}>
              {(label) => (
                <View style={{ flex: 1, alignItems: "center", paddingBottom: 2 }}>
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: "500",
                      color: palette().inkSubtle,
                      numberOfLines: 1,
                    }}
                  >
                    {label()}
                  </Text>
                </View>
              )}
            </Each>
          </View>

          {/* Weekly Calendar Rows */}
          <Each of={dailyCalendarWeeks()} key={(_, wIdx) => `day-week-${wIdx}`}>
            {(week) => (
              <View style={{ flexDirection: "row", gap: 6 }}>
                <Each of={week()} key={(cell, cIdx) => (cell ? cell.point.date : `day-empty-${cIdx}`)}>
                  {(cell) => {
                    const bucket = () => cell();
                    const isDarkFill = () => (bucket()?.level ?? 0) >= 3;
                    const isActive = () =>
                      bucket() !== null && activeDayBucket()?.point.date === bucket()!.point.date;
                    const dayLabel = () => {
                      const b = bucket();
                      if (!b) return "";
                      return b.day === 1 ? `${b.month}/${b.day}` : String(b.day);
                    };

                    return (
                      <View
                        testID={bucket() ? `heatmap-day-${bucket()!.point.date}` : undefined}
                        accessibilityLabel={
                          bucket()
                            ? `${formatHeatmapDateLabel(bucket()!.point.date, isZh())} ${formatTokenSummary(bucket()!.point)}`
                            : undefined
                        }
                        onMouseEnter={
                          bucket()
                            ? () => hoveredDate.set(bucket()!.point.date)
                            : undefined
                        }
                        onMouseLeave={
                          bucket()
                            ? () => {
                                if (hoveredDate() === bucket()!.point.date) {
                                  hoveredDate.set(null);
                                }
                              }
                            : undefined
                        }
                        onPress={
                          bucket()
                            ? () => {
                                const d = bucket()!.point.date;
                                selectedDate.set(selectedDate() === d ? null : d);
                              }
                            : undefined
                        }
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: 46,
                          borderRadius: 8,
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                          justifyContent: "space-between",
                          backgroundColor: bucket()
                            ? HEATMAP_PALETTE[bucket()!.level]
                            : "transparent",
                          borderWidth: 1.5,
                          borderColor: !bucket()
                            ? "transparent"
                            : isActive()
                              ? "#1E1B4B"
                              : bucket()!.isLatest
                                ? "#4349CC"
                                : bucket()!.level === 0
                                  ? "#E2E6F0"
                                  : "transparent",
                        }}
                      >
                        <If when={bucket() !== null}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 4,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: bucket()!.isLatest || bucket()!.day === 1 ? "700" : "600",
                                color: isDarkFill() ? "#FFFFFF" : "#1E293B",
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                                numberOfLines: 1,
                              }}
                            >
                              {dayLabel()}
                            </Text>
                            <If when={bucket()!.isLatest}>
                              <Text
                                testID="heatmap-day-today-badge"
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: "600",
                                  color: isDarkFill() ? "#FFFFFF" : "#4349CC",
                                  numberOfLines: 1,
                                }}
                              >
                                {settingsT("usageHeatmapTodayBadge")}
                              </Text>
                            </If>
                          </View>

                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "600",
                              color: isDarkFill()
                                ? "rgba(255,255,255,0.92)"
                                : bucket()!.value > 0
                                  ? "#334155"
                                  : "#94A3B8",
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              numberOfLines: 1,
                            }}
                          >
                            {formatCompactCellValue(bucket()!.value, props.dimension)}
                          </Text>
                        </If>
                      </View>
                    );
                  }}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </If>

      {/* Bottom Footer: Active Selection Summary (left) + 5-Step Legend (right) */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
          paddingTop: 2,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            flex: 1,
            flexShrink: 1,
            minWidth: 220,
            paddingRight: 12,
          }}
        >
          <If when={footerSummaryText() !== null}>
            <Text
              testID="heatmap-selected-summary"
              style={{
                flexShrink: 1,
                fontSize: 11,
                lineHeight: 15,
                color: palette().inkMuted,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {footerSummaryText()!}
            </Text>
          </If>
          <If when={footerSummaryText() === null}>
            <Text style={{ flexShrink: 1, fontSize: 11, lineHeight: 15, color: palette().inkSubtle }}>
              {footerEmptyHint()}
            </Text>
          </If>
        </View>

        <View
          testID="heatmap-legend"
          style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 }}
        >
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("usageHeatmapLegendLess")}
          </Text>
          <Each of={HEATMAP_PALETTE} key={(hex, idx) => `legend-${idx}-${hex}`}>
            {(hex) => (
              <View
                style={{
                  width: 11,
                  height: 11,
                  borderRadius: 3,
                  backgroundColor: hex(),
                }}
              />
            )}
          </Each>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("usageHeatmapLegendMore")}
          </Text>
        </View>
      </View>
    </View>
  );
}
