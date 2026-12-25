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

const DEFAULT_REFRESH_THROTTLE_MS = 400;
const MISSING_PLAN_REFRESH_DEBOUNCE_MS = 60;
const MAX_MISSING_KEY_REFRESHES = 2;
const MISSING_KEY_RETRY_INTERVAL_MS = 1500;
const MAX_MISSING_ATTEMPT_ENTRIES = 64;

export interface ResearchPlanSyncOptions {
  readonly getClient: () => DroneClient;
  readonly getProjectDir: () => string | undefined;
  readonly getSessionId?: () => string | undefined;
  readonly getInitialPlanId?: () => string | undefined;
  readonly getActive?: () => boolean;
  readonly getStrictSessionScope?: () => boolean;
  readonly onReset?: () => void;
  /** Minimum interval between throttled mount/session refreshes (defaults to 400ms). */
  readonly refreshThrottleMs?: number;
  /** Debounce delay before refreshing on newly detected missing linked planIds (defaults to 60ms). */
  readonly missingRefreshDebounceMs?: number;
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
  let lastRefreshAt = 0;
  const missingAttempts = new Map<string, { count: number; lastAt: number }>();

  const getMissingAttempt = (key: string) => missingAttempts.get(key);
  const recordMissingAttempt = (key: string) => {
    const prev = missingAttempts.get(key);
    missingAttempts.delete(key);
    missingAttempts.set(key, { count: (prev?.count ?? 0) + 1, lastAt: Date.now() });
    while (missingAttempts.size > MAX_MISSING_ATTEMPT_ENTRIES) {
      const oldest = missingAttempts.keys().next().value;
      if (oldest === undefined) break;
      missingAttempts.delete(oldest);
    }
  };
  const clearSessionMissingAttempts = (sid: string) => {
    const missingPrefix = `missing:${sid}:`;
    const activityKey = `activity:${sid}`;
    for (const key of [...missingAttempts.keys()]) {
      if (key === activityKey || key.startsWith(missingPrefix)) missingAttempts.delete(key);
    }
  };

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

    lastRefreshAt = Date.now();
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
      if (request === epoch) {
        lastRefreshAt = Date.now();
        loading.set(false);
      }
    }
  };

  const requestThrottledRefresh = (minIntervalMs = DEFAULT_REFRESH_THROTTLE_MS) => {
    if (!normalizedDir || untracked(loading)) return;
    if (minIntervalMs > 0 && Date.now() - lastRefreshAt < minIntervalMs) return;
    void refresh();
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
    missingAttempts.clear();
    unsubscribe();
  }

  return {
    plans, loading, loadError, focused, sessionGetters, refresh, requestThrottledRefresh,
    getMissingAttempt, recordMissingAttempt, clearSessionMissingAttempts, dispose,
  };
}

export function createResearchPlanSync(opts: ResearchPlanSyncOptions) {
  const store = signal<PlanStore | null>(null);
  const selectedPlanId = signal<string | null>(null);
  const throttleMs = opts.refreshThrottleMs ?? DEFAULT_REFRESH_THROTTLE_MS;
  const missingDebounceMs = opts.missingRefreshDebounceMs ?? MISSING_PLAN_REFRESH_DEBOUNCE_MS;
  let missingTimer: ReturnType<typeof setTimeout> | undefined;
  let scheduledTimerKey: string | null = null;
  let scheduledTimerStore: PlanStore | null = null;

  const clearMissingTimer = () => {
    if (missingTimer !== undefined) {
      clearTimeout(missingTimer);
      missingTimer = undefined;
    }
    scheduledTimerKey = null;
    scheduledTimerStore = null;
  };

  effect(() => () => clearMissingTimer());

  effect(() => {
    if (opts.getActive?.() === false) {
      clearMissingTimer();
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
    clearMissingTimer();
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
    } else if (normDir) {
      shared.requestThrottledRefresh(throttleMs);
    }
    return () => {
      clearMissingTimer();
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
  let prevActivitySessionId = lastSessionId;
  let prevHasSwarmActivity = false;
  let pendingActivitySid = "";

  effect(() => {
    const sid = opts.getSessionId?.()?.trim() ?? "";
    if (sid !== lastSessionId) {
      const prevSid = lastSessionId;
      lastSessionId = sid;
      pendingActivitySid = "";
      clearMissingTimer();
      batch(() => {
        selectedPlanId.set(opts.getInitialPlanId?.() ?? null);
        opts.onReset?.();
      });
      const shared = untracked(store);
      if (shared) {
        if (prevSid) shared.clearSessionMissingAttempts(prevSid);
        if (sid) {
          shared.clearSessionMissingAttempts(sid);
          shared.requestThrottledRefresh(throttleMs);
        }
      }
    }
  });

  // Trigger a debounced, bounded refresh when the current session references a linked planId
  // not yet present in `plans()`, or when Swarm activity transitions false -> true in-session.
  effect(() => {
    const shared = store();
    const sid = opts.getSessionId?.()?.trim() ?? "";
    if (!shared || !sid) {
      clearMissingTimer();
      prevActivitySessionId = sid;
      prevHasSwarmActivity = false;
      pendingActivitySid = "";
      return;
    }

    const available = plans();
    const linked = resolveSessionPlanLinkage(sid, available, opts.getClient(), opts.getProjectDir());
    const isLoading = shared.loading();
    const hasError = Boolean(shared.loadError());

    const sameSession = prevActivitySessionId === sid;
    if (sameSession && !prevHasSwarmActivity && linked.hasSwarmActivity) pendingActivitySid = sid;
    else if (!sameSession) pendingActivitySid = "";
    prevActivitySessionId = sid;
    prevHasSwarmActivity = linked.hasSwarmActivity;

    const missingIds = linked.planIds.filter((id) => !available.some((plan) => plan.planId === id));
    const shouldRefreshForMissing = missingIds.length > 0;
    const hasSessionBoundPlan = available.some((plan) => plan.sessionId?.trim() === sid);
    const shouldRefreshForActivity =
      pendingActivitySid === sid && linked.hasSwarmActivity && linked.planIds.length === 0 && !hasSessionBoundPlan;

    if (!shouldRefreshForMissing && !shouldRefreshForActivity) {
      if (pendingActivitySid === sid && (linked.planIds.length > 0 || hasSessionBoundPlan)) pendingActivitySid = "";
      clearMissingTimer();
      return;
    }
    if (isLoading || hasError) {
      clearMissingTimer();
      return;
    }

    const key = shouldRefreshForMissing
      ? `missing:${sid}:${[...missingIds].sort().join(",")}`
      : `activity:${sid}`;
    const prev = shared.getMissingAttempt(key);
    const maxAttempts = shouldRefreshForMissing ? MAX_MISSING_KEY_REFRESHES : 1;
    if (prev && prev.count >= maxAttempts) {
      if (!shouldRefreshForMissing) pendingActivitySid = "";
      clearMissingTimer();
      return;
    }

    // Keep an already-scheduled timer for the same store + key alive across rapid streaming updates.
    if (missingTimer !== undefined && scheduledTimerStore === shared && scheduledTimerKey === key) return;

    const waitMs =
      prev && prev.count > 0
        ? Math.max(missingDebounceMs, MISSING_KEY_RETRY_INTERVAL_MS - (Date.now() - prev.lastAt))
        : missingDebounceMs;

    clearMissingTimer();
    scheduledTimerKey = key;
    scheduledTimerStore = shared;
    missingTimer = setTimeout(() => {
      missingTimer = undefined;
      scheduledTimerKey = null;
      scheduledTimerStore = null;
      if (untracked(store) !== shared || (untracked(() => opts.getSessionId?.()?.trim()) ?? "") !== sid) return;
      if (untracked(shared.loading) || untracked(shared.loadError)) return;
      const current = shared.getMissingAttempt(key);
      if (current && current.count >= maxAttempts) return;
      shared.recordMissingAttempt(key);
      if (!shouldRefreshForMissing) pendingActivitySid = "";
      void shared.refresh();
    }, Math.max(0, waitMs));
  });

  const resolvePreferred = (available: readonly ResearchPlanSnapshot[], selected: string | null) => {
    const sid = opts.getSessionId?.();
    const linked = resolveSessionPlanLinkage(sid, available, opts.getClient(), opts.getProjectDir());
    return pickPreferredPlanForScope(available, {
      selectedPlanId: selected,
      initialPlanId: opts.getInitialPlanId?.(),
      activeSessionId: sid,
      strictSessionScope: opts.getStrictSessionScope?.(),
      sessionLinkedPlanIds: linked.planIds,
      sessionHasSwarmActivity: linked.hasSwarmActivity,
      sessionStartedAtMs: linked.sessionStartedAtMs,
    });
  };

  // Prune stale manual selection only when the selected plan disappears after refresh completes.
  effect(() => {
    const shared = store();
    const selected = selectedPlanId();
    if (!shared || !selected || shared.loading() || shared.loadError()) return;
    if (!plans().some((plan) => plan.planId === selected)) selectedPlanId.set(null);
  });

  const activePlan = () => resolvePreferred(plans(), selectedPlanId());

  return {
    plans, selectedPlanId, activePlan,
    loading: () => store()?.loading() ?? false,
    loadError: () => store()?.loadError() ?? null,
    refresh: () => store()?.refresh(),
  };
}
