import { Text, View } from "nsh";
import { partitionJobsByProject } from "../../app/job-project-scope";
import type { ComputeHost, ComputeJob, ProjectSpace, SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { CardFrame, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";

export interface ComputeJobTroubleshootPayload {
  readonly jobId: string;
  readonly jobName: string;
  readonly hostId: string;
  readonly hostLabel: string;
  readonly state: ComputeJob["state"];
  readonly exitCode?: number;
  readonly elapsed: string;
  readonly logTail: string;
  readonly prompt: string;
}

export interface InspectorComputeTabProps {
  readonly hosts?: readonly ComputeHost[];
  readonly jobs?: readonly ComputeJob[];
  readonly workspacePath?: string;
  readonly sessions?: readonly SessionSummary[];
  readonly projects?: readonly ProjectSpace[];
  readonly unscopedCount?: number;
  readonly onOpenGlobalCompute?: () => void;
  readonly onSendJobToAssistant?: (payload: ComputeJobTroubleshootPayload) => void;
  readonly onRefresh?: () => void;
  readonly testID?: string;
}

/** Extract tail log summary (last 6 non-empty lines, <= 400 chars) and build structured troubleshoot payload. */
export function buildJobTroubleshootPayload(
  job: ComputeJob,
  host?: ComputeHost,
): ComputeJobTroubleshootPayload {
  const hostLabel = host?.label || job.hostId;
  const rawLines = (job.logSnippet ?? "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
  const tailJoined = rawLines.slice(-6).join("\n");
  const logTail = tailJoined.length > 400 ? `…${tailJoined.slice(-399)}` : tailJoined || "(no log output)";
  const exitPart = job.exitCode !== undefined ? ` (exitCode=${job.exitCode})` : "";
  const prompt = [
    "请帮我排查算力作业异常：",
    `- 作业: ${job.name} (${job.id})`,
    `- 主机: ${hostLabel}`,
    `- 状态: ${job.state}${exitPart} · 耗时 ${job.elapsed}`,
    job.command ? `- 命令: ${job.command}` : "",
    `- 尾部日志摘要:\n\`\`\`\n${logTail}\n\`\`\``,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    jobId: job.id,
    jobName: job.name,
    hostId: job.hostId,
    hostLabel,
    state: job.state,
    exitCode: job.exitCode,
    elapsed: job.elapsed,
    logTail,
    prompt,
  };
}

function jobTone(state: ComputeJob["state"]): "ok" | "working" | "warn" | "err" | "idle" {
  if (state === "running") return "working";
  if (state === "queued") return "warn";
  if (state === "succeeded") return "ok";
  if (state === "failed") return "err";
  return "idle";
}

function jobStateLabel(state: ComputeJob["state"], zh: boolean): string {
  const labels: Record<ComputeJob["state"], [string, string]> = {
    running: ["运行中", "Running"],
    queued: ["排队中", "Queued"],
    succeeded: ["已完成", "Succeeded"],
    failed: ["失败", "Failed"],
    cancelled: ["已取消", "Cancelled"],
  };
  return zh ? labels[state][0] : labels[state][1];
}

/** `CPU 42% · MEM 7%`; a load the host has not reported (`NaN`, a missing field) reads `—`. */
export function formatHostLoad(cpuUsage: number, memUsage: number): string {
  const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v)}%` : "—");
  return `CPU ${pct(cpuUsage)} · MEM ${pct(memUsage)}`;
}

/**
 * Right Inspector "算力 / Compute" tab:
 * Shows project compute hosts and live job logs with a one-click "发给分析助手排错" action.
 */
export function InspectorComputeTab(props: InspectorComputeTabProps) {
  const zh = () => language() === "zh";
  const hosts = () => props.hosts ?? [];
  const partitioned = () =>
    props.workspacePath?.trim()
      ? partitionJobsByProject(props.jobs ?? [], props.workspacePath, props.sessions ?? [], props.projects ?? [])
      : null;
  const jobs = () => {
    const p = partitioned();
    return p ? p.current : [];
  };
  const hiddenUnscopedCount = () =>
    props.unscopedCount ?? (partitioned()?.unscoped.length ?? (props.jobs?.length ?? 0));
  const hostById = (hostId: string) => hosts().find((h) => h.id === hostId);
  const onlineCount = () => hosts().filter((h) => h.online).length;

  return (
    <View testID={props.testID ?? "inspector-compute-tab"} style={{ gap: 10 }}>
      <CardFrame
        density="compact"
        testID="inspector-compute-hosts"
        title={zh() ? "关联算力主机" : "Compute Hosts"}
        trailing={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <MetaTag>{`${onlineCount()}/${hosts().length}`}</MetaTag>
            <If when={Boolean(props.onRefresh)}>
              <V2Button testID="inspector-compute-refresh" variant="ghost" size="xs" onPress={() => props.onRefresh?.()}>
                {zh() ? "刷新" : "Refresh"}
              </V2Button>
            </If>
          </View>
        }
      >
        <If when={hosts().length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {zh() ? "当前项目尚未绑定远程算力主机。" : "No compute hosts configured yet."}
          </Text>
        </If>
        <If when={hosts().length > 0}>
          <View style={{ gap: 6 }}>
            <Each of={hosts()} key={(h) => h.id}>
              {(host) => (
                <View
                  testID={`inspector-compute-host-${host().id}`}
                  style={{
                    ...surfaceProps("card"),
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    gap: 4,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {host().label}
                    </Text>
                    <StatusChip tone={host().online ? "ok" : "idle"}>
                      {host().online ? (zh() ? "在线" : "Online") : zh() ? "离线" : "Offline"}
                    </StatusChip>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                    <Text style={{ fontSize: 10, fontFamily: "monospace", color: palette().inkSubtle, flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {`${host().scheduler.toUpperCase()} · ${host().address}`}
                    </Text>
                    <Text style={{ fontSize: 10, color: palette().inkMuted, flexShrink: 0, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {formatHostLoad(host().cpuUsage, host().memUsage)}
                    </Text>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </If>
      </CardFrame>

      <CardFrame
        density="compact"
        testID="inspector-compute-jobs"
        title={zh() ? "实时作业与日志" : "Live Jobs & Logs"}
        trailing={<MetaTag>{String(jobs().length)}</MetaTag>}
      >
        <If when={jobs().length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {zh() ? "当前暂无关联算力作业。" : "No compute jobs for this project."}
          </Text>
        </If>
        <If when={jobs().length > 0}>
          <View style={{ gap: 8 }}>
            <Each of={jobs()} key={(j) => j.id}>
              {(job) => {
                const matchedHost = () => hostById(job().hostId);
                const payload = () => buildJobTroubleshootPayload(job(), matchedHost());
                return (
                  <View
                    testID={`inspector-compute-job-${job().id}`}
                    style={{
                      ...surfaceProps("card"),
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: job().state === "failed" ? palette().destructive : palette().border,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {job().name}
                      </Text>
                      <StatusChip tone={jobTone(job().state)}>{jobStateLabel(job().state, zh())}</StatusChip>
                    </View>
                    <Text style={{ fontSize: 10, fontFamily: "monospace", color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {[matchedHost()?.label || job().hostId, job().id, job().elapsed, job().exitCode !== undefined ? `exit ${job().exitCode}` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    <If when={Boolean(job().logSnippet?.trim())}>
                      <View
                        testID={`inspector-job-log-${job().id}`}
                        style={{
                          borderRadius: RADIUS.tag,
                          backgroundColor: palette().surfaceSubtle,
                          borderWidth: 1,
                          borderColor: palette().border,
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            lineHeight: 15,
                            fontFamily: "monospace",
                            color: job().state === "failed" ? palette().destructive : palette().inkMuted,
                            numberOfLines: 4,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {payload().logTail}
                        </Text>
                      </View>
                    </If>
                    <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                      <V2Button
                        testID={`inspector-job-troubleshoot-${job().id}`}
                        variant={job().state === "failed" ? "secondary" : "ghost"}
                        size="xs"
                        onPress={() => props.onSendJobToAssistant?.(payload())}
                      >
                        {zh() ? "发给分析助手排错" : "Send to Analysis Assistant"}
                      </V2Button>
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </CardFrame>

      <If when={hiddenUnscopedCount() > 0}>
        <View
          testID="inspector-compute-unscoped-hint"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 8,
            paddingVertical: 4,
            gap: 6,
          }}
        >
          <Text style={{ flex: 1, fontSize: 10.5, color: palette().inkSubtle }}>
            {zh()
              ? `另有 ${hiddenUnscopedCount()} 个未归属任务已隐藏`
              : `${hiddenUnscopedCount()} unscoped job(s) hidden`}
          </Text>
          <If when={Boolean(props.onOpenGlobalCompute)}>
            <V2Button
              testID="inspector-compute-open-global"
              variant="ghost"
              size="xs"
              onPress={() => props.onOpenGlobalCompute?.()}
            >
              {zh() ? "全局算力" : "Global Compute"}
            </V2Button>
          </If>
        </View>
      </If>
    </View>
  );
}
