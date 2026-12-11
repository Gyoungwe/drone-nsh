import { Text, View } from "nsh";
import { Bar, Grid, Plot, PlotAxis } from "nsh/base/plot";
import type { ComputeHost } from "../../client";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { opsT } from "./strings";

export interface ComputeMetricsPlotProps {
  hosts: readonly ComputeHost[];
  testID?: string;
}

interface HostMetricRow {
  id: string;
  label: string;
  cpuPct: number;
  memPct: number;
}

function shortHostLabel(label: string): string {
  const head = label.split("·")[0]?.trim() ?? label;
  return head.length > 12 ? `${head.slice(0, 11)}…` : head;
}

/**
 * Native 120fps Quiet Monochrome CPU/Memory utilization bar chart built on `nsh/base/plot`.
 */
export function ComputeMetricsPlot(props: ComputeMetricsPlotProps) {
  const rows = (): HostMetricRow[] =>
    props.hosts.map((host) => ({
      id: host.id,
      label: shortHostLabel(host.label),
      cpuPct: Math.round(Math.max(0, Math.min(1, host.cpuUsage)) * 100),
      memPct: Math.round(Math.max(0, Math.min(1, host.memUsage)) * 100),
    }));

  return (
    <View
      testID={props.testID ?? "ops-compute-plot"}
      style={{
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 12,
        gap: 8,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
          {opsT("computePlotTitle")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                backgroundColor: palette().ink,
              }}
            />
            <Text style={{ fontSize: 10, color: palette().inkMuted }}>{opsT("computeCpu")}</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                backgroundColor: palette().stream.mid,
              }}
            />
            <Text style={{ fontSize: 10, color: palette().inkMuted }}>{opsT("computeMem")}</Text>
          </View>
        </View>
      </View>

      <If when={rows().length > 0}>
        <View style={{ paddingLeft: 26, paddingBottom: 18, paddingTop: 4 }}>
          <Plot
            data={rows()}
            xScale={{
              type: "band",
              paddingInner: 0.3,
              paddingOuter: 0.16,
              groupPadding: 0.14,
              maxBandWidth: 72,
            }}
            yScale={{ type: "linear", domain: [0, 100] }}
            accessibilityLabel={opsT("computePlotTitle")}
            style={{ width: "100%", height: 112 }}
          >
            <Grid
              y={[0, 50, 100]}
              style={{ stroke: palette().border, strokeWidth: 1 }}
            />
            <Bar
              value="cpuPct"
              cornerRadii={{ topLeft: 3, topRight: 3 }}
              style={{ fill: palette().ink }}
            />
            <Bar
              value="memPct"
              cornerRadii={{ topLeft: 3, topRight: 3 }}
              style={{ fill: palette().stream.mid }}
            />
            <PlotAxis
              placement="left"
              tickValues={[0, 50, 100]}
              format={(v) => `${Math.round(v)}%`}
              labelStyle={{
                fontSize: 10,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
                paddingRight: 6,
              }}
            />
            <PlotAxis
              placement="bottom"
              format={(_, idx) => rows()[idx]?.label ?? ""}
              labelStyle={{
                fontSize: 10,
                color: palette().inkMuted,
                paddingTop: 4,
              }}
            />
          </Plot>
        </View>
      </If>
    </View>
  );
}
