import type { SlashCommandInfo } from "../../client";

export const SWARM_SLASH_COMMAND_NAME = "swarm";

export function createFallbackSwarmSlashCommand(isZh: boolean): SlashCommandInfo {
  return {
    name: SWARM_SLASH_COMMAND_NAME,
    description: isZh
      ? "启动多 Bot 科研 Swarm 协作并拆解确定性工单"
      : "Launch a multi-bot research Swarm with a deterministic ticket ledger",
    source: "builtin",
    argumentHint: isZh ? "<研究目标>" : "<research goal>",
  };
}

/**
 * Ensures `/swarm` is always pinned first in the builtin slash-command list
 * (even during cold start or offline preview when backend commands haven't
 * arrived yet), deduplicates against backend entries, and guarantees a
 * non-empty `argumentHint` so selecting `/swarm` inserts `"/swarm "` instead
 * of immediately sending an empty command.
 */
export function withSwarmSlashCommand(
  commands: readonly SlashCommandInfo[] | undefined,
  isZh: boolean,
): readonly SlashCommandInfo[] {
  const list = commands ?? [];
  const fallback = createFallbackSwarmSlashCommand(isZh);
  let matchedSwarm: SlashCommandInfo | null = null;
  const rest: SlashCommandInfo[] = [];

  for (const cmd of list) {
    if (cmd.name.trim().toLowerCase() === SWARM_SLASH_COMMAND_NAME) {
      if (!matchedSwarm) {
        matchedSwarm = {
          ...cmd,
          source: "builtin",
          argumentHint: cmd.argumentHint?.trim() ? cmd.argumentHint : fallback.argumentHint,
          description: cmd.description?.trim() ? cmd.description : fallback.description,
        };
      }
      continue;
    }
    rest.push(cmd);
  }

  return [matchedSwarm ?? fallback, ...rest];
}
