import { signal } from "nsh";
import type { ArtifactCommentRef } from "../../client";
import type { AttachmentChipItem } from "./ConversationComposer";

export interface DraftSignal {
  (): string;
  set(value: string): void;
}

export interface SessionFailedDraft {
  readonly text: string;
  readonly retryText?: string;
  readonly errorMessage: string;
  readonly attachments?: readonly AttachmentChipItem[];
  readonly commentRefs?: readonly ArtifactCommentRef[];
  readonly retryable?: boolean;
  readonly blocked?: boolean;
}

/** True when `needle` already sits in `haystack` as a whole `\n\n`-separated block (no substring false positives). */
export function containsDraftBlock(haystack: string, needle: string): boolean {
  const h = haystack.trim();
  const n = needle.trim();
  if (!n) return true;
  return h === n || h.startsWith(`${n}\n\n`) || h.endsWith(`\n\n${n}`) || h.includes(`\n\n${n}\n\n`);
}

/**
 * Safely restore a failed prompt into a composer draft without overwriting
 * text the user typed while the RPC was in flight; repeated failures of the same
 * prompt never stack duplicate copies.
 */
export function restoreDraftSafely(draftSignal: DraftSignal, failedText: string): boolean {
  const trimmedFailed = failedText.trim();
  if (!trimmedFailed) return false;
  const current = draftSignal();
  if (!current.trim()) {
    draftSignal.set(failedText);
    return true;
  }
  if (containsDraftBlock(current, trimmedFailed)) return false;
  draftSignal.set(`${failedText}\n\n${current}`);
  return true;
}

/**
 * Before a 1-click retry re-sends `retryText`, drop the copy that `restoreDraftSafely`
 * put back into the composer so a successful retry does not leave a duplicate draft behind.
 */
export function consumeRestoredDraft(draftSignal: DraftSignal, retryText: string): void {
  const n = retryText.trim();
  const current = draftSignal().trim();
  if (!n || !current) return;
  if (current === n) draftSignal.set("");
  else if (current.startsWith(`${n}\n\n`)) draftSignal.set(current.slice(n.length + 2));
}

const MAX_STASHED_SESSIONS = 32;
const stashedFailedDrafts = new Map<string, SessionFailedDraft>();
export const sessionFailedDraftVersion = signal(0);

export function recordSessionFailedDraft(sessionId: string, entry: SessionFailedDraft): void {
  if (!sessionId) return;
  const prev = stashedFailedDrafts.get(sessionId);
  const mergedText =
    prev && prev.text.trim() && entry.text.trim() && !containsDraftBlock(prev.text, entry.text)
      ? `${prev.text}\n\n${entry.text}`
      : prev?.text.trim() ? prev.text : entry.text;
  stashedFailedDrafts.delete(sessionId);
  stashedFailedDrafts.set(sessionId, { ...entry, text: mergedText });
  if (stashedFailedDrafts.size > MAX_STASHED_SESSIONS) {
    const oldest = stashedFailedDrafts.keys().next().value;
    if (oldest !== undefined) stashedFailedDrafts.delete(oldest);
  }
  sessionFailedDraftVersion.set(sessionFailedDraftVersion() + 1);
}

export function peekSessionFailedDraft(sessionId: string): SessionFailedDraft | null {
  return stashedFailedDrafts.get(sessionId) ?? null;
}

export function takeSessionFailedDraft(sessionId: string): SessionFailedDraft | null {
  const hit = stashedFailedDrafts.get(sessionId) ?? null;
  if (hit) stashedFailedDrafts.delete(sessionId);
  return hit;
}

export function clearSessionFailedDraft(sessionId?: string): void {
  if (sessionId === undefined) {
    stashedFailedDrafts.clear();
    return;
  }
  stashedFailedDrafts.delete(sessionId);
}
