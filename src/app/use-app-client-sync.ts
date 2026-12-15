import { batch } from "nsh";
import {
  createDroneClient,
  type ContextUsageSnapshot,
  type DroneClient,
  type DroneEvent,
  type ModelInfo,
  type SessionTodoItem,
} from "../client";
import {
  connectedModels,
  DEFAULT_CONTEXT_WINDOW,
  resolveModelContextWindow,
  withContextWindow,
} from "../client/model-options";
import { taskLabel } from "../i18n/feedback";
import {
  classifyFailure,
  extractLoggedInAccountLabel,
  mapSessionTodos,
  pickEnabledModelId,
  type DroneAppState,
} from "./app-helpers";
import { hydrateAppClient } from "./hydrate-app-client";
import { isOptimisticSessionId } from "./optimistic-session";
import {
  createSessionRunningTracker,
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
  let modelsRefreshSeq = 0;
  let lastContextRefreshSessionId: string | null = null;
  let lastContextRefreshAt = 0;
  let contextRefreshInFlightSessionId: string | null = null;
  let streamDeltaContextRefreshedFor: string | null = null;
  const runningTracker = createSessionRunningTracker();

  const markSessionRunning = (sessionId: string, running: boolean, messageId?: string) => {
    const prev = state.sessions(),
      next = runningTracker.record(prev, sessionId, running, messageId);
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
    state.trustRequests.set([]);
    // Keep one stable message during retries. Never pass native errors to the UI.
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
    refreshIfCurrent(
      activeClient,
      () => (cwd.trim() ? activeClient.workspace.listFiles(cwd) : Promise.resolve([])),
      (entries) => state.workspaceFiles.set(entries),
      () => state.activeCwd() === cwd,
    );

  const resolveCurrentContextWindow = (
    modelList: readonly ModelInfo[] = state.models(),
    modelRefOrId: string = state.selectedModelId(),
  ): number => resolveModelContextWindow(modelList, modelRefOrId) ?? DEFAULT_CONTEXT_WINDOW;

  const createEmptyContextUsage = (
    modelList: readonly ModelInfo[] = state.models(),
    modelRefOrId: string = state.selectedModelId(),
  ): ContextUsageSnapshot => ({
    usedTokens: 0,
    maxTokens: resolveCurrentContextWindow(modelList, modelRefOrId),
    ratio: 0,
  });

  const normalizeAppContextUsage = (
    usage: ContextUsageSnapshot,
    modelList: readonly ModelInfo[] = state.models(),
    modelRefOrId: string = state.selectedModelId(),
  ): ContextUsageSnapshot => {
    if (Number.isFinite(usage.maxTokens) && usage.maxTokens > 0) return usage;
    return withContextWindow(usage, resolveCurrentContextWindow(modelList, modelRefOrId));
  };

  const refreshSessionContext = (sessionId: string, activeClient: DroneClient) =>
    refreshIfCurrent(
      activeClient,
      () => activeClient.sessions.contextUsage(sessionId),
      (usage) => state.contextUsage.set(normalizeAppContextUsage(usage)),
      () => state.activeSessionId() === sessionId,
    );

  const needsContextBreakdown = () => {
    const usage = state.contextUsage();
    return !usage.breakdown || usage.usedTokens === 0;
  };

  const maybeRefreshSessionContext = (sessionId: string, activeClient: DroneClient) => {
    if (state.activeSessionId() !== sessionId || !needsContextBreakdown()) return;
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
    if (state.activeSessionId() === sessionId) {
      state.contextUsage.set(normalizeAppContextUsage(usage));
    }
  };

  const syncSessionTodos = (
    sessionId: string,
    items: readonly SessionTodoItem[] | undefined,
  ) => {
    if (state.activeSessionId() === sessionId) {
      state.todos.set(mapSessionTodos(items));
    }
  };

  const refreshActiveContext = (sessionId: string) => {
    if (state.activeSessionId() === sessionId) {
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
  ) =>
    refreshIfCurrent(activeClient, () => activeClient.sessions.list(), (list) => {
      const merged = runningTracker.commitRefresh(token, list);
      if (merged) state.sessions.set(preserveOptimistic(merged));
    });

  const refreshSessionsList = (activeClient: DroneClient) =>
    refreshSessionsListWithToken(activeClient, runningTracker.beginRefresh());

  const refreshKnowledgeProposals = (activeClient: DroneClient) =>
    refreshIfCurrent(
      activeClient,
      () => activeClient.knowledge.listProposals(),
      (list) => state.knowledgeProposals.set(list),
    );

  const refreshModels = async (activeClient: DroneClient) => {
    const reqSeq = ++modelsRefreshSeq;
    try {
      const [rawModels, providers, settingsSnap] = await Promise.all([
        activeClient.settings.listModels().catch(() => null),
        activeClient.settings.listProviders().catch(() => null),
        activeClient.settings.get().catch(() => null),
      ]);
      if (state.client() !== activeClient || reqSeq !== modelsRefreshSeq || !rawModels || !providers) {
        return;
      }
      const modelList = connectedModels(rawModels, providers);
      const oauthAccount = extractLoggedInAccountLabel(providers);
      batch(() => {
        state.models.set(modelList);
        state.loggedInAccountLabel.set(oauthAccount);
        const preferred = state.selectedModelId() || settingsSnap?.defaultModel || "";
        const nextModelId = pickEnabledModelId(modelList, preferred);
        state.selectedModelId.set(nextModelId);
        const configuredWindow = resolveModelContextWindow(modelList, nextModelId);
        if (
          configuredWindow !== undefined &&
          state.contextUsage().usedTokens === 0 &&
          !state.contextUsage().breakdown
        ) {
          state.contextUsage.set(withContextWindow(state.contextUsage(), configuredWindow));
        }
      });
    } catch {
      // Keep the last snapshot on transient read errors.
    }
  };

  const handleClientEvent = (activeClient: DroneClient, event: DroneEvent) => {
    if (state.client() !== activeClient) return;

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
        if (event.sessionId === state.activeSessionId()) {
          const pct =
            event.progress !== undefined ? ` · ${Math.round(event.progress * 100)}%` : "";
          state.stageSummary.set(`${taskLabel(event.stage)}${pct}`);
          if (needsContextBreakdown()) {
            maybeRefreshSessionContext(event.sessionId, activeClient);
          }
        }
        if (toolStageIndicatesRunning(event)) {
          markSessionRunning(event.sessionId, true, event.messageId);
        }
        break;
      }

      case "stream_delta": {
        if (event.sessionId === state.activeSessionId() && Array.isArray(event.todos)) {
          state.todos.set(mapSessionTodos(event.todos));
        }
        const nextRunning = streamDeltaRunningUpdate(event);
        if (event.done) {
          // Capture token before recording done=false so a sessions.list() response
          // snapped in the backend's post-agent_end / pre-agent_settled window cannot
          // overwrite this session back to running=true.
          const token = runningTracker.beginRefresh();
          if (nextRunning !== null) markSessionRunning(event.sessionId, nextRunning, event.messageId);
          if (streamDeltaContextRefreshedFor === event.sessionId) {
            streamDeltaContextRefreshedFor = null;
          }
          void refreshSessionsListWithToken(activeClient, token);
          void refreshKnowledgeProposals(activeClient);
          if (event.sessionId === state.activeSessionId()) {
            void refreshSessionContext(event.sessionId, activeClient);
            void refreshWorkspaceFiles(state.activeCwd(), activeClient);
          }
        } else {
          if (nextRunning !== null) markSessionRunning(event.sessionId, nextRunning, event.messageId);
          if (
            event.sessionId === state.activeSessionId() &&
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
        const updated = event.job;
        state.jobs.update((list) => {
          const exists = list.some((j) => j.id === updated.id);
          return exists
            ? list.map((j) => (j.id === updated.id ? { ...j, ...updated } : j))
            : [updated, ...list];
        });
        break;
      }

      default:
        break;
    }
  };

  const mountClient = async (isInitialBoot = false) => {
    const prev = state.client();
    const nextClient = isInitialBoot ? prev : createDroneClient(state.defaultConfig);
    const seq = ++connectSeq;
    runningTracker.reset();
    const hydrateSessionsToken = runningTracker.beginRefresh();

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
        initialModelsSeq: ++modelsRefreshSeq,
        getModelsRefreshSeq: () => modelsRefreshSeq,
        commitSessionsList: (list) => {
          const merged = runningTracker.commitRefresh(hydrateSessionsToken, list);
          return merged ? preserveOptimistic(merged) : null;
        },
        refreshWorkspaceFiles,
        refreshSessionContext,
      });
    } catch (err) {
      if (seq !== connectSeq) return;
      pendingClient = undefined;
      // A rejected data request does not mean the workspace is offline.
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
    cancelRetry();
    ++connectSeq;
    runningTracker.reset();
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
    createEmptyContextUsage,
    refreshSessionContext,
    syncContextUsage,
    syncSessionTodos,
    refreshActiveContext,
    refreshSessionsList,
    refreshKnowledgeProposals,
    refreshModels,
    mountClient,
    reconnect,
    dispose,
    resetStreamContextFlag: () => {
      streamDeltaContextRefreshedFor = null;
    },
    bumpModelsRefreshSeq: () => {
      modelsRefreshSeq += 1;
    },
  };
}

export type AppClientSync = ReturnType<typeof createAppClientSync>;
