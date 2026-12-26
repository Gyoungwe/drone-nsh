import { computed, effect, signal, Text, View } from "nsh";
import { DataTable, type DataTableCell, type DataTableColumn, type DataTableSort } from "nsh/base";
import { partitionJobsByProject } from "../../app/job-project-scope";
import type { ComputeHost, ComputeJob, DroneClient, ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { EmptyState, Segmented, StatusChip, UiIcon, V2Button } from "../../primitives";
import { CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { jobStateDisplay, sortComputeJobs } from "./compute-sort";
import { DirectTask } from "./DirectTask";
import { opsT } from "./strings";
import { TaskCard } from "./TaskCard";

export type ComputeJobFilter = "all" | "active" | "finished";

type JobScopeFilter = "project" | "unscoped" | "all";

/** Stage width threshold below which the compute jobs table switches to compact 3-column layout. */
export const COMPUTE_JOBS_COMPACT_MAX_WIDTH = 640;

/** Build Carbon-aligned columns for ComputeJobsSection (3 columns on <640px, 5 columns on wide). */
export function buildComputeJobColumns(compact: boolean, zh: boolean): DataTableColumn[] {
  if (compact) {
    return [
      { key: "title", title: zh ? "作业" : "Job", width: 220, minWidth: 160, grow: 2.5, sortable: true, resizable: true },
      { key: "state", title: zh ? "状态" : "State", width: 88, minWidth: 76, sortable: true, resizable: true },
      { key: "actions", title: zh ? "操作" : "Actions", width: 120, minWidth: 104, resizable: false, selectable: false },
    ];
  }
  return [
    { key: "title", title: zh ? "作业" : "Job", width: 200, minWidth: 140, grow: 2, sortable: true, resizable: true },
    { key: "host", title: zh ? "主机" : "Host", width: 150, minWidth: 100, grow: 1, sortable: true, resizable: true },
    { key: "state", title: zh ? "状态" : "State", width: 92, minWidth: 80, sortable: true, resizable: true },
    { key: "elapsed", title: zh ? "耗时" : "Time", width: 78, minWidth: 64, align: "end", sortable: true, resizable: true },
    { key: "actions", title: zh ? "操作" : "Actions", width: 148, minWidth: 120, resizable: false, selectable: false },
  ];
}

export interface ComputeJobsSectionProps {
  readonly hosts: readonly ComputeHost[];
  readonly jobs: readonly ComputeJob[];
  readonly stageWidth?: number;
  readonly projectDir?: string;
  readonly sessions?: readonly SessionSummary[];
  readonly projects?: readonly ProjectSpace[];
  readonly activeSessionId?: string | null;
  readonly ops: DroneClient["ops"];
  readonly onCancelJob?: (jobId: string) => Promise<ComputeJob | void> | void;
  readonly onDeleteJob?: (jobId: string) => Promise<{ deleted: boolean; id: string } | void> | void;
  readonly onClearFinishedJobs?: () => Promise<{ deletedCount: number; deletedIds: readonly string[] } | void> | void;
  readonly onInspectJobLog?: (job: ComputeJob, logText: string, result?: boolean) => void;
  readonly onError: (message: string | null) => void;
  readonly onNotice: (message: string | null) => void;
}

export function ComputeJobsSection(props: ComputeJobsSectionProps) {
  let alive = true;
  effect(() => () => {
    alive = false;
  });
  const zh = () => language() === "zh";

  const openJobIds = signal<Record<string, boolean>>({});
  const jobFilter = signal<ComputeJobFilter>("all");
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
    props.onError(null);
    props.onNotice(null);
    deletingJobId.set(jobId);
    try {
      if (props.onDeleteJob) await props.onDeleteJob(jobId);
      else if (props.ops.deleteJob) await props.ops.deleteJob(jobId);
      if (!alive) return;
      props.onNotice(zh() ? "已删除该条作业记录" : "Deleted job record");
    } catch (err: unknown) {
      if (!alive) return;
      props.onError(actionError(err, "删除作业记录失败，运行中或排队中的任务不可删除。", "Failed to delete job record. Active or queued jobs cannot be deleted."));
    } finally {
      if (alive && deletingJobId() === jobId) deletingJobId.set(null);
    }
  };

  const handleClearFinishedJobs = async () => {
    if (clearingFinished() || finishedJobCount() === 0) return;
    props.onError(null);
    props.onNotice(null);
    clearingFinished.set(true);
    try {
      const res = props.onClearFinishedJobs
        ? await props.onClearFinishedJobs()
        : await props.ops.clearFinishedJobs?.();
      if (!alive) return;
      const count = res && typeof res === "object" && "deletedCount" in res ? res.deletedCount : finishedJobCount();
      props.onNotice(zh() ? `已清空 ${count} 条已结束作业记录` : `Cleared ${count} finished job record${count === 1 ? "" : "s"}`);
    } catch (err: unknown) {
      if (!alive) return;
      props.onError(actionError(err, "清空已结束作业失败，请检查宿主连接后重试。", "Failed to clear finished jobs. Check the host connection and retry."));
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

  const isCompactTable = () =>
    typeof props.stageWidth === "number" &&
    Number.isFinite(props.stageWidth) &&
    props.stageWidth < COMPUTE_JOBS_COMPACT_MAX_WIDTH;

  const jobColumns = (): DataTableColumn[] => buildComputeJobColumns(isCompactTable(), zh());

  return (
    <View testID="ops-compute-jobs-card" style={{ gap: SPACE.md }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          flexWrap: "wrap",
          minHeight: CARBON_DENSITY.short.toolbar,
          paddingBottom: SPACE.sm,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, fontWeight: "600", color: palette().ink }}>
            {opsT("computeJobsHeading")}
          </Text>
          <Segmented<JobScopeFilter>
            testID="ops-jobs-scope-bar"
            label={zh() ? "作业范围" : "Job scope"}
            size="md"
            value={jobScope()}
            onChange={(s) => { openJobIds.set({}); jobScope.set(s); }}
            options={[
              { value: "project", label: zh() ? "当前项目" : "Project", disabled: !hasProject(), testID: "ops-jobs-scope-project" },
              { value: "unscoped", label: zh() ? "未归属" : "Unscoped", testID: "ops-jobs-scope-unscoped" },
              { value: "all", label: zh() ? "全部" : "All", testID: "ops-jobs-scope-all" },
            ]}
          />
          <Segmented<ComputeJobFilter>
            testID="ops-jobs-filter-bar"
            label={zh() ? "作业状态" : "Job status"}
            size="md"
            value={jobFilter()}
            onChange={(f) => jobFilter.set(f)}
            options={[
              { value: "all", label: zh() ? "全部" : "All", testID: "ops-jobs-filter-all" },
              { value: "active", label: zh() ? "运行中" : "Active", testID: "ops-jobs-filter-active" },
              { value: "finished", label: zh() ? "已结束" : "Finished", testID: "ops-jobs-filter-finished" },
            ]}
          />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
          <If when={canClearFinished()}>
            <V2Button
              testID="ops-jobs-clear-finished-btn"
              variant="secondary"
              size="xs"
              busy={clearingFinished()}
              disabled={clearingFinished() || finishedJobCount() === 0}
              onPress={() => void handleClearFinishedJobs()}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                <UiIcon name="trash-2" size={12} color={palette().inkMuted} />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{zh() ? "清空已结束" : "Clear finished"}</Text>
              </View>
            </V2Button>
          </If>
          <If when={defaultDirectHost() !== undefined}>
            <DirectTask
              hostId={defaultDirectHost()!.id}
              hostLabel={defaultDirectHost()!.label}
              ops={props.ops}
              sessionId={props.activeSessionId}
              projectDir={props.projectDir}
              testID="ops-direct-task-topbar-btn"
              buttonLabel={zh() ? "+ 新建直连任务" : "+ New Direct Task"}
            />
          </If>
        </View>
      </View>

      <If when={sortedJobs().length === 0}>
        <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
          <EmptyState density="compact" title={opsT("computeEmptyJobs")} />
        </View>
      </If>

      <If when={sortedJobs().length > 0}>
        <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, overflow: "hidden" }}>
          <DataTable<ComputeJob>
            testID="ops-compute-jobs-table"
            columns={jobColumns()}
            data={sortedJobs()}
            rowHeight={CARBON_DENSITY.medium.row}
            headerHeight={CARBON_DENSITY.medium.header}
            stripe={false}
            resizableColumns={true}
            rowSelectable={true}
            columnSelectable={false}
            sort={jobSort()}
            onSortChange={(e) => jobSort.set(e.sort)}
            style={{ height: Math.min(360, CARBON_DENSITY.medium.header + sortedJobs().length * CARBON_DENSITY.medium.row) }}
            renderCell={(cell: DataTableCell) => {
              const job = sortedJobs()[cell.row];
              if (!job) return <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{cell.text}</Text>;
              const isActive = job.state === "running" || job.state === "queued";
              const isOpen = () => Boolean(openJobIds()[job.id]);
              const friendlyHost = job.hostId === "local" ? (zh() ? "本机" : "Local") : (hostNameMap()[job.hostId] || job.hostId);
              if (cell.key === "title") {
                return (
                  <View testID={`ops-job-row-${job.id}`} style={{ flex: 1, justifyContent: "center", paddingHorizontal: SPACE.mdOptical, gap: SPACE.xxs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{job.name}</Text>
                    <If
                      when={isCompactTable()}
                      else={
                        <If when={Boolean(job.command)}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{job.command ?? ""}</Text>
                        </If>
                      }
                    >
                      <Text
                        testID={`ops-job-compact-meta-${job.id}`}
                        style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}
                      >
                        {`${friendlyHost} · ${job.elapsed}`}
                      </Text>
                    </If>
                  </View>
                );
              }
              if (cell.key === "host") {
                return (
                  <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: SPACE.sm }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>{friendlyHost}</Text>
                  </View>
                );
              }
              if (cell.key === "state") {
                const [tone, label] = jobStateDisplay(job.state);
                return (
                  <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: SPACE.smOptical }}>
                    <StatusChip tone={tone}>{label}</StatusChip>
                  </View>
                );
              }
              if (cell.key === "elapsed") {
                return (
                  <View style={{ flex: 1, justifyContent: "center", alignItems: "flex-end", paddingHorizontal: SPACE.sm }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{job.elapsed}</Text>
                  </View>
                );
              }
              return (
                <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.xs, paddingHorizontal: SPACE.sm }}>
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
  );
}
