import { Text, View } from "nsh";
import type { ComputeHost, ComputeJob } from "../../client";
import { HorizonStreamBar } from "../../motion";
import { MetaTag, StatusChip, type StatusTone } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ComputeMetricsPlot } from "./ComputeMetricsPlot";
import { opsT } from "./strings";

export interface ComputeTabProps {
  hosts: readonly ComputeHost[];
  jobs: readonly ComputeJob[];
}

function mapJobState(state: ComputeJob["state"]): { tone: StatusTone; label: string } {
  switch (state) {
    case "running":
      return { tone: "working", label: opsT("jobStateRunning") };
    case "succeeded":
      return { tone: "ok", label: opsT("jobStateSucceeded") };
    case "failed":
      return { tone: "err", label: opsT("jobStateFailed") };
    case "cancelled":
      return { tone: "warn", label: opsT("jobStateCancelled") };
    default:
      return { tone: "idle", label: opsT("jobStateQueued") };
  }
}

function formatPct(ratio: number): string {
  return `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
}

export function ComputeTab(props: ComputeTabProps) {
  const hostLabelFor = (hostId: string): string =>
    props.hosts.find((h) => h.id === hostId)?.label ?? hostId;

  const rowStyle = { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, gap: 8 };
  const cardStyle = () => ({
    borderRadius: RADIUS.overlay,
    borderWidth: 1,
    borderColor: palette().border,
    backgroundColor: palette().surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  });

  return (
    <View testID="ops-compute-tab" style={{ gap: 12 }}>
      <ComputeMetricsPlot hosts={props.hosts} />

      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
          {opsT("computeHostsHeading")}
        </Text>
        <If when={props.hosts.length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("computeEmptyHosts")}</Text>
        </If>
        <Each of={props.hosts} key={(h) => h.id}>
          {(host) => (
            <View testID={`ops-host-row-${host().id}`} style={cardStyle()}>
              <View style={rowStyle}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                    {host().label}
                  </Text>
                  <MetaTag>{host().scheduler.toUpperCase()}</MetaTag>
                </View>
                <StatusChip tone={host().online ? "ok" : "err"}>
                  {host().online ? opsT("computeOnline") : opsT("computeOffline")}
                </StatusChip>
              </View>
              <View style={rowStyle}>
                <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                  {host().address}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Text style={{ fontSize: 11, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`${opsT("computeCpu")} ${formatPct(host().cpuUsage)}`}
                  </Text>
                  <Text style={{ fontSize: 11, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`${opsT("computeMem")} ${formatPct(host().memUsage)}`}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </Each>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
          {opsT("computeJobsHeading")}
        </Text>
        <If when={props.jobs.length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("computeEmptyJobs")}</Text>
        </If>
        <Each of={props.jobs} key={(j) => j.id}>
          {(job) => {
            const stateInfo = () => mapJobState(job().state);
            return (
              <View testID={`ops-job-row-${job().id}`} style={cardStyle()}>
                <View style={rowStyle}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: "600", fontFamily: "monospace", color: palette().ink }}>
                      {job().name}
                    </Text>
                    <MetaTag>{job().id}</MetaTag>
                  </View>
                  <StatusChip tone={stateInfo().tone}>{stateInfo().label}</StatusChip>
                </View>
                <View style={rowStyle}>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {hostLabelFor(job().hostId)}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text
                      testID={`ops-job-progress-${job().id}`}
                      style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
                    >
                      {formatPct(job().progress)}
                    </Text>
                    <Text style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {job().elapsed}
                    </Text>
                  </View>
                </View>
                <If when={job().state === "running"}>
                  <HorizonStreamBar
                    testID={`ops-job-stream-${job().id}`}
                    active={true}
                    progress={job().progress}
                  />
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </View>
  );
}
