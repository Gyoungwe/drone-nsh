import { isMemoryGroomSuggestedEvent } from "../client/memory-lifecycle-client";
import { isSameProjectScope, normalizeScopePath } from "./job-project-scope";

export interface MemoryGroomSuggestionBannerState {
  readonly projectCwd: string;
  readonly applicableCount: number;
  readonly suggestedAt: number;
}

/**
 * Strictly validate an incoming `memory_groom_suggested` event against the active project.
 * Fail-closed when either `event.projectCwd` or `activeCwd` is empty/unmatched (zero cross-project leak).
 */
export function acceptMemoryGroomSuggestedEvent(
  event: unknown,
  activeCwd: string | null | undefined,
  dismissedAtByCwd?: ReadonlyMap<string, number>,
): MemoryGroomSuggestionBannerState | null {
  if (!isMemoryGroomSuggestedEvent(event)) return null;
  const count = Math.trunc(event.applicableCount);
  if (!Number.isFinite(count) || count < 1) return null;
  const eventCwd = event.projectCwd.trim();
  const currentCwd = (activeCwd ?? "").trim();
  if (!eventCwd || !currentCwd) return null;
  if (!isSameProjectScope(eventCwd, currentCwd)) return null;

  const key = normalizeScopePath(eventCwd);
  const dismissedAt = key ? dismissedAtByCwd?.get(key) : undefined;
  if (dismissedAt !== undefined && dismissedAt >= event.suggestedAt) return null;

  return {
    projectCwd: eventCwd,
    applicableCount: count,
    suggestedAt: event.suggestedAt,
  };
}

export function isGroomSuggestionValidForProject(
  suggestion: MemoryGroomSuggestionBannerState | null,
  activeCwd: string | null | undefined,
): boolean {
  if (!suggestion) return false;
  return isSameProjectScope(suggestion.projectCwd, activeCwd);
}
