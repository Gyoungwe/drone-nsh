import type { DataTableSort } from "nsh/base";
import type { ComputeJob } from "../../client";
import type { StatusTone } from "../../primitives";
import { opsT } from "./strings";

const JOB_STATE_ORDER: Record<ComputeJob["state"], number> = {
  running: 0,
  queued: 1,
  failed: 2,
  cancelled: 3,
  succeeded: 4,
};

export function jobStateDisplay(state: ComputeJob["state"]): [StatusTone, string] {
  switch (state) {
    case "running": return ["working", opsT("jobStateRunning")];
    case "succeeded": return ["ok", opsT("jobStateSucceeded")];
    case "failed": return ["err", opsT("jobStateFailed")];
    case "cancelled": return ["warn", opsT("jobStateCancelled")];
    default: return ["idle", opsT("jobStateQueued")];
  }
}

/** Deterministic multi-column sorter for ComputeTab's native `<DataTable>`. */
export function sortComputeJobs(
  jobs: readonly ComputeJob[],
  sort: DataTableSort | null,
  hostNameMap: Record<string, string>,
): ComputeJob[] {
  if (!sort) return [...jobs];
  const sign = sort.direction === "ascending" ? 1 : -1;
  return [...jobs].sort((a, b) => {
    switch (sort.key) {
      case "state":
        return ((JOB_STATE_ORDER[a.state] ?? 9) - (JOB_STATE_ORDER[b.state] ?? 9)) * sign;
      case "host": {
        const ha = hostNameMap[a.hostId] ?? a.hostId;
        const hb = hostNameMap[b.hostId] ?? b.hostId;
        return ha.localeCompare(hb) * sign;
      }
      case "elapsed": {
        const ta = a.started ?? 0;
        const tb = b.started ?? 0;
        if (ta !== tb) return (ta - tb) * sign;
        return (a.elapsed ?? "").localeCompare(b.elapsed ?? "") * sign;
      }
      case "title":
      default:
        return a.name.localeCompare(b.name) * sign;
    }
  });
}

export interface HostTestResult {
  direct?: boolean;
  ok: boolean;
  latencyMs: number;
  message: string;
}
