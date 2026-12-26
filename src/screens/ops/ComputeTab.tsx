import { signal, View } from "nsh";
import type { ComputeHost, ComputeJob, DroneClient, ProjectSpace, SessionSummary } from "../../client";
import { InlineBanner } from "../../primitives";
import { SPACE } from "../../theme";
import { sortComputeJobs, type HostTestResult } from "./compute-sort";
import { ComputeHostsSection } from "./ComputeHostsSection";
import { ComputeJobsSection } from "./ComputeJobsSection";

export { sortComputeJobs, type HostTestResult };

export interface ComputeTabProps {
  hosts: readonly ComputeHost[];
  jobs: readonly ComputeJob[];
  stageWidth?: number;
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

/**
 * Focused SSH/Slurm Compute & Jobs tab (Paper Light):
 * Flat single-layer hairline lists, friendly host labels on jobs,
 * always-available Direct Task creation, and full inline host edit/delete with error handling.
 */
export function ComputeTab(props: ComputeTabProps) {
  const errorBanner = signal<string | null>(null);
  const noticeBanner = signal<string | null>(null);

  return (
    <View testID="ops-compute-tab" style={{ gap: SPACE.lg }}>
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

      <ComputeHostsSection
        hosts={props.hosts}
        ops={props.ops}
        activeSessionId={props.activeSessionId}
        projectDir={props.projectDir}
        onAddHost={props.onAddHost}
        onUpdateHost={props.onUpdateHost}
        onDeleteHost={props.onDeleteHost}
        onError={(msg) => errorBanner.set(msg)}
        onNotice={(msg) => noticeBanner.set(msg)}
      />

      <ComputeJobsSection
        hosts={props.hosts}
        jobs={props.jobs}
        stageWidth={props.stageWidth}
        projectDir={props.projectDir}
        sessions={props.sessions}
        projects={props.projects}
        activeSessionId={props.activeSessionId}
        ops={props.ops}
        onCancelJob={props.onCancelJob}
        onDeleteJob={props.onDeleteJob}
        onClearFinishedJobs={props.onClearFinishedJobs}
        onInspectJobLog={props.onInspectJobLog}
        onError={(msg) => errorBanner.set(msg)}
        onNotice={(msg) => noticeBanner.set(msg)}
      />
    </View>
  );
}
