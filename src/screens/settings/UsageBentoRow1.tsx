import { computed, signal, Text, View } from "nsh";
import { Bar, Cell, Grid, Plot, PlotAxis } from "nsh/base/plot";
import type { UsageDailyPoint, UsageStatsReport } from "../../client";
import { language } from "../../i18n";
import { DRONE_PLOT_MOTION } from "../../motion";
import { Segmented, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, STAGE_BREAKPOINTS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { UsageKpiCards } from "./UsageKpiCards";
import { usageBentoT } from "./usage-bento-strings";
import {
  buildHeatmapGrid,
  formatCompactTokens,
  formatCurrency,
  formatHeatmapDateLabel,
  getHeatLevel,
  type CurrencyCode,
} from "./UsageHeatmapCard";
import { convertCurrencyAmount } from "./usage-heatmap-model";

export type CompactHeatmapDim = "tokens" | "sessions" | "tools";

export interface UsageBentoRow1Props {
  readonly report: UsageStatsReport | null;
  readonly pending?: boolean;
  readonly currency: CurrencyCode;
  readonly selectedDate: string | null;
  readonly onSelectDate: (date: string | null) => void;
  readonly expanded53w: boolean;
  readonly onToggleExpand53w: () => void;
  readonly contentWidth?: number;
}

interface DailyBarRow {
  readonly date: string;
  readonly shortLabel: string;
  readonly tokens: number;
  readonly costUsd: number;
  readonly costDisplay: number;
}

interface CompactCellRow {
  readonly week: string;
  readonly day: string;
  readonly level: string;
  readonly point: UsageDailyPoint;
}

const WEEKDAY_ROWS = ["0", "1", "2", "3", "4", "5", "6"] as const;
export const COMPACT_HEATMAP_CELL = 12;
export const COMPACT_HEATMAP_GAP = 3;
export const COMPACT_HEATMAP_PADDING_INNER = COMPACT_HEATMAP_GAP / (COMPACT_HEATMAP_CELL + COMPACT_HEATMAP_GAP);

export function computeCompactHeatmapDimensions(weekCount: number) {
  const cols = Number.isFinite(weekCount) ? Math.max(1, Math.floor(weekCount)) : 1;
  const rows = WEEKDAY_ROWS.length;
  return {
    width: cols * COMPACT_HEATMAP_CELL + Math.max(0, cols - 1) * COMPACT_HEATMAP_GAP,
    height: rows * COMPACT_HEATMAP_CELL + (rows - 1) * COMPACT_HEATMAP_GAP,
    cellSize: COMPACT_HEATMAP_CELL,
    gap: COMPACT_HEATMAP_GAP,
  } as const;
}

function safeInt(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function compactDimValue(pt: UsageDailyPoint, dim: CompactHeatmapDim): number {
  if (dim === "sessions") return safeInt(pt.sessions);
  if (dim === "tools") return safeInt(pt.toolCalls) || safeInt(pt.tools);
  return typeof pt.tokens === "number" && Number.isFinite(pt.tokens) && pt.tokens > 0 ? pt.tokens : 0;
}

function formatAxisCost(v: number, currency: CurrencyCode): string {
  const sym = currency === "CNY" ? "¥" : "$";
  if (!Number.isFinite(v) || v <= 0) return `${sym}0`;
  return v >= 10 ? `${sym}${Math.round(v)}` : `${sym}${v.toFixed(1)}`;
}

const PLOT_AXIS_LEFT_INSET = SPACE.xl + SPACE.lg;

export function UsageBentoRow1(props: UsageBentoRow1Props) {
  const isZh = () => language() === "zh";
  const compactDim = signal<CompactHeatmapDim>("tokens");
  const hoveredBarIdx = signal<number | null>(null);
  const hoveredCellIdx = signal<number | null>(null);

  const width = () => props.contentWidth ?? 1200;
  const chartsSideBySide = () => width() >= STAGE_BREAKPOINTS.twoColumnMin;

  const last7Days = computed<DailyBarRow[]>(() => {
    const pts = (props.report?.heatmap ?? []).slice(-7);
    return pts.map((pt) => {
      const tokens = typeof pt.tokens === "number" && Number.isFinite(pt.tokens) && pt.tokens > 0 ? pt.tokens : 0;
      const costUsd = typeof pt.costUsd === "number" && Number.isFinite(pt.costUsd) && pt.costUsd > 0 ? pt.costUsd : 0;
      return { date: pt.date, shortLabel: pt.date.slice(5), tokens, costUsd, costDisplay: convertCurrencyAmount(costUsd, props.currency) };
    });
  });

  const compactHeatmap = computed<{ rows: CompactCellRow[]; weekKeys: string[] }>(() => {
    const recent84 = (props.report?.heatmap ?? []).slice(-84);
    const grid = buildHeatmapGrid(recent84, isZh());
    const dim = compactDim();
    let maxVal = 0;
    for (const pt of recent84) {
      const v = compactDimValue(pt, dim);
      if (v > maxVal) maxVal = v;
    }
    const weekKeys: string[] = [];
    const rows: CompactCellRow[] = [];
    for (let col = 0; col < grid.weeks.length; col++) {
      const wk = `w${col}`;
      weekKeys.push(wk);
      for (let row = 0; row < 7; row++) {
        const pt = grid.weeks[col]![row];
        if (!pt) continue;
        rows.push({ week: wk, day: String(row), level: String(getHeatLevel(compactDimValue(pt, dim), maxVal)), point: pt });
      }
    }
    return { rows, weekKeys };
  });

  const cardStyle = () => ({
    ...surfaceProps("card"),
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: SPACE.lg,
    gap: SPACE.mdOptical,
    minWidth: 0,
  });
  const hoveredBar = () => (hoveredBarIdx() !== null ? last7Days()[hoveredBarIdx()!] ?? null : null);
  const hoveredCell = () => (hoveredCellIdx() !== null ? compactHeatmap().rows[hoveredCellIdx()!] ?? null : null);
  const compactHeatmapDims = () => computeCompactHeatmapDimensions(compactHeatmap().weekKeys.length);

  const render7dBarCard = () => (
    <View testID="usage-bento-7d-bar-card" style={{ ...cardStyle(), flex: chartsSideBySide() ? 1.2 : undefined }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {usageBentoT("chart7dTitle")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.mdOptical }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
            <View style={{ width: 8, height: 8, borderRadius: RADIUS.swatch, backgroundColor: palette().chartSeries[0] }} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>Token</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
            <View style={{ width: 8, height: 8, borderRadius: RADIUS.swatch, backgroundColor: palette().chartSeries[1] }} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>{usageBentoT("chart7dCostLegend")}</Text>
          </View>
        </View>
      </View>

      <View style={{ paddingLeft: PLOT_AXIS_LEFT_INSET, paddingRight: SPACE.section, paddingBottom: SPACE.xl, paddingTop: SPACE.smOptical }}>
        <Plot<DailyBarRow>
          testID="usage-7d-dual-bar-plot"
          data={last7Days()}
          motion={DRONE_PLOT_MOTION}
          xScale={{ type: "band", paddingInner: 0.28, paddingOuter: 0.14, groupPadding: 0.16 }}
          yScale={{ type: "linear" }}
          y2Scale={{ type: "linear" }}
          alignTicks={true}
          onHoverChange={(e) => hoveredBarIdx.set(e.index)}
          tooltipPlacement="top"
          tooltipOffset={SPACE.smOptical}
          tooltipContent={hoveredBar() ? (
            <View style={{ ...surfaceProps("floatingSolid"), borderWidth: 1, borderRadius: RADIUS.tag, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs, gap: SPACE.xxs }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{hoveredBar()!.date}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${formatCompactTokens(hoveredBar()!.tokens)} · ${formatCurrency(hoveredBar()!.costUsd, props.currency)}`}
              </Text>
            </View>
          ) : undefined}
          style={{ height: 158, width: "100%" }}
        >
          <Grid style={{ stroke: palette().border, strokeWidth: 1 }} />
          <Bar<DailyBarRow> value="tokens" scale="y" cornerRadii={{ topLeft: 3, topRight: 3 }} inactiveOpacity={0.45} style={{ fill: palette().chartSeries[0] }} />
          <Bar<DailyBarRow> value="costDisplay" scale="y2" cornerRadii={{ topLeft: 3, topRight: 3 }} inactiveOpacity={0.45} style={{ fill: palette().chartSeries[1] }} />
          <PlotAxis placement="left" scale="y" ticks={4} format={(v) => formatCompactTokens(v)} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, paddingRight: SPACE.xs }} />
          <PlotAxis placement="right" scale="y2" ticks={4} format={(v) => formatAxisCost(v, props.currency)} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, paddingLeft: SPACE.xs }} />
          <PlotAxis placement="bottom" format={(_, i) => last7Days()[i]?.shortLabel ?? ""} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, paddingTop: SPACE.xs }} />
        </Plot>
      </View>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
        {usageBentoT("chart7dPricingNote")}
      </Text>
    </View>
  );

  const renderCompactHeatmapCard = () => (
    <View testID="usage-bento-heatmap-card" style={{ ...cardStyle(), flex: chartsSideBySide() ? 1 : undefined, justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical, flexWrap: "wrap" }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
          {usageBentoT("heatmap12wTitle")}
        </Text>
        <Segmented<CompactHeatmapDim>
          testID="usage-compact-heatmap-dim"
          size="sm"
          label={usageBentoT("heatmap12wAria")}
          value={compactDim()}
          options={[
            { value: "tokens", label: "Token", testID: "compact-dim-tokens" },
            { value: "sessions", label: usageBentoT("heatmap12wSessions"), testID: "compact-dim-sessions" },
            { value: "tools", label: usageBentoT("heatmap12wTools"), testID: "compact-dim-tools" },
          ]}
          onChange={(next) => compactDim.set(next)}
        />
      </View>

      <View
        testID="usage-heatmap-compact-frame"
        style={{
          width: "100%",
          flex: 1,
          justifyContent: "center",
          alignItems: chartsSideBySide() ? "flex-end" : "flex-start",
          paddingVertical: SPACE.md,
          overflow: "hidden",
        }}
      >
        <Plot<CompactCellRow>
          testID="usage-heatmap-compact-plot"
          data={compactHeatmap().rows}
          xScale={{ type: "band", domain: compactHeatmap().weekKeys, paddingInner: COMPACT_HEATMAP_PADDING_INNER, paddingOuter: 0 }}
          yScale={{ type: "band", domain: [...WEEKDAY_ROWS], paddingInner: COMPACT_HEATMAP_PADDING_INNER, paddingOuter: 0 }}
          colorScale={{ type: "ordinal", domain: ["0", "1", "2", "3", "4"], range: [...palette().heatmapScale] }}
          onHoverChange={(e) => hoveredCellIdx.set(e.index)}
          onMouseUp={() => {
            const idx = hoveredCellIdx();
            const cell = idx !== null ? compactHeatmap().rows[idx] : null;
            if (cell) props.onSelectDate(props.selectedDate === cell.point.date ? null : cell.point.date);
          }}
          tooltipPlacement="top"
          tooltipOffset={SPACE.smOptical}
          tooltipContent={hoveredCell() ? (
            <View style={{ ...surfaceProps("floatingSolid"), borderWidth: 1, borderRadius: RADIUS.tag, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs, gap: SPACE.xxs }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{formatHeatmapDateLabel(hoveredCell()!.point.date, isZh())}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${formatCompactTokens(hoveredCell()!.point.tokens)} · ${formatCurrency(hoveredCell()!.point.costUsd, props.currency)}`}
              </Text>
            </View>
          ) : undefined}
          style={{ width: compactHeatmapDims().width, height: compactHeatmapDims().height, flexShrink: 0 }}
        >
          <Cell<CompactCellRow> x="week" y="day" color="level" cornerRadii={RADIUS.swatch} hoverCellStyle={{ borderWidth: 1.5, borderColor: palette().ink, borderRadius: RADIUS.swatch }} />
        </Plot>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{usageBentoT("heatmapLess")}</Text>
          <Each of={palette().heatmapScale} key={(_, i) => `c-leg-${i}`}>
            {(c) => <View style={{ width: COMPACT_HEATMAP_CELL, height: COMPACT_HEATMAP_CELL, borderRadius: RADIUS.swatch, backgroundColor: c() }} />}
          </Each>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{usageBentoT("heatmapMore")}</Text>
        </View>
        <V2Button testID="usage-heatmap-expand-53w" variant="ghost" size="xs" icon="external-link" onPress={props.onToggleExpand53w}>
          {props.expanded53w ? usageBentoT("heatmapHide53w") : usageBentoT("heatmapExpand53w")}
        </V2Button>
      </View>
    </View>
  );

  return (
    <View testID="usage-bento-row1" style={{ gap: SPACE.md }}>
      <UsageKpiCards
        report={props.report}
        pending={props.pending}
        currency={props.currency}
        contentWidth={width()}
      />

      <View
        testID="usage-bento-charts-row"
        style={{
          flexDirection: chartsSideBySide() ? "row" : "column",
          alignItems: "stretch",
          gap: SPACE.md,
        }}
      >
        {render7dBarCard()}
        {renderCompactHeatmapCard()}
      </View>
    </View>
  );
}
