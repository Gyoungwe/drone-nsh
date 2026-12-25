import type {
  ResearchPlanSnapshot,
  ResearchPlanStatus,
} from "../../client/research-plan-ui-types";
import {
  buildLocalProjectGroups,
  matchesStrictProjectDir,
  normalizeScopePath,
  type ResearchPlanProjectGroup,
  type ResearchPlanSummaryItem,
} from "../../client/research-plan-grouped";

export { buildLocalProjectGroups, normalizeScopePath };

export const UNASSIGNED_GROUP_KEY = "__unassigned__";

/**
 * Strict fail-closed project scope matcher:
 * - normalizes trailing slashes, separators, redundant segments, macOS `/private/var|tmp|etc`
 * - lowercases Windows drive / UNC paths
 * - returns `false` whenever either side is empty/blank (zero fail-open leakage)
 */
export function matchesProjectDir(planProjectDir?: string, activeProjectDir?: string): boolean {
  return matchesStrictProjectDir(planProjectDir, activeProjectDir);
}

export function isUnassignedProject(projectDir?: string): boolean {
  return normalizeScopePath(projectDir) === "";
}

export function projectGroupKey(projectDir?: string): string {
  const norm = normalizeScopePath(projectDir);
  return norm || UNASSIGNED_GROUP_KEY;
}

export function projectBaseName(projectDir?: string): string {
  const norm = normalizeScopePath(projectDir);
  if (!norm) return "";
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) || norm : norm;
}

export function projectDisplayLabel(projectDir: string | undefined, explicitName: string | undefined, isZh: boolean): string {
  if (isUnassignedProject(projectDir)) return isZh ? "未绑定项目" : "Unassigned";
  const trimmed = explicitName?.trim();
  if (trimmed) return trimmed;
  return projectBaseName(projectDir) || (isZh ? "未命名项目" : "Untitled Project");
}

/**
 * Status priority for ordering Swarm runs inside a project group:
 * blocked (attention needed) -> active (live) -> failed -> completed
 */
export function planStatusPriority(status: ResearchPlanStatus): number {
  if (status === "blocked") return 0;
  if (status === "active") return 1;
  if (status === "failed") return 2;
  return 3;
}

export function sortPlansByPriorityAndTime<T extends { readonly planId: string; readonly status: ResearchPlanStatus; readonly updatedAt: string }>(
  plans: readonly T[],
): T[] {
  return [...plans].sort((a, b) => {
    const prioDiff = planStatusPriority(a.status) - planStatusPriority(b.status);
    if (prioDiff !== 0) return prioDiff;
    const tDiff = b.updatedAt.localeCompare(a.updatedAt);
    if (tDiff !== 0) return tDiff;
    return a.planId.localeCompare(b.planId);
  });
}

/**
 * Orders project groups for the two-layer directory tree:
 * 1. Active project group (if present)
 * 2. Other named project groups by `updatedAt DESC`, then `projectName ASC`
 * 3. Unassigned historical group strictly pinned at bottom
 */
export function sortProjectGroups(
  groups: readonly ResearchPlanProjectGroup[],
  activeProjectDir?: string,
): ResearchPlanProjectGroup[] {
  const activeKey = normalizeScopePath(activeProjectDir);
  const mapped = groups.map((g) => ({
    ...g,
    plans: sortPlansByPriorityAndTime(g.plans),
  }));
  return mapped.sort((a, b) => {
    const aUnassigned = isUnassignedProject(a.projectDir);
    const bUnassigned = isUnassignedProject(b.projectDir);
    if (aUnassigned !== bUnassigned) return aUnassigned ? 1 : -1;
    const aActive = Boolean(activeKey) && normalizeScopePath(a.projectDir) === activeKey;
    const bActive = Boolean(activeKey) && normalizeScopePath(b.projectDir) === activeKey;
    if (aActive !== bActive) return aActive ? -1 : 1;
    const tDiff = b.updatedAt.localeCompare(a.updatedAt);
    if (tDiff !== 0) return tDiff;
    return a.projectName.localeCompare(b.projectName);
  });
}

/** Merges full snapshots from the active project into host-grouped summary rows for live ticket counts. */
export function enrichGroupsWithSnapshots(
  groups: readonly ResearchPlanProjectGroup[],
  livePlans: readonly ResearchPlanSnapshot[],
): ResearchPlanProjectGroup[] {
  if (livePlans.length === 0) return [...groups];
  const byId = new Map<string, ResearchPlanSnapshot>();
  for (const plan of livePlans) byId.set(plan.planId, plan);
  const seenIds = new Set<string>();

  const nextGroups: ResearchPlanProjectGroup[] = groups.map((group) => {
    const plans = group.plans.map((summary) => {
      seenIds.add(summary.planId);
      const snap = byId.get(summary.planId);
      if (!snap) return summary;
      const done = snap.tickets.filter((t) => t.status === "done").length;
      return {
        ...summary,
        title: snap.title,
        status: snap.status,
        ticketCount: snap.tickets.length,
        doneTicketCount: done,
        memberCount: snap.members?.length ?? summary.memberCount,
        updatedAt: snap.updatedAt,
        ...(snap.projectName ? { projectName: snap.projectName } : {}),
        ...(snap.sessionId ? { sessionId: snap.sessionId } : {}),
      } satisfies ResearchPlanSummaryItem;
    });
    return { ...group, plans };
  });

  // Ensure any newly pushed live plans (not yet in last grouped fetch) appear under their project group
  const missing = livePlans.filter((p) => !seenIds.has(p.planId) && !isUnassignedProject(p.projectDir));
  if (missing.length === 0) return nextGroups;

  const extraGroups = buildLocalProjectGroups(missing);
  for (const extra of extraGroups) {
    const key = normalizeScopePath(extra.projectDir);
    const idx = nextGroups.findIndex((g) => normalizeScopePath(g.projectDir) === key);
    if (idx >= 0) {
      const mergedPlans = [...extra.plans, ...nextGroups[idx]!.plans];
      nextGroups[idx] = {
        ...nextGroups[idx]!,
        planCount: mergedPlans.length,
        updatedAt:
          extra.updatedAt.localeCompare(nextGroups[idx]!.updatedAt) > 0
            ? extra.updatedAt
            : nextGroups[idx]!.updatedAt,
        plans: mergedPlans,
      };
    } else {
      nextGroups.push(extra);
    }
  }
  return nextGroups;
}

const MIN_REAL_EPOCH_MS = 1_000_000_000_000;
const STALE_PLAN_CLOCK_SKEW_GRACE_MS = 60_000;
const TERMINAL_TICKET_STATUSES = new Set<string>(["done", "failed", "invalidated", "cancelled"]);

function isZombieLivePlan(plan: ResearchPlanSnapshot): boolean {
  if (plan.status !== "active" && plan.status !== "blocked") return false;
  return plan.tickets.length > 0 && plan.tickets.every((t) => TERMINAL_TICKET_STATUSES.has(t.status));
}

export interface PreferredPlanOptions {
  readonly selectedPlanId?: string | null;
  readonly initialPlanId?: string | null;
  readonly activeSessionId?: string | null;
  /** When true and `activeSessionId` is set, never force-bind another session's historical plan. */
  readonly strictSessionScope?: boolean;
  /** Plan IDs linked to `activeSessionId` via message tool-calls/mentions or live updates (newest first). */
  readonly sessionLinkedPlanIds?: readonly string[];
  /** True when `activeSessionId` messages show Swarm / `research_plan` activity without an explicit plan ID. */
  readonly sessionHasSwarmActivity?: boolean;
  /** Earliest real epoch ms timestamp of messages in `activeSessionId` (guards against binding stale historical plans). */
  readonly sessionStartedAtMs?: number;
}

/**
 * Picks the active plan strictly from already-scoped plans for the current project:
 * 1. Explicit `selectedPlanId`
 * 2. Explicit `initialPlanId`
 * 3. Plan bound to `activeSessionId` (or linked via `sessionLinkedPlanIds`)
 * 4. Highest-priority / newest plan in `plans` (in `strictSessionScope`, only when
 *    `sessionHasSwarmActivity` is true, constrained by `sessionStartedAtMs - grace`
 *    and excluding zombie all-terminal live plans)
 * Returns `null` when `plans` is empty (never falls back to another project).
 */
export function pickPreferredPlanForScope(
  plans: readonly ResearchPlanSnapshot[],
  opts: PreferredPlanOptions,
): ResearchPlanSnapshot | null {
  if (plans.length === 0) return null;
  if (opts.selectedPlanId) {
    const matched = plans.find((p) => p.planId === opts.selectedPlanId);
    if (matched) return matched;
  }
  if (opts.initialPlanId) {
    const matched = plans.find((p) => p.planId === opts.initialPlanId);
    if (matched) return matched;
  }
  const sid = opts.activeSessionId?.trim();
  if (sid) {
    const sessionMatched = sortPlansByPriorityAndTime(
      plans.filter((p) => p.sessionId?.trim() === sid),
    );
    if (sessionMatched[0]) return sessionMatched[0];

    const linkedIds = opts.sessionLinkedPlanIds;
    if (linkedIds && linkedIds.length > 0) {
      for (const linkedId of linkedIds) {
        const matched = plans.find(
          (p) => p.planId === linkedId && (!p.sessionId || p.sessionId.trim() === sid),
        );
        if (matched) return matched;
      }
      // Explicit plan IDs are known for this session, but none exist in the current cache yet:
      // never silently fall back to an unrelated older plan while waiting for refresh.
      if (opts.strictSessionScope) {
        return null;
      }
    }

    if (opts.strictSessionScope) {
      if (!opts.sessionHasSwarmActivity) return null;

      const minPlanMs =
        typeof opts.sessionStartedAtMs === "number" &&
        Number.isFinite(opts.sessionStartedAtMs) &&
        opts.sessionStartedAtMs >= MIN_REAL_EPOCH_MS
          ? opts.sessionStartedAtMs - STALE_PLAN_CLOCK_SKEW_GRACE_MS
          : undefined;
      const eligibleUnbound = plans.filter((p) => {
        if (p.sessionId?.trim()) return false;
        if (isZombieLivePlan(p)) return false;
        if (minPlanMs === undefined) return true;
        const planMs = Date.parse(p.updatedAt);
        return Number.isFinite(planMs) && planMs >= minPlanMs;
      });

      const unboundLive = sortPlansByPriorityAndTime(
        eligibleUnbound.filter((p) => p.status === "active" || p.status === "blocked"),
      );
      if (unboundLive[0]) return unboundLive[0];

      const unboundNewest = [...eligibleUnbound].sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.planId.localeCompare(b.planId),
      );
      return unboundNewest[0] ?? null;
    }
  }
  return sortPlansByPriorityAndTime(plans)[0] ?? null;
}

export function formatRelativeTime(iso: string | undefined, isZh: boolean, nowMs = Date.now()): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return isZh ? "刚刚" : "now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isZh ? `${diffMin}m 前` : `${diffMin}m`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return isZh ? `${diffHour}h 前` : `${diffHour}h`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return isZh ? `${diffDay}d 前` : `${diffDay}d`;
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

export function formatRunProgress(item: Pick<ResearchPlanSummaryItem, "ticketCount" | "doneTicketCount">, isZh: boolean): string {
  if (item.ticketCount <= 0) return isZh ? "0 项" : "0/0";
  if (item.doneTicketCount !== undefined) {
    return `${item.doneTicketCount}/${item.ticketCount}`;
  }
  return isZh ? `${item.ticketCount} 项` : `${item.ticketCount} tasks`;
}
