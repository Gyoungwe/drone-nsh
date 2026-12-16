import type {
  ListResearchPlansParams,
  ResearchPlanRpcApi,
  ResearchPlanSnapshot,
  ResearchPlanUpdatedEvent,
} from "./research-plan-types";
import type { DroneClient } from "./types";

export interface DroneClientWithResearchPlans extends DroneClient {
  readonly researchPlans?: Partial<ResearchPlanRpcApi> & {
    list?(params?: ListResearchPlansParams): Promise<ResearchPlanSnapshot[]>;
    get?(planId: string): Promise<ResearchPlanSnapshot | null>;
  };
  listResearchPlans?(params?: ListResearchPlansParams): Promise<ResearchPlanSnapshot[]>;
  getResearchPlan?(planId: string): Promise<ResearchPlanSnapshot | null>;
}

const METHOD_NOT_FOUND_RE =
  /method\s*not\s*found|unknown\s*method|unsupported\s*method|not\s*implemented|no\s*handler|-32601/i;

export function isResearchPlanMethodNotFound(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return typeof err === "string" && METHOD_NOT_FOUND_RE.test(err);
  }
  const rec = err as { code?: unknown; message?: unknown };
  const code = typeof rec.code === "string" || typeof rec.code === "number" ? String(rec.code) : "";
  if (code === "UNSUPPORTED_METHOD" || code === "METHOD_NOT_FOUND" || code === "-32601") {
    return true;
  }
  const message = typeof rec.message === "string" ? rec.message : "";
  return METHOD_NOT_FOUND_RE.test(message);
}

export function createResearchPlanRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): ResearchPlanRpcApi {
  return {
    async listResearchPlans(params?: ListResearchPlansParams): Promise<ResearchPlanSnapshot[]> {
      try {
        const res = await invoke<ResearchPlanSnapshot[] | { plans?: ResearchPlanSnapshot[] } | null>(
          "researchPlans.list",
          params !== undefined ? [params] : [],
        );
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.plans)) return res.plans;
        return [];
      } catch (err) {
        if (isResearchPlanMethodNotFound(err)) return [];
        throw err;
      }
    },
    async getResearchPlan(planId: string): Promise<ResearchPlanSnapshot | null> {
      try {
        const res = await invoke<ResearchPlanSnapshot | { plan?: ResearchPlanSnapshot | null } | null>(
          "researchPlans.get",
          [planId],
        );
        if (!res) return null;
        if ("planId" in res && typeof res.planId === "string") return res;
        if ("plan" in res && res.plan && typeof res.plan.planId === "string") return res.plan;
        return null;
      } catch (err) {
        if (isResearchPlanMethodNotFound(err)) return null;
        throw err;
      }
    },
  };
}

export async function listResearchPlans(
  client: DroneClient,
  params?: ListResearchPlansParams,
): Promise<ResearchPlanSnapshot[]> {
  const extended = client as DroneClientWithResearchPlans;
  const fn =
    extended.researchPlans?.listResearchPlans ??
    extended.researchPlans?.list ??
    extended.listResearchPlans;
  if (!fn) return [];
  try {
    const result = await fn.call(extended.researchPlans ?? extended, params);
    return Array.isArray(result) ? result : [];
  } catch (err) {
    if (isResearchPlanMethodNotFound(err)) return [];
    throw err;
  }
}

export async function getResearchPlan(
  client: DroneClient,
  planId: string,
): Promise<ResearchPlanSnapshot | null> {
  const extended = client as DroneClientWithResearchPlans;
  const fn =
    extended.researchPlans?.getResearchPlan ??
    extended.researchPlans?.get ??
    extended.getResearchPlan;
  if (!fn) return null;
  try {
    const result = await fn.call(extended.researchPlans ?? extended, planId);
    return result ?? null;
  } catch (err) {
    if (isResearchPlanMethodNotFound(err)) return null;
    throw err;
  }
}

export function isResearchPlanUpdatedEvent(event: unknown): event is ResearchPlanUpdatedEvent {
  if (!event || typeof event !== "object") return false;
  const rec = event as { type?: unknown; plan?: unknown };
  if (rec.type !== "researchPlan.updated" && rec.type !== "research_plan_updated") {
    return false;
  }
  const plan = rec.plan as { planId?: unknown; tickets?: unknown } | undefined;
  return Boolean(plan && typeof plan.planId === "string" && Array.isArray(plan.tickets));
}
