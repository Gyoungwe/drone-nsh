import type { SubagentHandoffSnapshot } from "../../client";
import type { StatusTone } from "../../primitives";
import { ct } from "./strings";

export function handoffStatusTone(status: SubagentHandoffSnapshot["status"], verdict?: string): StatusTone {
  switch (status) {
    case "running":
      return "working";
    case "completed":
      return verdict && verdict !== "pass" ? "warn" : "ok";
    case "blocked":
      return "warn";
    case "failed":
      return "err";
  }
}

export function handoffStatusLabel(status: SubagentHandoffSnapshot["status"]): string {
  switch (status) {
    case "running":
      return ct("conv.subagentStatusRunning");
    case "completed":
      return ct("conv.subagentStatusCompleted");
    case "blocked":
      return ct("conv.subagentStatusBlocked");
    case "failed":
      return ct("conv.subagentStatusFailed");
  }
}
