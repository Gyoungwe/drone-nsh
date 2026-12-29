import { computed, Text, View } from "nsh";
import { Pie, Plot } from "nsh/base/plot";
import type { UsageStatsReport } from "../../client";
import { language } from "../../i18n";
import { DRONE_PLOT_MOTION } from "../../motion";
import { MetaTag } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY, WINDOW_BREAKPOINTS } from "../../theme";
import { formatElapsedDuration, safePos } from "./usage-format";
import { formatCompactTokens } from "./UsageHeatmapCard";
import { UsageMetric } from "./UsageMetric";

export interface UsageBentoDonutsProps {
  readonly report: UsageStatsReport | null;
  readonly pending?: boolean;
  readonly contentWidth?: number;
}

export interface DonutSlice {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly color: string;
  readonly displayValue: string;
  readonly pct: number;
  readonly estimated?: boolean;
}

function toPct(value: number, total: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(total) || value <= 0 || total <= 0) return 0;
  return Math.round((value / total) * 100);
}

/** Pure helper for Token breakdown slices (5 estimated segments or honest 2-segment fallback). */
export function buildTokenBreakdownSlices(report: UsageStatsReport | null, zh: boolean): {
  readonly slices: readonly DonutSlice[];
  readonly total: number;
  readonly estimated: boolean;
} {
  const series = palette().chartSeries;
  const tb = report?.tokenBreakdown;
  if (tb) {
    const raw = [
      { key: "toolCallsAndResults", label: zh ? "工具调用与结果" : "Tool Calls & Results", value: safePos(tb.toolCallsAndResults), color: series[0] },
      { key: "modelThinking", label: zh ? "模型思考" : "Model Thinking", value: safePos(tb.modelThinking), color: series[1] },
      { key: "systemAndTools", label: zh ? "系统与工具定义" : "System & Tools", value: safePos(tb.systemAndTools), color: series[2] },
      { key: "userAndContext", label: zh ? "用户输入与上下文" : "User & Context", value: safePos(tb.userAndContext), color: series[3] },
      { key: "modelReply", label: zh ? "模型回复" : "Model Reply", value: safePos(tb.modelReply), color: series[4] },
    ];
    const sum = raw.reduce((acc, r) => acc + r.value, 0);
    const total = safePos(tb.totalTokens) || sum;
    return {
      total,
      estimated: Boolean(tb.estimatedBreakdown),
      slices: raw.map((r) => ({
        ...r,
        pct: toPct(r.value, sum || total),
        displayValue: `${tb.estimatedBreakdown ? "≈" : ""}${formatCompactTokens(r.value)}`,
        estimated: Boolean(tb.estimatedBreakdown),
      })),
    };
  }
  const tt = report?.tokenTotals;
  const input = safePos(tt?.inputTokens);
  const output = safePos(tt?.outputTokens);
  const total = safePos(tt?.totalTokens) || input + output;
  if (total <= 0) return { slices: [], total: 0, estimated: false };
  const raw = [
    { key: "input", label: zh ? "输入 Token" : "Input Tokens", value: input, color: series[0] },
    { key: "output", label: zh ? "输出 Token" : "Output Tokens", value: output, color: series[1] },
  ];
  const sum = input + output;
  return {
    total,
    estimated: false,
    slices: raw.map((r) => ({
      ...r,
      pct: toPct(r.value, sum || total),
      displayValue: formatCompactTokens(r.value),
    })),
  };
}

/** Pure helper for Timing breakdown slices (honest 3-segment legacy vs 6-segment granular). */
export function buildTimingBreakdownSlices(report: UsageStatsReport | null, zh: boolean): {
  readonly slices: readonly DonutSlice[];
  readonly activeMs: number;
  readonly granular: boolean;
  readonly tokPerSec: number;
} {
  const timing = report?.timing;
  if (!timing) return { slices: [], activeMs: 0, granular: false, tokPerSec: 0 };
  const series = palette().chartSeries;
  const activeMs = safePos(timing.activeDurationMs);
  const tokPerSec = safePos(timing.avgOutputTokPerSec);

  if (timing.granular) {
    const raw = [
      { key: "firstTokenMs", label: zh ? "模型等待" : "TTFT Wait", value: safePos(timing.firstTokenMs), color: series[0] },
      { key: "thinkingMs", label: zh ? "模型思考" : "Thinking", value: safePos(timing.thinkingMs), color: series[1] },
      { key: "outputMs", label: zh ? "模型回复" : "Reply Gen", value: safePos(timing.outputMs), color: series[2] },
      { key: "toolArgsMs", label: zh ? "工具参数" : "Tool Args", value: safePos(timing.toolArgsMs), color: series[3] },
      { key: "toolExecMs", label: zh ? "工具执行" : "Tool Exec", value: safePos(timing.toolExecMs), color: series[4] },
      { key: "otherMs", label: zh ? "其他开销" : "Other", value: safePos(timing.otherMs), color: palette().inkSubtle },
    ];
    const sum = raw.reduce((acc, r) => acc + r.value, 0);
    return {
      activeMs: activeMs || sum,
      granular: true,
      tokPerSec,
      slices: raw.map((r) => ({
        ...r,
        pct: toPct(r.value, sum || activeMs),
        displayValue: formatElapsedDuration(r.value),
      })),
    };
  }

  const raw = [
    { key: "modelTotalMs", label: zh ? "模型推理" : "Model Inference", value: safePos(timing.modelTotalMs), color: series[0] },
    { key: "toolExecMs", label: zh ? "工具执行" : "Tool Exec", value: safePos(timing.toolExecMs), color: series[1] },
    { key: "otherMs", label: zh ? "其他开销" : "Other", value: safePos(timing.otherMs), color: series[4] },
  ];
  const sum = raw.reduce((acc, r) => acc + r.value, 0);
  return {
    activeMs: activeMs || sum,
    granular: false,
    tokPerSec,
    slices: raw.map((r) => ({
      ...r,
      pct: toPct(r.value, sum || activeMs),
      displayValue: formatElapsedDuration(r.value),
    })),
  };
}

function DonutCard(props: {
  readonly testID: string;
  readonly plotTestID: string;
  readonly title: string;
  readonly trailing?: ReturnType<typeof MetaTag> | null;
  readonly centerValue: number;
  readonly centerPrimary: string;
  readonly centerSecondary: string;
  readonly pending?: boolean;
  readonly slices: readonly DonutSlice[];
  readonly emptyText: string;
  readonly modeTestID?: string;
  readonly modeHint?: string;
}) {
  const nonZero = computed(() => props.slices.filter((s) => s.value > 0));
  const domain = computed(() => nonZero().map((s) => s.key));
  const range = computed(() => nonZero().map((s) => s.color));

  return (
    <View
      testID={props.testID}
      style={{
        ...surfaceProps("card"),
        flex: 1,
        minWidth: 0,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        padding: SPACE.lg,
        gap: SPACE.md,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{props.title}</Text>
          <If when={Boolean(props.modeHint)}>
            <Text testID={props.modeTestID} style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {props.modeHint}
            </Text>
          </If>
        </View>
        {props.trailing}
      </View>

      <If when={nonZero().length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingVertical: SPACE.xl }}>
          {props.emptyText}
        </Text>
      </If>

      <If when={nonZero().length > 0}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.lg, flexWrap: "wrap" }}>
          <View style={{ width: 132, height: 132, position: "relative", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Plot<DonutSlice>
              testID={props.plotTestID}
              data={[...nonZero()]}
              motion={DRONE_PLOT_MOTION}
              colorScale={{ type: "ordinal", domain: domain(), range: range() }}
              style={{ width: 132, height: 132 }}
            >
              <Pie<DonutSlice>
                value="value"
                color="key"
                innerRadius="64%"
                outerRadius="96%"
                padAngle={0.03}
                cornerRadius={3}
                hoverLift={3}
                hoverDim={0.35}
              />
            </Plot>
            <View
              style={{
                position: "absolute",
                top: 0,
                right: 0,
                bottom: 0,
                left: 0,
                alignItems: "center",
                justifyContent: "center",
                pointerEvents: "none",
              }}
            >
              <UsageMetric
                value={props.centerValue}
                formatted={props.centerPrimary}
                fontSize={TYPOGRAPHY.fontSize.md}
                color={palette().ink}
                pending={props.pending}
                align="center"
              />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                {props.centerSecondary}
              </Text>
            </View>
          </View>

          <View style={{ flex: 1, minWidth: 180, flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
            <Each of={props.slices} key={(s) => s.key}>
              {(s) => (
                <View
                  testID={`donut-slice-${s().key}`}
                  style={{
                    width: "47%",
                    minWidth: 112,
                    flexGrow: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: SPACE.smOptical,
                  }}
                >
                  <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: s().color, flexShrink: 0 }} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {s().label}
                    </Text>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        color: palette().inkMuted,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {`${s().pct}% · ${s().displayValue}`}
                    </Text>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>
    </View>
  );
}

export function UsageBentoDonuts(props: UsageBentoDonutsProps) {
  const isZh = () => language() === "zh";
  const twoCol = () => (props.contentWidth ?? WINDOW_BREAKPOINTS.largeMin) >= WINDOW_BREAKPOINTS.expandedMin;
  const tokenData = computed(() => buildTokenBreakdownSlices(props.report, isZh()));
  const timingData = computed(() => buildTimingBreakdownSlices(props.report, isZh()));

  return (
    <View
      testID="usage-bento-row2"
      style={{
        flexDirection: twoCol() ? "row" : "column",
        alignItems: "stretch",
        gap: SPACE.md,
      }}
    >
      <DonutCard
        testID="usage-donut-tokens-card"
        plotTestID="usage-donut-tokens-plot"
        title={isZh() ? "Token 构成" : "Token Composition"}
        modeTestID="usage-tokens-breakdown-mode"
        modeHint={tokenData().estimated ? (isZh() ? "≈ 按内容占比估算" : "≈ Estimated") : undefined}
        centerValue={tokenData().total}
        centerPrimary={formatCompactTokens(tokenData().total)}
        centerSecondary="Tokens"
        pending={props.pending}
        slices={tokenData().slices}
        emptyText={isZh() ? "暂无 Token 构成数据" : "No token breakdown data yet"}
      />

      <DonutCard
        testID="usage-donut-timing-card"
        plotTestID="usage-donut-timing-plot"
        title={isZh() ? "耗时分布" : "Time Breakdown"}
        modeTestID={timingData().granular ? "usage-timing-mode-granular" : "usage-timing-mode-legacy"}
        modeHint={
          timingData().slices.length > 0
            ? timingData().granular
              ? isZh() ? "精细 6 段" : "6-segment granular"
              : isZh() ? "历史 3 段汇总" : "3-segment summary"
            : undefined
        }
        trailing={
          timingData().tokPerSec > 0 ? (
            <MetaTag testID="usage-timing-tok-per-sec" tone="accent">
              {isZh()
                ? `输出速度 ${Math.round(timingData().tokPerSec)} tok/s`
                : `${Math.round(timingData().tokPerSec)} tok/s`}
            </MetaTag>
          ) : null
        }
        centerValue={timingData().activeMs}
        centerPrimary={formatElapsedDuration(timingData().activeMs)}
        centerSecondary={isZh() ? "活跃时长" : "Active"}
        pending={props.pending}
        slices={timingData().slices}
        emptyText={isZh() ? "暂无会话耗时统计" : "No session timing data yet"}
      />
    </View>
  );
}
