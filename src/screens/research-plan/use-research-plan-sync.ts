import { batch, effect, signal, untracked } from "nsh";
import {
  listResearchPlans,
  normalizeResearchPlanSnapshot,
  parseResearchPlanUpdatedEvent,
  type DroneClient,
  type ResearchPlanSnapshot,
} from "../../client";
import { getScopedResearchPlan } from "../../client/research-plan-grouped";
import { mergePlanUpdate, reconcilePlanRefresh } from "./research-plan-helpers";
import {
  canSessionAdoptObservedPlan,
  recordObservedSessionPlan,
  resolveSessionPlanLinkage,
} from "./session-plan-links";
import {
  matchesProjectDir,
  normalizeScopePath,
  pickPreferredPlanForScope,
} from "./swarm-project-scope";

export interface ResearchPlanSyncOptions {
  readonly getClient: () => DroneClient;
  readonly getProjectDir: () => string | undefined;
  readonly getSessionId?: () => string | undefined;
  readonly getInitialPlanId?: () => string | undefined;
  readonly getActive?: () => boolean;
  readonly getStrictSessionScope?: () => boolean;
  readonly onReset?: () => void;
}

type PlanStore = ReturnType<typeof createPlanStore>;
const stores = new WeakMap<DroneClient, Map<string, PlanStore>>();

function createPlanStore(client: DroneClient, rawProjectDir: string, normalizedDir: string) {
  const plans = signal<ResearchPlanSnapshot[]>([]);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const focused = new Set<() => string | null>();
  const sessionGetters = new Set<() => string | undefined>();
  let epoch = 0;
  let liveIds = new Set<string>();
  let reconnect = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 2000;

  const refresh = async () => {
    clearTimeout(retry);
    const request = ++epoch;
    liveIds = new Set();

    // Strict fail-closed: with no active projectDir, never query all projects.
    if (!normalizedDir) {
      plans.set([]);
      loading.set(false);
      loadError.set(null);
      return;
    }

    loading.set(true);
    loadError.set(null);
    try {
      const listed = await listResearchPlans(client, { projectDir: rawProjectDir });
      if (request !== epoch) return;
      const scoped = listed.filter((item) => matchesProjectDir(item.projectDir, rawProjectDir));
      let focusError: unknown;
      for (const focus of focused) {
        const planId = focus();
        if (!planId || scoped.some((item) => item.planId === planId)) continue;
        // One consumer's focused plan failing must not starve the shared list.
        const single = await getScopedResearchPlan(
          client,
          planId,
          rawProjectDir,
          normalizeResearchPlanSnapshot,
        ).catch((error: unknown) => {
          focusError ??= error;
          return null;
        });
        if (request !== epoch) return;
        if (single && matchesProjectDir(single.projectDir, rawProjectDir)) {
          scoped.unshift(single);
        }
      }
      plans.update((previous) => reconcilePlanRefresh(previous, scoped, liveIds));
      if (focusError !== undefined) throw focusError;
      retryDelay = 2000;
    } catch (error) {
      if (request !== epoch) return;
      reconnect = true;
      loadError.set(error instanceof Error ? error.message : String(error));
      retry = setTimeout(refresh, retryDelay);
      retryDelay = Math.min(30000, retryDelay * 2);
    } finally {
      if (request === epoch) loading.set(false);
    }
  };

  const unsubscribe = client.events.subscribe((event) => {
    if (!focused.size) return;
    const parsed = parseResearchPlanUpdatedEvent(event);
    if (parsed) {
      const incoming = parsed.plan;
      // Strict fail-closed: reject cross-project pushes even for focused IDs.
      if (!normalizedDir || !matchesProjectDir(incoming.projectDir, rawProjectDir)) return;
      for (const getSid of sessionGetters) {
        const sid = untracked(getSid)?.trim();
        if (!sid) continue;
        const incomingSid = incoming.sessionId?.trim();
        if (incomingSid) {
          if (incomingSid === sid) recordObservedSessionPlan(sid, incoming.planId, rawProjectDir);
        } else if (untracked(() => canSessionAdoptObservedPlan(sid, incoming.planId, client, rawProjectDir))) {
          recordObservedSessionPlan(sid, incoming.planId, rawProjectDir);
        }
      }
      if (loading()) liveIds.add(incoming.planId);
      plans.update((previous) => mergePlanUpdate(previous, incoming));
    } else if (event.type === "connection_state") {
      if (event.state === "disconnected" || event.state === "connecting") {
        reconnect = true;
      } else if (event.state === "connected" && reconnect) {
        reconnect = false;
        retryDelay = 2000;
        void refresh();
      }
    }
  });

  function dispose() {
    epoch++;
    clearTimeout(retry);
    unsubscribe();
  }

  return { plans, loading, loadError, focused, sessionGetters, refresh, dispose };
}

export function createResearchPlanSync(opts: ResearchPlanSyncOptions) {
  const store = signal<PlanStore | null>(null);
  const selectedPlanId = signal<string | null>(null);

  effect(() => {
    if (opts.getActive?.() === false) {
      store.set(null);
      return;
    }
    const client = opts.getClient();
    const rawDir = opts.getProjectDir()?.trim() ?? "";
    const normDir = normalizeScopePath(rawDir);
    const initial = opts.getInitialPlanId?.() ?? null;
    const projects = stores.get(client) ?? new Map<string, PlanStore>();
    stores.set(client, projects);
    const shared = projects.get(normDir) ?? createPlanStore(client, rawDir, normDir);
    projects.set(normDir, shared);
    const focus = () => (opts.getInitialPlanId ? untracked(selectedPlanId) : null);
    const getSid = () => opts.getSessionId?.();
    shared.focused.add(focus);
    shared.sessionGetters.add(getSid);
    batch(() => {
      selectedPlanId.set(initial);
      store.set(shared);
      opts.onReset?.();
    });
    if (
      shared.focused.size === 1 ||
      (initial &&
        normDir &&
        !untracked(shared.loading) &&
        !untracked(shared.plans).some((plan) => plan.planId === initial))
    ) {
      void shared.refresh();
    }
    return () => {
      shared.focused.delete(focus);
      shared.sessionGetters.delete(getSid);
      if (!shared.focused.size) {
        shared.dispose();
        projects.delete(normDir);
      }
    };
  });

  const plans = () => {
    const activeDir = opts.getProjectDir();
    if (!normalizeScopePath(activeDir)) return [];
    const all = store()?.plans() ?? [];
    return all.filter((plan) => matchesProjectDir(plan.projectDir, activeDir));
  };

  let lastSessionId = opts.getSessionId?.()?.trim() ?? "";
  effect(() => {
    const sid = opts.getSessionId?.()?.trim() ?? "";
    if (sid !== lastSessionId) {
      lastSessionId = sid;
      batch(() => {
        selectedPlanId.set(opts.getInitialPlanId?.() ?? null);
        opts.onReset?.();
      });
    }
  });

  const resolvePreferred = (
    available: readonly ResearchPlanSnapshot[],
    selected: string | null,
  ) => {
    const sid = opts.getSessionId?.();
    const linked = resolveSessionPlanLinkage(sid, available, opts.getClient(), opts.getProjectDir());
    return pickPreferredPlanForScope(available, {
      selectedPlanId: selected,
      initialPlanId: opts.getInitialPlanId?.(),
      activeSessionId: sid,
      strictSessionScope: opts.getStrictSessionScope?.(),
      sessionLinkedPlanIds: linked.planIds,
      sessionHasSwarmActivity: linked.hasSwarmActivity,
    });
  };

  // Prune stale manual selection only when the selected plan disappears after refresh completes.
  // Never latch auto-resolved fallback picks into `selectedPlanId`, so late session linkage and
  // terminal plan transitions remain fully reactive.
  effect(() => {
    const shared = store();
    const selected = selectedPlanId();
    if (!shared || !selected || shared.loading() || shared.loadError()) return;
    const available = plans();
    if (!available.some((plan) => plan.planId === selected)) {
      selectedPlanId.set(null);
    }
  });

  const activePlan = () => resolvePreferred(plans(), selectedPlanId());

  return {
    plans,
    selectedPlanId,
    activePlan,
    loading: () => store()?.loading() ?? false,
    loadError: () => store()?.loadError() ?? null,
    refresh: () => store()?.refresh(),
  };
}
