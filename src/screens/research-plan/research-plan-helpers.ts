import { isBlindDraftIsolated } from "../../client/research-plan-client";
import type {
  ResearchParamCardView,
  ResearchParamExcerptPointer,
  ResearchParamValue,
  ResearchPlanSnapshot,
  ResearchPlanStatus,
  ResearchTicketKind,
  ResearchTicketSnapshot,
  ResearchTicketStatus,
} from "../../client/research-plan-ui-types";
import type { SubagentHandoffSnapshot } from "../../client";
import type { StatusTone } from "../../primitives";
import { assistantInsect } from "../../theme";

export { isBlindDraftIsolated };

export type ResearchPlanFilterId = "all" | "attention" | "active" | "invalidated" | "done";

export interface DagLayerColumn {
  readonly depth: number;
  readonly tickets: readonly ResearchTicketSnapshot[];
}

export interface InvalidationImpactSummary {
  readonly invalidatedIds: ReadonlySet<string>;
  readonly triggerIds: ReadonlySet<string>;
  readonly preservedDoneIds: ReadonlySet<string>;
}

export interface ParamCardDisplayRow {
  readonly key: string;
  readonly selectedText: string;
  readonly paperText: string;
  readonly localText: string;
  readonly differs: boolean;
  readonly rationale: string;
  readonly excerptText: string;
}

const HANDOFF_STATUS: Record<ResearchTicketStatus, SubagentHandoffSnapshot["status"]> = {
  pending: "running", ready: "running", claimed: "running", running: "running",
  parked: "running", done: "completed", blocked: "blocked", invalidated: "blocked", failed: "failed",
};

const TICKET_STATUS_ZH: Record<ResearchTicketStatus, string> = {
  pending: "待依赖", ready: "就绪", claimed: "已领取", running: "运行中",
  parked: "已休眠", done: "已完成", blocked: "阻塞待决", invalidated: "已失效", failed: "失败",
};
const TICKET_STATUS_EN: Record<ResearchTicketStatus, string> = {
  pending: "Pending", ready: "Ready", claimed: "Claimed", running: "Running",
  parked: "Parked", done: "Done", blocked: "Blocked", invalidated: "Invalidated", failed: "Failed",
};
const TICKET_KIND_ZH: Record<ResearchTicketKind, string> = {
  task: "任务", blind_review: "独立盲审", question: "质询", param_card: "参数卡", blocker: "阻塞裁决",
};
const TICKET_KIND_EN: Record<ResearchTicketKind, string> = {
  task: "Task", blind_review: "Blind Review", question: "Question", param_card: "Param Card", blocker: "Blocker",
};
const DIFF_REASON_ZH: Record<string, string> = {
  match: "一致", paper_override: "采用论文", local_convention: "本地惯例",
  qc_adjustment: "质控调整", species_adaptation: "物种适配", hardware_limit: "算力限制", convention_diff: "惯例差异",
};
const DIFF_REASON_EN: Record<string, string> = {
  match: "Match", paper_override: "Paper override", local_convention: "Local convention",
  qc_adjustment: "QC adjustment", species_adaptation: "Species adaptation", hardware_limit: "Hardware limit", convention_diff: "Convention diff",
};

export function truncateText(text: string | undefined, maxChars: number): string {
  if (!text) return "";
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length <= maxChars ? compact : `${compact.slice(0, Math.max(1, maxChars - 1))}…`;
}

export function buildFallbackHandoff(ticket: ResearchTicketSnapshot): SubagentHandoffSnapshot {
  const parsedStart = Date.parse(ticket.createdAt ?? ticket.updatedAt);
  return {
    childSessionId: ticket.childSessionId ?? ticket.id,
    botId: assistantInsect(ticket.assigneeBotId ?? "beetle"),
    title: `${ticket.id} · ${ticket.title}`,
    status: HANDOFF_STATUS[ticket.status],
    summary: isBlindDraftIsolated(ticket) ? "" : (ticket.summary ?? ""),
    stepCount: 0,
    startedAt: Number.isFinite(parsedStart) ? parsedStart : Date.now(),
    childMessages: [],
    readOnly: true,
  };
}

export function shortSha(sha256?: string): string {
  return sha256 ? sha256.trim().slice(0, 8) : "";
}

export function basenamePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) || normalized : normalized;
}

export function formatParamValue(value: ResearchParamValue | undefined, maxChars = 48): string {
  if (value === undefined) return "—";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "—";
  if (typeof value === "string") return truncateText(value, maxChars) || "—";
  if (value.length === 0) return "[]";
  const head = value.slice(0, 3).map((v) => truncateText(v, 18)).join(", ");
  return value.length <= 3 ? head : `${head} +${value.length - 3}`;
}

export function formatExcerptPointer(excerpt: ResearchParamExcerptPointer): string {
  const base = truncateText(basenamePath(excerpt.path), 36);
  if (!base) return "";
  const parts = [base];
  if (excerpt.page !== undefined && Number.isFinite(excerpt.page) && excerpt.page > 0) {
    parts.push(`p.${Math.floor(excerpt.page)}`);
  }
  if (Number.isFinite(excerpt.lineStart) && excerpt.lineStart > 0) {
    const start = Math.floor(excerpt.lineStart);
    const end = Number.isFinite(excerpt.lineEnd) ? Math.floor(excerpt.lineEnd) : start;
    parts.push(end > start ? `L${start}-${end}` : `L${start}`);
  }
  if (excerpt.note) parts.push(truncateText(excerpt.note, 36));
  return parts.join(" · ");
}

export function buildParamCardRows(card: ResearchParamCardView): ParamCardDisplayRow[] {
  const diffsByKey = new Map<string, { paperValue: string; localValue: string; rationale: string }>();
  for (const diff of card.conventionDiffs ?? []) diffsByKey.set(diff.key, diff);
  const allKeys = [...Object.keys(card.parameters ?? {})];
  for (const key of diffsByKey.keys()) {
    if (!Object.prototype.hasOwnProperty.call(card.parameters ?? {}, key)) allKeys.push(key);
  }
  const excerpts = card.excerptPointers ?? [];
  return allKeys.map((key, idx) => {
    const selectedText = formatParamValue(card.parameters?.[key]);
    const diff = diffsByKey.get(key);
    const paperText = diff && diff.paperValue !== "" ? truncateText(diff.paperValue, 48) : selectedText;
    const localText = diff && diff.localValue !== "" ? truncateText(diff.localValue, 48) : "—";
    const differs = Boolean(diff && diff.localValue !== "" && diff.paperValue !== diff.localValue);
    const matchedExcerpt =
      excerpts.find((ex) => ex.note?.includes(key)) ??
      (excerpts.length === allKeys.length ? excerpts[idx] : excerpts[0]);
    return {
      key: truncateText(key, 48),
      selectedText,
      paperText,
      localText,
      differs,
      rationale: truncateText(diff?.rationale, 96),
      excerptText: matchedExcerpt ? formatExcerptPointer(matchedExcerpt) : "",
    };
  });
}

export function planStatusTone(status?: ResearchPlanStatus): StatusTone {
  if (status === "completed") return "ok";
  if (status === "blocked" || status === "failed") return "err";
  return "working";
}

export function ticketStatusTone(status: ResearchTicketStatus): StatusTone {
  if (status === "done") return "ok";
  if (status === "running" || status === "claimed") return "working";
  if (status === "invalidated" || status === "parked") return "warn";
  if (status === "blocked" || status === "failed") return "err";
  return "idle";
}

export function ticketStatusLabel(status: ResearchTicketStatus, isZh: boolean): string {
  return (isZh ? TICKET_STATUS_ZH : TICKET_STATUS_EN)[status];
}

export function ticketKindLabel(kind: ResearchTicketKind, isZh: boolean): string {
  return (isZh ? TICKET_KIND_ZH : TICKET_KIND_EN)[kind];
}

export function diffReasonLabel(code: string, isZh: boolean): string {
  return (isZh ? DIFF_REASON_ZH[code] : DIFF_REASON_EN[code]) ?? code;
}

export function isAttentionTicket(ticket: ResearchTicketSnapshot): boolean {
  if (isBlindDraftIsolated(ticket)) return false;
  return (
    ticket.kind === "param_card" ||
    ticket.kind === "blocker" ||
    ticket.status === "blocked" ||
    Boolean(ticket.pendingParamCard)
  );
}

export function matchesTicketFilter(ticket: ResearchTicketSnapshot, filter: ResearchPlanFilterId): boolean {
  if (filter === "attention") return isAttentionTicket(ticket);
  if (filter === "active") {
    return (
      ticket.status === "running" || ticket.status === "claimed" ||
      ticket.status === "ready" || ticket.status === "parked" || ticket.status === "pending"
    );
  }
  if (filter === "invalidated") return ticket.status === "invalidated";
  if (filter === "done") return ticket.status === "done";
  return true;
}

/** Iterative Kahn topological layering with deterministic cycle-safe fallback (zero recursion, O(V+E)). */
export function computeDagLayers(tickets: readonly ResearchTicketSnapshot[]): DagLayerColumn[] {
  const unique: ResearchTicketSnapshot[] = [];
  const byId = new Map<string, ResearchTicketSnapshot>();
  for (const t of tickets) {
    if (!byId.has(t.id)) {
      byId.set(t.id, t);
      unique.push(t);
    }
  }
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  const depth = new Map<string, number>();
  for (const t of unique) {
    inDegree.set(t.id, 0);
    children.set(t.id, []);
    depth.set(t.id, 0);
  }
  for (const t of unique) {
    const seenDeps = new Set<string>();
    for (const dep of t.deps) {
      if (dep === t.id || !byId.has(dep) || seenDeps.has(dep)) continue;
      seenDeps.add(dep);
      inDegree.set(t.id, (inDegree.get(t.id) ?? 0) + 1);
      children.get(dep)!.push(t.id);
    }
  }

  const queue = unique.filter((t) => (inDegree.get(t.id) ?? 0) === 0).map((t) => t.id);
  const visited = new Set<string>();
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head]!;
    visited.add(id);
    const nextDepth = (depth.get(id) ?? 0) + 1;
    for (const childId of children.get(id) ?? []) {
      if (nextDepth > (depth.get(childId) ?? 0)) depth.set(childId, nextDepth);
      const deg = (inDegree.get(childId) ?? 1) - 1;
      inDegree.set(childId, deg);
      if (deg === 0) queue.push(childId);
    }
  }

  if (visited.size < unique.length) {
    for (const t of unique) {
      if (visited.has(t.id)) continue;
      const cycleQueue = [t.id];
      visited.add(t.id);
      for (let cHead = 0; cHead < cycleQueue.length; cHead += 1) {
        const cid = cycleQueue[cHead]!;
        const nextDepth = (depth.get(cid) ?? 0) + 1;
        for (const childId of children.get(cid) ?? []) {
          if (visited.has(childId)) continue;
          if (nextDepth > (depth.get(childId) ?? 0)) depth.set(childId, nextDepth);
          visited.add(childId);
          cycleQueue.push(childId);
        }
      }
    }
  }

  const buckets = new Map<number, ResearchTicketSnapshot[]>();
  for (const t of unique) {
    const d = depth.get(t.id) ?? 0;
    const list = buckets.get(d);
    if (list) list.push(t);
    else buckets.set(d, [t]);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([d, items]) => ({ depth: d, tickets: items }));
}

export function computeInvalidationImpact(
  tickets: readonly ResearchTicketSnapshot[],
): InvalidationImpactSummary {
  const invalidatedIds = new Set<string>();
  const triggerIds = new Set<string>();
  const preservedDoneIds = new Set<string>();

  for (const t of tickets) {
    if (t.status === "invalidated") {
      invalidatedIds.add(t.id);
      if (!isBlindDraftIsolated(t) && t.invalidatedBy) triggerIds.add(t.invalidatedBy);
    }
  }
  for (const t of tickets) {
    if (t.status === "invalidated") {
      for (const dep of t.deps) {
        if (!invalidatedIds.has(dep)) triggerIds.add(dep);
      }
    }
  }
  for (const t of tickets) {
    if (t.status === "done" && !invalidatedIds.has(t.id) && !triggerIds.has(t.id)) {
      preservedDoneIds.add(t.id);
    }
  }
  return { invalidatedIds, triggerIds, preservedDoneIds };
}

export function formatBudgetCompact(used: number, limit: number): string {
  const fmt = (n: number) => {
    const v = Number.isFinite(n) && n > 0 ? n : 0;
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
    return String(Math.round(v));
  };
  return `${fmt(used)} / ${fmt(limit)}`;
}

export function isStalePlanSnapshot(existing: ResearchPlanSnapshot, incoming: ResearchPlanSnapshot): boolean {
  if (existing.revision !== undefined && incoming.revision !== undefined) {
    return incoming.revision < existing.revision;
  }
  const prevMs = Date.parse(existing.updatedAt);
  const nextMs = Date.parse(incoming.updatedAt);
  return Number.isFinite(prevMs) && Number.isFinite(nextMs) && nextMs < prevMs;
}

export function mergePlanUpdate(
  plans: readonly ResearchPlanSnapshot[],
  incoming: ResearchPlanSnapshot,
): ResearchPlanSnapshot[] {
  const idx = plans.findIndex((p) => p.planId === incoming.planId);
  if (idx < 0) return [incoming, ...plans];
  if (isStalePlanSnapshot(plans[idx]!, incoming)) return [...plans];
  const next = [...plans];
  next[idx] = incoming;
  return next;
}

export function reconcilePlanRefresh(
  current: readonly ResearchPlanSnapshot[],
  incoming: readonly ResearchPlanSnapshot[],
  inFlightLivePlanIds: ReadonlySet<string>,
): ResearchPlanSnapshot[] {
  const currentById = new Map<string, ResearchPlanSnapshot>();
  for (const p of current) currentById.set(p.planId, p);
  const seen = new Set<string>();
  const merged: ResearchPlanSnapshot[] = [];
  for (const item of incoming) {
    if (seen.has(item.planId)) continue;
    seen.add(item.planId);
    const existing = currentById.get(item.planId);
    merged.push(existing && isStalePlanSnapshot(existing, item) ? existing : item);
  }
  for (const id of inFlightLivePlanIds) {
    if (!seen.has(id)) {
      const live = currentById.get(id);
      if (live) merged.unshift(live);
    }
  }
  return merged;
}

export function matchesProjectDir(planProjectDir?: string, activeProjectDir?: string): boolean {
  const active = activeProjectDir?.trim().replace(/[\\/]+$/, "");
  const planDir = planProjectDir?.trim().replace(/[\\/]+$/, "");
  return !active || !planDir || active === planDir;
}
