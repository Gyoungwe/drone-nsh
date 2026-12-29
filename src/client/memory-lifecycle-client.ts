import type {
  CoreProfileItem as ProtocolCoreProfileItem,
  CoreProfileSnapshot as ProtocolCoreProfileSnapshot,
  DemoteCoreProfileInput,
  DemoteCoreProfileResult,
  KnowledgeActivityEvent as ProtocolKnowledgeActivityEvent,
  KnowledgeBatchResolveItem as ProtocolKnowledgeBatchResolveItem,
  KnowledgeBatchResolveResult,
  KnowledgeChangeSet,
  KnowledgeProposalHistoryItem as ProtocolKnowledgeProposalHistoryItem,
  KnowledgeProposalTier,
  ListCoreProfileInput,
  ListMemoryActivityInput,
  ListMemoryArchiveInput,
  ListMemoryConflictsInput,
  MemoryActivityAction,
  MemoryActivityEntry as ProtocolMemoryActivityEntry,
  MemoryActivityOrigin,
  MemoryArchiveEntry as ProtocolMemoryArchiveEntry,
  MemoryConflictDecision,
  MemoryConflictItem as ProtocolMemoryConflictItem,
  MemoryGroomSuggestedEvent,
  MemoryLedgerChangedEvent,
  MemoryPolicyMode,
  MemoryPolicySettings as ProtocolMemoryPolicySettings,
  MemoryRiskTier,
  ResolveMemoryConflictInput,
  ResolveMemoryConflictResult,
  RestoreMemoryArchiveInput,
  ToggleMemoryLockInput,
  ToggleMemoryLockResult,
  UndoMemoryActivityInput,
  UndoMemoryActivityResult,
  UpsertCoreProfileInput as ProtocolUpsertCoreProfileInput,
} from "./protocol.generated";
import type { DroneClient, MemoryItem } from "./types";

export type {
  DemoteCoreProfileInput,
  DemoteCoreProfileResult,
  KnowledgeBatchResolveResult,
  KnowledgeChangeSet,
  KnowledgeProposalTier,
  ListCoreProfileInput,
  ListMemoryActivityInput,
  ListMemoryArchiveInput,
  ListMemoryConflictsInput,
  MemoryActivityAction,
  MemoryActivityOrigin,
  MemoryConflictDecision,
  MemoryGroomSuggestedEvent,
  MemoryLedgerChangedEvent,
  MemoryPolicyMode,
  MemoryRiskTier,
  ResolveMemoryConflictInput,
  ResolveMemoryConflictResult,
  RestoreMemoryArchiveInput,
  ToggleMemoryLockInput,
  ToggleMemoryLockResult,
  UndoMemoryActivityInput,
  UndoMemoryActivityResult,
};

export type MemoryOrigin = MemoryActivityOrigin;
export type CoreProfileCategory = "identity" | "writing" | "style" | "plotting" | "compute" | "convention" | "general" | (string & {});
export type MemoryArchiveReason = "superseded" | "consolidated" | "expired" | "user_forgot" | "user_undo";
export type MemoryConflictKind = "locked_rule" | "rule_contradiction" | "bulk_archive";

export interface CoreProfileItem extends Omit<ProtocolCoreProfileItem, "category" | "origin"> {
  readonly category: CoreProfileCategory;
  readonly origin?: string;
  readonly createdAt?: string;
}

export interface CoreProfileSnapshot extends Omit<ProtocolCoreProfileSnapshot, "global" | "project"> {
  readonly global: readonly CoreProfileItem[];
  readonly project: readonly CoreProfileItem[];
}

export interface UpsertCoreProfileInput extends Omit<ProtocolUpsertCoreProfileInput, "category"> {
  readonly category: CoreProfileCategory;
}

export interface MemoryActivityEntry extends Omit<ProtocolMemoryActivityEntry, "v" | "affectedFiles" | "archiveIds" | "revisionIds"> {
  readonly v?: 1;
  readonly affectedFiles: readonly string[];
  readonly archiveIds: readonly string[];
  readonly revisionIds: readonly number[];
  readonly locked?: boolean;
}

export interface MemoryArchiveEntry extends Omit<ProtocolMemoryArchiveEntry, "v" | "layer"> {
  readonly v?: 1;
  readonly layer?: "global" | "project";
  readonly scope?: "global" | "project";
  readonly title?: string;
}

export interface MemoryConflictItem extends Omit<ProtocolMemoryConflictItem, "layer" | "existingText" | "existingLocked" | "candidateText" | "candidateOrigin"> {
  readonly layer?: "global" | "project" | "core_profile";
  readonly scope?: "global" | "project";
  readonly kind?: MemoryConflictKind;
  readonly sessionId?: string;
  readonly existingTitle?: string;
  readonly existingText?: string;
  readonly existingContent?: string;
  readonly existingLocked?: boolean;
  readonly candidateTitle?: string;
  readonly candidateText?: string;
  readonly candidateContent?: string;
  readonly candidateOrigin?: string;
  readonly status?: "pending" | "resolved";
}

export interface MemoryPolicySettings extends ProtocolMemoryPolicySettings {
  readonly k2AutoAppend?: boolean;
  readonly updatedAt?: string;
}

export interface KnowledgeProposalHistoryItem extends Omit<ProtocolKnowledgeProposalHistoryItem, "relPath" | "status" | "autoApplied" | "reviewedAt" | "reversible"> {
  readonly proposalId?: string;
  readonly relPath?: string;
  readonly targetPath?: string;
  readonly action?: "create" | "append" | "update";
  readonly status?: ProtocolKnowledgeProposalHistoryItem["status"];
  readonly autoApplied?: boolean;
  readonly reviewedAt?: string;
  readonly proposalHash?: string;
  readonly projectCwd?: string;
  readonly createdAt?: string;
  readonly appliedAt?: string;
  readonly undoneAt?: string;
  readonly reversible?: boolean;
}

export interface KnowledgeBatchResolveItem extends Omit<ProtocolKnowledgeBatchResolveItem, "decision"> {
  readonly decision: ProtocolKnowledgeBatchResolveItem["decision"] | "accept";
}

export type KnowledgeBatchResolveOutcome = KnowledgeBatchResolveResult["results"][number];
export type KnowledgeActivityAction = ProtocolKnowledgeActivityEvent["action"] | "create" | "append" | "update" | "undo";

export interface KnowledgeActivityEvent extends Omit<ProtocolKnowledgeActivityEvent, "action" | "proposalId" | "relPath" | "title" | "tier" | "summary"> {
  readonly action: KnowledgeActivityAction;
  readonly proposalId: string;
  readonly relPath: string;
  readonly title: string;
  readonly tier: KnowledgeProposalTier;
  readonly summary: string;
}

export interface UndoActivityResult extends Omit<UndoMemoryActivityResult, "undone" | "restoredFiles" | "removedFiles"> {
  readonly undone: boolean;
  readonly restoredFiles: readonly string[];
  readonly removedFiles: readonly string[];
}

export interface UndoProposalResult { readonly undone: boolean; readonly relPath?: string; }

export interface MemoryLifecycleRpcApi {
  listCoreProfile(input?: ListCoreProfileInput): Promise<CoreProfileSnapshot>;
  upsertCoreProfile(input: UpsertCoreProfileInput): Promise<CoreProfileItem>;
  demoteCoreProfile(input: DemoteCoreProfileInput): Promise<DemoteCoreProfileResult>;
  toggleLock(input: ToggleMemoryLockInput): Promise<ToggleMemoryLockResult>;
  listActivity(input?: ListMemoryActivityInput): Promise<MemoryActivityEntry[]>;
  undoActivity(input: UndoMemoryActivityInput): Promise<UndoActivityResult>;
  listArchive(input?: ListMemoryArchiveInput): Promise<MemoryArchiveEntry[]>;
  restoreArchive(input: RestoreMemoryArchiveInput): Promise<MemoryItem>;
  listConflicts(input?: ListMemoryConflictsInput): Promise<MemoryConflictItem[]>;
  resolveConflict(input: ResolveMemoryConflictInput): Promise<{ resolved: boolean }>;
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

export function isMemoryGroomSuggestedEvent(event: unknown): event is MemoryGroomSuggestedEvent {
  if (!event || typeof event !== "object") return false;
  const r = event as Record<string, unknown>;
  return (
    r.type === "memory_groom_suggested" &&
    typeof r.projectCwd === "string" &&
    typeof r.applicableCount === "number" &&
    Number.isFinite(r.applicableCount) &&
    typeof r.suggestedAt === "number" &&
    Number.isFinite(r.suggestedAt)
  );
}

export function isPendingMemoryConflict(c: MemoryConflictItem): boolean {
  return (!c.status || c.status === "pending") && !c.resolvedAt;
}

export function isKnowledgeActivityEvent(event: unknown): event is KnowledgeActivityEvent {
  if (!event || typeof event !== "object") return false;
  const r = event as Record<string, unknown>;
  if (r.type !== "knowledge_activity" || typeof r.action !== "string") return false;
  if (r.action === "batch_resolved" || r.action === "k3_staged") return true;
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
    demoteCoreProfile: async ({ id, scope }) => {
      const found = coreItems.find((i) => i.id === id);
      coreItems = coreItems.filter((i) => i.id !== id);
      const layer = scope ?? found?.layer ?? "global";
      return { demoted: true, id, targetPath: `${layer}/user_demoted_${id}.md` };
    },
    toggleLock: async ({ id, locked }) => {
      const updatedAt = new Date().toISOString();
      coreItems = coreItems.map((i) => (i.id === id ? { ...i, locked, updatedAt } : i));
      activities = activities.map((a) => ((a.targetId ?? a.activityId) === id || a.activityId === id ? { ...a, locked } : a));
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
    listArchive: async (input) => archives.filter((a) => (!input?.scope || (a.scope ?? a.layer) === input.scope) && (!input?.projectCwd || a.projectCwd === input.projectCwd)).slice(0, input?.limit ?? 50),
    restoreArchive: async ({ archiveId, projectCwd }) => {
      const found = archives.find((a) => a.archiveId === archiveId);
      archives = archives.filter((a) => a.archiveId !== archiveId);
      return { id: `restored_${archiveId}`, scope: found?.scope ?? found?.layer ?? "project", title: found?.title ?? archiveId, content: found?.originalContent ?? "", projectCwd: found?.projectCwd ?? projectCwd, updatedAt: Date.now() };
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
    demoteCoreProfile: (input) => invoke("memory.demoteCoreProfile", [input]),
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
