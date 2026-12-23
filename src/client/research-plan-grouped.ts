import type {
  ResearchPlanProjectGroup as ProtocolResearchPlanProjectGroup,
  ResearchPlansListGroupedInput as ProtocolResearchPlansListGroupedInput,
  ResearchPlansListGroupedResult as ProtocolResearchPlansListGroupedResult,
  ResearchPlanSummaryItem as ProtocolResearchPlanSummaryItem,
} from "./protocol.generated";
import type {
  ResearchPlanSnapshot,
  ResearchPlanStatus,
  ResearchPlanStorageBackend,
} from "./research-plan-ui-types";
import type { DroneClient } from "./types";

export interface ResearchPlanSummaryItem extends ProtocolResearchPlanSummaryItem {
  readonly doneTicketCount?: number;
}

export interface ResearchPlanProjectGroup extends Omit<ProtocolResearchPlanProjectGroup, "plans"> {
  readonly plans: readonly ResearchPlanSummaryItem[];
}

export interface ResearchPlansListGroupedInput extends ProtocolResearchPlansListGroupedInput {
  readonly status?: string;
}

export interface ResearchPlansListGroupedResult extends Omit<ProtocolResearchPlansListGroupedResult, "groups"> {
  readonly groups: readonly ResearchPlanProjectGroup[];
}

export type ResearchPlanGetInputArg =
  | string
  | { readonly planId: string; readonly expectedProjectDir?: string };

export interface ResearchPlanGroupedClientLike {
  readonly researchPlans?: {
    listGroupedResearchPlans?(params?: ResearchPlansListGroupedInput): Promise<
      ResearchPlanProjectGroup[] | ResearchPlansListGroupedResult | null
    >;
    listGrouped?(params?: ResearchPlansListGroupedInput): Promise<
      ResearchPlanProjectGroup[] | ResearchPlansListGroupedResult | null
    >;
    getResearchPlan?(
      planId: string,
      expectedProjectDir?: string,
    ): Promise<ResearchPlanSnapshot | { readonly plan: ResearchPlanSnapshot | null } | null>;
    get?(
      input: ResearchPlanGetInputArg,
      expectedProjectDir?: string,
    ): Promise<ResearchPlanSnapshot | { readonly plan: ResearchPlanSnapshot | null } | null>;
  };
  listGroupedResearchPlans?(params?: ResearchPlansListGroupedInput): Promise<
    ResearchPlanProjectGroup[] | ResearchPlansListGroupedResult | null
  >;
  getResearchPlan?(
    planId: string,
    expectedProjectDir?: string,
  ): Promise<ResearchPlanSnapshot | { readonly plan: ResearchPlanSnapshot | null } | null>;
}

const METHOD_NOT_FOUND_RE =
  /method\s*not\s*found|unknown\s*(?:rpc\s*)?method|unsupported\s*method|not\s*implemented|no\s*handler|-32601/i;

type Rec = Record<string, unknown>;
const asRec = (v: unknown): Rec | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null;
const asStr = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const asNum = (v: unknown, fb = 0): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fb;

function isMethodNotFound(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return typeof err === "string" && METHOD_NOT_FOUND_RE.test(err);
  }
  const rec = err as { code?: unknown; message?: unknown };
  const code = typeof rec.code === "string" || typeof rec.code === "number" ? String(rec.code) : "";
  if (
    code === "UNSUPPORTED_METHOD" ||
    code === "METHOD_NOT_FOUND" ||
    code === "UNKNOWN_METHOD" ||
    code === "NOT_IMPLEMENTED" ||
    code === "-32601"
  ) {
    return true;
  }
  const message = typeof rec.message === "string" ? rec.message : "";
  return METHOD_NOT_FOUND_RE.test(message);
}

function normalizeStatus(raw: unknown): ResearchPlanStatus {
  if (raw === "active" || raw === "completed" || raw === "blocked" || raw === "failed") return raw;
  if (raw === "paused") return "blocked";
  if (raw === "cancelled") return "failed";
  return "active";
}

function pathBasename(dirPath: string): string {
  const cleaned = dirPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = cleaned.lastIndexOf("/");
  return idx >= 0 ? cleaned.slice(idx + 1) || cleaned : cleaned;
}

/**
 * Normalizes a filesystem path strictly for cross-project scope equality:
 * - trims whitespace, normalizes separators, collapses redundant `.` / `//` / `..`
 * - folds macOS `/private/var`, `/private/tmp`, `/private/etc` aliases
 * - strips trailing slash (except root `/` or drive root `C:/`)
 * - lowercases Windows drive / UNC paths
 * Returns `""` when empty or blank so callers always fail closed.
 */
export function normalizeScopePath(rawPath?: string, caseInsensitive?: boolean): string {
  const trimmed = rawPath?.trim() ?? "";
  if (!trimmed) return "";
  const isWin = /^[a-zA-Z]:[\\/]/.test(trimmed) || /^\\\\/.test(trimmed);
  let p = trimmed.replace(/\\/g, "/");
  let prefix = "";
  if (/^[a-zA-Z]:\//.test(p)) {
    prefix = p.slice(0, 2).toLowerCase() + "/";
    p = p.slice(3);
  } else if (p.startsWith("//")) {
    prefix = "//";
    p = p.slice(2);
  } else if (p.startsWith("/")) {
    prefix = "/";
    p = p.slice(1);
  }
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") {
        parts.pop();
      } else if (!prefix) {
        parts.push("..");
      }
      continue;
    }
    parts.push(seg);
  }
  let out = prefix + parts.join("/");
  if (out.startsWith("/private/var/") || out === "/private/var") {
    out = out.slice("/private".length);
  } else if (out.startsWith("/private/tmp/") || out === "/private/tmp") {
    out = out.slice("/private".length);
  } else if (out.startsWith("/private/etc/") || out === "/private/etc") {
    out = out.slice("/private".length);
  }
  if (isWin || caseInsensitive) {
    out = out.toLowerCase();
  }
  return out;
}

/** Fail-closed project scope equality: empty `planProjectDir` or `activeProjectDir` always returns `false`. */
export function matchesStrictProjectDir(planProjectDir?: string, activeProjectDir?: string): boolean {
  const active = normalizeScopePath(activeProjectDir);
  const planDir = normalizeScopePath(planProjectDir);
  if (!active || !planDir) return false;
  return active === planDir;
}

export function cleanGroupedListInput(
  params?: ResearchPlansListGroupedInput,
): ResearchPlansListGroupedInput | undefined {
  if (!params) return undefined;
  const projectDir = asStr(params.projectDir);
  const status = asStr(params.status);
  if (!projectDir && !status) return undefined;
  return { ...(projectDir ? { projectDir } : {}), ...(status ? { status } : {}) };
}

export function normalizeResearchPlanSummary(raw: unknown): ResearchPlanSummaryItem | null {
  const rec = asRec(raw);
  const planId = asStr(rec?.planId ?? rec?.plan_id);
  if (!rec || !planId) return null;
  const projectDir = asStr(rec.projectDir ?? rec.project_dir);
  const projectName =
    asStr(rec.projectName ?? rec.project_name) ?? (projectDir ? pathBasename(projectDir) : undefined);
  const sessionId = asStr(rec.sessionId ?? rec.rootSessionId ?? rec.root_session_id ?? rec.session_id);
  const storageBackend: ResearchPlanStorageBackend = rec.storageBackend === "jsonl" ? "jsonl" : "sqlite";
  const ticketCount = Math.max(0, Math.floor(asNum(rec.ticketCount ?? rec.ticket_count, 0)));
  const memberCount = Math.max(0, Math.floor(asNum(rec.memberCount ?? rec.member_count, 0)));
  const rawDone = rec.doneTicketCount ?? rec.done_ticket_count;
  const doneTicketCount =
    typeof rawDone === "number" && Number.isFinite(rawDone)
      ? Math.max(0, Math.floor(rawDone))
      : undefined;
  const fallbackTs = new Date(0).toISOString();
  return {
    planId,
    title: asStr(rec.title) ?? planId,
    ...(projectDir ? { projectDir } : {}),
    ...(projectName ? { projectName } : {}),
    ...(sessionId ? { sessionId } : {}),
    status: normalizeStatus(rec.status),
    storageBackend,
    ticketCount,
    ...(doneTicketCount !== undefined ? { doneTicketCount } : {}),
    memberCount,
    createdAt: asStr(rec.createdAt ?? rec.created_at) ?? fallbackTs,
    updatedAt: asStr(rec.updatedAt ?? rec.updated_at) ?? fallbackTs,
  };
}

export function normalizeResearchPlanProjectGroup(raw: unknown): ResearchPlanProjectGroup | null {
  const rec = asRec(raw);
  if (!rec || !Array.isArray(rec.plans)) return null;
  const plans = rec.plans.flatMap((entry) => {
    const item = normalizeResearchPlanSummary(entry);
    return item ? [item] : [];
  });
  if (plans.length === 0) return null;
  const projectDir = asStr(rec.projectDir ?? rec.project_dir) ?? "";
  const projectName =
    asStr(rec.projectName ?? rec.project_name) ??
    (projectDir ? pathBasename(projectDir) : "Unassigned");
  const updatedAt =
    asStr(rec.updatedAt ?? rec.updated_at) ?? plans[0]?.updatedAt ?? new Date(0).toISOString();
  return {
    projectDir,
    projectName,
    updatedAt,
    planCount: Math.max(plans.length, Math.floor(asNum(rec.planCount ?? rec.plan_count, plans.length))),
    plans,
  };
}

export function unwrapGroupedPlanResult(res: unknown): ResearchPlanProjectGroup[] {
  const rawList = Array.isArray(res)
    ? res
    : Array.isArray(asRec(res)?.groups)
      ? (asRec(res)!.groups as unknown[])
      : [];
  return rawList.flatMap((entry) => {
    const group = normalizeResearchPlanProjectGroup(entry);
    return group ? [group] : [];
  });
}

/**
 * Calls the lightweight `researchPlans.listGrouped` RPC when available.
 * Returns `null` when the host/stub does not implement `listGrouped`, allowing
 * callers to fall back to locally grouped snapshots without an extra list RPC.
 */
export async function listResearchPlansGrouped(
  client: DroneClient,
  params?: ResearchPlansListGroupedInput,
): Promise<ResearchPlanProjectGroup[] | null> {
  const ext = client as unknown as ResearchPlanGroupedClientLike;
  const fn =
    ext.researchPlans?.listGroupedResearchPlans ??
    ext.researchPlans?.listGrouped ??
    ext.listGroupedResearchPlans;
  if (!fn) return null;
  try {
    const cleaned = cleanGroupedListInput(params);
    const result = await fn.call(ext.researchPlans ?? ext, cleaned);
    if (result === null) return null;
    return unwrapGroupedPlanResult(result);
  } catch (err) {
    if (isMethodNotFound(err)) return null;
    throw err;
  }
}

export function extractRawPlanFromResult(res: unknown): unknown {
  if (!res || typeof res !== "object") return null;
  const rec = asRec(res);
  if (!rec) return null;
  return "plan" in rec ? rec.plan : rec;
}

export function snapshotToSummary(plan: ResearchPlanSnapshot): ResearchPlanSummaryItem {
  const doneCount = plan.tickets.filter((t) => t.status === "done").length;
  return {
    planId: plan.planId,
    title: plan.title,
    ...(plan.projectDir ? { projectDir: plan.projectDir } : {}),
    ...(plan.projectName
      ? { projectName: plan.projectName }
      : plan.projectDir
        ? { projectName: pathBasename(plan.projectDir) }
        : {}),
    ...(plan.sessionId ? { sessionId: plan.sessionId } : {}),
    status: plan.status,
    storageBackend: plan.storageBackend,
    ticketCount: plan.tickets.length,
    doneTicketCount: doneCount,
    memberCount: plan.members?.length ?? 0,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}

/** Groups full snapshots locally using strict normalized paths (empty dir -> `""` unassigned bucket). */
export function buildLocalProjectGroups(
  plans: readonly ResearchPlanSnapshot[],
): ResearchPlanProjectGroup[] {
  const buckets = new Map<
    string,
    { projectDir: string; projectName: string; plans: ResearchPlanSummaryItem[] }
  >();
  for (const plan of plans) {
    const summary = snapshotToSummary(plan);
    const key = normalizeScopePath(summary.projectDir);
    const existing = buckets.get(key) ?? {
      projectDir: summary.projectDir ?? "",
      projectName:
        summary.projectName ?? (summary.projectDir ? pathBasename(summary.projectDir) : "Unassigned"),
      plans: [],
    };
    existing.plans.push(summary);
    buckets.set(key, existing);
  }
  return [...buckets.values()].map((b) => {
    const sorted = [...b.plans].sort(
      (a, c) => c.updatedAt.localeCompare(a.updatedAt) || a.planId.localeCompare(c.planId),
    );
    const head = sorted[0];
    return {
      projectDir: head?.projectDir ?? b.projectDir,
      projectName: head?.projectName ?? b.projectName,
      updatedAt: head?.updatedAt ?? new Date(0).toISOString(),
      planCount: sorted.length,
      plans: sorted,
    };
  });
}

export async function invokeResearchPlansListGrouped(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
  params?: ResearchPlansListGroupedInput,
): Promise<ResearchPlanProjectGroup[] | null> {
  try {
    const cleaned = cleanGroupedListInput(params);
    const res = await invoke<unknown>("researchPlans.listGrouped", cleaned ? [cleaned] : []);
    return unwrapGroupedPlanResult(res);
  } catch (err) {
    if (isMethodNotFound(err)) return null;
    throw err;
  }
}

/**
 * Fetches a single plan carrying `expectedProjectDir` when supplied, and enforces
 * fail-closed verification of the returned plan's `projectDir` on the client side.
 */
export async function getScopedResearchPlan(
  client: DroneClient,
  planId: string,
  expectedProjectDir: string | undefined,
  normalizePlan: (raw: unknown) => ResearchPlanSnapshot | null,
): Promise<ResearchPlanSnapshot | null> {
  const id = asStr(planId);
  if (!id) return null;
  const exp = asStr(expectedProjectDir);
  const ext = client as unknown as ResearchPlanGroupedClientLike;
  const rp = ext.researchPlans;
  try {
    let rawResult: unknown = null;
    if (rp?.getResearchPlan) {
      rawResult = exp ? await rp.getResearchPlan(id, exp) : await rp.getResearchPlan(id);
    } else if (rp?.get) {
      rawResult = exp
        ? await rp.get({ planId: id, expectedProjectDir: exp })
        : await rp.get(id);
    } else if (ext.getResearchPlan) {
      rawResult = exp ? await ext.getResearchPlan(id, exp) : await ext.getResearchPlan(id);
    } else {
      return null;
    }
    const plan = normalizePlan(extractRawPlanFromResult(rawResult));
    if (!plan) return null;
    if (exp && !matchesStrictProjectDir(plan.projectDir, exp)) {
      return null;
    }
    return plan;
  } catch (err) {
    if (isMethodNotFound(err)) return null;
    throw err;
  }
}
