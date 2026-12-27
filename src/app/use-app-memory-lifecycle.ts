import { batch, effect, signal } from "nsh";
import { isSameProjectScope } from "./job-project-scope";
import type { DroneClient } from "../client/types";
import {
  createMemoryLifecycleClient, isConflictError, isKnowledgeActivityEvent, isMemoryLedgerChangedEvent,
  isPendingMemoryConflict, normalizeKnowledgeActivityEvent,
  type CoreProfileSnapshot, type DemoteCoreProfileInput, type KnowledgeActivityEvent, type KnowledgeBatchResolveItem,
  type KnowledgeBatchResolveResult, type KnowledgeProposalHistoryItem, type MemoryActivityEntry,
  type MemoryArchiveEntry, type MemoryConflictDecision, type MemoryConflictItem,
  type MemoryLifecycleRpcApi, type MemoryPolicyMode, type MemoryPolicySettings, type UpsertCoreProfileInput,
} from "../client/memory-lifecycle-client";
import { language } from "../i18n";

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
  const tag = `${event.reason ?? ""} ${event.deltaSummary ?? ""}`.trim().toLowerCase();
  if (/policy/.test(tag)) return ["policy"];
  if (/toggle[_-]?lock|^(?:un)?lock\b|\block\s/.test(tag)) return ["core", "activity", "timeline"];
  if (event.scope === "core_profile" || /core[_-]?profile|promote|demote/.test(tag)) return ["core", "activity", "timeline"];
  if (/conflict/.test(tag)) return ["conflicts", "core", "activity", "timeline"];
  if (/archive|restore/.test(tag)) return ["archive", "activity", "timeline"];
  return ["core", "activity", "timeline", "archive", "conflicts"];
}

export interface MemoryUndoOutcome {
  readonly ok: boolean;
  readonly conflict?: boolean;
  readonly error?: string;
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

  const upsertCoreProfile = async (input: UpsertCoreProfileInput) => {
    const epoch = scopeEpoch;
    lastError.set(null);
    const saved = await getApi().upsertCoreProfile({ ...input, projectCwd: input.projectCwd ?? projectCwd() });
    if (!disposed && epoch === scopeEpoch) await refreshCoreProfile();
    return saved;
  };

  const demoteCoreProfile = async (input: DemoteCoreProfileInput) => {
    const epoch = scopeEpoch;
    lastError.set(null);
    try {
      const res = await getApi().demoteCoreProfile({
        id: input.id,
        scope: input.scope,
        projectCwd: input.projectCwd ?? projectCwd(),
      });
      if (!disposed && epoch === scopeEpoch) await Promise.all([refreshCoreProfile(), refreshActivity(), refreshTimelineActivity()]);
      return res;
    } catch (err) {
      if (!disposed && epoch === scopeEpoch) lastError.set(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const toggleLock = async (id: string, locked: boolean, overrideProjectCwd?: string): Promise<boolean> => {
    const epoch = scopeEpoch;
    lastError.set(null);
    try {
      await getApi().toggleLock({ id, locked, projectCwd: overrideProjectCwd ?? projectCwd() });
      if (disposed || epoch !== scopeEpoch) return false;
      recentLockOverrides.set(id, { locked, at: Date.now() });
      const patchLock = (list: readonly MemoryActivityEntry[]) =>
        list.map((a) => ((a.targetId ?? a.activityId) === id || a.activityId === id ? { ...a, locked } : a));
      batch(() => {
        coreProfile.update((s) => ({
          ...s,
          global: s.global.map((i) => (i.id === id ? { ...i, locked } : i)),
          project: s.project.map((i) => (i.id === id ? { ...i, locked } : i)),
        }));
        activities.update(patchLock);
        timelineActivities.update(patchLock);
      });
      return true;
    } catch (err) {
      if (!disposed && epoch === scopeEpoch) lastError.set(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const undoActivity = async (input: { activityId?: string; undoGroupId?: string }): Promise<MemoryUndoOutcome> => {
    const epoch = scopeEpoch;
    lastError.set(null);
    try {
      const res = await getApi().undoActivity(input);
      if (disposed) return { ok: false };
      if (res.undone && epoch === scopeEpoch) {
        const now = new Date().toISOString();
        const patchUndo = (list: readonly MemoryActivityEntry[]) =>
          list.map((a) => ((input.activityId && a.activityId === input.activityId) || (input.undoGroupId && a.undoGroupId === input.undoGroupId) ? { ...a, undoneAt: now, reversible: false } : a));
        batch(() => {
          activities.update(patchUndo);
          timelineActivities.update(patchUndo);
        });
        void refreshCoreProfile();
      }
      return { ok: res.undone };
    } catch (err) {
      const conflict = isConflictError(err);
      const msg = conflict
        ? (language() === "zh" ? "该记录已被手动修改，无法自动撤销。" : "Entry was modified externally; cannot auto-undo.")
        : (err instanceof Error ? err.message : String(err));
      if (!disposed && epoch === scopeEpoch) lastError.set(msg);
      return { ok: false, conflict, error: msg };
    }
  };

  const restoreArchive = async (archiveId: string, entryProjectCwd?: string) => {
    const epoch = scopeEpoch;
    lastError.set(null);
    const restored = await getApi().restoreArchive({ archiveId, projectCwd: entryProjectCwd });
    if (!disposed && epoch === scopeEpoch) archive.update((list) => list.filter((a) => a.archiveId !== archiveId));
    return restored;
  };

  const resolveConflict = async (conflictId: string, decision: MemoryConflictDecision): Promise<boolean> => {
    const epoch = scopeEpoch;
    lastError.set(null);
    try {
      const res = await getApi().resolveConflict({ conflictId, decision });
      if (!disposed && epoch === scopeEpoch && res.resolved) {
        conflicts.update((list) => list.filter((c) => c.conflictId !== conflictId));
        void refreshCoreProfile();
      }
      return res.resolved;
    } catch (err) {
      if (!disposed && epoch === scopeEpoch) lastError.set(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const setPolicy = async (mode: MemoryPolicyMode) => {
    const epoch = scopeEpoch;
    lastError.set(null);
    const next = await getApi().setPolicy({ mode });
    if (!disposed && epoch === scopeEpoch) policy.set(next);
    return next;
  };

  const undoKnowledgeProposal = async (id: string, expectedHash?: string): Promise<MemoryUndoOutcome> => {
    const epoch = scopeEpoch;
    lastError.set(null);
    try {
      const res = await getApi().undoProposal({ id, expectedHash, projectCwd: projectCwd() });
      if (!disposed && epoch === scopeEpoch && res.undone) {
        const now = new Date().toISOString();
        batch(() => {
          knowledgeHistory.update((list) => list.map((h) => (h.id === id ? { ...h, undoneAt: now, reversible: false } : h)));
          recentKnowledgeActivities.update((list) => list.filter((e) => e.proposalId !== id));
        });
      }
      return { ok: res.undone };
    } catch (err) {
      const conflict = isConflictError(err);
      const msg = conflict
        ? (language() === "zh" ? "目标笔记已被外部修改，无法自动回滚。" : "Target note changed externally; cannot auto-undo.")
        : (err instanceof Error ? err.message : String(err));
      if (!disposed && epoch === scopeEpoch) lastError.set(msg);
      return { ok: false, conflict, error: msg };
    }
  };

  const resolveKnowledgeBatch = async (items: readonly KnowledgeBatchResolveItem[]): Promise<KnowledgeBatchResolveResult> => {
    const epoch = scopeEpoch;
    lastError.set(null);
    const result = await getApi().resolveProposalBatch(items);
    if (!disposed && epoch === scopeEpoch) void refreshKnowledgeHistory();
    return result;
  };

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
    refreshConflicts, refreshPolicy, refreshKnowledgeHistory, upsertCoreProfile, demoteCoreProfile, toggleLock,
    undoActivity, restoreArchive, resolveConflict, setPolicy, undoKnowledgeProposal, resolveKnowledgeBatch,
    clearError: () => lastError.set(null), dispose,
  };
}
