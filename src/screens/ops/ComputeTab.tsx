import { partitionJobsByProject } from "../../app/job-project-scope";
import { fieldStyle } from "../../primitives/fields";
import { actionError } from "../../i18n/feedback";
import { computed, effect, signal, Text, View } from "nsh";
import { DataTable, Input, type DataTableCell, type DataTableColumn, type DataTableSort } from "nsh/base";
import type { ComputeHost, ComputeJob, DroneClient, ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { DirectTask } from "./DirectTask";
import { type ComputeJobFilter } from "./ComputeJobRowActions";
import { TaskCard } from "./TaskCard";
import {
  InlineBanner,
  EditorialModal,
  MetaTag,
  Segmented,
  StatusChip,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { jobStateDisplay, sortComputeJobs, type HostTestResult } from "./compute-sort";
import { opsT } from "./strings";

export { sortComputeJobs, type HostTestResult };

export interface ComputeTabProps {
  hosts: readonly ComputeHost[];
  jobs: readonly ComputeJob[];
  projectDir?: string;
  sessions?: readonly SessionSummary[];
  projects?: readonly ProjectSpace[];
  activeSessionId?: string | null;
  onAddHost?: (input: { label: string; address: string; scheduler: "slurm" | "ssh" }) => Promise<ComputeHost | void> | void;
  onUpdateHost?: (hostId: string, patch: { label?: string; address?: string; scheduler?: "slurm" | "ssh" }) => Promise<ComputeHost | void> | void;
  onDeleteHost?: (hostId: string) => Promise<void> | void;
  ops: DroneClient["ops"];
  onCancelJob?: (jobId: string) => Promise<ComputeJob | void> | void;
  onDeleteJob?: (jobId: string) => Promise<{ deleted: boolean; id: string } | void> | void;
  onClearFinishedJobs?: () => Promise<{ deletedCount: number; deletedIds: readonly string[] } | void> | void;
  onGetJobLog?: (jobId: string) => Promise<string>;
  onInspectJobLog?: (job: ComputeJob, logText: string, result?: boolean) => void;
}
type JobFilter = ComputeJobFilter;
type JobScopeFilter = "project" | "unscoped" | "all";

/**
 * Focused SSH/Slurm Compute & Jobs tab (Paper Light):
 * Flat single-layer hairline lists (zero triple-nested cards), friendly host labels on jobs,
 * always-available Direct Task creation, and full inline host edit/delete with error handling.
 */
export function ComputeTab(props: ComputeTabProps) {
  let alive = true;
  effect(() => () => {
    alive = false;
  });
  const zh = () => language() === "zh";

  const showAddHost = signal(false);
  const hostLabelDraft = signal("");
  const hostAddressDraft = signal("");
  const hostSchedulerDraft = signal<"slurm" | "ssh">("slurm");
  const addingHost = signal(false);

  const editingHostId = signal<string | null>(null);
  const editHostLabel = signal("");
  const editHostAddress = signal("");
  const editHostScheduler = signal<"slurm" | "ssh">("slurm");
  const savingHostId = signal<string | null>(null);

  const confirmingDeleteHostId = signal<string | null>(null);
  const deletingHostId = signal<string | null>(null);

  const testingHostId = signal<string | null>(null);
  const hostTestResults = signal<Record<string, HostTestResult>>({});
  const openJobIds = signal<Record<string, boolean>>({});
  const jobFilter = signal<JobFilter>("all");
  const hasProject = () => Boolean(props.projectDir?.trim());
  const jobScope = signal<JobScopeFilter>("project");
  const jobSort = signal<DataTableSort | null>(null);
  const deletingJobId = signal<string | null>(null);
  const clearingFinished = signal(false);
  let lastProjectKey = props.projectDir?.trim() ?? "";
  effect(() => {
    const key = props.projectDir?.trim() ?? "";
    if (key === lastProjectKey) return;
    lastProjectKey = key;
    openJobIds.set({});
    jobScope.set("project");
  });
  const scopedJobs = () => {
    if (jobScope() === "project") {
      return hasProject()
        ? partitionJobsByProject(props.jobs, props.projectDir, props.sessions ?? [], props.projects ?? []).current
        : [];
    }
    const part = partitionJobsByProject(props.jobs, props.projectDir, props.sessions ?? [], props.projects ?? []);
    return jobScope() === "unscoped" ? part.unscoped : props.jobs;
  };

  const errorBanner = signal<string | null>(null);
  const noticeBanner = signal<string | null>(null);

  const hostNameMap = (): Record<string, string> => {
    const map: Record<string, string> = {};
    for (const h of props.hosts) map[h.id] = h.label;
    return map;
  };

  const defaultDirectHost = (): ComputeHost | undefined =>
    props.hosts.find((h) => h.scheduler === "ssh" && h.id !== "local") ??
    props.hosts.find((h) => h.id !== "local");

  const finishedJobCount = () =>
    props.jobs.filter((j) => j.state !== "running" && j.state !== "queued").length;

  const canDeleteJob = () => Boolean(props.onDeleteJob || props.ops.deleteJob);
  const canClearFinished = () => Boolean(props.onClearFinishedJobs || props.ops.clearFinishedJobs);

  const handleDeleteJob = async (jobId: string) => {
    if (deletingJobId() || clearingFinished()) return;
    errorBanner.set(null);
    noticeBanner.set(null);
    deletingJobId.set(jobId);
    try {
      if (props.onDeleteJob) {
        await props.onDeleteJob(jobId);
      } else if (props.ops.deleteJob) {
        await props.ops.deleteJob(jobId);
      }
      if (!alive) return;
      noticeBanner.set(zh() ? "已删除该条作业记录" : "Deleted job record");
    } catch (err: unknown) {
      if (!alive) return;
      errorBanner.set(
        actionError(
          err,
          "删除作业记录失败，运行中或排队中的任务不可删除。",
          "Failed to delete job record. Active or queued jobs cannot be deleted.",
        ),
      );
    } finally {
      if (alive && deletingJobId() === jobId) deletingJobId.set(null);
    }
  };

  const handleClearFinishedJobs = async () => {
    if (clearingFinished() || finishedJobCount() === 0) return;
    errorBanner.set(null);
    noticeBanner.set(null);
    clearingFinished.set(true);
    try {
      const res = props.onClearFinishedJobs
        ? await props.onClearFinishedJobs()
        : await props.ops.clearFinishedJobs?.();
      if (!alive) return;
      const count = res && typeof res === "object" && "deletedCount" in res ? res.deletedCount : finishedJobCount();
      noticeBanner.set(
        zh()
          ? `已清空 ${count} 条已结束作业记录`
          : `Cleared ${count} finished job record${count === 1 ? "" : "s"}`,
      );
    } catch (err: unknown) {
      if (!alive) return;
      errorBanner.set(
        actionError(
          err,
          "清空已结束作业失败，请检查宿主连接后重试。",
          "Failed to clear finished jobs. Check the host connection and retry.",
        ),
      );
    } finally {
      if (alive) clearingFinished.set(false);
    }
  };

  const filteredJobs = () => {
    const mode = jobFilter();
    const base = scopedJobs();
    if (mode === "active") return base.filter((j) => j.state === "running" || j.state === "queued");
    if (mode === "finished") return base.filter((j) => j.state !== "running" && j.state !== "queued");
    return base;
  };

  const sortedJobs = computed(() => sortComputeJobs(filteredJobs(), jobSort(), hostNameMap()));
  const expandedJobs = computed(() =>
    jobScope() === "project" && !hasProject() ? [] : sortedJobs().filter((j) => Boolean(openJobIds()[j.id])),
  );
  const jobColumns = (): DataTableColumn[] => [
    { key: "title", title: zh() ? "作业" : "Job", width: 200, minWidth: 140, grow: 2, sortable: true, resizable: true },
    { key: "host", title: zh() ? "主机" : "Host", width: 150, minWidth: 100, grow: 1, sortable: true, resizable: true },
    { key: "state", title: zh() ? "状态" : "State", width: 92, minWidth: 80, sortable: true, resizable: true },
    { key: "elapsed", title: zh() ? "耗时" : "Time", width: 78, minWidth: 64, align: "end", sortable: true, resizable: true },
    { key: "actions", title: zh() ? "操作" : "Actions", width: 148, minWidth: 120, resizable: false, selectable: false },
  ];

  const handleAddHost = () => {
    const label = hostLabelDraft().trim();
    const address = hostAddressDraft().trim();
    if (!label || !address || addingHost()) return;
    errorBanner.set(null); noticeBanner.set(null); addingHost.set(true);
    void Promise.resolve(props.onAddHost?.({ label, address, scheduler: hostSchedulerDraft() }))
      .then(() => {
        if (!alive) return;
        hostLabelDraft.set(""); hostAddressDraft.set(""); showAddHost.set(false);
        noticeBanner.set(zh() ? `已添加算力主机「${label}」` : `Added host "${label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        errorBanner.set(actionError(err, "添加主机失败，请检查主机名称、地址格式与连接状态。", "Could not add host. Check the host label, address format, and connection."));
      })
      .finally(() => { if (alive) addingHost.set(false); });
  };

  const handleStartEditHost = (host: ComputeHost) => {
    editingHostId.set(host.id); editHostLabel.set(host.label); editHostAddress.set(host.address);
    editHostScheduler.set(host.scheduler); confirmingDeleteHostId.set(null); errorBanner.set(null);
  };

  const handleSaveHost = (hostId: string) => {
    const label = editHostLabel().trim();
    const address = editHostAddress().trim();
    if (!label || !address || savingHostId()) return;
    errorBanner.set(null); noticeBanner.set(null); savingHostId.set(hostId);
    void Promise.resolve(props.onUpdateHost?.(hostId, { label, address, scheduler: editHostScheduler() }))
      .then((updated) => {
        if (!alive) return;
        editingHostId.set(null);
        if (updated && updated.id !== hostId && hostTestResults()[hostId]) {
          const next = { ...hostTestResults() }; delete next[hostId]; hostTestResults.set(next);
        }
        noticeBanner.set(zh() ? `已更新主机「${label}」` : `Updated host "${label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        errorBanner.set(actionError(err, "更新主机配置失败，请检查地址格式与连接。", "Failed to update host. Check the address and connection."));
      })
      .finally(() => { if (alive && savingHostId() === hostId) savingHostId.set(null); });
  };

  const handleConfirmDeleteHost = (host: ComputeHost) => {
    if (deletingHostId()) return;
    errorBanner.set(null); noticeBanner.set(null); deletingHostId.set(host.id);
    void Promise.resolve(props.onDeleteHost?.(host.id))
      .then(() => {
        if (!alive) return;
        confirmingDeleteHostId.set(null);
        if (editingHostId() === host.id) editingHostId.set(null);
        if (hostTestResults()[host.id]) {
          const next = { ...hostTestResults() }; delete next[host.id]; hostTestResults.set(next);
        }
        noticeBanner.set(zh() ? `已移除主机「${host.label}」` : `Removed host "${host.label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        errorBanner.set(actionError(err, "移除主机失败，请检查连接后重试。", "Failed to remove host. Check the connection and retry."));
      })
      .finally(() => { if (alive && deletingHostId() === host.id) deletingHostId.set(null); });
  };

  const trust = signal<{ id: string; address: string; fingerprint: string } | null>(null);
  const handleTestHost = (hostId: string, fingerprint?: string) => {
    testingHostId.set(hostId); errorBanner.set(null);
    void props.ops.testHost(hostId, fingerprint)
      .then((res) => {
        if (!alive) return;
        if (res.fingerprint) { trust.set({ id: hostId, address: res.address ?? hostId, fingerprint: res.fingerprint }); return; }
        const message = res.changed
          ? (zh() ? "主机指纹已变更，已拒绝连接。" : "Host key changed. Connection blocked.")
          : (res.ok ? opsT("computeOnline") : opsT("computeOffline"));
        hostTestResults.set({ ...hostTestResults(), [hostId]: { ...res, message } });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        const msg = actionError(err, "请检查主机地址和访问权限。", "Check the host address and access permissions.");
        hostTestResults.set({ ...hostTestResults(), [hostId]: { ok: false, latencyMs: 0, message: msg } });
      })
      .finally(() => { if (alive && testingHostId() === hostId) testingHostId.set(null); });
  };

  const rowStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: 8,
    flexWrap: "wrap" as const,
  };

  return (
    <View testID="ops-compute-tab" style={{ gap: 18 }}>
      <EditorialModal
        open={!!trust()}
        title={zh() ? "确认主机指纹" : "Verify host key"}
        subtitle={trust()?.address}
        onClose={() => trust.set(null)}
        actions={[
          { id: "reject", label: zh() ? "取消" : "Cancel", onPress: () => trust.set(null) },
          {
            id: "pin",
            label: zh() ? "信任并保存" : "Trust and save",
            variant: "primary",
            onPress: () => {
              const pending = trust();
              trust.set(null);
              if (pending) handleTestHost(pending.id, pending.fingerprint);
            },
          },
        ]}
      >
        <View style={{ gap: 12 }}>
          <Text style={{ color: palette().ink }}>
            {zh()
              ? "请与管理员核对指纹。保存后，指纹变更将阻止连接。"
              : "Check the fingerprint with your administrator. A changed key will block connections."}
          </Text>
          <Text style={{ fontFamily: "monospace", fontSize: 12, color: palette().ink }}>
            {trust()?.fingerprint ?? ""}
          </Text>
        </View>
      </EditorialModal>

      <If when={errorBanner() !== null}>
        <InlineBanner testID="ops-compute-error-banner" tone="err">
          {errorBanner() ?? ""}
        </InlineBanner>
      </If>
      <If when={noticeBanner() !== null}>
        <InlineBanner testID="ops-compute-notice-banner" tone="ok">
          {noticeBanner() ?? ""}
        </InlineBanner>
      </If>

      {/* Section 1: Compute Hosts — Flat single-layer hairline list */}
      <View testID="ops-compute-hosts-card" style={{ gap: 10 }}>
        <View
          style={{
            ...rowStyle,
            paddingBottom: 6,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 12, lineHeight: 18, fontWeight: "600", color: palette().ink }}>
              {opsT("computeHostsHeading")}
            </Text>
            <Text
              style={{
                fontSize: 11,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {`${props.hosts.length}`}
            </Text>
          </View>
          <V2Button
            testID="ops-host-add-toggle"
            variant="secondary"
            size="xs"
            onPress={() => {
              showAddHost.set(!showAddHost());
              errorBanner.set(null);
            }}
          >
            {opsT("computeAddHostButton")}
          </V2Button>
        </View>

        <If when={showAddHost()}>
          <View testID="ops-host-add-form" style={{ borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().surface, padding: 12, gap: 9 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{opsT("computeAddHostTitle")}</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Input testID="ops-host-label-input" value={hostLabelDraft()} placeholder={opsT("computeHostLabelPlaceholder")} onChange={(e) => hostLabelDraft.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), flex: 1, minWidth: 160 }} />
              <Input testID="ops-host-address-input" value={hostAddressDraft()} placeholder={opsT("computeHostAddressPlaceholder")} onChange={(e) => hostAddressDraft.set(e.value)} onSubmit={handleAddHost} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), flex: 1, minWidth: 160, fontFamily: "monospace" }} />
            </View>
            <View style={rowStyle}>
              <Segmented<"slurm" | "ssh"> testID="ops-host-scheduler-seg" label={opsT("computeHostSchedulerLabel")} size="sm" value={hostSchedulerDraft()} options={[{ value: "slurm", label: "Slurm" }, { value: "ssh", label: "SSH" }]} onChange={(v) => hostSchedulerDraft.set(v)} />
              <View style={{ flexDirection: "row", gap: 6 }}>
                <V2Button testID="ops-host-add-cancel" variant="ghost" size="xs" onPress={() => showAddHost.set(false)}>{opsT("scheduleCancel")}</V2Button>
                <V2Button testID="ops-host-add-submit" variant="primary" size="xs" busy={addingHost()} disabled={addingHost() || !hostLabelDraft().trim() || !hostAddressDraft().trim()} onPress={handleAddHost}>{opsT("computeHostSubmit")}</V2Button>
              </View>
            </View>
          </View>
        </If>

        <If when={props.hosts.length === 0}>
          <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: 16, gap: 8, alignItems: "flex-start" }}>
            <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("computeEmptyHosts")}</Text>
            <V2Button variant="secondary" size="xs" onPress={() => showAddHost.set(true)}>{opsT("computeAddHostButton")}</V2Button>
          </View>
        </If>

        <If when={props.hosts.length > 0}>
          <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
            <Each of={props.hosts} key={(h) => h.id}>
              {(host, idx) => {
                const testResult = () => hostTestResults()[host().id] ?? null;
                const isTesting = () => testingHostId() === host().id;
                const isEditing = () => editingHostId() === host().id;
                const isConfirmingDelete = () => confirmingDeleteHostId() === host().id;

                return (
                  <View testID={`ops-host-row-${host().id}`} style={{ borderTopWidth: idx() === 0 ? 0 : 1, borderTopColor: palette().border, paddingHorizontal: 14, paddingVertical: 11, gap: 8 }}>
                    <View style={rowStyle}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 200, flexWrap: "wrap" }}>
                        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{host().label}</Text>
                        <MetaTag>{host().scheduler.toUpperCase()}</MetaTag>
                        <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>{host().address}</Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <StatusChip tone={host().online ? "ok" : "err"}>{host().online ? opsT("computeOnline") : opsT("computeOffline")}</StatusChip>
                        <If when={host().scheduler === "ssh" && host().id !== "local"}>
                          <DirectTask hostId={host().id} hostLabel={host().label} ops={props.ops} sessionId={props.activeSessionId} projectDir={props.projectDir} testID={`ops-host-direct-${host().id}`} />
                        </If>
                        <V2Button testID={`ops-host-test-${host().id}`} variant="secondary" size="xs" busy={isTesting()} disabled={isTesting()} onPress={() => handleTestHost(host().id)}>
                          {isTesting() ? opsT("computeHostTesting") : opsT("computeHostTest")}
                        </V2Button>
                        <If when={Boolean(props.onUpdateHost) && host().id !== "local"}>
                          <V2Button testID={`ops-host-edit-${host().id}`} variant="ghost" size="xs" onPress={() => (isEditing() ? editingHostId.set(null) : handleStartEditHost(host()))}>
                            {zh() ? "编辑" : "Edit"}
                          </V2Button>
                        </If>
                        <If when={Boolean(props.onDeleteHost) && host().id !== "local" && !isConfirmingDelete()}>
                          <V2Button testID={`ops-host-delete-${host().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteHostId.set(host().id)}>
                            {zh() ? "删除" : "Remove"}
                          </V2Button>
                        </If>
                        <If when={isConfirmingDelete()}>
                          <View testID={`ops-host-delete-confirm-bar-${host().id}`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <V2Button testID={`ops-host-delete-confirm-${host().id}`} variant="destructive" size="xs" busy={deletingHostId() === host().id} disabled={deletingHostId() === host().id} onPress={() => handleConfirmDeleteHost(host())}>
                              {zh() ? "确认删除" : "Confirm"}
                            </V2Button>
                            <V2Button testID={`ops-host-delete-cancel-${host().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteHostId.set(null)}>
                              {zh() ? "保留" : "Keep"}
                            </V2Button>
                          </View>
                        </If>
                      </View>
                    </View>

                    <If when={isEditing()}>
                      <View testID={`ops-host-edit-form-${host().id}`} style={{ padding: 10, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().canvas, gap: 8 }}>
                        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                          <Input testID={`ops-host-edit-label-${host().id}`} value={editHostLabel()} placeholder={opsT("computeHostLabelPlaceholder")} onChange={(e) => editHostLabel.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 160 }} />
                          <Input testID={`ops-host-edit-address-${host().id}`} value={editHostAddress()} placeholder={opsT("computeHostAddressPlaceholder")} onChange={(e) => editHostAddress.set(e.value)} onSubmit={() => handleSaveHost(host().id)} style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 160, fontFamily: "monospace" }} />
                        </View>
                        <View style={rowStyle}>
                          <Segmented<"slurm" | "ssh"> testID={`ops-host-edit-scheduler-${host().id}`} label={opsT("computeHostSchedulerLabel")} size="sm" value={editHostScheduler()} options={[{ value: "slurm", label: "Slurm" }, { value: "ssh", label: "SSH" }]} onChange={(v) => editHostScheduler.set(v)} />
                          <View style={{ flexDirection: "row", gap: 6 }}>
                            <V2Button testID={`ops-host-edit-cancel-${host().id}`} variant="ghost" size="xs" onPress={() => editingHostId.set(null)}>{opsT("scheduleCancel")}</V2Button>
                            <V2Button testID={`ops-host-edit-save-${host().id}`} variant="primary" size="xs" busy={savingHostId() === host().id} disabled={savingHostId() === host().id || !editHostLabel().trim() || !editHostAddress().trim()} onPress={() => handleSaveHost(host().id)}>{opsT("scheduleSaveTime")}</V2Button>
                          </View>
                        </View>
                      </View>
                    </If>

                    <If when={testResult() !== null}>
                      <InlineBanner testID={`ops-host-test-result-${host().id}`} tone={testResult()?.ok ? "ok" : "err"}>
                        <Text style={{ fontSize: 11, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                          {`${testResult()?.latencyMs ?? 0} ms · ${testResult()?.message ?? ""}`}
                        </Text>
                      </InlineBanner>
                    </If>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </View>

      {/* Section 2: Execution Commands & Job Queue — Native DataTable */}
      <View testID="ops-compute-jobs-card" style={{ gap: 10 }}>
        <View style={{ ...rowStyle, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Text style={{ fontSize: 12, lineHeight: 18, fontWeight: "600", color: palette().ink }}>{opsT("computeJobsHeading")}</Text>
            <View testID="ops-jobs-scope-bar" style={{ flexDirection: "row", gap: 4 }}>
              <Each of={(["project", "unscoped", "all"] as const)} key={(s) => s}>
                {(s) => (
                  <V2Button testID={`ops-jobs-scope-${s()}`} size="xs" variant={jobScope() === s() ? "secondary" : "ghost"} disabled={s() === "project" && !hasProject()} onPress={() => { openJobIds.set({}); jobScope.set(s()); }}>
                    {zh() ? { project: "当前项目", unscoped: "未归属", all: "全部" }[s()] : { project: "Project", unscoped: "Unscoped", all: "All" }[s()]}
                  </V2Button>
                )}
              </Each>
            </View>
            <View style={{ flexDirection: "row", gap: 4 }}>
              <Each of={["all", "active", "finished"] as const} key={(f) => f}>
                {(f) => (
                  <V2Button testID={`ops-jobs-filter-${f()}`} size="xs" variant={jobFilter() === f() ? "primary" : "ghost"} onPress={() => jobFilter.set(f())}>
                    {zh() ? { all: "全部", active: "运行中", finished: "已结束" }[f()] : { all: "All", active: "Active", finished: "Finished" }[f()]}
                  </V2Button>
                )}
              </Each>
            </View>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <If when={canClearFinished()}>
              <V2Button testID="ops-jobs-clear-finished-btn" variant="secondary" size="xs" busy={clearingFinished()} disabled={clearingFinished() || finishedJobCount() === 0} onPress={() => void handleClearFinishedJobs()}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <UiIcon name="trash-2" size={12} color={palette().inkMuted} />
                  <Text style={{ fontSize: 12, color: palette().ink }}>{zh() ? "清空已结束" : "Clear finished"}</Text>
                </View>
              </V2Button>
            </If>
            <If when={defaultDirectHost() !== undefined}>
              <DirectTask hostId={defaultDirectHost()!.id} hostLabel={defaultDirectHost()!.label} ops={props.ops} sessionId={props.activeSessionId} projectDir={props.projectDir} testID="ops-direct-task-topbar-btn" buttonLabel={zh() ? "+ 新建直连任务" : "+ New Direct Task"} />
            </If>
          </View>
        </View>

        <If when={sortedJobs().length === 0}>
          <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: 16 }}>
            <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("computeEmptyJobs")}</Text>
          </View>
        </If>

        <If when={sortedJobs().length > 0}>
          <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, overflow: "hidden" }}>
            <DataTable<ComputeJob>
              testID="ops-compute-jobs-table"
              columns={jobColumns()}
              data={sortedJobs()}
              rowHeight={52}
              headerHeight={32}
              stripe={false}
              resizableColumns={true}
              rowSelectable={true}
              columnSelectable={false}
              sort={jobSort()}
              onSortChange={(e) => jobSort.set(e.sort)}
              style={{ height: Math.min(360, 36 + sortedJobs().length * 52) }}
              renderCell={(cell: DataTableCell) => {
                const job = sortedJobs()[cell.row];
                if (!job) return <Text style={{ fontSize: 12, color: palette().inkMuted }}>{cell.text}</Text>;
                const isActive = job.state === "running" || job.state === "queued";
                const isOpen = () => Boolean(openJobIds()[job.id]);
                const friendlyHost = job.hostId === "local" ? (zh() ? "本机" : "Local") : (hostNameMap()[job.hostId] || job.hostId);
                if (cell.key === "title") {
                  return (
                    <View testID={`ops-job-row-${job.id}`} style={{ flex: 1, justifyContent: "center", paddingHorizontal: 10, gap: 2 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{job.name}</Text>
                      <If when={Boolean(job.command)}>
                        <Text style={{ fontSize: 10.5, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{job.command ?? ""}</Text>
                      </If>
                    </View>
                  );
                }
                if (cell.key === "host") {
                  return (
                    <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 8 }}>
                      <Text style={{ fontSize: 11.5, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>{friendlyHost}</Text>
                    </View>
                  );
                }
                if (cell.key === "state") {
                  const [tone, label] = jobStateDisplay(job.state);
                  return (
                    <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 6 }}>
                      <StatusChip tone={tone}>{label}</StatusChip>
                    </View>
                  );
                }
                if (cell.key === "elapsed") {
                  return (
                    <View style={{ flex: 1, justifyContent: "center", alignItems: "flex-end", paddingHorizontal: 8 }}>
                      <Text style={{ fontSize: 11.5, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{job.elapsed}</Text>
                    </View>
                  );
                }
                return (
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, paddingHorizontal: 8 }}>
                    <V2Button
                      testID={isOpen() ? `ops-job-table-hide-${job.id}` : `ops-job-log-btn-${job.id}`}
                      variant={isOpen() ? "secondary" : "ghost"}
                      size="xs"
                      onPress={() => openJobIds.update((map) => ({ ...map, [job.id]: !isOpen() }))}
                    >
                      {isOpen() ? (zh() ? "收起" : "Hide") : (zh() ? "日志" : "Log")}
                    </V2Button>
                    <If when={!isActive && canDeleteJob()}>
                      <V2Button
                        testID={isOpen() ? `ops-job-table-delete-${job.id}` : `ops-job-delete-btn-${job.id}`}
                        variant="ghost"
                        size="xs"
                        busy={deletingJobId() === job.id}
                        disabled={deletingJobId() === job.id}
                        onPress={() => void handleDeleteJob(job.id)}
                      >
                        {zh() ? "删除" : "Delete"}
                      </V2Button>
                    </If>
                  </View>
                );
              }}
            />
          </View>
        </If>

        <If when={expandedJobs().length > 0}>
          <View style={{ gap: 8 }}>
            <Each of={expandedJobs()} key={(j) => j.id}>
              {(job) => (
                <TaskCard
                  job={job()}
                  ops={props.ops}
                  projectDir={jobScope() === "project" ? props.projectDir : undefined}
                  hostLabel={hostNameMap()[job().hostId]}
                  open={true}
                  onToggle={(next) => openJobIds.update((map) => ({ ...map, [job().id]: next }))}
                  cancel={(id) => props.onCancelJob?.(id)}
                  onDelete={canDeleteJob() ? handleDeleteJob : undefined}
                  deleting={deletingJobId() === job().id}
                  result={props.onInspectJobLog}
                />
              )}
            </Each>
          </View>
        </If>
      </View>
    </View>
  );
}
