import type { ContextUsageSnapshot } from "./types";

/**
 * Applies a conversation-history token delta (e.g. a streamed chunk) to a snapshot,
 * keeping the `history` segment, `usedTokens` and `ratio` in sync with the breakdown.
 */
export function applyHistoryTokenDelta(
  usage: ContextUsageSnapshot,
  addedTokens: number,
): ContextUsageSnapshot {
  const safeMax = Math.max(1, usage.maxTokens);
  const usedTokens = usage.usedTokens + addedTokens;
  const breakdown = usage.breakdown?.map((seg) =>
    seg.key === "history"
      ? {
          ...seg,
          tokens: seg.tokens + addedTokens,
          ratio: Math.min(1, (seg.tokens + addedTokens) / safeMax),
        }
      : seg,
  );
  return {
    ...usage,
    usedTokens,
    ratio: Math.min(1, usedTokens / safeMax),
    ...(breakdown ? { breakdown } : {}),
  };
}
