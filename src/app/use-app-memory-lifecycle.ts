import { batch, effect, signal } from "nsh";
import type { DroneClient } from "../client/types";
import {
  createMemoryLifecycleClient, isConflictError, isKnowledgeActivityEvent, isMemoryLedgerChangedEvent,
  type CoreProfileSnapshot, type KnowledgeActivityEvent, type KnowledgeBatchResolveItem,
  type KnowledgeBatchResolveResult, type KnowledgeProposalHistoryItem, type MemoryActivityEntry,
  type MemoryArchiveEntry, type MemoryConflictDecision, type MemoryConflictItem,
  type MemoryLifecycleRpcApi, type MemoryPolicyMode, type MemoryPolicySettings, type UpsertCoreProfileInput,
} from "../client/memory-lifecycle-client";
import { language } from "../i18n";

export interface AppMemoryLifecycleOptions {
  readonly getClient: () => DroneClient | null | undefined;
  readonly getSessionId?: () => string | null | undefined;
  readonly getProjectCwd?: () => string | null | undefined;
  readonly apiOverride?: MemoryLifecycleRpcApi;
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
  let cachedClient: DroneClient | null | undefined;
  let cachedApi: MemoryLifecycleRpcApi | null = null;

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
    try { const snap = await getApi().listCoreProfile({ projectCwd: projectCwd() }); if (!disposed) coreProfile.set(snap); } catch { /* Host predates Wave 2. */ }
  };
  const refreshActivity = async (limit = 20) => {
    try { const list = await getApi().listActivity({ sessionId: sessionId(), projectCwd: projectCwd(), limit }); if (!disposed) activities.set(list); } catch { /* Graceful fallback. */ }
  };
  const refreshConflicts = async () => {
    try { const list = await getApi().listConflicts({ projectCwd: projectCwd() }); if (!disposed) conflicts.set(list.filter((c) => c.status !== "resolved")); } catch { /* Graceful fallback. */ }
  };
  const refreshArchive = async (limit = 30) => {
    try { const list = await getApi().listArchive({ projectCwd: projectCwd(), limit }); if (!disposed) archive.set(list); } catch { /* Graceful fallback. */ }
  };
  const refreshPolicy = async () => {
    try { const next = await getApi().getPolicy(); if (!disposed) policy.set(next); } catch { /* Graceful fallback. */ }
  };
  const refreshKnowledgeHistory = async (limit = 20) => {
    try { const list = await getApi().listProposalHistory({ projectCwd: projectCwd(), limit }); if (!disposed) knowledgeHistory.set(list); } catch { /* Graceful fallback. */ }
  };

  const refreshAll = async () => {
    if (disposed) return;
    loading.set(true);
    try {
      await Promise.all([refreshCoreProfile(), refreshActivity(), refreshArchive(), refreshConflicts(), refreshPolicy(), refreshKnowledgeHistory()]);
    } finally {
      if (!disposed) loading.set(false);
    }
  };

  const upsertCoreProfile = async (input: UpsertCoreProfileInput) => {
    lastError.set(null);
    const saved = await getApi().upsertCoreProfile({ ...input, projectCwd: input.projectCwd ?? projectCwd() });
    await refreshCoreProfile();
    return saved;
  };

  const toggleLock = async (id: string, locked: boolean): Promise<boolean> => {
    lastError.set(null);
    try {
      await getApi().toggleLock({ id, locked, projectCwd: projectCwd() });
      if (disposed) return false;
      batch(() => {
        coreProfile.update((s) => ({
          ...s,
          global: s.global.map((i) => (i.id === id ? { ...i, locked } : i)),
          project: s.project.map((i) => (i.id === id ? { ...i, locked } : i)),
        }));
        activities.update((list) => list.map((a) => (a.activityId === id ? { ...a, locked } : a)));
      });
      return true;
    } catch (err) {
      if (!disposed) lastError.set(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const undoActivity = async (input: { activityId?: string; undoGroupId?: string }): Promise<MemoryUndoOutcome> => {
    lastError.set(null);
    try {
      const res = await getApi().undoActivity(input);
      if (disposed) return { ok: false };
      if (res.undone) {
        const now = new Date().toISOString();
        activities.update((list) =>
          list.map((a) => ((input.activityId && a.activityId === input.activityId) || (input.undoGroupId && a.undoGroupId === input.undoGroupId) ? { ...a, undoneAt: now, reversible: false } : a)),
        );
        void refreshCoreProfile();
      }
      return { ok: res.undone };
    } catch (err) {
      const conflict = isConflictError(err);
      const msg = conflict
        ? (language() === "zh" ? "该记录已被手动修改，无法自动撤销。" : "Entry was modified externally; cannot auto-undo.")
        : (err instanceof Error ? err.message : String(err));
      if (!disposed) lastError.set(msg);
      return { ok: false, conflict, error: msg };
    }
  };

  const restoreArchive = async (archiveId: string) => {
    lastError.set(null);
    const restored = await getApi().restoreArchive({ archiveId, projectCwd: projectCwd() });
    if (!disposed) archive.update((list) => list.filter((a) => a.archiveId !== archiveId));
    return restored;
  };

  const resolveConflict = async (conflictId: string, decision: MemoryConflictDecision): Promise<boolean> => {
    lastError.set(null);
    try {
      const res = await getApi().resolveConflict({ conflictId, decision });
      if (!disposed && res.resolved) {
        conflicts.update((list) => list.filter((c) => c.conflictId !== conflictId));
        void refreshCoreProfile();
      }
      return res.resolved;
    } catch (err) {
      if (!disposed) lastError.set(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const setPolicy = async (mode: MemoryPolicyMode) => {
    lastError.set(null);
    const next = await getApi().setPolicy({ mode });
    if (!disposed) policy.set(next);
    return next;
  };

  const undoKnowledgeProposal = async (id: string, expectedHash?: string): Promise<MemoryUndoOutcome> => {
    lastError.set(null);
    try {
      const res = await getApi().undoProposal({ id, expectedHash, projectCwd: projectCwd() });
      if (!disposed && res.undone) {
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
      if (!disposed) lastError.set(msg);
      return { ok: false, conflict, error: msg };
    }
  };

  const resolveKnowledgeBatch = async (items: readonly KnowledgeBatchResolveItem[]): Promise<KnowledgeBatchResolveResult> => {
    lastError.set(null);
    const result = await getApi().resolveProposalBatch(items);
    if (!disposed) void refreshKnowledgeHistory();
    return result;
  };

  effect(() => {
    // Read all reactive dependencies unconditionally BEFORE any guard (NSH reactivity rule).
    const client = options.getClient();
    const sid = options.getSessionId?.();
    const cwd = options.getProjectCwd?.();
    if (disposed) return;

    unsubscribe?.();
    unsubscribe = null;

    if (client?.events?.subscribe) {
      unsubscribe = client.events.subscribe((event: unknown) => {
        if (disposed) return;
        if (isMemoryLedgerChangedEvent(event)) {
          ledgerVersion.set(event.version);
          void refreshActivity();
          void refreshArchive();
          void refreshConflicts();
          void refreshCoreProfile();
        } else if (isKnowledgeActivityEvent(event)) {
          if (event.action === "undo") {
            recentKnowledgeActivities.update((list) => list.filter((e) => e.proposalId !== event.proposalId));
          } else {
            recentKnowledgeActivities.update((list) => [event, ...list.filter((e) => e.proposalId !== event.proposalId)].slice(0, 10));
          }
          void refreshKnowledgeHistory();
        }
      });
    }
    if (sid !== undefined || cwd !== undefined) queueMicrotask(() => { if (!disposed) void refreshAll(); });
  });

  const dispose = () => { disposed = true; unsubscribe?.(); unsubscribe = null; };

  return {
    coreProfile, activities, archive, conflicts, policy, knowledgeHistory, recentKnowledgeActivities,
    ledgerVersion, loading, lastError, refreshAll, refreshCoreProfile, refreshActivity, refreshArchive,
    refreshConflicts, refreshPolicy, refreshKnowledgeHistory, upsertCoreProfile, toggleLock,
    undoActivity, restoreArchive, resolveConflict, setPolicy, undoKnowledgeProposal, resolveKnowledgeBatch,
    clearError: () => lastError.set(null), dispose,
  };
}
