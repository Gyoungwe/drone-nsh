import type { DroneClient, MemoryItem } from "./types";

export type MemoryRiskTier = "L1_AUTO" | "L2_AUTO_ARCHIVE" | "L3_CONFIRM";
export type MemoryOrigin = "auto_chat" | "ask_user" | "sleep_tidy" | "tool_save" | "user_manual";
export type CoreProfileCategory = "identity" | "writing" | "style" | "plotting" | "compute" | "convention" | "general";
export type MemoryActivityAction = "add" | "supersede" | "consolidate" | "archive" | "promote_core" | "demote_core";
export type MemoryArchiveReason = "superseded" | "consolidated" | "expired" | "user_forgot" | "user_undo";
export type MemoryConflictKind = "locked_rule" | "rule_contradiction" | "bulk_archive";
export type MemoryConflictDecision = "keep_existing" | "adopt_new" | "keep_both";
export type MemoryPolicyMode = "auto_reversible" | "strict_approval";
export type KnowledgeProposalTier = "K1" | "K2" | "K3";

export interface CoreProfileItem {
  readonly id: string;
  readonly layer: "global" | "project";
  readonly category: CoreProfileCategory;
  readonly text: string;
  readonly locked: boolean;
  readonly origin?: MemoryOrigin;
  readonly projectCwd?: string;
  readonly createdAt?: string;
  readonly updatedAt: string;
}

export interface CoreProfileSnapshot { readonly global: readonly CoreProfileItem[]; readonly project: readonly CoreProfileItem[]; readonly maxTotal: number; }

export interface MemoryActivityEntry {
  readonly v?: 1;
  readonly activityId: string;
  readonly undoGroupId?: string;
  readonly createdAt: string;
  readonly sessionId?: string;
  readonly projectCwd?: string;
  readonly layer: "global" | "project" | "core_profile";
  readonly riskTier: "L1_AUTO" | "L2_AUTO_ARCHIVE";
  readonly origin: MemoryOrigin;
  readonly action: MemoryActivityAction;
  readonly summary: string;
  readonly affectedFiles: readonly string[];
  readonly archiveIds: readonly string[];
  readonly revisionIds: readonly number[];
  readonly reversible: boolean;
  readonly undoneAt?: string;
  readonly locked?: boolean;
}

export interface MemoryArchiveEntry {
  readonly archiveId: string;
  readonly originalFile: string;
  readonly originalContent: string;
  readonly title?: string;
  readonly scope?: "global" | "project";
  readonly projectCwd?: string;
  readonly replacedAt: string;
  readonly replacedBy?: string;
  readonly reason: MemoryArchiveReason | string;
  readonly undoGroupId?: string;
}

export interface MemoryConflictItem {
  readonly conflictId: string;
  readonly kind?: MemoryConflictKind;
  readonly scope?: "global" | "project";
  readonly layer?: "global" | "project" | "core_profile";
  readonly projectCwd?: string;
  readonly sessionId?: string;
  readonly createdAt: string;
  readonly existingId?: string;
  readonly existingFile?: string;
  readonly existingTitle?: string;
  readonly existingText?: string;
  readonly existingContent?: string;
  readonly existingLocked?: boolean;
  readonly candidateTitle?: string;
  readonly candidateText?: string;
  readonly candidateContent?: string;
  readonly reason: string;
  readonly status?: "pending" | "resolved";
  readonly resolvedAt?: string;
}

export interface MemoryPolicySettings { readonly mode: MemoryPolicyMode; readonly k2AutoAppend?: boolean; readonly updatedAt?: string; }

export interface KnowledgeProposalHistoryItem {
  readonly id: string;
  readonly proposalId?: string;
  readonly relPath?: string;
  readonly targetPath?: string;
  readonly title: string;
  readonly tier: KnowledgeProposalTier;
  readonly action?: "create" | "append" | "update";
  readonly status?: "applied" | "reverted" | "rejected";
  readonly summary?: string;
  readonly proposalHash?: string;
  readonly afterHash?: string;
  readonly beforeHash?: string;
  readonly projectCwd?: string;
  readonly createdAt?: string;
  readonly appliedAt?: string;
  readonly undoneAt?: string;
  readonly reversible?: boolean;
}

export interface KnowledgeChangeSetItem {
  readonly id: string;
  readonly proposalHash: string;
  readonly relPath: string;
  readonly title: string;
  readonly tier: KnowledgeProposalTier;
  readonly summary?: string;
}

export interface KnowledgeChangeSet {
  readonly batchId: string;
  readonly title?: string;
  readonly summary?: string;
  readonly projectCwd?: string;
  readonly createdAt: string;
  readonly items: readonly KnowledgeChangeSetItem[];
}

export interface KnowledgeBatchResolveItem {
  readonly id: string;
  readonly proposalHash: string;
  readonly decision: "approve" | "accept" | "reject";
  readonly projectCwd?: string;
}

export interface KnowledgeBatchResolveOutcome {
  readonly id: string;
  readonly ok: boolean;
  readonly status?: "applied" | "rejected" | "conflict" | "error";
  readonly targetPath?: string;
  readonly error?: string;
  readonly code?: string;
}

export interface KnowledgeBatchResolveResult { readonly results: readonly KnowledgeBatchResolveOutcome[]; }
export interface UndoActivityResult { readonly undone: boolean; readonly restoredFiles: readonly string[]; readonly removedFiles: readonly string[]; }
export interface UndoProposalResult { readonly undone: boolean; readonly relPath?: string; }

export interface MemoryLedgerChangedEvent {
  readonly type: "memory_ledger_changed";
  readonly version: number;
  readonly scope: "global" | "project" | "core_profile";
  readonly projectCwd?: string;
  readonly deltaSummary: string;
  readonly activityId?: string;
}

export type KnowledgeActivityAction =
  | "create" | "append" | "update" | "undo"
  | "k1_created" | "k2_appended" | "k3_staged" | "reverted" | "batch_resolved";

export interface KnowledgeActivityEvent {
  readonly type: "knowledge_activity";
  readonly action: KnowledgeActivityAction;
  readonly id?: string;
  readonly proposalId: string;
  readonly relPath: string;
  readonly title: string;
  readonly tier: KnowledgeProposalTier;
  readonly projectCwd?: string;
  readonly afterHash?: string | null;
  readonly summary: string;
  readonly count?: number;
  readonly succeededIds?: readonly string[];
}

export interface UpsertCoreProfileInput {
  readonly id?: string; readonly layer: "global" | "project"; readonly projectCwd?: string;
  readonly category: CoreProfileCategory; readonly text: string; readonly locked?: boolean;
}

export interface MemoryLifecycleRpcApi {
  listCoreProfile(input?: { projectCwd?: string }): Promise<CoreProfileSnapshot>;
  upsertCoreProfile(input: UpsertCoreProfileInput): Promise<CoreProfileItem>;
  toggleLock(input: { id: string; locked: boolean; projectCwd?: string }): Promise<{ id: string; locked: boolean; updatedAt: string }>;
  listActivity(input?: { sessionId?: string; projectCwd?: string; limit?: number }): Promise<MemoryActivityEntry[]>;
  undoActivity(input: { activityId?: string; undoGroupId?: string }): Promise<UndoActivityResult>;
  listArchive(input?: { scope?: "global" | "project"; projectCwd?: string; limit?: number }): Promise<MemoryArchiveEntry[]>;
  restoreArchive(input: { archiveId: string; projectCwd?: string }): Promise<MemoryItem>;
  listConflicts(input?: { projectCwd?: string }): Promise<MemoryConflictItem[]>;
  resolveConflict(input: { conflictId: string; decision: MemoryConflictDecision }): Promise<{ resolved: boolean }>;
  getPolicy(): Promise<MemoryPolicySettings>;
  setPolicy(input: { mode: MemoryPolicyMode }): Promise<MemoryPolicySettings>;
  listProposalHistory(input?: { projectCwd?: string; limit?: number }): Promise<KnowledgeProposalHistoryItem[]>;
  undoProposal(input: { id: string; expectedHash?: string; projectCwd?: string }): Promise<UndoProposalResult>;
  resolveProposalBatch(items: readonly KnowledgeBatchResolveItem[]): Promise<KnowledgeBatchResolveResult>;
}

export type RawInvokeFn = <T>(method: string, args: unknown[]) => Promise<T>;

export function isMemoryLedgerChangedEvent(event: unknown): event is MemoryLedgerChangedEvent {
  if (!event || typeof event !== "object") return false;
  const r = event as Record<string, unknown>;
  return r.type === "memory_ledger_changed" && typeof r.version === "number" && typeof r.deltaSummary === "string";
}

export function isPendingMemoryConflict(c: MemoryConflictItem): boolean {
  return (!c.status || c.status === "pending") && !c.resolvedAt;
}

export function isKnowledgeActivityEvent(event: unknown): event is KnowledgeActivityEvent {
  if (!event || typeof event !== "object") return false;
  const r = event as Record<string, unknown>;
  if (r.type !== "knowledge_activity" || typeof r.action !== "string") return false;
  if (r.action === "batch_resolved") return true;
  return typeof r.proposalId === "string" || typeof r.id === "string";
}

export function normalizeKnowledgeActivityEvent(event: KnowledgeActivityEvent): KnowledgeActivityEvent {
  const proposalId = event.proposalId || event.id || "";
  const relPath = event.relPath ?? "";
  const action: KnowledgeActivityAction =
    event.action === "k1_created" ? "create"
    : event.action === "k2_appended" ? "append"
    : event.action === "reverted" ? "undo"
    : event.action;
  const title = event.title || relPath.split("/").pop()?.replace(/\.md$/i, "") || proposalId;
  return {
    ...event,
    action,
    proposalId,
    relPath,
    title,
    tier: event.tier ?? (action === "create" ? "K1" : action === "append" ? "K2" : "K3"),
    afterHash: event.afterHash ?? undefined,
    summary: event.summary ?? title,
  };
}

export function isConflictError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return code === "CONFLICT" || /\bCONFLICT\b|hash mismatch|modified externally|changed or missing|refusing blind undo|overwritten/i.test(msg);
}

function resolveClientInvoke(client: DroneClient | null | undefined): RawInvokeFn | null {
  if (!client || typeof client !== "object") return null;
  const c = client as unknown as { invokeRaw?: RawInvokeFn; invoke?: RawInvokeFn };
  if (typeof c.invokeRaw === "function") return c.invokeRaw.bind(client);
  if (typeof c.invoke === "function") return c.invoke.bind(client);
  return null;
}

function createMockMemoryLifecycleApi(): MemoryLifecycleRpcApi {
  let coreItems: CoreProfileItem[] = [];
  let activities: MemoryActivityEntry[] = [];
  let archives: MemoryArchiveEntry[] = [];
  let conflicts: MemoryConflictItem[] = [];
  let history: KnowledgeProposalHistoryItem[] = [];
  let policy: MemoryPolicySettings = { mode: "auto_reversible", k2AutoAppend: true };

  return {
    listCoreProfile: async (input) => ({
      global: coreItems.filter((i) => i.layer === "global"),
      project: coreItems.filter((i) => i.layer === "project" && (!input?.projectCwd || i.projectCwd === input.projectCwd)),
      maxTotal: 30,
    }),
    upsertCoreProfile: async (input) => {
      const now = new Date().toISOString();
      const item: CoreProfileItem = { id: input.id ?? `cp_${Date.now()}`, layer: input.layer, category: input.category, text: input.text, locked: Boolean(input.locked), origin: "user_manual", projectCwd: input.projectCwd, createdAt: now, updatedAt: now };
      coreItems = [item, ...coreItems.filter((x) => x.id !== item.id)].slice(0, 30);
      return item;
    },
    toggleLock: async ({ id, locked }) => {
      const updatedAt = new Date().toISOString();
      coreItems = coreItems.map((i) => (i.id === id ? { ...i, locked, updatedAt } : i));
      activities = activities.map((a) => (a.activityId === id ? { ...a, locked } : a));
      return { id, locked, updatedAt };
    },
    listActivity: async (input) => activities.filter((a) => (!input?.sessionId || a.sessionId === input.sessionId) && (!input?.projectCwd || !a.projectCwd || a.projectCwd === input.projectCwd)).slice(0, input?.limit ?? 50),
    undoActivity: async ({ activityId, undoGroupId }) => {
      const now = new Date().toISOString();
      const removed: string[] = [];
      activities = activities.map((a) => {
        const hit = (activityId && a.activityId === activityId) || (undoGroupId && a.undoGroupId === undoGroupId);
        if (!hit || a.undoneAt) return a;
        removed.push(...a.affectedFiles);
        return { ...a, undoneAt: now, reversible: false };
      });
      return { undone: removed.length > 0, restoredFiles: [], removedFiles: removed };
    },
    listArchive: async (input) => archives.filter((a) => (!input?.scope || a.scope === input.scope) && (!input?.projectCwd || a.projectCwd === input.projectCwd)).slice(0, input?.limit ?? 50),
    restoreArchive: async ({ archiveId, projectCwd }) => {
      const found = archives.find((a) => a.archiveId === archiveId);
      archives = archives.filter((a) => a.archiveId !== archiveId);
      return { id: `restored_${archiveId}`, scope: found?.scope ?? "project", title: found?.title ?? archiveId, content: found?.originalContent ?? "", projectCwd: found?.projectCwd ?? projectCwd, updatedAt: Date.now() };
    },
    listConflicts: async (input) => conflicts.filter((c) => isPendingMemoryConflict(c) && (!input?.projectCwd || !c.projectCwd || c.projectCwd === input.projectCwd)),
    resolveConflict: async ({ conflictId }) => {
      conflicts = conflicts.map((c) => (c.conflictId === conflictId ? { ...c, status: "resolved" } : c));
      return { resolved: true };
    },
    getPolicy: async () => policy,
    setPolicy: async ({ mode }) => ((policy = { ...policy, mode, updatedAt: new Date().toISOString() }), policy),
    listProposalHistory: async (input) => history.filter((h) => !input?.projectCwd || !h.projectCwd || h.projectCwd === input.projectCwd).slice(0, input?.limit ?? 50),
    undoProposal: async ({ id }) => {
      const now = new Date().toISOString();
      let relPath: string | undefined;
      history = history.map((h) => (h.id === id ? ((relPath = h.relPath), { ...h, undoneAt: now, reversible: false }) : h));
      return { undone: true, relPath };
    },
    resolveProposalBatch: async (items) => ({
      results: items.map((it) => ({ id: it.id, ok: true, status: it.decision === "reject" ? "rejected" : "applied" })),
    }),
  };
}

export function createMemoryLifecycleClient(clientOrInvoke: DroneClient | RawInvokeFn | null | undefined): MemoryLifecycleRpcApi {
  const invoke = typeof clientOrInvoke === "function" ? clientOrInvoke : resolveClientInvoke(clientOrInvoke);
  if (!invoke) return createMockMemoryLifecycleApi();
  return {
    listCoreProfile: (input) => invoke("memory.listCoreProfile", input ? [input] : []),
    upsertCoreProfile: (input) => invoke("memory.upsertCoreProfile", [input]),
    toggleLock: (input) => invoke("memory.toggleLock", [input]),
    listActivity: (input) => invoke("memory.listActivity", input ? [input] : []),
    undoActivity: (input) => invoke("memory.undoActivity", [input]),
    listArchive: (input) => invoke("memory.listArchive", input ? [input] : []),
    restoreArchive: (input) => invoke("memory.restoreArchive", [input]),
    listConflicts: (input) => invoke("memory.listConflicts", input ? [input] : []),
    resolveConflict: (input) => invoke("memory.resolveConflict", [input]),
    getPolicy: () => invoke("memory.getPolicy", []),
    setPolicy: (input) => invoke("memory.setPolicy", [input]),
    listProposalHistory: (input) => invoke("knowledge.listProposalHistory", input ? [input] : []),
    undoProposal: (input) => invoke("knowledge.undoProposal", [input]),
    resolveProposalBatch: (items) =>
      invoke("knowledge.resolveProposalBatch", [
        items.map((it) => ({
          ...it,
          decision: it.decision === "accept" ? "approve" : it.decision,
        })),
      ]),
  };
}
