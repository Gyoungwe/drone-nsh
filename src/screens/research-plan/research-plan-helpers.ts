import type {
  ResearchParamValue,
  ResearchPlanSnapshot,
  ResearchTicketKind,
  ResearchTicketSnapshot,
  ResearchTicketStatus,
} from "../../client/research-plan-types";
import type { SubagentHandoffSnapshot } from "../../client";
import type { StatusTone } from "../../primitives";
import { assistantInsect } from "../../theme";

export function buildFallbackHandoff(ticket: ResearchTicketSnapshot): SubagentHandoffSnapshot {
  const statusMap: Record<ResearchTicketStatus, SubagentHandoffSnapshot["status"]> = {
    pending: "running",
    ready: "running",
    claimed: "running",
    running: "running",
    parked: "running",
    done: "completed",
    blocked: "blocked",
    invalidated: "blocked",
    failed: "failed",
  };
  const parsedStart = Date.parse(ticket.createdAt);
  return {
    childSessionId: ticket.childSessionId ?? ticket.ticketId,
    botId: assistantInsect(ticket.botId ?? "beetle"),
    title: `${ticket.ticketId} · ${ticket.title}`,
    status: statusMap[ticket.status],
    summary: ticket.kind === "blind_review" && ticket.blindVisibility === "isolated"
      ? ""
      : (ticket.summary ?? ""),
    stepCount: 0,
    startedAt: Number.isFinite(parsedStart) ? parsedStart : Date.now(),
    childMessages: [],
    readOnly: true,
  };
}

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

export function shortSha(sha256?: string): string {
  if (!sha256) return "";
  return sha256.trim().slice(0, 8);
}

export function basenamePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) || normalized : normalized;
}

export function formatParamValue(value: ResearchParamValue | undefined): string {
  if (value === undefined) return "—";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  if (value.length <= 3) return value.join(", ");
  return `${value.slice(0, 3).join(", ")} +${value.length - 3}`;
}

export function formatExcerptPointer(excerpt: {
  readonly sourcePath: string;
  readonly page?: number;
  readonly lineStart?: number;
  readonly lineEnd?: number;
}): string {
  const parts = [basenamePath(excerpt.sourcePath)];
  if (excerpt.page !== undefined) parts.push(`p.${excerpt.page}`);
  if (excerpt.lineStart !== undefined) {
    parts.push(
      excerpt.lineEnd !== undefined && excerpt.lineEnd !== excerpt.lineStart
        ? `L${excerpt.lineStart}-${excerpt.lineEnd}`
        : `L${excerpt.lineStart}`,
    );
  }
  return parts.join(" · ");
}

export function ticketStatusTone(status: ResearchTicketStatus): StatusTone {
  switch (status) {
    case "done":
      return "ok";
    case "running":
    case "claimed":
      return "working";
    case "invalidated":
    case "parked":
      return "warn";
    case "blocked":
    case "failed":
      return "err";
    case "pending":
    case "ready":
    default:
      return "idle";
  }
}

export function ticketStatusLabel(status: ResearchTicketStatus, isZh: boolean): string {
  const zh: Record<ResearchTicketStatus, string> = {
    pending: "待依赖",
    ready: "就绪",
    claimed: "已领取",
    running: "运行中",
    parked: "已休眠",
    done: "已完成",
    blocked: "阻塞待决",
    invalidated: "已失效",
    failed: "失败",
  };
  const en: Record<ResearchTicketStatus, string> = {
    pending: "Pending",
    ready: "Ready",
    claimed: "Claimed",
    running: "Running",
    parked: "Parked",
    done: "Done",
    blocked: "Blocked",
    invalidated: "Invalidated",
    failed: "Failed",
  };
  return (isZh ? zh : en)[status];
}

export function ticketKindLabel(kind: ResearchTicketKind, isZh: boolean): string {
  const zh: Record<ResearchTicketKind, string> = {
    task: "任务",
    blind_review: "独立盲审",
    question: "质询",
    param_card: "参数卡",
    blocker: "阻塞裁决",
  };
  const en: Record<ResearchTicketKind, string> = {
    task: "Task",
    blind_review: "Blind Review",
    question: "Question",
    param_card: "Param Card",
    blocker: "Blocker",
  };
  return (isZh ? zh : en)[kind];
}

export function diffReasonLabel(code: string, isZh: boolean): string {
  const zh: Record<string, string> = {
    match: "一致",
    paper_override: "采用论文",
    local_convention: "本地惯例",
    qc_adjustment: "质控调整",
    species_adaptation: "物种适配",
    hardware_limit: "算力限制",
  };
  const en: Record<string, string> = {
    match: "Match",
    paper_override: "Paper override",
    local_convention: "Local convention",
    qc_adjustment: "QC adjustment",
    species_adaptation: "Species adaptation",
    hardware_limit: "Hardware limit",
  };
  return (isZh ? zh[code] : en[code]) ?? code;
}

export function isAttentionTicket(ticket: ResearchTicketSnapshot): boolean {
  return (
    ticket.kind === "param_card" ||
    ticket.kind === "blocker" ||
    ticket.status === "blocked" ||
    Boolean(ticket.pendingParamCard)
  );
}

export function matchesTicketFilter(
  ticket: ResearchTicketSnapshot,
  filter: ResearchPlanFilterId,
): boolean {
  switch (filter) {
    case "attention":
      return isAttentionTicket(ticket);
    case "active":
      return (
        ticket.status === "running" ||
        ticket.status === "claimed" ||
        ticket.status === "ready" ||
        ticket.status === "parked" ||
        ticket.status === "pending"
      );
    case "invalidated":
      return ticket.status === "invalidated";
    case "done":
      return ticket.status === "done";
    case "all":
    default:
      return true;
  }
}

export function computeDagLayers(tickets: readonly ResearchTicketSnapshot[]): DagLayerColumn[] {
  const byId = new Map<string, ResearchTicketSnapshot>();
  for (const t of tickets) byId.set(t.ticketId, t);

  const memo = new Map<string, number>();
  const visiting = new Set<string>();

  const depthOf = (id: string): number => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const ticket = byId.get(id);
    let maxParent = -1;
    if (ticket) {
      for (const dep of ticket.deps) {
        if (byId.has(dep)) {
          maxParent = Math.max(maxParent, depthOf(dep));
        }
      }
    }
    visiting.delete(id);
    const depth = maxParent + 1;
    memo.set(id, depth);
    return depth;
  };

  const buckets = new Map<number, ResearchTicketSnapshot[]>();
  for (const t of tickets) {
    const d = depthOf(t.ticketId);
    const list = buckets.get(d);
    if (list) list.push(t);
    else buckets.set(d, [t]);
  }

  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([depth, items]) => ({ depth, tickets: items }));
}

export function computeInvalidationImpact(
  tickets: readonly ResearchTicketSnapshot[],
): InvalidationImpactSummary {
  const invalidatedIds = new Set<string>();
  const triggerIds = new Set<string>();
  const preservedDoneIds = new Set<string>();

  for (const t of tickets) {
    if (t.status === "invalidated") {
      invalidatedIds.add(t.ticketId);
      if (t.invalidatedBy) triggerIds.add(t.invalidatedBy);
    }
  }

  for (const t of tickets) {
    if (t.status === "invalidated") {
      for (const dep of t.deps) {
        if (!invalidatedIds.has(dep)) {
          triggerIds.add(dep);
        }
      }
    }
  }

  for (const t of tickets) {
    if (t.status === "done" && !invalidatedIds.has(t.ticketId)) {
      preservedDoneIds.add(t.ticketId);
    }
  }

  return { invalidatedIds, triggerIds, preservedDoneIds };
}

export function formatBudgetCompact(used: number, limit: number): string {
  const fmt = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(Math.round(n));
  };
  return `${fmt(used)} / ${fmt(limit)}`;
}

export function mergePlanUpdate(
  plans: readonly ResearchPlanSnapshot[],
  incoming: ResearchPlanSnapshot,
): ResearchPlanSnapshot[] {
  const idx = plans.findIndex((p) => p.planId === incoming.planId);
  if (idx < 0) return [incoming, ...plans];
  const existing = plans[idx]!;
  if (
    existing.revision !== undefined &&
    incoming.revision !== undefined &&
    incoming.revision < existing.revision
  ) {
    return [...plans];
  }
  const next = [...plans];
  next[idx] = incoming;
  return next;
}
