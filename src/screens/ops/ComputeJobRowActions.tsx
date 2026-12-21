import { Text, View } from "nsh";
import type { ComputeHost, ComputeJob, DroneClient } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { DirectTask } from "./DirectTask";
import { opsT } from "./strings";
import { TaskCard } from "./TaskCard";

export type ComputeJobFilter = "all" | "active" | "finished";

export interface ComputeJobsSectionProps {
  readonly jobs: readonly ComputeJob[];
  readonly ops: DroneClient["ops"];
  readonly hostNameMap: Record<string, string>;
  readonly defaultDirectHost?: ComputeHost;
  readonly jobFilter: ComputeJobFilter;
  readonly onJobFilterChange: (next: ComputeJobFilter) => void;
  readonly canClearFinished: boolean;
  readonly clearingFinished: boolean;
  readonly finishedJobCount: number;
  readonly onClearFinished: () => void;
  readonly openJobIds: Record<string, boolean>;
  readonly onToggleJob: (jobId: string, next: boolean) => void;
  readonly onCancelJob?: (jobId: string) => Promise<ComputeJob | void> | void;
  readonly canDeleteJob: boolean;
  readonly deletingJobId: string | null;
  readonly onDeleteJob: (jobId: string) => Promise<void>;
  readonly onInspectJobLog?: (job: ComputeJob, logText: string, result?: boolean) => void;
}

const ROW_STYLE = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  justifyContent: "space-between" as const,
  gap: 8,
  flexWrap: "wrap" as const,
};

export function ComputeJobsSection(props: ComputeJobsSectionProps) {
  const zh = () => language() === "zh";

  return (
    <View testID="ops-compute-jobs-card" style={{ gap: 10 }}>
      <View
        style={{
          ...ROW_STYLE,
          paddingBottom: 6,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {opsT("computeJobsHeading")}
          </Text>
          <View style={{ flexDirection: "row", gap: 4 }}>
            <Each of={["all", "active", "finished"] as const} key={(f) => f}>
              {(f) => (
                <V2Button
                  testID={`ops-jobs-filter-${f()}`}
                  size="xs"
                  variant={props.jobFilter === f() ? "primary" : "ghost"}
                  onPress={() => props.onJobFilterChange(f())}
                >
                  {zh()
                    ? { all: "全部", active: "运行中", finished: "已结束" }[f()]
                    : { all: "All", active: "Active", finished: "Finished" }[f()]}
                </V2Button>
              )}
            </Each>
          </View>
        </View>

        {/* Right actions: Clear finished + Direct Task */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <If when={props.canClearFinished}>
            <V2Button
              testID="ops-jobs-clear-finished-btn"
              variant="secondary"
              size="xs"
              busy={props.clearingFinished}
              disabled={props.clearingFinished || props.finishedJobCount === 0}
              onPress={props.onClearFinished}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <UiIcon name="trash-2" size={12} color={palette().inkMuted} />
                <Text style={{ fontSize: 12, color: palette().ink }}>
                  {zh() ? "清空已结束" : "Clear finished"}
                </Text>
              </View>
            </V2Button>
          </If>
          <If when={props.defaultDirectHost !== undefined}>
            <DirectTask
              hostId={props.defaultDirectHost!.id}
              hostLabel={props.defaultDirectHost!.label}
              ops={props.ops}
              testID="ops-direct-task-topbar-btn"
              buttonLabel={zh() ? "+ 新建直连任务" : "+ New Direct Task"}
            />
          </If>
        </View>
      </View>

      <If when={props.jobs.length === 0}>
        <View
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 16,
          }}
        >
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {opsT("computeEmptyJobs")}
          </Text>
        </View>
      </If>

      <If when={props.jobs.length > 0}>
        <View
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <Each of={props.jobs} key={(job) => job.id}>
            {(job, idx) => (
              <TaskCard
                job={job()}
                ops={props.ops}
                hostLabel={props.hostNameMap[job().hostId]}
                flat={true}
                divided={idx() > 0}
                open={Boolean(props.openJobIds[job().id])}
                onToggle={(next) => props.onToggleJob(job().id, next)}
                cancel={(id) => props.onCancelJob?.(id)}
                onDelete={props.canDeleteJob ? props.onDeleteJob : undefined}
                deleting={props.deletingJobId === job().id}
                result={props.onInspectJobLog}
              />
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
