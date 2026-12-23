import type {
  ResearchArtifactDigestView,
  ResearchFrozenPlanRef,
  ResearchParamCardView,
  ResearchParamConventionDiff,
  ResearchParamExcerptPointer,
  ResearchParamValue,
  ResearchPlanRpcApi,
  ResearchPlanSnapshot,
  ResearchPlanStatus,
  ResearchPlanStorageBackend,
  ResearchPlanUpdatedEvent,
  ResearchPlansGetResult,
  ResearchPlansListInput,
  ResearchPlansListResult,
  ResearchTicketKind,
  ResearchTicketSnapshot,
  ResearchTicketStatus,
} from "./research-plan-ui-types";
import {
  cleanGroupedListInput,
  extractRawPlanFromResult,
  invokeResearchPlansListGrouped,
  type ResearchPlanProjectGroup,
  type ResearchPlansListGroupedInput,
} from "./research-plan-grouped";
import {
  normalizeRedactedBoardPostCount,
  normalizeSwarmBoardPosts,
  normalizeSwarmMembers,
  reconcilePlanDisplayStatus,
} from "./research-swarm-normalize";
export { reconcilePlanDisplayStatus, type ReconciledPlanDisplay, type ReconciledPlanStatus } from "./research-swarm-normalize";
import type { DroneClient } from "./types";

export interface DroneClientWithResearchPlans extends DroneClient {
  readonly researchPlans?: Partial<ResearchPlanRpcApi> & {
    list?(params?: ResearchPlansListInput): Promise<ResearchPlanSnapshot[] | ResearchPlansListResult>;
    get?(
      input: string | { planId: string; expectedProjectDir?: string },
      expectedProjectDir?: string,
    ): Promise<ResearchPlanSnapshot | ResearchPlansGetResult | null>;
    listGrouped?(
      params?: ResearchPlansListGroupedInput,
    ): Promise<ResearchPlanProjectGroup[] | { readonly groups: readonly ResearchPlanProjectGroup[] } | null>;
  };
  listResearchPlans?(params?: ResearchPlansListInput): Promise<ResearchPlanSnapshot[] | ResearchPlansListResult>;
  getResearchPlan?(planId: string): Promise<ResearchPlanSnapshot | ResearchPlansGetResult | null>;
}

const METHOD_NOT_FOUND_RE =
  /method\s*not\s*found|unknown\s*(?:rpc\s*)?method|unsupported\s*method|not\s*implemented|no\s*handler|-32601/i;

const VALID_KINDS = new Set<ResearchTicketKind>([
  "task", "blind_review", "question", "param_card", "blocker",
]);
const VALID_STATUS = new Set<ResearchTicketStatus>([
  "pending", "ready", "claimed", "running", "parked", "done", "blocked", "invalidated", "failed",
]);

type Rec = Record<string, unknown>;
const asRec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const asStr = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const asNum = (v: unknown, fb = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fb);

export function isBlindDraftIsolated(ticket: Pick<ResearchTicketSnapshot, "blindVisibility" | "status">): boolean {
  return ticket.blindVisibility === "isolated" && ticket.status !== "done";
}

function normalizePlanStatus(raw: unknown): ResearchPlanStatus {
  if (raw === "active" || raw === "completed" || raw === "blocked" || raw === "failed") return raw;
  if (raw === "paused") return "blocked";
  if (raw === "cancelled") return "failed";
  return "active";
}

function normalizeParamValue(v: unknown): ResearchParamValue | undefined {
  if ((typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" || typeof v === "string") return v;
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? [...v] : undefined;
}

function normalizeFrozenRef(raw: unknown): ResearchFrozenPlanRef | undefined {
  const rec = asRec(raw);
  const planId = asStr(rec?.planId);
  const planSha256 = asStr(rec?.planSha256);
  if (!planId || !planSha256) return undefined;
  return { planId, planPath: asStr(rec?.planPath) ?? "", planSha256 };
}

function normalizeExcerpt(raw: unknown): ResearchParamExcerptPointer | null {
  const rec = asRec(raw);
  const path = asStr(rec?.path ?? rec?.sourcePath);
  if (!path) return null;
  const lineStart = Math.max(0, Math.floor(asNum(rec?.lineStart, 0)));
  const lineEnd = Math.max(lineStart, Math.floor(asNum(rec?.lineEnd, lineStart)));
  const page = typeof rec?.page === "number" && Number.isFinite(rec.page) && rec.page > 0 ? Math.floor(rec.page) : undefined;
  const note = asStr(rec?.note);
  return {
    path,
    lineStart,
    lineEnd,
    ...(note ? { note } : {}),
    ...(page !== undefined ? { page } : {}),
  };
}

function normalizeParamCard(raw: unknown): ResearchParamCardView | undefined {
  const rec = asRec(raw);
  const cardId = asStr(rec?.cardId);
  const studyId = asStr(rec?.studyId);
  if (!rec || !cardId || !studyId) return undefined;
  const parameters: Record<string, ResearchParamValue> = {};
  const excerptPointers: ResearchParamExcerptPointer[] = [];
  const conventionDiffs: ResearchParamConventionDiff[] = [];

  if (Array.isArray(rec.parameters)) {
    for (const item of rec.parameters) {
      const e = asRec(item);
      const key = asStr(e?.name);
      const val = normalizeParamValue(e?.selectedValue ?? e?.paperValue);
      if (!e || !key || val === undefined) continue;
      parameters[key] = val;
      const ex = normalizeExcerpt(e.excerpt);
      if (ex) excerptPointers.push(ex);
      if (e.localConventionValue !== undefined || e.paperValue !== undefined) {
        conventionDiffs.push({
          key,
          paperValue: e.paperValue !== undefined ? String(e.paperValue) : String(val),
          localValue: e.localConventionValue !== undefined ? String(e.localConventionValue) : "",
          rationale: asStr(e.diffRationale) ?? asStr(e.diffReasonCode) ?? "",
        });
      }
    }
  } else {
    for (const [k, v] of Object.entries(asRec(rec.parameters) ?? {})) {
      const pv = normalizeParamValue(v);
      if (pv !== undefined) parameters[k] = pv;
    }
    for (const item of Array.isArray(rec.excerptPointers) ? rec.excerptPointers : []) {
      const ex = normalizeExcerpt(item);
      if (ex) excerptPointers.push(ex);
    }
    for (const item of Array.isArray(rec.conventionDiffs) ? rec.conventionDiffs : []) {
      const d = asRec(item);
      const key = asStr(d?.key);
      if (d && key) {
        conventionDiffs.push({
          key,
          paperValue: d.paperValue !== undefined ? String(d.paperValue) : "",
          localValue: d.localValue !== undefined ? String(d.localValue) : "",
          rationale: asStr(d.rationale) ?? "",
        });
      }
    }
  }

  const frozenPlanRef =
    normalizeFrozenRef(rec.frozenPlanRef) ??
    (asStr(rec.frozenPlanId) && asStr(rec.frozenPlanSha256)
      ? { planId: asStr(rec.frozenPlanId)!, planPath: "", planSha256: asStr(rec.frozenPlanSha256)! }
      : undefined);
  const domain = asStr(rec.domain);

  return {
    cardId,
    studyId,
    parameters,
    excerptPointers,
    ...(conventionDiffs.length ? { conventionDiffs } : {}),
    ...(frozenPlanRef ? { frozenPlanRef } : {}),
    ...(domain ? { domain } : {}),
  };
}

export function normalizeResearchTicket(raw: unknown): ResearchTicketSnapshot | null {
  const rec = asRec(raw);
  const id = asStr(rec?.id ?? rec?.ticketId);
  if (!rec || !id) return null;
  const kind: ResearchTicketKind = VALID_KINDS.has(rec.kind as ResearchTicketKind)
    ? (rec.kind as ResearchTicketKind)
    : "task";
  const status: ResearchTicketStatus = VALID_STATUS.has(rec.status as ResearchTicketStatus)
    ? (rec.status as ResearchTicketStatus)
    : "pending";
  const blindVisibility = rec.blindVisibility === "isolated" ? "isolated" : "revealed";
  const isolatedDraft = isBlindDraftIsolated({ blindVisibility, status });

  const artifactDigests: ResearchArtifactDigestView[] = !isolatedDraft && Array.isArray(rec.artifactDigests)
    ? rec.artifactDigests.flatMap((entry) => {
        const item = asRec(entry);
        const path = asStr(item?.path), sha256 = asStr(item?.sha256);
        return path && sha256 ? [{ path, sha256 }] : [];
      })
    : [];
  const taintSources =
    !isolatedDraft && Array.isArray(rec.taintSources)
      ? rec.taintSources.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      : [];
  const deps = Array.isArray(rec.deps)
    ? rec.deps.filter((d): d is string => typeof d === "string" && d.trim().length > 0)
    : [];

  const assigneeBotId = asStr(rec.assigneeBotId ?? rec.botId);
  const childSessionId = isolatedDraft ? undefined : asStr(rec.childSessionId);
  const operationId = asStr(rec.operationId);
  const retryReason = isolatedDraft ? undefined : asStr(rec.retryReason);
  const blockerReason = isolatedDraft ? undefined : asStr(rec.blockerReason);
  const summary = isolatedDraft ? undefined : asStr(rec.summary);
  const invalidatedBy = isolatedDraft ? undefined : asStr(rec.invalidatedBy);
  const pendingParamCard = isolatedDraft ? undefined : normalizeParamCard(rec.pendingParamCard);
  const frozenPlanRef = isolatedDraft ? undefined : normalizeFrozenRef(rec.frozenPlanRef);
  const createdAt = asStr(rec.createdAt);

  return {
    id,
    title: asStr(rec.title) ?? id,
    kind,
    status,
    ...(assigneeBotId ? { assigneeBotId } : {}),
    ...(childSessionId ? { childSessionId } : {}),
    deps,
    artifactDigests,
    reworkRound: Math.max(0, Math.floor(asNum(rec.reworkRound, 0))),
    maxReworkRounds: Math.max(0, Math.floor(asNum(rec.maxReworkRounds, 2))),
    blindVisibility,
    tainted: Boolean(rec.tainted),
    taintSources,
    ...(operationId ? { operationId } : {}),
    ...(retryReason ? { retryReason } : {}),
    ...(blockerReason ? { blockerReason } : {}),
    ...(pendingParamCard ? { pendingParamCard } : {}),
    ...(frozenPlanRef ? { frozenPlanRef } : {}),
    updatedAt: asStr(rec.updatedAt) ?? new Date(0).toISOString(),
    ...(summary ? { summary } : {}),
    ...(invalidatedBy ? { invalidatedBy } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

export function normalizeResearchPlanSnapshot(raw: unknown): ResearchPlanSnapshot | null {
  const rec = asRec(raw);
  const planId = asStr(rec?.planId);
  if (!rec || !planId || !Array.isArray(rec.tickets)) return null;
  const tickets = rec.tickets.flatMap((entry) => {
    const ticket = normalizeResearchTicket(entry);
    return ticket ? [ticket] : [];
  });
  const storageBackend: ResearchPlanStorageBackend = rec.storageBackend === "jsonl" ? "jsonl" : "sqlite";
  const projectDir = asStr(rec.projectDir ?? rec.project_dir);
  const projectName = asStr(rec.projectName ?? rec.project_name);
  const sessionId = asStr(rec.sessionId ?? rec.rootSessionId ?? rec.root_session_id ?? rec.session_id);
  const revision = typeof rec.revision === "number" && Number.isFinite(rec.revision) ? rec.revision : undefined;
  const isolatedTicketIds = new Set(tickets.filter(isBlindDraftIsolated).map((t) => t.id));
  const members = normalizeSwarmMembers(rec.members, isolatedTicketIds);
  const doneTicketIds = new Set(tickets.filter((t) => t.status === "done").map((t) => t.id));
  let clientRedacted = 0;
  const boardPosts = normalizeSwarmBoardPosts(rec.boardPosts, { isolatedTicketIds, doneTicketIds }, () => {
    clientRedacted += 1;
  });
  const hostRedacted = normalizeRedactedBoardPostCount(rec.redactedBoardPostCount);
  const redactedBoardPostCount =
    hostRedacted === undefined && clientRedacted === 0 ? undefined : (hostRedacted ?? 0) + clientRedacted;
  return reconcilePlanDisplayStatus({
    planId,
    title: asStr(rec.title) ?? planId,
    ...(projectDir ? { projectDir } : {}),
    ...(projectName ? { projectName } : {}),
    ...(sessionId ? { sessionId } : {}),
    status: normalizePlanStatus(rec.status),
    storageBackend,
    rootBudgetUsed: Math.max(0, asNum(rec.rootBudgetUsed, 0)),
    rootBudgetLimit: Math.max(0, asNum(rec.rootBudgetLimit, 0)),
    tickets,
    ...(members !== undefined ? { members } : {}),
    ...(boardPosts !== undefined ? { boardPosts } : {}),
    ...(redactedBoardPostCount !== undefined ? { redactedBoardPostCount } : {}),
    createdAt: asStr(rec.createdAt) ?? new Date(0).toISOString(),
    updatedAt: asStr(rec.updatedAt) ?? new Date(0).toISOString(),
    ...(revision !== undefined ? { revision } : {}),
  }).plan;
}

function unwrapPlanList(res: unknown): ResearchPlanSnapshot[] {
  const rawList = Array.isArray(res) ? res : Array.isArray(asRec(res)?.plans) ? (asRec(res)!.plans as unknown[]) : [];
  return rawList.flatMap((entry) => {
    const plan = normalizeResearchPlanSnapshot(entry);
    return plan ? [plan] : [];
  });
}

function unwrapSinglePlan(res: unknown): ResearchPlanSnapshot | null {
  return normalizeResearchPlanSnapshot(extractRawPlanFromResult(res));
}

export function isResearchPlanMethodNotFound(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return typeof err === "string" && METHOD_NOT_FOUND_RE.test(err);
  }
  const rec = err as { code?: unknown; message?: unknown };
  const code = typeof rec.code === "string" || typeof rec.code === "number" ? String(rec.code) : "";
  if (code === "UNSUPPORTED_METHOD" || code === "METHOD_NOT_FOUND" || code === "UNKNOWN_METHOD" || code === "NOT_IMPLEMENTED" || code === "-32601") {
    return true;
  }
  const message = typeof rec.message === "string" ? rec.message : "";
  return METHOD_NOT_FOUND_RE.test(message);
}

export function createResearchPlanRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): ResearchPlanRpcApi {
  return {
    async listResearchPlans(params?: ResearchPlansListInput): Promise<ResearchPlanSnapshot[]> {
      try {
        const cleaned = cleanGroupedListInput(params);
        const res = await invoke<unknown>("researchPlans.list", cleaned ? [cleaned] : []);
        return unwrapPlanList(res);
      } catch (err) {
        if (isResearchPlanMethodNotFound(err)) return [];
        throw err;
      }
    },
    async listGroupedResearchPlans(
      params?: ResearchPlansListGroupedInput,
    ): Promise<ResearchPlanProjectGroup[] | null> {
      return invokeResearchPlansListGrouped(invoke, params);
    },
    async getResearchPlan(planId: string, expectedProjectDir?: string): Promise<ResearchPlanSnapshot | null> {
      const id = asStr(planId);
      if (!id) return null;
      const exp = asStr(expectedProjectDir);
      try {
        const res = await invoke<unknown>(
          "researchPlans.get",
          [{ planId: id, ...(exp ? { expectedProjectDir: exp } : {}) }],
        );
        return unwrapSinglePlan(res);
      } catch (err) {
        if (isResearchPlanMethodNotFound(err)) return null;
        throw err;
      }
    },
  };
}

export async function listResearchPlans(
  client: DroneClient,
  params?: ResearchPlansListInput,
): Promise<ResearchPlanSnapshot[]> {
  const extended = client as DroneClientWithResearchPlans;
  const fn = extended.researchPlans?.listResearchPlans ?? extended.researchPlans?.list ?? extended.listResearchPlans;
  if (!fn) return [];
  try {
    const cleaned = cleanGroupedListInput(params);
    const result = await fn.call(extended.researchPlans ?? extended, cleaned);
    return unwrapPlanList(result);
  } catch (err) {
    if (isResearchPlanMethodNotFound(err)) return [];
    throw err;
  }
}

export async function getResearchPlan(client: DroneClient, planId: string): Promise<ResearchPlanSnapshot | null> {
  const id = asStr(planId);
  if (!id) return null;
  const extended = client as DroneClientWithResearchPlans;
  const fn = extended.researchPlans?.getResearchPlan ?? extended.researchPlans?.get ?? extended.getResearchPlan;
  if (!fn) return null;
  try {
    const result = await fn.call(extended.researchPlans ?? extended, id);
    return unwrapSinglePlan(result);
  } catch (err) {
    if (isResearchPlanMethodNotFound(err)) return null;
    throw err;
  }
}

export function parseResearchPlanUpdatedEvent(event: unknown): ResearchPlanUpdatedEvent | null {
  const rec = asRec(event);
  if (!rec || (rec.type !== "researchPlan.updated" && rec.type !== "research_plan_updated")) return null;
  const plan = normalizeResearchPlanSnapshot(rec.plan);
  if (!plan) return null;
  const eventRev = typeof rec.revision === "number" && Number.isFinite(rec.revision) ? rec.revision : undefined;
  const normalizedPlan = eventRev !== undefined && plan.revision === undefined ? { ...plan, revision: eventRev } : plan;
  return {
    type: "researchPlan.updated",
    planId: asStr(rec.planId) ?? plan.planId,
    plan: normalizedPlan,
    ...(eventRev !== undefined ? { revision: eventRev } : {}),
  };
}

export function isResearchPlanUpdatedEvent(event: unknown): event is ResearchPlanUpdatedEvent {
  return parseResearchPlanUpdatedEvent(event) !== null;
}
