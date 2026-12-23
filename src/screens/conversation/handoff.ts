import type { SubagentHandoffSnapshot } from "../../client";
import type { StatusTone } from "../../primitives";
import { assistantTheme, type InsectId } from "../../theme";
import { ct } from "./strings";

/** Resolves an assistant theme entry from an optional insect ID with an explicit fallback. */
export function resolveInsect(botId?: InsectId, fallback: InsectId = "dragonfly") {
  return assistantTheme(botId ?? fallback);
}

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
