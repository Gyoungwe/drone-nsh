import { batch, effect, signal } from "nsh";
import {
  getResearchPlan,
  listResearchPlans,
  parseResearchPlanUpdatedEvent,
  type DroneClient,
  type ResearchPlanSnapshot,
} from "../../client";
import { matchesProjectDir, mergePlanUpdate, reconcilePlanRefresh } from "./research-plan-helpers";

export interface ResearchPlanSyncOptions {
  readonly getClient: () => DroneClient;
  readonly getProjectDir: () => string | undefined;
  readonly getInitialPlanId: () => string | undefined;
  readonly onReset?: () => void;
}

/**
 * Reactive subscription & reconnect-recovery controller for `ResearchPlanPanel`.
 */
export function createResearchPlanSync(opts: ResearchPlanSyncOptions) {
  const plans = signal<ResearchPlanSnapshot[]>([]);
  const selectedPlanId = signal<string | null>(opts.getInitialPlanId() ?? null);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  let loadEpoch = 0;
  let inFlightLivePlanIds = new Set<string>();
  let needsReconnectRefresh = false;

  const refresh = async (
    client: DroneClient,
    projectDir: string | undefined,
    targetPlanId?: string | null,
  ) => {
    const epoch = ++loadEpoch;
    const liveDuringFetch = new Set<string>();
    inFlightLivePlanIds = liveDuringFetch;
    loading.set(true);
    loadError.set(null);
    try {
      const trimmedDir = projectDir?.trim();
      const listed = await listResearchPlans(client, trimmedDir ? { projectDir: trimmedDir } : undefined);
      if (epoch !== loadEpoch) return;
      let merged = listed;
      const focusId = targetPlanId ?? opts.getInitialPlanId() ?? null;
      if (focusId && !merged.some((item) => item.planId === focusId)) {
        const single = await getResearchPlan(client, focusId);
        if (epoch !== loadEpoch) return;
        if (single) merged = [single, ...merged];
      }
      const nextPlans = reconcilePlanRefresh(plans(), merged, liveDuringFetch);
      batch(() => {
        plans.set(nextPlans);
        const preferred = focusId ?? selectedPlanId();
        selectedPlanId.set(
          preferred && nextPlans.some((item) => item.planId === preferred)
            ? preferred
            : (nextPlans[0]?.planId ?? null),
        );
      });
    } catch (err) {
      if (epoch === loadEpoch) {
        needsReconnectRefresh = true;
        loadError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (epoch === loadEpoch) loading.set(false);
    }
  };

  effect(() => {
    const client = opts.getClient();
    const initId = opts.getInitialPlanId() ?? null;
    const activeProjectDir = opts.getProjectDir();
    let alive = true;
    needsReconnectRefresh = false;
    batch(() => {
      plans.set([]);
      selectedPlanId.set(initId);
      opts.onReset?.();
    });
    void refresh(client, activeProjectDir, initId);

    const unsubscribe = client.events.subscribe((event) => {
      if (!alive) return;
      const parsed = parseResearchPlanUpdatedEvent(event);
      if (parsed) {
        const incoming = parsed.plan;
        const alreadyTracked = plans().some((item) => item.planId === incoming.planId);
        if (!alreadyTracked && incoming.planId !== initId && !matchesProjectDir(incoming.projectDir, activeProjectDir)) {
          return;
        }
        inFlightLivePlanIds.add(incoming.planId);
        plans.update((prev) => mergePlanUpdate(prev, incoming));
        if (!selectedPlanId()) selectedPlanId.set(incoming.planId);
        return;
      }
      if (event.type === "connection_state") {
        if (event.state === "disconnected" || event.state === "connecting") {
          needsReconnectRefresh = true;
        } else if (event.state === "connected" && needsReconnectRefresh) {
          needsReconnectRefresh = false;
          void refresh(client, activeProjectDir, selectedPlanId() ?? initId);
        }
      }
    });
    return () => {
      alive = false;
      loadEpoch += 1;
      inFlightLivePlanIds = new Set<string>();
      unsubscribe();
    };
  });

  const activePlan = (): ResearchPlanSnapshot | null => {
    const all = plans();
    const curId = selectedPlanId();
    return (curId ? all.find((item) => item.planId === curId) : null) ?? all[0] ?? null;
  };

  return { plans, selectedPlanId, loading, loadError, activePlan, refresh };
}
