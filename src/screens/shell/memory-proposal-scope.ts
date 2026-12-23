import { isSameProjectScope, normalizeScopePath } from "../../app/job-project-scope";
import type { MemoryItem, MemoryProposal } from "../../client/types";

export type RecentAcceptedScope = "session" | "project";

/**
 * Shape reserved for Wave 2 host persistence (`drone-memory-receipts.jsonl`)
 * and local scoped recent-accepted selectors.
 */
export interface RecentAcceptedMemoryItem {
  readonly id: string;
  readonly memoryId?: string;
  readonly proposalId?: string;
  readonly sessionId?: string;
  readonly projectCwd?: string;
  readonly scope: "project" | "global";
  readonly title: string;
  readonly content: string;
  readonly updatedAt?: number;
  readonly acceptedAt?: number;
}

/** UI view model rendered inside the Right Inspector "近期已采纳记忆" section. */
export interface RecentAcceptedMemory {
  readonly id: string;
  readonly scope: "project" | "global";
  readonly title: string;
  readonly content: string;
  readonly updatedAt: number;
  readonly sessionId?: string;
  readonly projectCwd?: string;
}

/**
 * Extends the current generated `MemoryProposal` type with optional fields
 * arriving in Wave 2 protocol sync (`legacyUnscoped`, timestamps) without
 * touching `protocol.generated.ts`.
 */
export interface ScopableMemoryProposal extends MemoryProposal {
  readonly legacyUnscoped?: boolean;
  readonly updatedAt?: number;
  readonly acceptedAt?: number;
}

export interface SelectScopedRecentAcceptedInput {
  readonly sessionId?: string | null;
  readonly activeProjectCwd?: string | null;
  readonly scope?: RecentAcceptedScope;
  readonly memoryProposals?: readonly ScopableMemoryProposal[];
  readonly memoryItems?: readonly MemoryItem[];
  readonly sessionAcceptedIds?: ReadonlySet<string> | readonly string[] | null;
  readonly serverRecentAccepted?: readonly RecentAcceptedMemoryItem[] | null;
  readonly limit?: number;
}

const DEFAULT_RECENT_LIMIT = 6;

function trimId(raw: string | null | undefined): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function toIdSet(raw: ReadonlySet<string> | readonly string[] | null | undefined): ReadonlySet<string> {
  if (!raw) return new Set();
  if (raw instanceof Set) return raw;
  const set = new Set<string>();
  for (const id of raw) {
    const trimmed = trimId(id);
    if (trimmed) set.add(trimmed);
  }
  return set;
}

/** Fail-closed normalized project path equality (delegates to shared scope normalizer). */
export function isSameNormalizedProjectPath(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return isSameProjectScope(a, b);
}

/** True iff `proposal` is pending, not marked `legacyUnscoped`, and strictly owned by `sessionId`. */
export function isPendingMemoryProposalForSession(
  proposal: ScopableMemoryProposal,
  sessionId: string | null | undefined,
): boolean {
  const sid = trimId(sessionId);
  if (!sid) return false;
  if (proposal.status && proposal.status !== "pending") return false;
  if (proposal.legacyUnscoped) return false;
  const src = trimId(proposal.sourceSessionId);
  return Boolean(src && src === sid);
}

/**
 * Fail-closed pending memory proposal filter for Conversation right-inspector surfaces.
 * - Missing/empty `sessionId` returns `[]`.
 * - Legacy/unscoped proposals (`legacyUnscoped` or missing `sourceSessionId`) never leak into sessions.
 * - Proposals from other sessions are 100% excluded.
 */
export function filterPendingMemoryProposalsForSession(
  proposals: readonly ScopableMemoryProposal[] | undefined,
  opts?: { readonly sessionId?: string | null },
): readonly MemoryProposal[] {
  const sid = trimId(opts?.sessionId);
  if (!sid || !proposals?.length) return [];
  return proposals.filter((p) => isPendingMemoryProposalForSession(p, sid));
}

interface CandidateEntry {
  readonly item: RecentAcceptedMemory;
  readonly priority: number;
  readonly order: number;
  readonly memoryId?: string;
  readonly proposalId?: string;
  readonly titleKey: string;
}

/**
 * Fail-closed selector for the Inspector "近期已采纳记忆" list.
 *
 * - `scope === "session"` (default):
 *   - Requires a non-empty `sessionId` (returns `[]` otherwise).
 *   - `serverRecentAccepted`: only `r.sessionId === sessionId`.
 *   - Local accepted `memoryProposals`: only non-legacy with `p.sourceSessionId === sessionId`.
 *   - Local `memoryItems`: ONLY when `item.id` is explicitly in `sessionAcceptedIds`
 *     (never leaks unrelated historical global memories or other sessions' memories).
 * - `scope === "project"`:
 *   - Requires a valid normalized `activeProjectCwd` (returns `[]` otherwise).
 *   - `serverRecentAccepted`: only `isSameNormalizedProjectPath(r.projectCwd, activeProjectCwd)`.
 *   - Local accepted `memoryProposals`: only non-legacy with `isSameNormalizedProjectPath(p.sourceProjectCwd, activeProjectCwd)`.
 *   - Local `memoryItems`: ONLY `item.scope === "project"` with matching normalized `projectCwd`
 *     (never leaks unrelated global history or other projects' memories).
 *
 * Results are deduplicated across server receipts / accepted proposals / local items,
 * sorted newest-first, and capped at `limit` (default 6).
 */
export function selectScopedRecentAcceptedMemories(
  input: SelectScopedRecentAcceptedInput,
): readonly RecentAcceptedMemory[] {
  const scope: RecentAcceptedScope = input.scope ?? "session";
  const limit = input.limit ?? DEFAULT_RECENT_LIMIT;
  if (limit <= 0) return [];

  const sid = trimId(input.sessionId);
  const activeNorm = normalizeScopePath(input.activeProjectCwd);
  if (scope === "session" && !sid) return [];
  if (scope === "project" && !activeNorm) return [];

  const acceptedIds = toIdSet(input.sessionAcceptedIds);
  const candidates: CandidateEntry[] = [];
  let seq = 0;

  // 1. Server-persisted receipts (highest precedence on deduplication)
  for (const r of input.serverRecentAccepted ?? []) {
    const recSid = trimId(r.sessionId);
    const recCwd = normalizeScopePath(r.projectCwd);
    const allowed =
      scope === "session"
        ? Boolean(sid && recSid === sid)
        : Boolean(activeNorm && recCwd && recCwd === activeNorm);
    if (!allowed) continue;
    const titleKey = `${r.scope}:${r.title.trim().toLowerCase()}`;
    candidates.push({
      priority: 3,
      order: seq++,
      memoryId: trimId(r.memoryId) || undefined,
      proposalId: trimId(r.proposalId) || undefined,
      titleKey,
      item: {
        id: r.id,
        scope: r.scope,
        title: r.title,
        content: r.content,
        updatedAt: r.acceptedAt ?? r.updatedAt ?? 0,
        sessionId: recSid || undefined,
        projectCwd: recCwd || undefined,
      },
    });
  }

  // 2. Local accepted proposals (strictly scoped by session or sourceProjectCwd)
  for (const p of input.memoryProposals ?? []) {
    if (p.status !== "accepted" || p.legacyUnscoped) continue;
    const propSid = trimId(p.sourceSessionId);
    const propCwd = normalizeScopePath(p.sourceProjectCwd);
    const allowed =
      scope === "session"
        ? Boolean(sid && propSid === sid)
        : Boolean(activeNorm && propCwd && propCwd === activeNorm);
    if (!allowed) continue;
    const memScope = p.suggestedLayer ?? p.suggestedScope;
    const titleKey = `${memScope}:${p.title.trim().toLowerCase()}`;
    candidates.push({
      priority: 1,
      order: seq++,
      memoryId: `mem-prop-${p.id}`,
      proposalId: p.id,
      titleKey,
      item: {
        id: `accepted-${p.id}`,
        scope: memScope,
        title: p.title,
        content: p.summary,
        updatedAt: p.acceptedAt ?? p.updatedAt ?? 0,
        sessionId: propSid || undefined,
        projectCwd: propCwd || undefined,
      },
    });
  }

  // 3. Local memory items (fail-closed: zero unconditional global/unscoped fallback)
  for (const m of input.memoryItems ?? []) {
    const allowed =
      scope === "session"
        ? acceptedIds.has(m.id)
        : m.scope === "project" && isSameNormalizedProjectPath(m.projectCwd, activeNorm);
    if (!allowed) continue;
    const titleKey = `${m.scope}:${m.title.trim().toLowerCase()}`;
    const proposalId = m.id.startsWith("mem-prop-") ? m.id.slice("mem-prop-".length) : undefined;
    candidates.push({
      priority: 2,
      order: seq++,
      memoryId: m.id,
      proposalId,
      titleKey,
      item: {
        id: m.id,
        scope: m.scope,
        title: m.title,
        content: m.content,
        updatedAt: m.updatedAt ?? 0,
        projectCwd: normalizeScopePath(m.projectCwd) || undefined,
      },
    });
  }

  if (!candidates.length) return [];

  // Prefer higher-priority record when same logical memory appears in multiple sources,
  // preserving the newest timestamp across duplicates.
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.item.updatedAt !== a.item.updatedAt) return b.item.updatedAt - a.item.updatedAt;
    return a.order - b.order;
  });

  const kept: RecentAcceptedMemory[] = [];
  const seenIds = new Set<string>();
  const seenMemIds = new Set<string>();
  const seenPropIds = new Set<string>();
  const seenTitleKeys = new Set<string>();

  for (const c of candidates) {
    if (
      seenIds.has(c.item.id) ||
      (c.memoryId && seenMemIds.has(c.memoryId)) ||
      (c.proposalId && seenPropIds.has(c.proposalId)) ||
      seenTitleKeys.has(c.titleKey)
    ) {
      continue;
    }
    seenIds.add(c.item.id);
    if (c.memoryId) seenMemIds.add(c.memoryId);
    if (c.proposalId) seenPropIds.add(c.proposalId);
    seenTitleKeys.add(c.titleKey);
    kept.push(c.item);
  }

  kept.sort((a, b) => b.updatedAt - a.updatedAt);
  return kept.slice(0, limit);
}
