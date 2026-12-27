import type {
  CoreProfileItem,
  KnowledgeActivityEvent,
  KnowledgeBatchResolveItem,
  KnowledgeBatchResolveOutcome,
  KnowledgeProposalHistoryItem,
  MemoryActivityEntry,
  MemoryArchiveEntry,
  MemoryConflictDecision,
  MemoryConflictItem,
  MemoryPolicyMode,
  UpsertCoreProfileInput,
} from "../client/memory-lifecycle-client";
import type { DroneClient, KnowledgeProposal, KnowledgeProposalPreview, MemoryItem, ResolveKnowledgeProposalOptions } from "../client/types";
import type { PillUndoOutcome } from "../screens/conversation/MemoryAutoCapturePill";
import {
  isK3PendingProposal,
  type KnowledgeChangeSetProposal,
  type KnowledgeUndoResult,
} from "../screens/knowledge/KnowledgeChangeSetView";
import type { KnowledgeTopTab } from "../screens/knowledge/KnowledgeScreenBody";
import type { MemoryUndoResult } from "../screens/knowledge/MemoryActivityTimeline";
import type { createAppMemoryLifecycle } from "./use-app-memory-lifecycle";

export type AppMemoryLifecycleController = ReturnType<typeof createAppMemoryLifecycle>;

export interface ConversationMemoryBindings {
  readonly getMemoryActivities: () => readonly MemoryActivityEntry[];
  readonly getKnowledgeActivities: () => readonly KnowledgeActivityEvent[];
  readonly getPendingK3Count: () => number;
  readonly onToggleMemoryLock: (id: string, locked: boolean) => Promise<boolean>;
  readonly onUndoMemoryActivity: (activityId: string, undoGroupId?: string) => Promise<PillUndoOutcome>;
  readonly onOpenKnowledgeNote: (relPath: string) => void;
  readonly onUndoKnowledgeActivity: (proposalId: string, afterHash?: string) => Promise<PillUndoOutcome>;
  readonly onReviewK3Changes: () => void;
}

export interface KnowledgeScreenLifecycleBindings {
  readonly getK3Proposals: () => readonly KnowledgeChangeSetProposal[];
  readonly getKnowledgeHistory: () => readonly KnowledgeProposalHistoryItem[];
  readonly getReviewingChangeSet: () => boolean;
  readonly onToggleChangeSetView: (open: boolean) => void;
  readonly getRequestedTab: () => KnowledgeTopTab | null;
  readonly onClearRequestedTab: () => void;
  readonly onPreviewKnowledgeProposal?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  readonly onResolveKnowledgeProposal?: (id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions) => Promise<boolean> | void;
  readonly onResolveKnowledgeProposalBatch: (items: readonly KnowledgeBatchResolveItem[]) => Promise<readonly KnowledgeBatchResolveOutcome[]>;
  readonly onUndoKnowledgeProposal: (item: KnowledgeProposalHistoryItem) => Promise<KnowledgeUndoResult>;
  readonly getCoreProfile: () => readonly CoreProfileItem[];
  readonly getCoreProfileMax: () => number;
  readonly getConflicts: () => readonly MemoryConflictItem[];
  readonly getActivities: () => readonly MemoryActivityEntry[];
  readonly getArchive: () => readonly MemoryArchiveEntry[];
  readonly getMemoryPolicy: () => MemoryPolicyMode;
  readonly onChangeMemoryPolicy: (mode: MemoryPolicyMode) => Promise<void>;
  readonly onUpsertCoreProfile: (input: UpsertCoreProfileInput) => Promise<void>;
  readonly onToggleLock: (id: string, locked: boolean, projectCwd?: string) => Promise<boolean>;
  readonly onDemoteCoreProfile: (item: CoreProfileItem) => Promise<void>;
  readonly onPromoteToCoreProfile: (item: MemoryItem) => Promise<void>;
  readonly onResolveConflict: (conflictId: string, decision: MemoryConflictDecision) => Promise<void>;
  readonly onUndoActivity: (activityId: string) => Promise<MemoryUndoResult>;
  readonly onUndoGroup: (undoGroupId: string) => Promise<MemoryUndoResult>;
  readonly onRestoreArchive: (archiveId: string, projectCwd?: string) => Promise<void>;
}

export interface MemoryLifecycleWiringDeps {
  readonly lifecycle: AppMemoryLifecycleController;
  readonly getClient: () => DroneClient;
  readonly getKnowledgeProposals: () => readonly KnowledgeProposal[];
  readonly getReviewingChangeSet: () => boolean;
  readonly setReviewingChangeSet: (open: boolean) => void;
  readonly getRequestedTab: () => KnowledgeTopTab | null;
  readonly setRequestedTab: (tab: KnowledgeTopTab | null) => void;
  readonly onOpenKnowledgeRoute: () => void;
  readonly onOpenNoteInKnowledge: (relPath: string) => void;
  readonly onPreviewKnowledgeProposal?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  readonly onResolveKnowledgeProposal?: (id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions) => Promise<boolean> | void;
  readonly onRefreshMemory?: () => void;
  readonly onRefreshKnowledge?: () => void;
  readonly onKnowledgeProposalsResolved?: (resolved: readonly { readonly id: string; readonly status: "applied" | "rejected" }[]) => void;
}

export function createMemoryLifecycleWiring(deps: MemoryLifecycleWiringDeps) {
  const { lifecycle } = deps;

  const getK3Proposals = (): readonly KnowledgeChangeSetProposal[] =>
    (deps.getKnowledgeProposals() as readonly KnowledgeChangeSetProposal[]).filter(isK3PendingProposal);

  const openKnowledgeChangeSets = () => {
    deps.setRequestedTab("vault");
    deps.setReviewingChangeSet(true);
    deps.onOpenKnowledgeRoute();
  };

  const openMemoryScreen = () => {
    deps.setReviewingChangeSet(false);
    deps.setRequestedTab("memory");
    deps.onOpenKnowledgeRoute();
  };

  const onUndoMemoryActivity = async (activityId: string, undoGroupId?: string): Promise<PillUndoOutcome> => {
    const res = await lifecycle.undoActivity(undoGroupId ? { undoGroupId } : { activityId });
    if (res.ok) deps.onRefreshMemory?.();
    return { ok: res.ok, conflict: res.conflict, error: res.error };
  };

  const onUndoKnowledgeById = async (proposalId: string, afterHash?: string): Promise<PillUndoOutcome> => {
    const res = await lifecycle.undoKnowledgeProposal(proposalId, afterHash);
    if (res.ok) deps.onRefreshKnowledge?.();
    return { ok: res.ok, conflict: res.conflict, error: res.error };
  };

  const onUndoKnowledgeProposal = async (item: KnowledgeProposalHistoryItem): Promise<KnowledgeUndoResult> => {
    const res = await lifecycle.undoKnowledgeProposal(item.id, item.afterHash ?? item.proposalHash);
    if (res.ok) deps.onRefreshKnowledge?.();
    return { ok: res.ok, conflict: res.conflict, error: res.error };
  };

  const onResolveKnowledgeProposalBatch = async (
    items: readonly KnowledgeBatchResolveItem[],
  ): Promise<readonly KnowledgeBatchResolveOutcome[]> => {
    const res = await lifecycle.resolveKnowledgeBatch(items);
    const resolved = res.results
      .filter((r) => r.ok)
      .map((r) => ({ id: r.id, status: (r.status === "rejected" ? "rejected" : "applied") as "applied" | "rejected" }));
    deps.onKnowledgeProposalsResolved?.(resolved);
    deps.onRefreshKnowledge?.();
    return res.results;
  };

  const conversation: ConversationMemoryBindings = {
    getMemoryActivities: () => lifecycle.activities(),
    getKnowledgeActivities: () => lifecycle.recentKnowledgeActivities(),
    getPendingK3Count: () => getK3Proposals().length,
    onToggleMemoryLock: (id, locked) => lifecycle.toggleLock(id, locked),
    onUndoMemoryActivity,
    onOpenKnowledgeNote: deps.onOpenNoteInKnowledge,
    onUndoKnowledgeActivity: onUndoKnowledgeById,
    onReviewK3Changes: openKnowledgeChangeSets,
  };

  const onChangeMemoryPolicy = async (mode: MemoryPolicyMode) => { await lifecycle.setPolicy(mode); };

  const knowledge: KnowledgeScreenLifecycleBindings = {
    getK3Proposals,
    getKnowledgeHistory: () => lifecycle.knowledgeHistory(),
    getReviewingChangeSet: deps.getReviewingChangeSet,
    onToggleChangeSetView: deps.setReviewingChangeSet,
    getRequestedTab: deps.getRequestedTab,
    onClearRequestedTab: () => deps.setRequestedTab(null),
    onPreviewKnowledgeProposal: deps.onPreviewKnowledgeProposal,
    onResolveKnowledgeProposal: deps.onResolveKnowledgeProposal,
    onResolveKnowledgeProposalBatch,
    onUndoKnowledgeProposal,
    getCoreProfile: () => [...lifecycle.coreProfile().global, ...lifecycle.coreProfile().project],
    getCoreProfileMax: () => lifecycle.coreProfile().maxTotal,
    getConflicts: () => lifecycle.conflicts(),
    getActivities: () => lifecycle.timelineActivities(),
    getArchive: () => lifecycle.archive(),
    getMemoryPolicy: () => lifecycle.policy().mode,
    onChangeMemoryPolicy,
    onUpsertCoreProfile: async (input) => { await lifecycle.upsertCoreProfile(input); },
    onToggleLock: (id, locked, projectCwd) => lifecycle.toggleLock(id, locked, projectCwd),
    onDemoteCoreProfile: async (item) => {
      await lifecycle.demoteCoreProfile({ id: item.id, scope: item.layer, projectCwd: item.projectCwd });
      deps.onRefreshMemory?.();
    },
    onPromoteToCoreProfile: async (item) => {
      await lifecycle.upsertCoreProfile({ layer: item.scope, projectCwd: item.projectCwd, category: "convention", text: item.content || item.title, locked: false });
    },
    onResolveConflict: async (conflictId, decision) => {
      const ok = await lifecycle.resolveConflict(conflictId, decision);
      if (ok) deps.onRefreshMemory?.();
    },
    onUndoActivity: async (activityId) => {
      const res = await lifecycle.undoActivity({ activityId });
      if (res.ok) deps.onRefreshMemory?.();
      return { undone: res.ok, conflict: res.conflict, message: res.error };
    },
    onUndoGroup: async (undoGroupId) => {
      const res = await lifecycle.undoActivity({ undoGroupId });
      if (res.ok) deps.onRefreshMemory?.();
      return { undone: res.ok, conflict: res.conflict, message: res.error };
    },
    onRestoreArchive: async (archiveId, entryProjectCwd) => {
      await lifecycle.restoreArchive(archiveId, entryProjectCwd);
      deps.onRefreshMemory?.();
    },
  };

  return {
    conversation,
    knowledge,
    openKnowledgeChangeSets,
    openMemoryScreen,
    onUndoMemoryActivity,
    onUndoKnowledgeProposal,
    onChangeMemoryPolicy,
  };
}
