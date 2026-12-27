import { batch, type Signal } from "nsh";
import {
  isConflictError,
  type CoreProfileSnapshot,
  type DemoteCoreProfileInput,
  type KnowledgeActivityEvent,
  type KnowledgeBatchResolveItem,
  type KnowledgeBatchResolveResult,
  type KnowledgeProposalHistoryItem,
  type MemoryActivityEntry,
  type MemoryArchiveEntry,
  type MemoryConflictDecision,
  type MemoryConflictItem,
  type MemoryLifecycleRpcApi,
  type MemoryPolicyMode,
  type MemoryPolicySettings,
  type UpsertCoreProfileInput,
} from "../client/memory-lifecycle-client";
import { language } from "../i18n";

export interface MemoryUndoOutcome {
  readonly ok: boolean;
  readonly conflict?: boolean;
  readonly error?: string;
}

export interface MemoryLifecycleActionContext {
  readonly isDisposed: () => boolean;
  readonly getScopeEpoch: () => number;
  readonly getApi: () => MemoryLifecycleRpcApi;
  readonly projectCwd: () => string | undefined;
  readonly recentLockOverrides: Map<string, { locked: boolean; at: number }>;
  readonly coreProfile: Signal<CoreProfileSnapshot>;
  readonly activities: Signal<readonly MemoryActivityEntry[]>;
  readonly timelineActivities: Signal<readonly MemoryActivityEntry[]>;
  readonly archive: Signal<readonly MemoryArchiveEntry[]>;
  readonly conflicts: Signal<readonly MemoryConflictItem[]>;
  readonly policy: Signal<MemoryPolicySettings>;
  readonly knowledgeHistory: Signal<readonly KnowledgeProposalHistoryItem[]>;
  readonly recentKnowledgeActivities: Signal<readonly KnowledgeActivityEvent[]>;
  readonly lastError: Signal<string | null>;
  readonly refreshCoreProfile: () => Promise<void>;
  readonly refreshActivity: (limit?: number) => Promise<void>;
  readonly refreshTimelineActivity: (limit?: number) => Promise<void>;
  readonly refreshArchive: (limit?: number) => Promise<void>;
  readonly refreshKnowledgeHistory: (limit?: number) => Promise<void>;
}

export function createMemoryLifecycleActions(ctx: MemoryLifecycleActionContext) {
  const isCurrent = (epoch: number) => !ctx.isDisposed() && epoch === ctx.getScopeEpoch();

  const upsertCoreProfile = async (input: UpsertCoreProfileInput) => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    const saved = await ctx.getApi().upsertCoreProfile({ ...input, projectCwd: input.projectCwd ?? ctx.projectCwd() });
    if (isCurrent(epoch)) await ctx.refreshCoreProfile();
    return saved;
  };

  const demoteCoreProfile = async (input: DemoteCoreProfileInput) => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    try {
      const res = await ctx.getApi().demoteCoreProfile({
        id: input.id,
        scope: input.scope,
        projectCwd: input.projectCwd ?? ctx.projectCwd(),
      });
      if (isCurrent(epoch)) {
        await Promise.all([ctx.refreshCoreProfile(), ctx.refreshActivity(), ctx.refreshTimelineActivity(), ctx.refreshArchive()]);
      }
      return res;
    } catch (err) {
      if (isCurrent(epoch)) ctx.lastError.set(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const toggleLock = async (id: string, locked: boolean, overrideProjectCwd?: string): Promise<boolean> => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    try {
      await ctx.getApi().toggleLock({ id, locked, projectCwd: overrideProjectCwd ?? ctx.projectCwd() });
      if (!isCurrent(epoch)) return false;
      ctx.recentLockOverrides.set(id, { locked, at: Date.now() });
      const patchLock = (list: readonly MemoryActivityEntry[]) =>
        list.map((a) => ((a.targetId ?? a.activityId) === id || a.activityId === id ? { ...a, locked } : a));
      batch(() => {
        ctx.coreProfile.update((s) => ({
          ...s,
          global: s.global.map((i) => (i.id === id ? { ...i, locked } : i)),
          project: s.project.map((i) => (i.id === id ? { ...i, locked } : i)),
        }));
        ctx.activities.update(patchLock);
        ctx.timelineActivities.update(patchLock);
      });
      return true;
    } catch (err) {
      if (isCurrent(epoch)) ctx.lastError.set(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const undoActivity = async (input: { activityId?: string; undoGroupId?: string }): Promise<MemoryUndoOutcome> => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    try {
      const res = await ctx.getApi().undoActivity(input);
      if (ctx.isDisposed()) return { ok: false };
      if (res.undone && epoch === ctx.getScopeEpoch()) {
        const now = new Date().toISOString();
        const patchUndo = (list: readonly MemoryActivityEntry[]) =>
          list.map((a) =>
            (input.activityId && a.activityId === input.activityId) ||
            (input.undoGroupId && a.undoGroupId === input.undoGroupId)
              ? { ...a, undoneAt: now, reversible: false }
              : a,
          );
        batch(() => {
          ctx.activities.update(patchUndo);
          ctx.timelineActivities.update(patchUndo);
        });
        void ctx.refreshCoreProfile();
      }
      return { ok: res.undone };
    } catch (err) {
      const conflict = isConflictError(err);
      const msg = conflict
        ? (language() === "zh" ? "该记录已被手动修改，无法自动撤销。" : "Entry was modified externally; cannot auto-undo.")
        : (err instanceof Error ? err.message : String(err));
      if (isCurrent(epoch)) ctx.lastError.set(msg);
      return { ok: false, conflict, error: msg };
    }
  };

  const restoreArchive = async (archiveId: string, entryProjectCwd?: string) => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    const restored = await ctx.getApi().restoreArchive({ archiveId, projectCwd: entryProjectCwd });
    if (isCurrent(epoch)) ctx.archive.update((list) => list.filter((a) => a.archiveId !== archiveId));
    return restored;
  };

  const resolveConflict = async (conflictId: string, decision: MemoryConflictDecision): Promise<boolean> => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    try {
      const res = await ctx.getApi().resolveConflict({ conflictId, decision });
      if (isCurrent(epoch) && res.resolved) {
        ctx.conflicts.update((list) => list.filter((c) => c.conflictId !== conflictId));
        void ctx.refreshCoreProfile();
      }
      return res.resolved;
    } catch (err) {
      if (isCurrent(epoch)) ctx.lastError.set(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const setPolicy = async (mode: MemoryPolicyMode) => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    const next = await ctx.getApi().setPolicy({ mode });
    if (isCurrent(epoch)) ctx.policy.set(next);
    return next;
  };

  const undoKnowledgeProposal = async (id: string, expectedHash?: string): Promise<MemoryUndoOutcome> => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    try {
      const res = await ctx.getApi().undoProposal({ id, expectedHash, projectCwd: ctx.projectCwd() });
      if (isCurrent(epoch) && res.undone) {
        const now = new Date().toISOString();
        batch(() => {
          ctx.knowledgeHistory.update((list) => list.map((h) => (h.id === id ? { ...h, undoneAt: now, reversible: false } : h)));
          ctx.recentKnowledgeActivities.update((list) => list.filter((e) => e.proposalId !== id));
        });
      }
      return { ok: res.undone };
    } catch (err) {
      const conflict = isConflictError(err);
      const msg = conflict
        ? (language() === "zh" ? "目标笔记已被外部修改，无法自动回滚。" : "Target note changed externally; cannot auto-undo.")
        : (err instanceof Error ? err.message : String(err));
      if (isCurrent(epoch)) ctx.lastError.set(msg);
      return { ok: false, conflict, error: msg };
    }
  };

  const resolveKnowledgeBatch = async (items: readonly KnowledgeBatchResolveItem[]): Promise<KnowledgeBatchResolveResult> => {
    const epoch = ctx.getScopeEpoch();
    ctx.lastError.set(null);
    const result = await ctx.getApi().resolveProposalBatch(items);
    if (isCurrent(epoch)) void ctx.refreshKnowledgeHistory();
    return result;
  };

  return {
    upsertCoreProfile,
    demoteCoreProfile,
    toggleLock,
    undoActivity,
    restoreArchive,
    resolveConflict,
    setPolicy,
    undoKnowledgeProposal,
    resolveKnowledgeBatch,
  };
}
