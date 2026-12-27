import {
  isConflictError,
  type KnowledgeProposalHistoryItem,
  type KnowledgeProposalTier,
} from "../../client/memory-lifecycle-client";
import { actionError } from "../../i18n/feedback";

export interface KnowledgeUndoResult {
  readonly ok: boolean;
  readonly conflict?: boolean;
  readonly code?: string;
  readonly error?: string;
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

/**
 * Format an ISO timestamp in the user's local timezone as `YYYY-MM-DD HH:mm`.
 * Falls back to a safe prefix slice if the input cannot be parsed as a valid Date.
 */
export function formatLocalShortDateTime(iso: string | undefined | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso.slice(0, 16).replace("T", " ");
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Localized badge label for K1 / K2 / K3 knowledge proposal tiers. */
export function knowledgeProposalTierLabel(tier: KnowledgeProposalTier, zh: boolean): string {
  if (tier === "K1") return zh ? "K1 新建" : "K1 New";
  if (tier === "K2") return zh ? "K2 追加" : "K2 Append";
  return zh ? "K3 已采纳" : "K3 Applied";
}

/**
 * Strip raw backend `CONFLICT` error codes from user-facing messages
 * so researchers see natural scientific copy rather than internal enum strings.
 */
export function stripRawConflictCode(message: string | undefined | null): string {
  if (!message) return "";
  return message
    .replace(/^\s*CONFLICT\s*[:：\-—]\s*/i, "")
    .replace(/\s*[（(]\s*CONFLICT\s*[)）]\s*$/i, "")
    .replace(/^\s*CONFLICT\s*$/i, "")
    .trim();
}

/** Localized natural-language conflict message for memory activity undo. */
export function resolveMemoryUndoConflictMessage(zh: boolean, rawMessage?: string | null): string {
  const cleaned = stripRawConflictCode(rawMessage);
  if (cleaned) return cleaned;
  return zh
    ? "无法撤回：该记忆条目后续已有新更新，请刷新后再核对。"
    : "Cannot undo: this memory was updated since capture. Please refresh and review.";
}

/** Localized natural-language conflict message for knowledge note CAS undo. */
export function resolveKnowledgeUndoConflictMessage(
  zh: boolean,
  rawMessage?: string | null,
  variant: "changeset" | "inspector" = "changeset",
): string {
  const cleaned = stripRawConflictCode(rawMessage);
  if (cleaned) return cleaned;
  if (variant === "inspector") {
    return zh ? "笔记已手动修改，无法自动撤销" : "Note edited since apply; undo blocked";
  }
  return zh ? "笔记在入库后被手动编辑，已取消自动回滚" : "Note edited after apply; undo blocked";
}

export interface RunKnowledgeUndoOptions {
  readonly item: KnowledgeProposalHistoryItem;
  readonly onUndo: (item: KnowledgeProposalHistoryItem) => Promise<KnowledgeUndoResult | boolean> | void;
  readonly isDisposed: () => boolean;
  readonly zh: () => boolean;
  readonly setUndoing: (id: string | null) => void;
  readonly markUndone: (id: string) => void;
  readonly setConflict: (id: string, message: string) => void;
  readonly variant?: "changeset" | "inspector";
}

/**
 * Shared CAS undo controller for K1/K2/K3 knowledge history entries
 * (used by both `KnowledgeChangeSetView` and `InspectorProposalsPanel`).
 */
export async function runKnowledgeProposalUndo(opts: RunKnowledgeUndoOptions): Promise<void> {
  const variant = opts.variant ?? "changeset";
  opts.setUndoing(opts.item.id);
  try {
    const res = await opts.onUndo(opts.item);
    if (opts.isDisposed()) return;
    const isConflict = typeof res === "object" && res !== null && (res.conflict || res.code === "CONFLICT");
    const isOk = res === true || (typeof res === "object" && res !== null && res.ok);
    if (isConflict) {
      const rawErr = typeof res === "object" ? res?.error : undefined;
      opts.setConflict(opts.item.id, resolveKnowledgeUndoConflictMessage(opts.zh(), rawErr, variant));
    } else if (isOk) {
      opts.markUndone(opts.item.id);
    } else {
      const rawErr = typeof res === "object" ? stripRawConflictCode(res?.error) : "";
      const fallback =
        variant === "inspector"
          ? (opts.zh() ? "撤销失败，请检查笔记状态。" : "Undo failed; check note status.")
          : (opts.zh() ? "回滚失败，请检查笔记状态。" : "Undo failed; check note status.");
      opts.setConflict(opts.item.id, rawErr || fallback);
    }
  } catch (err) {
    if (opts.isDisposed()) return;
    if (isConflictError(err)) {
      opts.setConflict(opts.item.id, resolveKnowledgeUndoConflictMessage(opts.zh(), undefined, variant));
    } else {
      const msg =
        variant === "inspector"
          ? actionError(err, "撤销失败，请检查笔记状态。", "Undo failed; check the note status.")
          : actionError(err, "回滚失败，请检查笔记是否已被修改。", "Undo failed; check if the note changed.");
      opts.setConflict(opts.item.id, stripRawConflictCode(msg) || msg);
    }
  } finally {
    if (!opts.isDisposed()) opts.setUndoing(null);
  }
}
