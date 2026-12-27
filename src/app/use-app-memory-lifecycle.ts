import { effect, signal } from "nsh";
import { isSameProjectScope } from "./job-project-scope";
import { createMemoryLifecycleActions, type MemoryUndoOutcome } from "./memory-lifecycle-actions";
import type { DroneClient } from "../client/types";
import {
  createMemoryLifecycleClient, isKnowledgeActivityEvent, isMemoryLedgerChangedEvent,
  isPendingMemoryConflict, normalizeKnowledgeActivityEvent,
  type CoreProfileSnapshot, type KnowledgeActivityEvent, type KnowledgeProposalHistoryItem,
  type MemoryActivityEntry, type MemoryArchiveEntry, type MemoryConflictItem,
  type MemoryLifecycleRpcApi, type MemoryPolicySettings,
} from "../client/memory-lifecycle-client";

export type { MemoryUndoOutcome };

export interface AppMemoryLifecycleOptions {
  readonly getClient: () => DroneClient | null | undefined;
  readonly getSessionId?: () => string | null | undefined;
  readonly getProjectCwd?: () => string | null | undefined;
  readonly debounceMs?: number;
  readonly apiOverride?: MemoryLifecycleRpcApi;
}

export type MemoryRefreshShard = "core" | "activity" | "timeline" | "archive" | "conflicts" | "policy";

/** Select minimal refresh shards for a `memory_ledger_changed` event to avoid redundant RPC storms. */
export function selectRefreshShardsForLedgerEvent(event: {
  readonly scope?: string;
  readonly reason?: string;
  readonly deltaSummary?: string;
}): readonly MemoryRefreshShard[] {
  const reason = (event.reason ?? "").trim().toLowerCase();
  const summary = (event.deltaSummary ?? "").trim().toLowerCase();
  const tag = `${reason} ${summary}`.trim();
  if (/policy/.test(reason) || (!reason && /^policy\b/.test(summary))) return ["policy"];
  if (/conflict|冲突|铁律/.test(tag)) {
    return /archive|restore|demote|归档|恢复|降级/.test(tag)
      ? ["conflicts", "core", "activity", "timeline", "archive"]
      : ["conflicts", "core", "activity", "timeline"];
  }
  if (/toggle[_-]?lock/.test(reason) || (!reason && /^(?:un)?lock\b/.test(summary))) {
    return ["core", "activity", "timeline"];
  }
  if (event.scope === "core_profile" || /core[_-]?profile|promote|demote|降级/.test(tag)) return ["core", "activity", "timeline", "archive"];
  if (/archive|restore|归档|恢复/.test(tag)) return ["archive", "activity", "timeline"];
  return ["core", "activity", "timeline", "archive", "conflicts"];
}

const EMPTY_CORE: CoreProfileSnapshot = { global: [], project: [], maxTotal: 30 };
const DEFAULT_POLICY: MemoryPolicySettings = { mode: "auto_reversible", k2AutoAppend: true };

/**
 * Standalone reactive controller for Item #650 memory lifecycle & knowledge undo/batch flows.
 * Subscribes to `memory_ledger_changed` and `knowledge_activity` without touching
 * `use-app-knowledge-inspector.ts` (386L).
 */
export function createAppMemoryLifecycle(options: AppMemoryLifecycleOptions) {
  const coreProfile = signal<CoreProfileSnapshot>(EMPTY_CORE);
  const activities = signal<readonly MemoryActivityEntry[]>([]);
  const timelineActivities = signal<readonly MemoryActivityEntry[]>([]);
  const archive = signal<readonly MemoryArchiveEntry[]>([]);
  const conflicts = signal<readonly MemoryConflictItem[]>([]);
  const policy = signal<MemoryPolicySettings>(DEFAULT_POLICY);
  const knowledgeHistory = signal<readonly KnowledgeProposalHistoryItem[]>([]);
  const recentKnowledgeActivities = signal<readonly KnowledgeActivityEvent[]>([]);
  const ledgerVersion = signal(0);
  const loading = signal(false);
  const lastError = signal<string | null>(null);

  let disposed = false;
  let unsubscribe: (() => void) | null = null;
  let ledgerDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingShards = new Set<MemoryRefreshShard>();
  let cachedClient: DroneClient | null | undefined;
  let cachedApi: MemoryLifecycleRpcApi | null = null;
  let scopeEpoch = 0;
  let lastTrackedCwd: string | undefined;
  let coreSeq = 0;
  let actSeq = 0;
  let timelineActSeq = 0;
  let archSeq = 0;
  let confSeq = 0;
  let polSeq = 0;
  let histSeq = 0;
  let refreshAllSeq = 0;
  const recentLockOverrides = new Map<string, { locked: boolean; at: number }>();

  const applyLockOverrides = (list: readonly MemoryActivityEntry[]): MemoryActivityEntry[] => {
    const now = Date.now();
    return list.map((entry) => {
      const targetKey = entry.targetId ?? entry.activityId;
      const ov = recentLockOverrides.get(targetKey) ?? recentLockOverrides.get(entry.activityId);
      if (!ov) return entry;
      if (typeof entry.locked === "boolean") {
        if (entry.locked === ov.locked) {
          recentLockOverrides.delete(targetKey);
          recentLockOverrides.delete(entry.activityId);
          return entry;
        }
        if (now - ov.at < 1500) return { ...entry, locked: ov.locked };
        recentLockOverrides.delete(targetKey);
        recentLockOverrides.delete(entry.activityId);
        return entry;
      }
      if (now - ov.at > 60_000) {
        recentLockOverrides.delete(targetKey);
        recentLockOverrides.delete(entry.activityId);
        return entry;
      }
      return { ...entry, locked: ov.locked };
    });
  };

  const getApi = (): MemoryLifecycleRpcApi => {
    if (options.apiOverride) return options.apiOverride;
    const cur = options.getClient();
    if (cur !== cachedClient || !cachedApi) {
      cachedClient = cur;
      cachedApi = createMemoryLifecycleClient(cur);
    }
    return cachedApi;
  };
  const projectCwd = () => options.getProjectCwd?.()?.trim() || undefined;
  const sessionId = () => options.getSessionId?.()?.trim() || undefined;

  const refreshCoreProfile = async () => {
    const epoch = scopeEpoch; const seq = ++coreSeq;
    try { const snap = await getApi().listCoreProfile({ projectCwd: projectCwd() }); if (!disposed && epoch === scopeEpoch && seq === coreSeq) coreProfile.set(snap); } catch { /* Host predates Wave 2. */ }
  };
  const refreshActivity = async (limit = 20) => {
    const epoch = scopeEpoch; const seq = ++actSeq;
    try { const list = await getApi().listActivity({ sessionId: sessionId(), projectCwd: projectCwd(), limit }); if (!disposed && epoch === scopeEpoch && seq === actSeq) activities.set(applyLockOverrides(list)); } catch { /* Graceful fallback. */ }
  };
  const refreshTimelineActivity = async (limit = 50) => {
    const epoch = scopeEpoch; const seq = ++timelineActSeq;
    try { const list = await getApi().listActivity({ projectCwd: projectCwd(), limit }); if (!disposed && epoch === scopeEpoch && seq === timelineActSeq) timelineActivities.set(applyLockOverrides(list)); } catch { /* Graceful fallback. */ }
  };
  const refreshConflicts = async () => {
    const epoch = scopeEpoch; const seq = ++confSeq;
    try { const list = await getApi().listConflicts({ projectCwd: projectCwd() }); if (!disposed && epoch === scopeEpoch && seq === confSeq) conflicts.set(list.filter(isPendingMemoryConflict)); } catch { /* Graceful fallback. */ }
  };
  const refreshArchive = async (limit = 30) => {
    const epoch = scopeEpoch; const seq = ++archSeq;
    try { const list = await getApi().listArchive({ projectCwd: projectCwd(), limit }); if (!disposed && epoch === scopeEpoch && seq === archSeq) archive.set(list); } catch { /* Graceful fallback. */ }
  };
  const refreshPolicy = async () => {
    const epoch = scopeEpoch; const seq = ++polSeq;
    try { const next = await getApi().getPolicy(); if (!disposed && epoch === scopeEpoch && seq === polSeq) policy.set(next); } catch { /* Graceful fallback. */ }
  };
  const refreshKnowledgeHistory = async (limit = 20) => {
    const epoch = scopeEpoch; const seq = ++histSeq;
    try { const list = await getApi().listProposalHistory({ projectCwd: projectCwd(), limit }); if (!disposed && epoch === scopeEpoch && seq === histSeq) knowledgeHistory.set(list); } catch { /* Graceful fallback. */ }
  };

  const refreshAll = async () => {
    if (disposed) return;
    const epoch = scopeEpoch;
    const seq = ++refreshAllSeq;
    loading.set(true);
    try {
      await Promise.all([refreshCoreProfile(), refreshActivity(), refreshTimelineActivity(), refreshArchive(), refreshConflicts(), refreshPolicy(), refreshKnowledgeHistory()]);
    } finally {
      if (!disposed && epoch === scopeEpoch && seq === refreshAllSeq) loading.set(false);
    }
  };

  const actions = createMemoryLifecycleActions({
    isDisposed: () => disposed,
    getScopeEpoch: () => scopeEpoch,
    getApi,
    projectCwd,
    recentLockOverrides,
    coreProfile,
    activities,
    timelineActivities,
    archive,
    conflicts,
    policy,
    knowledgeHistory,
    recentKnowledgeActivities,
    lastError,
    refreshCoreProfile,
    refreshActivity,
    refreshTimelineActivity,
    refreshArchive,
    refreshKnowledgeHistory,
  });

  const clearLedgerDebounce = () => {
    if (ledgerDebounceTimer !== null) { clearTimeout(ledgerDebounceTimer); ledgerDebounceTimer = null; }
    pendingShards.clear();
  };

  const flushLedgerShards = (epoch: number) => {
    ledgerDebounceTimer = null;
    if (disposed || epoch !== scopeEpoch || pendingShards.size === 0) { pendingShards.clear(); return; }
    const shards = Array.from(pendingShards);
    pendingShards.clear();
    for (const shard of shards) {
      if (shard === "core") void refreshCoreProfile();
      else if (shard === "activity") void refreshActivity();
      else if (shard === "timeline") void refreshTimelineActivity();
      else if (shard === "archive") void refreshArchive();
      else if (shard === "conflicts") void refreshConflicts();
      else if (shard === "policy") void refreshPolicy();
    }
  };

  const scheduleLedgerRefresh = (event: { readonly scope?: string; readonly reason?: string; readonly deltaSummary?: string }, epoch: number) => {
    for (const shard of selectRefreshShardsForLedgerEvent(event)) pendingShards.add(shard);
    const delay = options.debounceMs ?? 120;
    if (ledgerDebounceTimer !== null) { clearTimeout(ledgerDebounceTimer); ledgerDebounceTimer = null; }
    if (delay <= 0) { flushLedgerShards(epoch); return; }
    ledgerDebounceTimer = setTimeout(() => flushLedgerShards(epoch), delay);
  };

  effect(() => {
    // Read all reactive dependencies unconditionally BEFORE any guard (NSH reactivity rule).
    const client = options.getClient();
    const sid = options.getSessionId?.();
    const cwd = options.getProjectCwd?.();
    if (disposed) return;

    const normalizedCwd = cwd?.trim() || undefined;
    const epoch = ++scopeEpoch;
    const projectChanged = lastTrackedCwd !== undefined && !isSameProjectScope(lastTrackedCwd, normalizedCwd ?? "");
    lastTrackedCwd = normalizedCwd;

    clearLedgerDebounce();
    unsubscribe?.();
    unsubscribe = null;

    if (client?.events?.subscribe) {
      unsubscribe = client.events.subscribe((event: unknown) => {
        if (disposed || epoch !== scopeEpoch) return;
        if (isMemoryLedgerChangedEvent(event)) {
          ledgerVersion.set(event.version);
          scheduleLedgerRefresh(event as { scope?: string; reason?: string; deltaSummary?: string }, epoch);
        } else if (isKnowledgeActivityEvent(event)) {
          const norm = normalizeKnowledgeActivityEvent(event);
          const curCwd = projectCwd();
          const sameScope = !norm.projectCwd || !curCwd || isSameProjectScope(norm.projectCwd, curCwd);
          if (sameScope) {
            if (norm.action === "undo") {
              recentKnowledgeActivities.update((list) => list.filter((e) => e.proposalId !== norm.proposalId));
            } else if (norm.action === "create" || norm.action === "append") {
              recentKnowledgeActivities.update((list) => [norm, ...list.filter((e) => e.proposalId !== norm.proposalId)].slice(0, 10));
            }
          }
          void refreshKnowledgeHistory();
        }
      });
    }
    if (projectChanged || sid !== undefined || cwd !== undefined) {
      queueMicrotask(() => {
        if (disposed || epoch !== scopeEpoch) return;
        if (projectChanged) {
          recentLockOverrides.clear();
          recentKnowledgeActivities.set([]);
          lastError.set(null);
        }
        if (sid !== undefined || cwd !== undefined) void refreshAll();
      });
    }
    return () => {
      clearLedgerDebounce();
      unsubscribe?.();
      unsubscribe = null;
    };
  });

  const dispose = () => { disposed = true; clearLedgerDebounce(); recentLockOverrides.clear(); unsubscribe?.(); unsubscribe = null; };

  return {
    coreProfile, activities, timelineActivities, archive, conflicts, policy, knowledgeHistory, recentKnowledgeActivities,
    ledgerVersion, loading, lastError, refreshAll, refreshCoreProfile, refreshActivity, refreshTimelineActivity, refreshArchive,
    refreshConflicts, refreshPolicy, refreshKnowledgeHistory, ...actions,
    clearError: () => lastError.set(null), dispose,
  };
}
