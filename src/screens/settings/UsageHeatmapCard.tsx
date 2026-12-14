import { Scroll, signal, Text, View, windowSize } from "nsh";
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

export function UsageHeatmapCard(props: UsageHeatmapCardProps) {
  const isZh = () => language() === "zh";
  const hoveredDate = signal<string | null>(null);
  const selectedDate = signal<string | null>(props.initialSelectedDate ?? null);

  const grid = () => buildHeatmapGrid(props.heatmap, isZh());

  const maxValue = () => {
    let max = 0;
    const dim = props.dimension;
    for (const pt of props.heatmap) {
      const v = getDimensionValue(pt, dim);
      if (v > max) max = v;
    }
    return max;
  };

  const activeCell = (): PositionedCell | null => {
    const dateKey = hoveredDate() ?? selectedDate();
    if (!dateKey) return null;
    return grid().cellByDate.get(dateKey) ?? null;
  };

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

  const effectiveCardWidth = () =>
    props.availableWidth ?? Math.max(360, windowSize().width - 520);
  const metrics = () => computeHeatmapMetrics(effectiveCardWidth(), grid().weeks.length);
  const gridWidth = () => metrics().gridWidth;
  const gridHeight = () => metrics().gridHeight;

  const weekdayRowLabels = (): readonly string[] =>
    isZh()
      ? ["周一", "", "周三", "", "周五", "", "周日"]
      : ["Mon", "", "Wed", "", "Fri", "", "Sun"];

  const formatTokenSummary = (pt: UsageDailyPoint): string =>
    settingsT("usageHeatmapTokenSummary", {
      tokens: formatCompactTokens(safeNonNeg(pt.tokens)),
      requests: Math.floor(safeNonNeg(pt.requests)),
      cost: formatUsd(safeNonNeg(pt.costUsd)),
    });

  const formatCapDetail = (pt: UsageDailyPoint): string =>
    settingsT("usageHeatmapDaySummary", {
      skills: Math.floor(safeNonNeg(pt.skills)),
      mcpConn: Math.floor(safeNonNeg(pt.mcp) + safeNonNeg(pt.connectors)),
      pluginTool: Math.floor(safeNonNeg(pt.plugins) + safeNonNeg(pt.tools)),
      ui: Math.floor(safeNonNeg(pt.ui)),
    });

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
      {/* Top Bar: Title + Subtitle (left) & Two-Group Segmented Pill Switcher (right) */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <View style={{ gap: 2, minWidth: 180 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: palette().ink }}>
            {settingsT("usageHeatmapTitle")}
          </Text>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("usageHeatmapSubtitle")}
          </Text>
        </View>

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

      {/* 53-Week × 7-Day Matrix (fluidly sized to fit desktop widths; horizontally scrollable on narrow screens) */}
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
                        const value = () => {
                          const p = pt();
                          return p ? getDimensionValue(p, props.dimension) : 0;
                        };
                        const level = () => getHeatLevel(value(), maxValue());
                        const isActive = () => {
                          const p = pt();
                          return p !== null && activeCell()?.point.date === p.date;
                        };

                        return (
                          <View
                            testID={pt() ? `heatmap-cell-${pt()!.date}` : undefined}
                            accessibilityLabel={
                              pt()
                                ? `${formatHeatmapDateLabel(pt()!.date, isZh())} ${formatTokenSummary(pt()!)}`
                                : undefined
                            }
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

      {/* Bottom Footer: Active Day Summary (left) + 5-Step Legend (right) */}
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 220 }}>
          <If when={activeCell() !== null}>
            <Text
              testID="heatmap-selected-summary"
              style={{
                fontSize: 11,
                color: palette().inkMuted,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {`${formatHeatmapDateLabel(activeCell()!.point.date, isZh())} · ${formatTokenSummary(activeCell()!.point)} · ${formatCapDetail(activeCell()!.point)}`}
            </Text>
          </If>
          <If when={activeCell() === null}>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("usageHeatmapHoverHint")}
            </Text>
          </If>
        </View>

        <View
          testID="heatmap-legend"
          style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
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
