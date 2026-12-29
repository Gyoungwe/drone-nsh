import { computed, signal, Text, View } from "nsh";
import { Cell, Plot } from "nsh/base/plot";
import type { UsageDailyPoint } from "../../client";
import { language } from "../../i18n";
import { PressableRow, Segmented, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { settingsT } from "./strings";
import {
  aggregateMonthlyBuckets,
  buildDailyCalendarWeeks,
  buildHeatmapGrid,
  CNY_PER_USD,
  computeHeatmapMetrics,
  computeHeatmapWindowSummary,
  formatCompactTokens,
  formatCurrency,
  formatHeatmapDateLabel,
  formatHeatmapMonthLabel,
  formatUsd,
  getDimensionValue,
  getHeatLevel,
  HEATMAP_PALETTE,
  sliceRecentDailyBuckets,
  WEEKDAY_ROWS,
  type CurrencyCode,
  type DailyHeatmapBucket,
  type HeatmapDimension,
  type HeatmapLayoutMetrics,
  type HeatmapScale,
  type HeatmapWindowSummary,
  type MonthlyHeatmapBucket,
} from "./usage-heatmap-model";

export {
  aggregateMonthlyBuckets,
  buildDailyCalendarWeeks,
  buildHeatmapGrid,
  CNY_PER_USD,
  computeHeatmapMetrics,
  computeHeatmapWindowSummary,
  formatCompactTokens,
  formatCurrency,
  formatHeatmapDateLabel,
  formatHeatmapMonthLabel,
  formatUsd,
  getDimensionValue,
  getHeatLevel,
  HEATMAP_PALETTE,
  sliceRecentDailyBuckets,
  WEEKDAY_ROWS,
  type CurrencyCode,
  type DailyHeatmapBucket,
  type HeatmapDimension,
  type HeatmapLayoutMetrics,
  type HeatmapScale,
  type HeatmapWindowSummary,
  type MonthlyHeatmapBucket,
};

export interface UsageHeatmapCardProps {
  readonly heatmap: readonly UsageDailyPoint[];
  readonly dimension: HeatmapDimension;
  readonly onDimensionChange: (next: HeatmapDimension) => void;
  readonly selectedDate?: string | null;
  readonly onSelectDate?: (date: string | null) => void;
  readonly initialSelectedDate?: string | null;
  readonly initialScale?: HeatmapScale;
  readonly scale?: HeatmapScale;
  readonly onScaleChange?: (next: HeatmapScale) => void;
  readonly currency?: CurrencyCode;
  readonly availableWidth?: number;
  readonly onCollapse?: () => void;
}

interface PlotCellRow {
  readonly week: string;
  readonly day: string;
  readonly level: string;
  readonly point: UsageDailyPoint;
}

export function UsageHeatmapCard(props: UsageHeatmapCardProps) {
  const isZh = () => language() === "zh";
  const internalScale = signal<HeatmapScale>(props.initialScale ?? "year");
  const activeScale = computed<HeatmapScale>(() => props.scale ?? internalScale());
  const internalSelectedDate = signal<string | null>(props.initialSelectedDate ?? null);
  const activeSelectedDate = computed<string | null>(() =>
    props.selectedDate !== undefined ? props.selectedDate : internalSelectedDate(),
  );
  const selectedMonth = signal<string | null>(null);
  const hoveredPlotIdx = signal<number | null>(null);

  const handleScaleChange = (next: HeatmapScale) => {
    hoveredPlotIdx.set(null);
    internalScale.set(next);
    props.onScaleChange?.(next);
  };

  const handlePickDate = (date: string) => {
    const next = activeSelectedDate() === date ? null : date;
    internalSelectedDate.set(next);
    props.onSelectDate?.(next);
  };

  const grid = computed(() => (activeScale() === "year" ? buildHeatmapGrid(props.heatmap, isZh()) : { weeks: [], monthLabels: [], cellByDate: new Map() }));
  const monthlyBuckets = computed(() => (activeScale() === "month" ? aggregateMonthlyBuckets(props.heatmap, props.dimension, 12) : []));
  const recentDaily = computed(() => (activeScale() === "day" ? sliceRecentDailyBuckets(props.heatmap, props.dimension, 30) : []));
  const dailyWeeks = computed(() => (activeScale() === "day" ? buildDailyCalendarWeeks(recentDaily()) : []));

  const yearPlotData = computed<{ rows: PlotCellRow[]; weekKeys: string[] }>(() => {
    const weeks = grid().weeks;
    if (weeks.length === 0) return { rows: [], weekKeys: [] };
    let maxVal = 0;
    for (const pt of props.heatmap) {
      const v = getDimensionValue(pt, props.dimension);
      if (v > maxVal) maxVal = v;
    }
    const weekKeys: string[] = [];
    const rows: PlotCellRow[] = [];
    for (let col = 0; col < weeks.length; col++) {
      const wk = `w${col}`;
      weekKeys.push(wk);
      const colCells = weeks[col]!;
      for (let row = 0; row < 7; row++) {
        const pt = colCells[row];
        if (!pt) continue;
        const lv = getHeatLevel(getDimensionValue(pt, props.dimension), maxVal);
        rows.push({ week: wk, day: String(row), level: String(lv), point: pt });
      }
    }
    return { rows, weekKeys };
  });

  const hoveredPoint = computed<UsageDailyPoint | null>(() => {
    const idx = hoveredPlotIdx();
    if (idx !== null) return yearPlotData().rows[idx]?.point ?? null;
    const sel = activeSelectedDate();
    if (!sel) return null;
    return props.heatmap.find((p) => p.date === sel) ?? null;
  });

  const windowSubtitle = () => {
    const s = activeScale();
    return s === "year" ? settingsT("usageHeatmapWindowYear") : s === "month" ? settingsT("usageHeatmapWindowMonth") : settingsT("usageHeatmapWindowDay");
  };

  const dimOptions = () => [
    { value: "tokens" as HeatmapDimension, label: settingsT("usageHeatmapDimTokens"), testID: "heatmap-dim-tokens" },
    { value: "requests" as HeatmapDimension, label: settingsT("usageHeatmapDimRequests"), testID: "heatmap-dim-requests" },
    { value: "cost" as HeatmapDimension, label: settingsT("usageHeatmapDimCost"), testID: "heatmap-dim-cost" },
    { value: "skills" as HeatmapDimension, label: settingsT("usageHeatmapDimSkills"), testID: "heatmap-dim-skills" },
    { value: "mcp_connectors" as HeatmapDimension, label: settingsT("usageHeatmapDimMcpConn"), testID: "heatmap-dim-mcp_connectors" },
    { value: "plugins_tools" as HeatmapDimension, label: settingsT("usageHeatmapDimPluginTool"), testID: "heatmap-dim-plugins_tools" },
    { value: "ui" as HeatmapDimension, label: settingsT("usageHeatmapDimUi"), testID: "heatmap-dim-ui" },
  ];

  const cardSurface = () => surfaceProps("card");
  const cur = () => props.currency ?? "USD";

  return (
    <View
      testID="usage-heatmap-card"
      style={{
        ...cardSurface(),
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        padding: SPACE.lg,
        gap: SPACE.md,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {settingsT("usageHeatmapTitle")}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {windowSubtitle()}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
          <Segmented<HeatmapScale>
            testID="usage-heatmap-scale-switcher"
            size="sm"
            label={settingsT("usageHeatmapScaleAria")}
            value={activeScale()}
            options={[
              { value: "year", label: settingsT("usageHeatmapScaleYear"), testID: "heatmap-scale-year" },
              { value: "month", label: settingsT("usageHeatmapScaleMonth"), testID: "heatmap-scale-month" },
              { value: "day", label: settingsT("usageHeatmapScaleDay"), testID: "heatmap-scale-day" },
            ]}
            onChange={handleScaleChange}
          />
          <If when={Boolean(props.onCollapse)}>
            <V2Button testID="usage-heatmap-collapse-53w" variant="ghost" size="xs" onPress={() => props.onCollapse?.()}>
              {isZh() ? "收起全年" : "Collapse"}
            </V2Button>
          </If>
        </View>
      </View>

      <Segmented<HeatmapDimension>
        testID="usage-heatmap-dim-tabs"
        size="sm"
        label={settingsT("usageHeatmapDimAria")}
        value={props.dimension}
        options={dimOptions()}
        onChange={props.onDimensionChange}
      />

      <If when={activeScale() === "year"}>
        <View testID="usage-heatmap-grid" style={{ gap: SPACE.smOptical }}>
          <Plot<PlotCellRow>
            testID="usage-heatmap-plot-53w"
            data={yearPlotData().rows}
            xScale={{ type: "band", domain: yearPlotData().weekKeys, paddingInner: 0.22, paddingOuter: 0 }}
            yScale={{ type: "band", domain: [...WEEKDAY_ROWS], paddingInner: 0.22, paddingOuter: 0 }}
            colorScale={{ type: "ordinal", domain: ["0", "1", "2", "3", "4"], range: [...palette().heatmapScale] }}
            onHoverChange={(e) => hoveredPlotIdx.set(e.index)}
            onMouseUp={() => {
              const idx = hoveredPlotIdx();
              const pt = idx !== null ? yearPlotData().rows[idx]?.point : null;
              if (pt) handlePickDate(pt.date);
            }}
            style={{ height: 112, width: "100%" }}
          >
            <Cell<PlotCellRow>
              x="week"
              y="day"
              color="level"
              cornerRadii={2}
              hoverCellStyle={{ borderWidth: 1.5, borderColor: palette().ink, borderRadius: RADIUS.swatch }}
            />
          </Plot>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {isZh() ? "点击任意日期方格全页下钻筛选" : "Click any day cell to filter dashboard"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{settingsT("usageHeatmapLegendLess")}</Text>
              <Each of={palette().heatmapScale} key={(_, i) => `leg-${i}`}>
                {(c) => <View style={{ width: 10, height: 10, borderRadius: RADIUS.swatch, backgroundColor: c() }} />}
              </Each>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{settingsT("usageHeatmapLegendMore")}</Text>
            </View>
          </View>
        </View>
      </If>

      <If when={activeScale() === "month"}>
        <View testID="usage-heatmap-month-grid" style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
          <Each of={monthlyBuckets()} key={(m) => m.monthKey}>
            {(m) => (
              <PressableRow
                testID={`heatmap-month-${m().monthKey}`}
                selected={selectedMonth() === m().monthKey}
                radius={RADIUS.control}
                onPress={() => selectedMonth.set(selectedMonth() === m().monthKey ? null : m().monthKey)}
                style={{
                  minWidth: 112,
                  flexGrow: 1,
                  padding: SPACE.mdOptical,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: selectedMonth() === m().monthKey ? palette().primary : palette().border,
                  backgroundColor: palette().heatmapScale[m().level],
                  gap: SPACE.xxs,
                }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: m().level >= 3 ? palette().primaryForeground : palette().ink }}>
                  {formatHeatmapMonthLabel(m().monthKey, isZh())}
                </Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: m().level >= 3 ? palette().primaryForeground : palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${formatCompactTokens(m().tokens)} · ${formatCurrency(m().costUsd, cur())}`}
                </Text>
              </PressableRow>
            )}
          </Each>
        </View>
      </If>

      <If when={activeScale() === "day"}>
        <View testID="usage-heatmap-day-grid" style={{ gap: SPACE.smOptical }}>
          <Each of={dailyWeeks()} key={(_, ri) => `dw-${ri}`}>
            {(row) => (
              <View style={{ flexDirection: "row", gap: SPACE.smOptical }}>
                <Each of={row()} key={(cell, ci) => cell ? cell.point.date : `empty-${ci}`}>
                  {(cell) => (
                    <View style={{ flex: 1 }}>
                      <If when={cell() !== null}>
                        <PressableRow
                          testID={`heatmap-day-${cell()!.point.date}`}
                          selected={activeSelectedDate() === cell()!.point.date}
                          radius={RADIUS.tag}
                          onPress={() => handlePickDate(cell()!.point.date)}
                          style={{
                            paddingVertical: SPACE.smOptical,
                            paddingHorizontal: SPACE.smOptical,
                            borderRadius: RADIUS.tag,
                            borderWidth: 1,
                            borderColor: activeSelectedDate() === cell()!.point.date ? palette().ink : palette().border,
                            backgroundColor: palette().heatmapScale[cell()!.level],
                            alignItems: "center",
                            gap: SPACE.xxs,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: cell()!.level >= 3 ? palette().primaryForeground : palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                              {String(cell()!.day)}
                            </Text>
                            <If when={cell()!.isLatest}>
                              <Text testID="heatmap-day-today-badge" style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "700", color: cell()!.level >= 3 ? palette().primaryForeground : palette().primary }}>
                                {settingsT("usageHeatmapTodayBadge")}
                              </Text>
                            </If>
                          </View>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: cell()!.level >= 3 ? palette().primaryForeground : palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {formatCompactTokens(cell()!.point.tokens)}
                          </Text>
                        </PressableRow>
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={hoveredPoint() !== null || selectedMonth() !== null}>
        <View
          testID="heatmap-selected-summary"
          style={{
            paddingVertical: SPACE.sm,
            paddingHorizontal: SPACE.mdOptical,
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
            gap: SPACE.xxs,
          }}
        >
          <If when={activeScale() === "month" && selectedMonth() !== null}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink }}>
              {formatHeatmapMonthLabel(selectedMonth()!, isZh())}
            </Text>
          </If>
          <If when={hoveredPoint() !== null && activeScale() !== "month"}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink }}>
              {formatHeatmapDateLabel(hoveredPoint()!.date, isZh())}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {settingsT("usageHeatmapTokenSummary", {
                tokens: formatCompactTokens(hoveredPoint()!.tokens),
                requests: hoveredPoint()!.requests,
                cost: formatCurrency(hoveredPoint()!.costUsd, cur()),
              })}
            </Text>
          </If>
        </View>
      </If>
    </View>
  );
}
