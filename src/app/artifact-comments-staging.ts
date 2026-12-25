import { signal, untracked } from "nsh";
import type { ArtifactCommentRef } from "../client";

/** Per-session staged comment refs so multi-pane Dock splits never wipe or overwrite each other. */
export const stagedCommentRefsBySession = signal<Record<string, readonly ArtifactCommentRef[]>>({});
export const stagedCommentSessionId = signal<string | null>(null);

export interface SubmittedCommentIdsEvent {
  readonly seq: number;
  readonly ids: readonly string[];
}

/** Broadcasts comment IDs submitted from the conversation composer so open preview rails sync `draft -> submitted`. */
export const submittedCommentIdsEvent = signal<SubmittedCommentIdsEvent | null>(null);
let submittedIdsSeq = 0;

export function notifyCommentRefsSubmitted(ids: readonly string[]): void {
  if (ids.length === 0) return;
  submittedCommentIdsEvent.set({ seq: ++submittedIdsSeq, ids: [...ids] });
}

/** Reactive reader for the most recently staged session's comment refs (backward-compatible). */
export function stagedCommentRefs(): readonly ArtifactCommentRef[] {
  const sid = stagedCommentSessionId();
  return sid ? (stagedCommentRefsBySession()[sid] ?? []) : [];
}

export function stageCommentRefsInMap(
  refs: readonly ArtifactCommentRef[],
  sessionId?: string | null,
  fallbackSessionId?: string | null,
): void {
  if (refs.length === 0) return;
  const targetSid = (sessionId ?? fallbackSessionId ?? "").trim();
  if (!targetSid) return;
  const currentMap = stagedCommentRefsBySession();
  const byId = new Map<string, ArtifactCommentRef>();
  for (const item of currentMap[targetSid] ?? []) byId.set(item.id, item);
  for (const item of refs) byId.set(item.id, item);
  stagedCommentRefsBySession.set({ ...currentMap, [targetSid]: [...byId.values()] });
  stagedCommentSessionId.set(targetSid);
}

export function removeStagedCommentRef(id: string, sessionId?: string | null): void {
  const currentMap = stagedCommentRefsBySession();
  const targetSid = sessionId !== undefined ? (sessionId?.trim() ?? "") : (stagedCommentSessionId() ?? "");
  if (!targetSid) return;
  const existing = currentMap[targetSid];
  if (!existing) return;
  const next = existing.filter((r) => r.id !== id);
  if (next.length === 0) {
    const copy = { ...currentMap };
    delete copy[targetSid];
    stagedCommentRefsBySession.set(copy);
    if (stagedCommentSessionId() === targetSid) {
      const remaining = Object.keys(copy);
      stagedCommentSessionId.set(remaining[remaining.length - 1] ?? null);
    }
  } else {
    stagedCommentRefsBySession.set({ ...currentMap, [targetSid]: next });
  }
}

export function clearStagedCommentRefs(): void {
  stagedCommentRefsBySession.set({});
  stagedCommentSessionId.set(null);
}

/** Strictly fail-closed: empty/null `sessionId` returns `[]` and never leaks another session's refs. */
export function getStagedCommentRefsForSession(sessionId?: string | null): readonly ArtifactCommentRef[] {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return [];
  return stagedCommentRefsBySession()[sid] ?? [];
}

/** Strictly fail-closed: empty/null `sessionId` is a no-op and never clears another session's refs. */
export function clearStagedCommentRefsForSession(sessionId?: string | null): void {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return;
  const currentMap = untracked(() => stagedCommentRefsBySession());
  if (!(sid in currentMap)) return;
  const copy = { ...currentMap };
  delete copy[sid];
  stagedCommentRefsBySession.set(copy);
  if (untracked(() => stagedCommentSessionId()) === sid) {
    const remaining = Object.keys(copy);
    stagedCommentSessionId.set(remaining[remaining.length - 1] ?? null);
  }
}

/** Explicit single-pane session-switch cleanup (never invoked from sibling Dock pane mount/meta effects). */
export function clearStagedCommentRefsForSessionSwitch(nextSessionId: string): void {
  const nextSid = nextSessionId.trim();
  const shouldClear = untracked(() => {
    const stagedSid = stagedCommentSessionId();
    return Boolean(stagedSid && stagedSid !== nextSid && (stagedCommentRefsBySession()[stagedSid]?.length ?? 0) > 0);
  });
  if (shouldClear) clearStagedCommentRefs();
}

/** Matches a jump target relative path against an open artifact path with strict `/` segment boundaries. */
export function matchesArtifactCommentJumpPath(
  artifactPath: string,
  artifactRelativePath: string,
  targetRelativePath: string,
): boolean {
  if (targetRelativePath === artifactRelativePath) return true;
  const normP = artifactPath.replaceAll("\\", "/");
  const normT = targetRelativePath.replaceAll("\\", "/").replace(/^\/+/, "");
  return Boolean(normT) && (normP === normT || normP.endsWith(`/${normT}`));
}

/** Guard against consuming `pendingCommentJump` while artifact content is still loading or errored. */
export function isArtifactReadyForCommentJump(artifact: {
  readonly loading?: boolean;
  readonly error?: string | null;
}): boolean {
  return !artifact.loading && !artifact.error;
}
