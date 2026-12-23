import type {
  ResearchArtifactDigestView,
  ResearchSwarmBoardPostKind,
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchSwarmMemberStatus,
  ResearchTicketStatus,
} from "./protocol.generated";
import type { ResearchPlanSnapshot, ResearchPlanStatus } from "./research-plan-ui-types";

type Rec = Record<string, unknown>;
const asRec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const asStr = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

const VALID_MEMBER_STATUS = new Set<ResearchSwarmMemberStatus>([
  "working",
  "waiting",
  "idle",
  "done",
  "failed",
  "stopped",
]);

const VALID_POST_KINDS = new Set<ResearchSwarmBoardPostKind>([
  "brief",
  "progress",
  "handoff",
  "review",
  "question",
  "decision",
  "system",
]);

function normalizeArtifactList(raw: unknown): ResearchArtifactDigestView[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const item = asRec(entry);
    const path = asStr(item?.path);
    const sha256 = asStr(item?.sha256);
    if (!path || !sha256) return [];
    return [
      {
        path,
        sha256,
      },
    ];
  });
}

export function normalizeSwarmMembers(
  raw: unknown,
  isolatedTicketIds?: ReadonlySet<string>,
): ResearchSwarmMemberSnapshot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ResearchSwarmMemberSnapshot[] = [];
  for (const entry of raw) {
    const rec = asRec(entry);
    const memberId = asStr(rec?.memberId);
    if (!rec || !memberId) continue;
    const status: ResearchSwarmMemberStatus = VALID_MEMBER_STATUS.has(rec.status as ResearchSwarmMemberStatus)
      ? (rec.status as ResearchSwarmMemberStatus)
      : "idle";
    const capsRec = asRec(rec.capabilities);
    const presetBotId = asStr(rec.presetBotId);
    const model = asStr(rec.model);
    const currentTicketId = asStr(rec.currentTicketId);
    const isIsolated = Boolean(currentTicketId && isolatedTicketIds?.has(currentTicketId));
    const childSessionId = isIsolated ? undefined : asStr(rec.childSessionId);
    const stoppedAt = asStr(rec.stoppedAt);
    const fallbackTs = new Date(0).toISOString();
    out.push({
      memberId,
      displayName: asStr(rec.displayName) ?? memberId,
      roleSummary: asStr(rec.roleSummary) ?? "",
      brief: typeof rec.brief === "string" ? rec.brief.trim() : "",
      ephemeral: rec.ephemeral !== false,
      ...(presetBotId ? { presetBotId } : {}),
      status,
      capabilities: {
        exec: Boolean(capsRec?.exec),
        egress: Boolean(capsRec?.egress),
      },
      ...(model ? { model } : {}),
      ...(currentTicketId ? { currentTicketId } : {}),
      ...(childSessionId ? { childSessionId } : {}),
      spawnedAt: asStr(rec.spawnedAt) ?? fallbackTs,
      updatedAt: asStr(rec.updatedAt) ?? fallbackTs,
      ...(stoppedAt ? { stoppedAt } : {}),
    });
  }
  return out;
}

export interface SwarmBoardBlindGuard {
  readonly isolatedTicketIds: ReadonlySet<string>;
  readonly doneTicketIds: ReadonlySet<string>;
}

/**
 * Fail-closed client mirror of the host projection: a post flagged `isolated` is shown only once
 * its ticket exists and is done; a post tied to an unrevealed blind-review ticket is never shown.
 */
export function isBoardPostBlindIsolated(rec: Rec, guard: SwarmBoardBlindGuard | undefined): boolean {
  const ticketId = asStr(rec.ticketId);
  if (rec.isolated === true || rec.isolated === 1) {
    return !ticketId || !guard?.doneTicketIds.has(ticketId);
  }
  return Boolean(ticketId && guard?.isolatedTicketIds.has(ticketId));
}

export function normalizeSwarmBoardPosts(
  raw: unknown,
  guard?: SwarmBoardBlindGuard,
  onRedacted?: () => void,
): ResearchSwarmBoardPostSnapshot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ResearchSwarmBoardPostSnapshot[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const rec = asRec(raw[i]);
    if (rec && isBoardPostBlindIsolated(rec, guard)) {
      onRedacted?.();
      continue;
    }
    const authorId = asStr(rec?.authorId);
    if (!rec || !authorId) continue;
    const seq = typeof rec.seq === "number" && Number.isFinite(rec.seq) ? Math.max(0, Math.floor(rec.seq)) : i + 1;
    const kind: ResearchSwarmBoardPostKind = VALID_POST_KINDS.has(rec.kind as ResearchSwarmBoardPostKind)
      ? (rec.kind as ResearchSwarmBoardPostKind)
      : "progress";
    const targetIds = Array.isArray(rec.targetIds)
      ? rec.targetIds.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim())
      : [];
    const authorName = asStr(rec.authorName);
    const ticketId = asStr(rec.ticketId);
    const artifacts = normalizeArtifactList(rec.artifacts);
    out.push({
      seq,
      authorId,
      ...(authorName ? { authorName } : {}),
      targetIds,
      kind,
      ...(ticketId ? { ticketId } : {}),
      text: typeof rec.text === "string" ? rec.text : "",
      ...(artifacts.length > 0 ? { artifacts } : {}),
      createdAt: asStr(rec.createdAt) ?? new Date(0).toISOString(),
    });
  }
  return out;
}

export function normalizeRedactedBoardPostCount(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.floor(raw));
}

export type ReconciledPlanStatus = ResearchPlanStatus | "settled";

export interface ReconciledPlanDisplay {
  readonly displayStatus: ReconciledPlanStatus;
  readonly plan: ResearchPlanSnapshot;
}

const TERMINAL_MEMBER_STATUS = new Set<ResearchSwarmMemberStatus>(["done", "stopped", "failed"]);
const ACTIVE_OR_BLOCKED_TICKET_STATUS = new Set<ResearchTicketStatus>([
  "running",
  "claimed",
  "parked",
  "blocked",
]);

function isLastBoardPostDecision(posts: readonly ResearchSwarmBoardPostSnapshot[] | undefined): boolean {
  if (!posts || posts.length === 0) return false;
  let last = posts[0]!;
  for (let i = 1; i < posts.length; i += 1) {
    const candidate = posts[i]!;
    if (candidate.seq >= last.seq) last = candidate;
  }
  return last.kind === "decision";
}

/**
 * Defensive display-state reconciliation for legacy snapshots where every swarm member has
 * reached a terminal status while the host plan row stayed `active` and bound tasks remained
 * `ready`/`pending`.
 */
export function reconcilePlanDisplayStatus(plan: ResearchPlanSnapshot): ReconciledPlanDisplay {
  if (plan.status === "completed" || plan.status === "failed") {
    const hasStaleTicket = plan.tickets.some((t) => t.status === "running");
    const hasStaleMember = Boolean(plan.members?.some((m) => m.status === "working"));
    if (!hasStaleTicket && !hasStaleMember) {
      return { displayStatus: plan.status, plan };
    }
    const ticketTarget = plan.status === "completed" ? ("done" as const) : ("failed" as const);
    const memberTarget = plan.status === "completed" ? ("done" as const) : ("stopped" as const);
    return {
      displayStatus: plan.status,
      plan: {
        ...plan,
        tickets: hasStaleTicket
          ? plan.tickets.map((t) => (t.status === "running" ? { ...t, status: ticketTarget } : t))
          : plan.tickets,
        members:
          hasStaleMember && plan.members
            ? plan.members.map((m) => (m.status === "working" ? { ...m, status: memberTarget } : m))
            : plan.members,
      },
    };
  }
  if (plan.status !== "active") {
    return { displayStatus: plan.status, plan };
  }
  const members = plan.members ?? [];
  if (members.length === 0 || !members.every((m) => TERMINAL_MEMBER_STATUS.has(m.status))) {
    return { displayStatus: plan.status, plan };
  }
  if (plan.tickets.some((t) => ACTIVE_OR_BLOCKED_TICKET_STATUS.has(t.status))) {
    return { displayStatus: plan.status, plan };
  }

  const allMembersDone = members.every((m) => m.status === "done");
  const doneMemberTicketIds = new Set<string>();
  for (const m of members) {
    if (m.status === "done" && m.currentTicketId) doneMemberTicketIds.add(m.currentTicketId);
  }

  const openTickets = plan.tickets.filter((t) => t.status !== "done" && t.status !== "invalidated");
  const openTasks = openTickets.filter((t) => t.kind === "task");
  const hasFailedTicket = openTickets.some((t) => t.status === "failed");
  const hasOpenGate = openTickets.some(
    (t) => t.kind !== "task" || Boolean(t.pendingParamCard) || t.blindVisibility === "isolated",
  );
  const allOpenTasksMatched = openTasks.every((t) => doneMemberTicketIds.has(t.id));
  const lastPostIsDecision = isLastBoardPostDecision(plan.boardPosts);

  if (
    allMembersDone &&
    !hasFailedTicket &&
    !hasOpenGate &&
    ((plan.tickets.length > 0 && allOpenTasksMatched) || lastPostIsDecision)
  ) {
    const tickets = plan.tickets.map((t) =>
      t.kind === "task" &&
      (t.status === "ready" || t.status === "pending") &&
      t.blindVisibility !== "isolated" &&
      !t.pendingParamCard &&
      doneMemberTicketIds.has(t.id)
        ? { ...t, status: "done" as const }
        : t,
    );
    return {
      displayStatus: "completed",
      plan: {
        ...plan,
        status: "completed",
        tickets,
      },
    };
  }

  return { displayStatus: "settled", plan };
}
