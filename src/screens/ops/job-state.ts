import type { ComputeJob } from "../../client";
import type { StatusTone } from "../../primitives";
import { opsT } from "./strings";

export function mapJobState(state: ComputeJob["state"]): { tone: StatusTone; label: string } {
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
