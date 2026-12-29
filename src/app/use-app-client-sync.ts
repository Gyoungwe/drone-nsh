import { batch } from "nsh";
import { createDroneClient, type ContextUsageSnapshot, type DroneClient, type DroneEvent, type SessionTodoItem } from "../client";
import { isKnowledgeActivityEvent } from "../client/memory-lifecycle-client";
import { applyRemoteBindingUpdatedEvent, isRemoteBindingUpdatedEvent, subscribeLocalWorkspaceFilesChanged } from "../client/remote-workspace-client";
import { taskLabel } from "../i18n/feedback";
import { stripInlineMarkdown } from "../lib/strip-markdown";
import { classifyFailure, mapSessionTodos, type DroneAppState } from "./app-helpers";
import { createAuthAndModelSync } from "./auth-sync";
import { hydrateAppClient } from "./hydrate-app-client";
import { mergeRefreshedComputeJobs, shouldRefreshComputeHostsForJob, upsertComputeJob } from "./live-compute-sync";
import { isOptimisticSessionId } from "./optimistic-session";
import { beginSessionActivityRefresh, hydrateSessionActivities, ingestDroneActivityEvent, resetSessionActivities } from "./session-activity-store";
import {
  createSessionRunningTracker,
  readRunningEventMeta,
  type RunningEventMeta,
  type SessionsRefreshToken,
  streamDeltaRunningUpdate,
  toolStageIndicatesRunning,
} from "./session-running-state";

const CONTEXT_EVENT_REFRESH_MIN_MS = 1200;

export function createAppClientSync(state: DroneAppState) {
  let unsubscribeEvents: (() => void) | null = null;
  let connectSeq = 0;
  let disposed = false;
  let retryTimer: number | undefined;
  let retryDelay = 2000;
  let pendingClient: DroneClient | undefined;
  let lastContextRefreshSessionId: string | null = null;
  let lastContextRefreshAt = 0;
  let contextRefreshInFlightSessionId: string | null = null;
  let streamDeltaContextRefreshedFor: string | null = null;
  let memoryProposalsSeq = 0;
  const runningTracker = createSessionRunningTracker({ publish: true });
  const authSync = createAuthAndModelSync(state, () => disposed);

  const markSessionRunning = (
    sessionId: string,
    running: boolean,
    messageId?: string,
    meta?: RunningEventMeta,
  ) => {
    const prev = state.sessions(),
      next = runningTracker.record(prev, sessionId, running, messageId, meta);
    if (next !== prev) state.sessions.set(next);
  };

  const cancelRetry = () => {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
  };

  const reportFailure = (reason: string) => {
    if (disposed) return;
    const wasReady = state.connectionState() === "connected";
    state.connectionState.set("disconnected");
    state.stageSummary.set(undefined);
    memoryProposalsSeq += 1;
    state.trustRequests.set([]);
    if (!state.backendIssue()) state.backendIssue.set(classifyFailure(reason, wasReady));
    if (retryTimer !== undefined) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      if (!disposed) void mountClient();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  };

  const refreshIfCurrent = async <Value>(
    activeClient: DroneClient,
    read: () => Promise<Value>,
    apply: (value: Value) => void,
    current: () => boolean = () => true,
  ) => {
    try {
      const value = await read();
      if (!disposed && state.client() === activeClient && current()) apply(value);
    } catch {
      // Keep the last snapshot on transient read errors.
    }
  };

  const refreshWorkspaceFiles = (cwd: string, activeClient: DroneClient) =>
    refreshIfCurrent(activeClient, () => (cwd.trim() ? activeClient.workspace.listFiles(cwd) : Promise.resolve([])), (entries) => state.workspaceFiles.set(entries), () => state.activeCwd() === cwd);
  const unsubLocalPull = subscribeLocalWorkspaceFilesChanged((dir) => {
    const cur = state.activeCwd();
    if (!disposed && cur.trim() && cur.trim().replace(/\\/g, "/").replace(/\/+$/, "") === dir) void refreshWorkspaceFiles(cur, state.client());
  });

  const inspectorSessionId = () => state.focusedSessionId?.() ?? state.activeSessionId();

  const refreshSessionContext = (sessionId: string, activeClient: DroneClient) =>
    refreshIfCurrent(
      activeClient,
      () => activeClient.sessions.contextUsage(sessionId),
      (usage) => state.contextUsage.set(authSync.normalizeAppContextUsage(usage)),
      () => inspectorSessionId() === sessionId,
    );

  const needsContextBreakdown = () => {
    const usage = state.contextUsage();
    return !usage.breakdown || usage.usedTokens === 0;
  };

  const maybeRefreshSessionContext = (sessionId: string, activeClient: DroneClient) => {
    if (inspectorSessionId() !== sessionId || !needsContextBreakdown()) return;
    const now = Date.now();
    if (
      contextRefreshInFlightSessionId === sessionId ||
      (lastContextRefreshSessionId === sessionId &&
        now - lastContextRefreshAt < CONTEXT_EVENT_REFRESH_MIN_MS)
    ) {
      return;
    }
    lastContextRefreshSessionId = sessionId;
    lastContextRefreshAt = now;
    contextRefreshInFlightSessionId = sessionId;
    void refreshSessionContext(sessionId, activeClient).finally(() => {
      if (contextRefreshInFlightSessionId === sessionId) {
        contextRefreshInFlightSessionId = null;
      }
    });
  };

  const syncContextUsage = (sessionId: string, usage: ContextUsageSnapshot) => {
    if (inspectorSessionId() === sessionId) {
      state.contextUsage.set(authSync.normalizeAppContextUsage(usage));
    }
  };

  const syncSessionTodos = (
    sessionId: string,
    items: readonly SessionTodoItem[] | undefined,
  ) => {
    if (inspectorSessionId() === sessionId) {
      state.todos.set(mapSessionTodos(items));
    }
  };

  const refreshActiveContext = (sessionId: string) => {
    if (inspectorSessionId() === sessionId) {
      void refreshSessionContext(sessionId, state.client());
    }
  };

  const preserveOptimistic = (list: typeof state.sessions extends () => infer T ? T : never) => {
    const pending = state.sessions().filter((s) => isOptimisticSessionId(s.id));
    if (pending.length === 0) return list;
    const ids = new Set(list.map((s) => s.id));
    return [...pending.filter((s) => !ids.has(s.id)), ...list];
  };

  const refreshSessionsListWithToken = (
    activeClient: DroneClient,
    token: SessionsRefreshToken,
    activityVersion = beginSessionActivityRefresh(),
  ) =>
    refreshIfCurrent(activeClient, () => activeClient.sessions.list(), (list) => {
      const merged = runningTracker.commitRefresh(token, list);
      if (merged) { hydrateSessionActivities(merged, activityVersion); state.sessions.set(preserveOptimistic(merged)); }
    });

  const refreshSessionsList = (activeClient: DroneClient) =>
    refreshSessionsListWithToken(activeClient, runningTracker.beginRefresh());

  const refreshKnowledgeProposals = (activeClient: DroneClient) =>
    refreshIfCurrent(activeClient, () => activeClient.knowledge.listProposals(), (list) => state.knowledgeProposals.set(list));
  const refreshComputeHosts = (activeClient: DroneClient) =>
    refreshIfCurrent(activeClient, () => activeClient.ops.listHosts(), (hosts) => state.hosts.set(hosts));
  const refreshComputeJobs = (activeClient: DroneClient) =>
    refreshIfCurrent(activeClient, () => activeClient.ops.listJobs(), (jobs) => state.jobs.update((cur) => mergeRefreshedComputeJobs(jobs, cur)));

  const refreshMemoryProposals = (activeClient: DroneClient) => {
    if (!activeClient.memory) return Promise.resolve();
    const seq = ++memoryProposalsSeq;
    const route = state.route();
    const sid = route === "knowledge" ? undefined : (inspectorSessionId()?.trim() || undefined);
    const cwd = state.activeCwd().trim() || undefined;
    const filter = sid || cwd ? { ...(sid ? { sessionId: sid } : {}), ...(cwd ? { projectCwd: cwd } : {}) } : undefined;
    const isCtxMatch = () => {
      const r = state.route();
      return seq === memoryProposalsSeq && state.connectionState() === "connected" && r === route && (r === "knowledge" ? undefined : (inspectorSessionId()?.trim() || undefined)) === sid && (state.activeCwd().trim() || undefined) === cwd;
    };
    return refreshIfCurrent(activeClient, () => activeClient.memory!.listProposals(filter), (list) => state.memoryProposals.set(list), isCtxMatch);
  };

  const handleClientEvent = (activeClient: DroneClient, event: DroneEvent) => {
    if (state.client() !== activeClient) return;
    ingestDroneActivityEvent(event, inspectorSessionId());

    switch (event.type) {
      case "permission_request": {
        const request = event.request;
        if (!request.sessionId && request.action === "project_trust") {
          state.trustRequests.update((list) => [...list, request]);
        }
        break;
      }
      case "permission_resolved":
        state.trustRequests.update((list) =>
          list.filter((r) => r.requestId !== event.requestId),
        );
        break;
      case "tool_stage": {
        const isRunningStage = toolStageIndicatesRunning(event);
        if (event.sessionId === inspectorSessionId()) {
          if (isRunningStage) {
            const label = stripInlineMarkdown(taskLabel(event.stage));
            const pct = event.progress !== undefined ? ` · ${Math.round(event.progress * 100)}%` : "";
            state.stageSummary.set(label ? `${label}${pct}` : undefined);
            if (needsContextBreakdown()) maybeRefreshSessionContext(event.sessionId, activeClient);
          } else if (!event.handoff && (event.phase === "done" || event.phase === "error")) {
            state.stageSummary.set(undefined);
          }
        }
        if (isRunningStage) markSessionRunning(event.sessionId, true, event.messageId, readRunningEventMeta(event));
        break;
      }
      case "stream_delta": {
        if (event.sessionId === inspectorSessionId() && Array.isArray(event.todos)) {
          state.todos.set(mapSessionTodos(event.todos));
        }
        const nextRunning = streamDeltaRunningUpdate(event);
        const runMeta = readRunningEventMeta(event);
        if (event.done) {
          const token = runningTracker.beginRefresh(), activityVersion = beginSessionActivityRefresh();
          if (nextRunning !== null) markSessionRunning(event.sessionId, nextRunning, event.messageId, runMeta);
          if (streamDeltaContextRefreshedFor === event.sessionId) {
            streamDeltaContextRefreshedFor = null;
          }
          void refreshSessionsListWithToken(activeClient, token, activityVersion);
          void refreshKnowledgeProposals(activeClient);
          void refreshMemoryProposals(activeClient);
          if (event.sessionId === inspectorSessionId()) {
            state.stageSummary.set(undefined);
            void refreshSessionContext(event.sessionId, activeClient);
            void refreshWorkspaceFiles(state.activeCwd(), activeClient);
          }
        } else {
          if (nextRunning !== null) markSessionRunning(event.sessionId, nextRunning, event.messageId, runMeta);
          if (
            event.sessionId === inspectorSessionId() &&
            streamDeltaContextRefreshedFor !== event.sessionId &&
            !state.contextUsage().breakdown
          ) {
            streamDeltaContextRefreshedFor = event.sessionId;
            maybeRefreshSessionContext(event.sessionId, activeClient);
          }
        }
        break;
      }
      case "job_updated": {
        state.jobs.update((list) => upsertComputeJob(list, event.job));
        if (shouldRefreshComputeHostsForJob(state.hosts(), event.job)) void refreshComputeHosts(activeClient);
        break;
      }
      case "auth_changed":
        authSync.handleAuthChanged(activeClient);
        break;
      default:
        if (isKnowledgeActivityEvent(event)) void refreshKnowledgeProposals(activeClient);
        else if (isRemoteBindingUpdatedEvent(event)) state.projects.update((list) => applyRemoteBindingUpdatedEvent(list, event));
        break;
    }
  };

  const mountClient = async (isInitialBoot = false) => {
    const prev = state.client();
    const nextClient = isInitialBoot ? prev : createDroneClient(state.defaultConfig);
    const seq = ++connectSeq;
    runningTracker.reset(); resetSessionActivities();
    const hydrateSessionsToken = runningTracker.beginRefresh(), hydrateActivityVersion = beginSessionActivityRefresh();

    if (unsubscribeEvents) {
      unsubscribeEvents();
      unsubscribeEvents = null;
    }
    if (!isInitialBoot) {
      try {
        prev.disconnect();
      } catch {
        // Ignore teardown errors on previous driver
      }
    }

    cancelRetry();
    pendingClient = nextClient;
    state.connectionState.set(isInitialBoot ? "connecting" : "reconnecting");
    unsubscribeEvents = nextClient.events.subscribe((event) => {
      if (seq !== connectSeq) return;
      if (
        event.type === "connection_state" &&
        (event.state === "disconnected" || event.state === "revoked")
      ) {
        reportFailure(event.detail ?? "");
      } else if (event.type !== "connection_state") {
        handleClientEvent(nextClient, event);
      }
    });

    try {
      await nextClient.connect();
      if (seq !== connectSeq || state.connectionState() === "disconnected") {
        nextClient.disconnect();
        return;
      }
      pendingClient = undefined;
      retryDelay = 2000;
      batch(() => {
        state.client.set(nextClient);
        state.connectionState.set("connected");
        state.backendIssue.set(null);
      });
      hydrateAppClient({
        state,
        nextClient,
        isCurrent: () => seq === connectSeq && state.connectionState() === "connected",
        initialRevision: state.getAssistanceRevision(),
        initialModelsSeq: authSync.nextModelsSeq(),
        getModelsRefreshSeq: authSync.getModelsRefreshSeq,
        initialAccountLabelSeq: authSync.nextAccountLabelSeq(),
        getAccountLabelSeq: authSync.getAccountLabelSeq,
        initialQuotaSeq: authSync.nextQuotaSeq(),
        getQuotaRefreshSeq: authSync.getQuotaRefreshSeq,
        commitSessionsList: (list) => {
          const merged = runningTracker.commitRefresh(hydrateSessionsToken, list);
          if (merged) hydrateSessionActivities(merged, hydrateActivityVersion); return merged ? preserveOptimistic(merged) : null;
        },
        refreshWorkspaceFiles,
        refreshSessionContext,
        refreshMemoryProposals,
      });
    } catch (err) {
      if (seq !== connectSeq) return;
      pendingClient = undefined;
      if (state.connectionState() !== "connected") {
        reportFailure(err instanceof Error ? err.message : "");
      }
    }
  };

  const reconnect = () => {
    if (!disposed && state.connectionState() === "disconnected") void mountClient();
  };

  const dispose = () => {
    disposed = true;
    unsubLocalPull();
    cancelRetry();
    ++connectSeq;
    runningTracker.reset(); resetSessionActivities();
    if (pendingClient && pendingClient !== state.client()) pendingClient.disconnect();
    pendingClient = undefined;
    if (unsubscribeEvents) {
      unsubscribeEvents();
      unsubscribeEvents = null;
    }
    try {
      state.client().disconnect();
    } catch {
      // Ignore disconnect errors on dispose
    }
  };

  return {
    refreshIfCurrent,
    refreshWorkspaceFiles,
    createEmptyContextUsage: authSync.createEmptyContextUsage,
    refreshSessionContext,
    syncContextUsage,
    syncSessionTodos,
    refreshActiveContext,
    refreshSessionsList,
    refreshKnowledgeProposals,
    refreshMemoryProposals,
    refreshCompute: () => { const c = state.client(); void refreshComputeHosts(c); void refreshComputeJobs(c); },
    refreshModels: authSync.refreshModels,
    refreshQuota: authSync.refreshQuota,
    setAccountQuota: authSync.setAccountQuota,
    setLoggedInAccountLabel: authSync.setLoggedInAccountLabel,
    mountClient,
    reconnect,
    dispose,
    resetStreamContextFlag: () => {
      streamDeltaContextRefreshedFor = null;
    },
    getSessionRunStartedAt: (sessionId: string) => runningTracker.getRunStartedAt(sessionId),
    bumpModelsRefreshSeq: authSync.bumpModelsRefreshSeq,
    bumpMemoryProposalsSeq: () => { memoryProposalsSeq += 1; },
  };
}

export type AppClientSync = ReturnType<typeof createAppClientSync>;
