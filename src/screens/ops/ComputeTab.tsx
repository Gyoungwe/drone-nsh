import { actionError } from "../../i18n/feedback";
import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ComputeHost, ComputeJob, DroneClient } from "../../client";
import { language } from "../../i18n";
import { DirectTask } from "./DirectTask";
import { HorizonStreamBar } from "../../motion";
import {
  InlineBanner,
  EditorialModal,
  MetaTag,
  Segmented,
  StatusChip,
  V2Button,
  type StatusTone,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { opsT } from "./strings";

export interface HostTestResult {
  direct?: boolean;
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface ComputeTabProps {
  hosts: readonly ComputeHost[];
  jobs: readonly ComputeJob[];
  onAddHost?: (input: {
    label: string;
    address: string;
    scheduler: "slurm" | "ssh";
  }) => Promise<ComputeHost | void> | void;
  ops: DroneClient["ops"];
  onCancelJob?: (jobId: string) => Promise<ComputeJob | void> | void;
  onGetJobLog?: (jobId: string) => Promise<string>;
  onInspectJobLog?: (job: ComputeJob, logText: string, result?: boolean) => void;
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

/**
 * Focused SSH/Slurm Compute tab (Paper & Ink):
 * Deliberately omits noisy CPU%/MEM% charts to highlight host availability,
 * connection checks, execution commands, live progress, logs, and cancellation.
 */
export function ComputeTab(props: ComputeTabProps) {
  const showAddHost = signal(false);
  const hostLabelDraft = signal("");
  const hostAddressDraft = signal("");
  const hostSchedulerDraft = signal<"slurm" | "ssh">("slurm");

  const testingHostId = signal<string | null>(null);
  const hostTestResults = signal<Record<string, HostTestResult>>({});

  const expandedLogJobId = signal<string | null>(null);
  const jobLogs = signal<Record<string, string>>({});

  const hostLabelFor = (hostId: string): string =>
    props.hosts.find((h) => h.id === hostId)?.label ?? "—";

  const handleAddHost = () => {
    const label = hostLabelDraft().trim();
    const address = hostAddressDraft().trim();
    if (!label || !address) return;
    void Promise.resolve(
      props.onAddHost?.({
        label,
        address,
        scheduler: hostSchedulerDraft(),
      }),
    ).then(() => {
      hostLabelDraft.set("");
      hostAddressDraft.set("");
      showAddHost.set(false);
    });
  };

  const trust = signal<{ id: string; address: string; fingerprint: string } | null>(null);
  const zh = () => language() === "zh";
  const handleTestHost = (hostId: string, fingerprint?: string) => {
    testingHostId.set(hostId);
    void props.ops.testHost(hostId, fingerprint)
      .then((res) => {
        if (res.fingerprint) {
          trust.set({ id: hostId, address: res.address ?? hostId, fingerprint: res.fingerprint });
          return;
        }
        const message = res.changed ? (zh() ? "主机指纹已变更，已拒绝连接。" : "Host key changed. Connection blocked.") :
          res.ok ? opsT("computeOnline") : opsT("computeOffline");
        hostTestResults.set({ ...hostTestResults(), [hostId]: { ...res, message } });
      })
      .catch((err: unknown) => {
        hostTestResults.set({
          ...hostTestResults(),
          [hostId]: {
            ok: false,
            latencyMs: 0,
            message: actionError(err, "请检查主机地址和访问权限。", "Check the host address and access permissions."),
          },
        });
      })
      .finally(() => {
        if (testingHostId() === hostId) testingHostId.set(null);
      });
  };

  const handleInspectLog = (job: ComputeJob, result = false) => {
    if (expandedLogJobId() === job.id && !props.onInspectJobLog) {
      expandedLogJobId.set(null);
      return;
    }
    const loader = result ? props.ops.getJobResult(job.id) : props.onGetJobLog
      ? props.onGetJobLog(job.id)
      : Promise.resolve(job.logSnippet ?? job.name);
    void loader.then((logText) => {
      jobLogs.set({ ...jobLogs(), [job.id]: logText });
      if (props.onInspectJobLog) {
        props.onInspectJobLog(job, logText, result);
        return;
      }
      expandedLogJobId.set(job.id);
    }).catch(() => {
      jobLogs.set({ ...jobLogs(), [job.id]: zh() ? "读取失败，请检查文件路径和主机连接。" : "Check the file path and host connection." });
      expandedLogJobId.set(job.id);
    });
  };

  const rowStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 8,
  };

  const sectionCardStyle = () => ({
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    borderColor: palette().border,
    backgroundColor: palette().surface,
    padding: 14,
    gap: 10,
  });

  const itemCardStyle = () => ({
    borderRadius: RADIUS.overlay,
    borderWidth: 1,
    borderColor: palette().border,
    backgroundColor: palette().canvas,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 7,
  });

  const inputStyle = () => ({
    height: 32,
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    borderColor: palette().borderStrong,
    backgroundColor: palette().surface,
    color: palette().ink,
    fontSize: 12,
  });

  return (
    <View testID="ops-compute-tab" style={{ gap: 14 }}>
      <EditorialModal open={!!trust()} title={zh() ? "确认主机指纹" : "Verify host key"}
        subtitle={trust()?.address} onClose={() => trust.set(null)}
        actions={[
          { id: "reject", label: zh() ? "取消" : "Cancel", onPress: () => trust.set(null) },
          { id: "pin", label: zh() ? "信任并保存" : "Trust and save", variant: "primary", onPress: () => {
            const pending = trust();
            trust.set(null);
            if (pending) handleTestHost(pending.id, pending.fingerprint);
          } },
        ]}>
        <View style={{ gap: 12 }}>
          <Text style={{ color: palette().ink }}>{zh() ? "请与管理员核对指纹。保存后，指纹变更将阻止连接。" : "Check the fingerprint with your administrator. A changed key will block connections."}</Text>
          <Text style={{ fontFamily: "monospace", fontSize: 12, color: palette().ink }}>{trust()?.fingerprint ?? ""}</Text>
        </View>
      </EditorialModal>
      {/* Card 1: Compute Hosts (No CPU%/MEM% charts!) */}
      <View testID="ops-compute-hosts-card" style={sectionCardStyle()}>
        <View style={rowStyle}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
            {opsT("computeHostsHeading")}
          </Text>
          <V2Button
            testID="ops-host-add-toggle"
            variant="secondary"
            size="xs"
            onPress={() => showAddHost.set(!showAddHost())}
          >
            {opsT("computeAddHostButton")}
          </V2Button>
        </View>

        <If when={showAddHost()}>
          <View
            testID="ops-host-add-form"
            style={{
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().borderStrong,
              backgroundColor: palette().canvas,
              padding: 10,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
              {opsT("computeAddHostTitle")}
            </Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Input
                testID="ops-host-label-input"
                value={hostLabelDraft()}
                placeholder={opsT("computeHostLabelPlaceholder")}
                onChange={(e) => hostLabelDraft.set(e.value)}
                style={{ ...inputStyle(), flex: 1, minWidth: 160 }}
              />
              <Input
                testID="ops-host-address-input"
                value={hostAddressDraft()}
                placeholder={opsT("computeHostAddressPlaceholder")}
                onChange={(e) => hostAddressDraft.set(e.value)}
                onSubmit={handleAddHost}
                style={{ ...inputStyle(), flex: 1, minWidth: 160, fontFamily: "monospace" }}
              />
            </View>
            <View style={rowStyle}>
              <Segmented<"slurm" | "ssh">
                testID="ops-host-scheduler-seg"
                label={opsT("computeHostSchedulerLabel")}
                size="sm"
                value={hostSchedulerDraft()}
                options={[
                  { value: "slurm", label: "Slurm" },
                  { value: "ssh", label: "SSH" },
                ]}
                onChange={(v) => hostSchedulerDraft.set(v)}
              />
              <View style={{ flexDirection: "row", gap: 6 }}>
                <V2Button
                  testID="ops-host-add-cancel"
                  variant="ghost"
                  size="xs"
                  onPress={() => showAddHost.set(false)}
                >
                  {opsT("scheduleCancel")}
                </V2Button>
                <V2Button
                  testID="ops-host-add-submit"
                  variant="primary"
                  size="xs"
                  disabled={!hostLabelDraft().trim() || !hostAddressDraft().trim()}
                  onPress={handleAddHost}
                >
                  {opsT("computeHostSubmit")}
                </V2Button>
              </View>
            </View>
          </View>
        </If>

        <If when={props.hosts.length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {opsT("computeEmptyHosts")}
          </Text>
        </If>

        <Each of={props.hosts} key={(h) => h.id}>
          {(host) => {
            const testResult = () => hostTestResults()[host().id] ?? null;
            const isTesting = () => testingHostId() === host().id;

            return (
              <View testID={`ops-host-row-${host().id}`} style={itemCardStyle()}>
                <View style={rowStyle}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                      {host().label}
                    </Text>
                    <MetaTag>{host().scheduler.toUpperCase()}</MetaTag>
                    <Text
                      style={{
                        fontSize: 11,
                        fontFamily: "monospace",
                        color: palette().inkSubtle,
                      }}
                    >
                      {host().address}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <StatusChip tone={host().online ? "ok" : "err"}>
                      {host().online ? opsT("computeOnline") : opsT("computeOffline")}
                    </StatusChip>
                    <V2Button
                      testID={`ops-host-test-${host().id}`}
                      variant="secondary"
                      size="xs"
                      busy={isTesting()}
                      disabled={isTesting()}
                      onPress={() => handleTestHost(host().id)}
                    >
                      {isTesting() ? opsT("computeHostTesting") : opsT("computeHostTest")}
                    </V2Button>
                  </View>
                </View>

                <If when={testResult() !== null}>
                  <InlineBanner
                    testID={`ops-host-test-result-${host().id}`}
                    tone={testResult()?.ok ? "ok" : "err"}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        color: palette().ink,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {`${testResult()?.latencyMs ?? 0} ms · ${testResult()?.message ?? ""}`}
                    </Text>
                  </InlineBanner>
                </If>
                <If when={!!testResult()?.direct}>
                  <DirectTask hostId={host().id} ops={props.ops} />
                </If>
              </View>
            );
          }}
        </Each>
      </View>

      {/* Card 2: Execution Commands & Job Queue */}
      <View testID="ops-compute-jobs-card" style={sectionCardStyle()}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
          {opsT("computeJobsHeading")}
        </Text>
        <If when={props.jobs.length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {opsT("computeEmptyJobs")}
          </Text>
        </If>

        <Each of={props.jobs} key={(j) => j.id}>
          {(job) => {
            const stateInfo = () => mapJobState(job().state);
            const canCancel = () => job().state === "running" || job().state === "queued";
            const isLogExpanded = () => expandedLogJobId() === job().id;
            const currentLog = () => jobLogs()[job().id] ?? job().logSnippet ?? "";

            return (
              <View testID={`ops-job-row-${job().id}`} style={itemCardStyle()}>
                <View style={rowStyle}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        fontFamily: "monospace",
                        color: palette().ink,
                      }}
                    >
                      {job().name}
                    </Text>
                    <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                      {hostLabelFor(job().hostId)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text
                      testID={`ops-job-progress-${job().id}`}
                      style={{
                        fontSize: 11,
                        fontWeight: "600",
                        color: palette().ink,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {formatPct(job().progress)}
                    </Text>
                    <Text
                      style={{
                        fontSize: 11,
                        color: palette().inkSubtle,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {job().elapsed}
                    </Text>
                    <StatusChip tone={stateInfo().tone}>{stateInfo().label}</StatusChip>
                  </View>
                </View>

                {/* Full monospace execution command */}
                <If when={Boolean(job().command)}>
                  <View
                    testID={`ops-job-command-${job().id}`}
                    style={{
                      borderRadius: RADIUS.tag,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      paddingHorizontal: 9,
                      paddingVertical: 6,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontFamily: "monospace",
                        color: palette().inkMuted,
                      }}
                    >
                      {`$ ${job().command ?? ""}`}
                    </Text>
                  </View>
                </If>

                <If when={job().state === "running"}>
                  <HorizonStreamBar
                    testID={`ops-job-stream-${job().id}`}
                    active={true}
                    progress={job().progress}
                  />
                </If>

                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
                  <V2Button
                    testID={`ops-job-log-btn-${job().id}`}
                    variant="secondary"
                    size="xs"
                    onPress={() => handleInspectLog(job())}
                  >
                    {isLogExpanded() ? opsT("computeHideLog") : opsT("computeViewLog")}
                  </V2Button>
                  <If when={!!job().hasResult && job().state === "succeeded"}>
                    <V2Button variant="secondary" size="xs" onPress={() => handleInspectLog(job(), true)}>
                      {zh() ? "取回结果" : "Preview result"}
                    </V2Button>
                  </If>
                  <If when={canCancel()}>
                    <V2Button
                      testID={`ops-job-cancel-btn-${job().id}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => props.onCancelJob?.(job().id)}
                    >
                      {opsT("computeCancelJob")}
                    </V2Button>
                  </If>
                </View>

                {/* Inline monospace log panel */}
                <If when={isLogExpanded()}>
                  <View
                    testID={`ops-job-log-panel-${job().id}`}
                    style={{
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().borderStrong,
                      backgroundColor: palette().surfaceSubtle,
                      padding: 10,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontFamily: "monospace",
                        color: palette().ink,
                      }}
                    >
                      {currentLog()}
                    </Text>
                  </View>
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </View>
  );
}
