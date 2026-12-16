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
    const normalizedName = cmd.name.trim().replace(/^\/+/, "").toLowerCase();
    if (normalizedName === SWARM_SLASH_COMMAND_NAME) {
      if (!matchedSwarm) {
        matchedSwarm = {
          ...cmd,
          name: SWARM_SLASH_COMMAND_NAME,
          source: "builtin",
          argumentHint: cmd.argumentHint?.trim() ? cmd.argumentHint.trim() : fallback.argumentHint,
          description: cmd.description?.trim() ? cmd.description.trim() : fallback.description,
        };
      }
      continue;
    }
    rest.push(cmd);
  }

  return [matchedSwarm ?? fallback, ...rest];
}

/**
 * Applies a one-shot draft prefill (e.g. `"/swarm "` from ResearchPlanPanel)
 * without silently destroying an existing unsent draft in the composer.
 */
export function applyDraftPrefill(currentDraft: string, prefillText: string): string {
  const existing = currentDraft.trim();
  if (!existing) return prefillText;

  const isBareSwarmPrefill = /^\/swarm\s*$/i.test(prefillText.trim());
  if (isBareSwarmPrefill) {
    const trimmedStart = currentDraft.trimStart();
    if (/^\/swarm(?:\s|$)/i.test(trimmedStart)) {
      return /^\/swarm$/i.test(trimmedStart.trim()) ? "/swarm " : currentDraft;
    }
    return `/swarm ${trimmedStart}`;
  }

  if (existing === prefillText.trim()) return currentDraft;
  return `${currentDraft.trimEnd()}\n${prefillText}`;
}
