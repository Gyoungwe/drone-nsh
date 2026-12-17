import type { HarnessConfigSnapshot, HarnessOverridePayload, HarnessPromptFragment } from "../../client";
import { countModuleOverrides, type HarnessModuleId } from "./harness-helpers";

/** Pipeline nodes of the Harness canvas, left to right: the four editable stages, then the merged output. */
export const HARNESS_PIPELINE_NODES = [
  "promptFragments",
  "domainAliases",
  "deliveryStyle",
  "evaporation",
  "effective",
] as const;

export type HarnessPipelineNodeId = (typeof HARNESS_PIPELINE_NODES)[number];

/** True when a load failed because the project folder no longer exists (deleted or renamed). */
export function isMissingProjectDirError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "ENOENT" || code === "ENOTDIR") return true;
  const text =
    err instanceof Error ? err.message : typeof err === "string" ? err : String((err as { message?: unknown })?.message ?? "");
  return /ENOENT|ENOTDIR|no such file or directory|not a directory/i.test(text);
}

/** Move the item at `from` so it lands in slot `to` of the remaining items. */
export function reorderList<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list];
  const rest = list.filter((_, i) => i !== from);
  const at = Math.max(0, Math.min(rest.length, Math.round(to)));
  return [...rest.slice(0, at), list[from]!, ...rest.slice(at)];
}

export function reorderFragments(
  list: readonly HarnessPromptFragment[],
  from: number,
  to: number,
): HarnessPromptFragment[] {
  return reorderList(list, from, to);
}

/** Slot a dragged row lands in: how many of the other rows' midpoints lie above `pointerY`. */
export function dropSlotIndex(
  frames: readonly { readonly y: number; readonly height: number }[],
  dragIndex: number,
  pointerY: number,
): number {
  return frames.filter((f, i) => i !== dragIndex && f.y + f.height / 2 < pointerY).length;
}

/** The frame (by key) whose vertical span contains `pointerY`, or the nearest one. */
export function frameKeyAt(
  frames: Readonly<Record<string, { y: number; height: number }>>,
  pointerY: number,
): string | null {
  let best: string | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const [key, f] of Object.entries(frames)) {
    if (pointerY >= f.y && pointerY <= f.y + f.height) return key;
    const dist = Math.min(Math.abs(pointerY - f.y), Math.abs(pointerY - (f.y + f.height)));
    if (dist < bestDist) {
      bestDist = dist;
      best = key;
    }
  }
  return best;
}

/** Move one routing keyword from one domain to another (no-op for same domain or a duplicate). */
export function moveAliasTag(
  aliases: Readonly<Record<string, string[]>>,
  tag: string,
  from: string,
  to: string,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [d, tags] of Object.entries(aliases)) next[d] = [...tags];
  if (from === to || !(next[from] ?? []).includes(tag)) return next;
  next[from] = (next[from] ?? []).filter((t) => t !== tag);
  if (next[from]!.length === 0) delete next[from];
  const target = next[to] ?? [];
  if (!target.includes(tag)) next[to] = [...target, tag];
  return next;
}

/** Override count shown on a stage node (the merged output node counts effective changes). */
export function pipelineNodeCount(
  node: HarnessPipelineNodeId,
  snapshot: HarnessConfigSnapshot,
  draft: HarnessOverridePayload,
  numberInputs: Record<string, string>,
): number {
  if (node === "effective") return snapshot.diffs.length;
  return countModuleOverrides(draft, numberInputs, node as HarnessModuleId);
}

/** Number of effective fields the kernel clamped to safe bounds. */
export function clampedCount(snapshot: HarnessConfigSnapshot): number {
  return Object.values(snapshot.provenance).filter((p) => p.clamped).length;
}
