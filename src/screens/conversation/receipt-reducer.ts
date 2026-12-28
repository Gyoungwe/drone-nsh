import type { ChatMessage, SubBotReceipt, SubagentHandoffSnapshot } from "../../client";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { assistantName, assistantTheme } from "../../theme";

const UNREPORTED_ZH = "已结束，未提交正式回执";
const UNREPORTED_EN = "Finished without a formal receipt";

/** Stable key matching host `receipt-projection.ts` (`parentSession:runId:handoffId` or legacy unique child). */
export function deriveReceiptKey(
  parentSessionId: string,
  handoff: SubagentHandoffSnapshot,
): string | null {
  if (handoff.receipt?.receiptKey) return handoff.receipt.receiptKey;
  const runId = handoff.receipt?.runId || handoff.runId;
  if (runId) {
    const handoffId = handoff.receipt?.handoffId ?? "";
    return [parentSessionId, runId, handoffId].map(encodeURIComponent).join(":");
  }
  if (handoff.childSessionId) {
    return ["legacy", parentSessionId, handoff.childSessionId].map(encodeURIComponent).join(":");
  }
  return null;
}

export function isTerminalHandoffStatus(status: SubagentHandoffSnapshot["status"]): boolean {
  return status === "completed" || status === "failed";
}

/**
 * Pure receipt rows carry a sub-bot handoff/receipt without parent prose, process steps, or stage.
 * They skip the main assistant header, empty MarkdownBody/TextView, and assistant footer.
 */
export function isPureReceiptRow(message: ChatMessage): boolean {
  return (
    message.role === "assistant" &&
    Boolean(message.subagentHandoff) &&
    !message.content.trim() &&
    !(message.processSteps && message.processSteps.length > 0) &&
    !message.stage
  );
}

/** Resolve real display name without erasing custom bot names into a default insect label. */
export function resolveReceiptDisplayName(
  handoff: SubagentHandoffSnapshot,
  zh: boolean,
): string {
  const fromReceipt = handoff.receipt?.botDisplayName?.trim();
  if (fromReceipt) return fromReceipt;
  const fromRole = handoff.roleName?.trim();
  if (fromRole) return fromRole;
  const rawBotId = (handoff.receipt?.botId || handoff.botId || "").trim();
  if (rawBotId) return assistantName(rawBotId, zh);
  const fallback = assistantTheme("dragonfly");
  return zh ? fallback.labelZh : fallback.labelEn;
}

/** Collapsed single-line summary priority: `receipt.summary → receipt.subject → snapshot.summary → task → title`. */
export function resolveReceiptSummary(
  handoff: SubagentHandoffSnapshot,
  zh: boolean,
): string {
  const receipt = handoff.receipt;
  const candidates = [
    receipt?.summary,
    receipt?.subject,
    handoff.summary,
    handoff.task,
    handoff.title,
  ];
  for (const item of candidates) {
    const trimmed = stripInlineMarkdown(item ?? "");
    if (trimmed) return trimmed;
  }
  if (receipt?.isUnreported) return zh ? UNREPORTED_ZH : UNREPORTED_EN;
  return zh ? "子任务" : "Subtask";
}

/** Full expanded body (prefers structured sanitized receipt body, falls back cleanly for legacy snapshots). */
export function resolveReceiptBody(
  handoff: SubagentHandoffSnapshot,
  zh: boolean,
): string {
  const receipt = handoff.receipt;
  if (receipt?.body?.trim()) return receipt.body.trim();
  if (receipt?.isUnreported) return receipt.summary?.trim() || (zh ? UNREPORTED_ZH : UNREPORTED_EN);
  if (handoff.summary?.trim()) return handoff.summary.trim();
  for (let i = handoff.childMessages.length - 1; i >= 0; i--) {
    const msg = handoff.childMessages[i];
    if (msg && msg.role === "assistant" && msg.content.trim()) {
      return msg.content.trim();
    }
  }
  return "";
}

function shouldReplaceReceipt(existing: SubBotReceipt, incoming: SubBotReceipt): boolean {
  if (incoming.revision !== existing.revision) return incoming.revision > existing.revision;
  if (existing.isUnreported && !incoming.isUnreported) return true;
  if (!existing.isUnreported && incoming.isUnreported) return false;
  if (existing.outcome === "blocked" && incoming.outcome !== "blocked") return true;
  if (existing.outcome !== "blocked" && incoming.outcome === "blocked") return false;
  return true;
}

/** Decide whether `incoming` snapshot should replace/merge into `existing` snapshot for the same run/child. */
export function shouldAcceptHandoffUpdate(
  existing: SubagentHandoffSnapshot,
  incoming: SubagentHandoffSnapshot,
): boolean {
  const prevRev = existing.receipt?.revision ?? existing.revision;
  const nextRev = incoming.receipt?.revision ?? incoming.revision;
  if (prevRev !== undefined && nextRev !== undefined) {
    if (nextRev < prevRev) return false;
    if (nextRev > prevRev) return true;
  }
  if (existing.receipt && incoming.receipt) {
    return shouldReplaceReceipt(existing.receipt, incoming.receipt);
  }
  if (!existing.receipt && incoming.receipt) return true;
  if (existing.receipt && !incoming.receipt && (isTerminalHandoffStatus(existing.status) || existing.status === "blocked")) {
    return false;
  }
  if (isTerminalHandoffStatus(existing.status) && !isTerminalHandoffStatus(incoming.status)) {
    return false;
  }
  return true;
}

export function mergeHandoffSnapshot(
  existing: SubagentHandoffSnapshot,
  incoming: SubagentHandoffSnapshot,
): SubagentHandoffSnapshot {
  const mergedReceipt = incoming.receipt ?? existing.receipt;
  const nextStatus = incoming.status;
  return {
    ...existing,
    ...incoming,
    receipt: mergedReceipt,
    runId: incoming.runId || incoming.receipt?.runId || existing.runId || existing.receipt?.runId,
    roleName: incoming.roleName || mergedReceipt?.botDisplayName || existing.roleName,
    task: incoming.task || existing.task,
    title: incoming.title || mergedReceipt?.botDisplayName || existing.title,
    currentStep:
      nextStatus !== "running"
        ? undefined
        : incoming.currentStep !== undefined
          ? incoming.currentStep
          : existing.currentStep,
    startedAt: incoming.startedAt ?? existing.startedAt,
    summary: incoming.summary || mergedReceipt?.summary || existing.summary,
    revision: incoming.revision ?? mergedReceipt?.revision ?? existing.revision,
    verdict: incoming.verdict ?? mergedReceipt?.verdict ?? existing.verdict,
    artifactCount:
      incoming.artifactCount ??
      (mergedReceipt ? mergedReceipt.artifacts.length : existing.artifactCount),
    childMessages: incoming.childMessages?.length
      ? incoming.childMessages
      : existing.childMessages,
    stepCount: incoming.stepCount || existing.stepCount,
  };
}

function findMatchingHandoffIndex(
  rows: readonly ChatMessage[],
  parentSessionId: string,
  incoming: SubagentHandoffSnapshot,
): number {
  const incomingKey = deriveReceiptKey(parentSessionId, incoming);
  const incomingRunId = incoming.receipt?.runId || incoming.runId;
  const incomingHandoffId = incoming.receipt?.handoffId;

  if (incomingKey) {
    const exact = rows.findIndex((row) => {
      const matchesKey = row.id === incomingKey || row.subagentHandoff?.receipt?.receiptKey === incomingKey;
      if (!matchesKey) return false;
      if (!incomingHandoffId && row.subagentHandoff?.childSessionId && incoming.childSessionId) {
        return row.subagentHandoff.childSessionId === incoming.childSessionId;
      }
      return true;
    });
    if (exact >= 0) return exact;
  }
  if (incomingRunId) {
    // Upgrade an earlier in-flight or unreported snapshot for the same run + child (different handoffId)
    const sameRun = rows.findIndex((row) => {
      const h = row.subagentHandoff;
      if (!h) return false;
      const rowRunId = h.receipt?.runId || h.runId;
      if (rowRunId !== incomingRunId || h.childSessionId !== incoming.childSessionId) return false;
      if (h.receipt?.isUnreported && incoming.receipt && !incoming.receipt.isUnreported) return true;
      const rowHandoffId = h.receipt?.handoffId;
      return !rowHandoffId || !incomingHandoffId || rowHandoffId === incomingHandoffId;
    });
    if (sameRun >= 0) return sameRun;
    return -1;
  }
  // Legacy fallback (no runId): match by childSessionId only when row also lacks a distinct runId
  return rows.findIndex((row) => {
    const h = row.subagentHandoff;
    return Boolean(h && !h.runId && !h.receipt?.runId && h.childSessionId === incoming.childSessionId);
  });
}

function insertAnchoredRow(
  rows: ChatMessage[],
  row: ChatMessage,
  parentMessageId?: string,
): void {
  if (!parentMessageId) {
    rows.push(row);
    return;
  }
  const anchorIdx = rows.findIndex((m) => m.id === parentMessageId);
  if (anchorIdx < 0) {
    rows.push(row);
    return;
  }
  let insertAt = anchorIdx + 1;
  while (insertAt < rows.length) {
    const cur = rows[insertAt]!;
    const curAnchor = cur.subagentHandoff?.receipt?.parentMessageId;
    if (curAnchor === parentMessageId && cur.createdAt <= row.createdAt) {
      insertAt++;
      continue;
    }
    if (cur.createdAt > 0 && cur.createdAt > row.createdAt) break;
    if (curAnchor !== parentMessageId && !isPureReceiptRow(cur)) break;
    insertAt++;
  }
  rows.splice(insertAt, 0, row);
}

/**
 * Deduplicate and project a sub-bot handoff/receipt into the message list:
 * - Each receipt gets its own stable row keyed by `receiptKey` (`parentSession:runId:handoffId`).
 * - Concurrent sub-bots sharing `parentMessageId` never overwrite each other or parent prose.
 * - Higher revision / formal terminal receipt wins over stale or in-flight snapshots.
 * - Redundant system wake-up notices are suppressed only when the corresponding receipt row is projected.
 */
export function upsertSubBotReceipt(
  rows: readonly ChatMessage[],
  input: {
    readonly sessionId: string;
    readonly handoff: SubagentHandoffSnapshot;
    readonly messageId?: string;
  },
): readonly ChatMessage[] {
  const { sessionId, handoff, messageId } = input;
  if (!handoff.childSessionId) return rows;

  const receipt = handoff.receipt;
  const runId = receipt?.runId || handoff.runId;
  const stableKey = receipt || runId ? deriveReceiptKey(sessionId, handoff) : null;
  const parentAnchorId = receipt?.parentMessageId ?? messageId;
  const existingIdx = findMatchingHandoffIndex(rows, sessionId, handoff);

  const next = rows.slice();
  let projectedReceiptRow = false;

  if (existingIdx >= 0) {
    const old = next[existingIdx]!;
    const previous = old.subagentHandoff;
    if (previous && !shouldAcceptHandoffUpdate(previous, handoff)) {
      return rows;
    }
    const merged = previous ? mergeHandoffSnapshot(previous, handoff) : handoff;
    const upgradedId =
      stableKey && isPureReceiptRow(old) ? stableKey : old.id;
    next[existingIdx] = {
      ...old,
      id: upgradedId,
      createdAt: merged.receipt?.createdAt ?? old.createdAt,
      subagentHandoff: merged,
    };
    projectedReceiptRow = Boolean(merged.receipt);
  } else {
    // Legacy compatibility: if no receipt/runId and `messageId` points to an unoccupied row or new id, keep `messageId`
    const legacyAnchorIdx =
      !stableKey && messageId ? next.findIndex((m) => m.id === messageId) : -1;
    const canAttachLegacy =
      legacyAnchorIdx >= 0 &&
      !next[legacyAnchorIdx]!.subagentHandoff &&
      !next[legacyAnchorIdx]!.content.trim() &&
      !(next[legacyAnchorIdx]!.processSteps?.length);

    if (canAttachLegacy) {
      const old = next[legacyAnchorIdx]!;
      next[legacyAnchorIdx] = { ...old, subagentHandoff: handoff };
    } else {
      const idTaken = Boolean(messageId && next.some((m) => m.id === messageId));
      const newId =
        stableKey ??
        (messageId && !idTaken
          ? messageId
          : `${messageId ?? "subagent"}-${handoff.childSessionId}`);
      const newRow: ChatMessage = {
        id: newId,
        role: "assistant",
        content: "",
        createdAt: receipt?.createdAt ?? handoff.startedAt ?? Date.now(),
        subagentHandoff: handoff,
      };
      if (stableKey && parentAnchorId) {
        insertAnchoredRow(next, newRow, parentAnchorId);
      } else {
        next.push(newRow);
      }
    }
    projectedReceiptRow = Boolean(receipt);
  }

  // Only suppress redundant system wake-up notice when this run's structured receipt is actually projected
  if (projectedReceiptRow && runId) {
    const prefix = `子助手回执已送达（${runId} · `;
    return next.filter((row) => !(row.role === "system" && row.content.startsWith(prefix)));
  }
  return next;
}
