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

/**
 * Safely restore a failed prompt into a composer draft without overwriting
 * text the user typed while the RPC was in flight.
 */
export function restoreDraftSafely(draftSignal: DraftSignal, failedText: string): boolean {
  const trimmedFailed = failedText.trim();
  if (!trimmedFailed) return false;
  const current = draftSignal();
  const trimmedCurrent = current.trim();
  if (!trimmedCurrent) {
    draftSignal.set(failedText);
    return true;
  }
  if (trimmedCurrent === trimmedFailed) return false;
  draftSignal.set(`${failedText}\n\n${current}`);
  return true;
}

const MAX_STASHED_SESSIONS = 32;
const stashedFailedDrafts = new Map<string, SessionFailedDraft>();
export const sessionFailedDraftVersion = signal(0);

export function recordSessionFailedDraft(sessionId: string, entry: SessionFailedDraft): void {
  if (!sessionId) return;
  const prev = stashedFailedDrafts.get(sessionId);
  const mergedText =
    prev && prev.text.trim() && entry.text.trim() && prev.text.trim() !== entry.text.trim()
      ? `${prev.text}\n\n${entry.text}`
      : entry.text || prev?.text || "";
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
