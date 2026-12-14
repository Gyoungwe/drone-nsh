import { pathTail } from "../text";
import { noteBody } from "../screens/knowledge/notes";
import {
  connectedModels,
  DEFAULT_CONTEXT_WINDOW,
  modelRef,
  resolveModelContextWindow,
  withContextWindow,
} from "../client/model-options";
import { actionError, taskLabel } from "../i18n/feedback";
import { batch, signal } from "nsh";
import {
  createDroneClient,
  type AccountQuotaSnapshot,
  type BotSquadronMember,
  type ChatMessage,
  type ComputeHost,
  type ComputeJob,
  type ConnectionState,
  type ContextUsageSnapshot,
  type DroneClient,
  type DroneClientConfig,
  type DroneEvent,
  type FastBrainStatus,
  type KnowledgeDocument,
  type KnowledgeProposal,
  type KnowledgeProposalPreview,
  type LiteratureRecord,
  type MemoryItem,
  type MemoryProposal,
  type ModelInfo,
  type PermissionRequest,
  type ProjectSpace,
  type ProviderAuthInfo,
  type ResolveKnowledgeProposalOptions,
  type ResolveProposalOptions,
  type SessionSummary,
  type SessionTodoItem,
  type SkillCatalogEntry,
  type StatusBarItem,
  type WorkspaceEntry,
} from "../client";
import { language, setLanguage, type Language } from "../i18n";
import { routeToUsageKey, trackUsageEvent } from "../lib/usage-telemetry";
import type { CommandPaletteActions, ScreenId } from "../screens/command";
import type { AttachmentChipItem } from "../screens/conversation";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import type { OpsTabId, SquadronTabId } from "../screens/ops";
import {
  resolveWorkspaceFilePath,
  toWorkspaceRelativeSubPath,
} from "../screens/projects/project-helpers";
import type { SettingsTabId } from "../screens/settings";
import type { ArtifactPreviewInfo, InspectorTodoItem, ShellRoute } from "../screens/shell";
import type { InsectId } from "../theme";
import { detectArtifactFormat } from "./artifact-preview-format";

export type BackendIssue = "missing" | "timeout" | "stopped" | "startup";

function classifyFailure(reason: string, wasReady: boolean): BackendIssue {
  if (/not found|missing or invalid|outside installation|no such file/i.test(reason)) return "missing";
  if (/timeout|timed out/i.test(reason)) return "timeout";
  return wasReady ? "stopped" : "startup";
}

export interface ArtifactPreviewState extends ArtifactPreviewInfo {
  readonly path: string;
  readonly content?: string;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly webviewUrl?: string | null;
  readonly webviewKind?: "pdf" | "html" | "mermaid";
}

export type CustomInspectorState =
  | {
      readonly kind: "bot-doc";
      readonly bot: BotSquadronMember;
      readonly docKind: "soul" | "memory";
      readonly requestSeq?: number;
    }
  | {
      readonly kind: "job-log";
      readonly result?: boolean;
      readonly job: ComputeJob;
      readonly logText: string;
    }
  | {
      readonly kind: "skill";
      readonly skill: SkillCatalogEntry;
    };

function fileExtensionKind(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx < 0 || idx === name.length - 1) return "FILE";
  return name.slice(idx + 1).toUpperCase();
}

export function pickEnabledModelId(models: readonly ModelInfo[], preferred: string): string {
  const enabled = models.filter(m => m.enabled === true);
  const match = enabled.find(m => modelRef(m) === preferred) ?? enabled.find(m => m.id === preferred) ?? enabled[0];
  return match ? modelRef(match) : "";
}

const GENERIC_ACCOUNT_NAMES = new Set([
  "antigravity",
  "google-antigravity",
  "google",
  "google gemini",
  "anthropic",
  "claude",
  "openai",
  "codex",
  "openai-codex",
  "copilot",
  "github-copilot",
  "oauth",
  "api key",
  "api-key",
  "unknown",
  "-",
  "—",
]);

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

export function isGenericAccountName(name: string | null | undefined): boolean {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (GENERIC_ACCOUNT_NAMES.has(lower)) return true;
  if (/\boauth\b/i.test(lower) && !EMAIL_PATTERN.test(trimmed)) return true;
  return false;
}

export function extractAccountFromHint(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const emailMatch = trimmed.match(EMAIL_PATTERN);
  if (emailMatch) return emailMatch[0];
  const parts = trimmed
    .split(/[·|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    if (isGenericAccountName(part)) continue;
    if (/^sk[-_•*]/i.test(part)) continue;
    if (/^(pro|plus|team|enterprise)\b/i.test(part)) continue;
    return part;
  }
  return "";
}

export function extractLoggedInAccountLabel(providers: readonly ProviderAuthInfo[]): string {
  const oauthConnected = providers.filter((p) => p.connected && p.authKind !== "api-key");
  let fallback = "";
  for (const provider of oauthConnected) {
    const candidates = [provider.accountHint, provider.authLabel];
    for (const candidate of candidates) {
      const extracted = extractAccountFromHint(candidate);
      if (!extracted) continue;
      if (EMAIL_PATTERN.test(extracted)) return extracted;
      if (!fallback) fallback = extracted;
    }
  }
  return fallback;
}

export function resolveAccountDisplayName(
  quota: AccountQuotaSnapshot | null,
  fallbackLabel: string,
): string {
  const quotaName = (quota?.accountName ?? "").trim();
  if (quotaName && !isGenericAccountName(quotaName)) {
    const emailMatch = quotaName.match(EMAIL_PATTERN);
    return emailMatch ? emailMatch[0] : quotaName;
  }
  if (quota?.providers?.length) {
    let providerFallback = "";
    for (const item of quota.providers) {
      const name = (item.accountName ?? "").trim();
      if (!name || isGenericAccountName(name)) continue;
      const emailMatch = name.match(EMAIL_PATTERN);
      if (emailMatch) return emailMatch[0];
      if (!providerFallback) providerFallback = name;
    }
    if (providerFallback) return providerFallback;
  }
  if (fallbackLabel.trim()) return fallbackLabel.trim();
  return quotaName;
}

function defaultInspectorOpenForRoute(route: ShellRoute): boolean {
  return route === "conversation" || route === "projects" || route === "knowledge";
}

export function mapSessionTodos(
  items: readonly SessionTodoItem[] | undefined,
): readonly InspectorTodoItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return items.map((item, idx) => ({
    id: `todo-${idx}`,
    label: item.content,
    done: item.status === "completed",
    status: item.status,
  }));
}

/**
 * Unified Drone NSH application controller (Quiet Paper Light).
 * Manages DroneClient lifecycle, 7-view routing, route-adaptive right inspector,
 * shared memory & proposals, extension-driven bottom StatusBar, and real-time event sync.
 */
export function createDroneApp(initialConfig?: DroneClientConfig) {
  const defaultConfig: DroneClientConfig = initialConfig ?? { kind: "rust-pipe" };

  const client = signal<DroneClient>(createDroneClient(defaultConfig));
  const backendIssue = signal<BackendIssue | null>(null);
  const connectionState = signal<ConnectionState>("connecting");
  // A project trust decision can be needed before sessions.create returns a session ID.
  const trustRequests = signal<PermissionRequest[]>([]);


  const route = signal<ShellRoute>("home");
  const sessions = signal<SessionSummary[]>([]);
  const projects = signal<ProjectSpace[]>([]);
  const hosts = signal<ComputeHost[]>([]);
  const jobs = signal<ComputeJob[]>([]);
  const activeSessionId = signal<string | null>(null);
  const activeBot = signal<InsectId>("bee");
  const activeCwd = signal<string>(defaultConfig.kind === "mock" ? "/research/lung-gut-atlas" : "");
  // The controlled host may resolve an empty cwd to a non-temporary installation directory.
  const defaultCwd = signal("");
  const displayCwd = (path: string) => path === defaultCwd() ? "" : path;
  const models = signal<ModelInfo[]>([]);
  const selectedModelId = signal<string>("");
  const workspaceFiles = signal<WorkspaceEntry[]>([]);
  const contextUsage = signal<ContextUsageSnapshot>({
    usedTokens: 0,
    maxTokens: DEFAULT_CONTEXT_WINDOW,
    ratio: 0,
  });
  const stageSummary = signal<string | undefined>(undefined);
  const todos = signal<readonly InspectorTodoItem[]>([]);
  const submittingHome = signal(false);

  const memoryItems = signal<MemoryItem[]>([]);
  const memoryProposals = signal<MemoryProposal[]>([]);
  const knowledgeProposals = signal<KnowledgeProposal[]>([]);
  const proposalError = signal<string | null>(null);
  const clearProposalError = () => proposalError.set(null);
  let canLeaveNote: (() => boolean) | undefined;
  const registerNoteGuard = (guard: () => boolean) => {
    canLeaveNote = guard;
    return () => { if (canLeaveNote === guard) canLeaveNote = undefined; };
  };
  let canCloseBotDoc: (() => boolean) | undefined;
  const registerBotDocGuard = (guard: () => boolean) => {
    canCloseBotDoc = guard;
    return () => { if (canCloseBotDoc === guard) canCloseBotDoc = undefined; };
  };
  const botDocClosingBlocked = () =>
    customInspector()?.kind === "bot-doc" && canCloseBotDoc?.() === false;
  const leavingBlocked = () =>
    (route() === "knowledge" && canLeaveNote?.() === false) || botDocClosingBlocked();
  const knowledgeDiffText = signal<string | null>(null);
  const fastBrainEnabled = signal(false);
  const needsJevKey = signal(false);
  let assistanceRevision = 0;
  const updateAssistance = (state: FastBrainStatus) => {
    assistanceRevision++;
    batch(() => {
      fastBrainEnabled.set(state.installed && state.mode !== null);
      needsJevKey.set(state.installed && state.mode === "jev" && !state.keySet);
    });
  };
  const fastBrainLatencyMs = signal<number>(0);
  const accountQuota = signal<AccountQuotaSnapshot | null>(null);
  const loggedInAccountLabel = signal<string>("");

  const sidebarOpen = signal(true);
  const inspectorOpen = signal(defaultInspectorOpenForRoute("home"));
  const previewArtifact = signal<ArtifactPreviewState | null>(null);
  const customInspector = signal<CustomInspectorState | null>(null);

  const squadronTab = signal<SquadronTabId>("bots");
  const settingsTab = signal<SettingsTabId>("models");
  const memoryRevision = signal(0);
  const knowledgeRevision = signal(0);
  const knowledgeFocusPath = signal<string | null>(null);
  const squadronRevision = signal(0);
  const commandOpen = signal(false);


  let unsubscribeEvents: (() => void) | null = null;
  let connectSeq = 0;
  let disposed = false;
  let retryTimer: number | undefined;
  let retryDelay = 2000;
  let pendingClient: DroneClient | undefined;

  const cancelRetry = () => {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
  };

  const reportFailure = (reason: string) => {
    if (disposed) return;
    const wasReady = connectionState() === "connected";
    connectionState.set("disconnected");
    trustRequests.set([]);
    // Keep one stable message during retries. Never pass native errors to the UI.
    if (!backendIssue()) backendIssue.set(classifyFailure(reason, wasReady));
    if (retryTimer !== undefined) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      if (!disposed) void mountClient();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  };
  let artifactPreviewSeq = 0;
  let modelsRefreshSeq = 0;
  let lastContextRefreshSessionId: string | null = null;
  let lastContextRefreshAt = 0;
  let contextRefreshInFlightSessionId: string | null = null;
  let streamDeltaContextRefreshedFor: string | null = null;
  const CONTEXT_EVENT_REFRESH_MIN_MS = 1200;
  const resolvingProposalIds = new Set<string>();
  const resolvingKnowledgeProposalIds = new Set<string>();

  const activeProject = (): ProjectSpace | null =>
    projects().find((p) => !p.archived && p.cwd === activeCwd()) ?? null;

  const activeModelLabel = (): string => {
    const curId = selectedModelId();
    const found = models().find((m) => m.id === curId || `${m.provider}/${m.id}` === curId);
    return found?.label ?? curId;
  };

  const refreshIfCurrent = async <Value>(
    activeClient: DroneClient, read: () => Promise<Value>, apply: (value: Value) => void,
    current: () => boolean = () => true,
  ) => {
    try {
      const value = await read();
      if (client() === activeClient && current()) apply(value);
    } catch {
      // Keep the last snapshot on transient read errors.
    }
  };

  const refreshWorkspaceFiles = (cwd: string, activeClient: DroneClient) =>
    refreshIfCurrent(activeClient, () => cwd.trim() ? activeClient.workspace.listFiles(cwd) : Promise.resolve([]),
      entries => workspaceFiles.set(entries), () => activeCwd() === cwd);

  const resolveCurrentContextWindow = (
    modelList: readonly ModelInfo[] = models(),
    modelRefOrId: string = selectedModelId(),
  ): number => resolveModelContextWindow(modelList, modelRefOrId) ?? DEFAULT_CONTEXT_WINDOW;

  const createEmptyContextUsage = (
    modelList: readonly ModelInfo[] = models(),
    modelRefOrId: string = selectedModelId(),
  ): ContextUsageSnapshot => ({
    usedTokens: 0,
    maxTokens: resolveCurrentContextWindow(modelList, modelRefOrId),
    ratio: 0,
  });

  const normalizeAppContextUsage = (
    usage: ContextUsageSnapshot,
    modelList: readonly ModelInfo[] = models(),
    modelRefOrId: string = selectedModelId(),
  ): ContextUsageSnapshot => {
    if (Number.isFinite(usage.maxTokens) && usage.maxTokens > 0) return usage;
    return withContextWindow(usage, resolveCurrentContextWindow(modelList, modelRefOrId));
  };

  const refreshSessionContext = (sessionId: string, activeClient: DroneClient) =>
    refreshIfCurrent(
      activeClient,
      () => activeClient.sessions.contextUsage(sessionId),
      (usage) => contextUsage.set(normalizeAppContextUsage(usage)),
      () => activeSessionId() === sessionId,
    );

  const needsContextBreakdown = () => {
    const usage = contextUsage();
    return !usage.breakdown || usage.usedTokens === 0;
  };

  const maybeRefreshSessionContext = (sessionId: string, activeClient: DroneClient) => {
    if (activeSessionId() !== sessionId || !needsContextBreakdown()) return;
    const now = Date.now();
    if (
      contextRefreshInFlightSessionId === sessionId ||
      (lastContextRefreshSessionId === sessionId && now - lastContextRefreshAt < CONTEXT_EVENT_REFRESH_MIN_MS)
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
    if (activeSessionId() === sessionId) {
      contextUsage.set(normalizeAppContextUsage(usage));
    }
  };

  const syncSessionTodos = (
    sessionId: string,
    items: readonly SessionTodoItem[] | undefined,
  ) => {
    if (activeSessionId() === sessionId) {
      todos.set(mapSessionTodos(items));
    }
  };

  const refreshActiveContext = (sessionId: string) => {
    if (activeSessionId() === sessionId) {
      void refreshSessionContext(sessionId, client());
    }
  };

  const refreshSessionsList = (activeClient: DroneClient) =>
    refreshIfCurrent(activeClient, () => activeClient.sessions.list(), list => sessions.set(list));

  const refreshKnowledgeProposals = (activeClient: DroneClient) =>
    refreshIfCurrent(
      activeClient,
      () => activeClient.knowledge.listProposals(),
      list => knowledgeProposals.set(list),
    );

  const refreshModels = async (activeClient: DroneClient) => {
    const reqSeq = ++modelsRefreshSeq;
    try {
      const [rawModels, providers, settingsSnap] = await Promise.all([
        activeClient.settings.listModels().catch(() => null),
        activeClient.settings.listProviders().catch(() => null),
        activeClient.settings.get().catch(() => null),
      ]);
      if (client() !== activeClient || reqSeq !== modelsRefreshSeq || !rawModels || !providers) return;
      const modelList = connectedModels(rawModels, providers);
      const oauthAccount = extractLoggedInAccountLabel(providers);
      batch(() => {
        models.set(modelList);
        loggedInAccountLabel.set(oauthAccount);
        const preferred = selectedModelId() || settingsSnap?.defaultModel || "";
        const nextModelId = pickEnabledModelId(modelList, preferred);
        selectedModelId.set(nextModelId);
        const configuredWindow = resolveModelContextWindow(modelList, nextModelId);
        if (configuredWindow !== undefined && contextUsage().usedTokens === 0 && !contextUsage().breakdown) {
          contextUsage.set(withContextWindow(contextUsage(), configuredWindow));
        }
      });
    } catch {
      // Keep the last snapshot on transient read errors.
    }
  };

  const handleClientEvent = (activeClient: DroneClient, event: DroneEvent) => {
    if (client() !== activeClient) return;

    switch (event.type) {
      case "permission_request": {
        const request = event.request;
        if (!request.sessionId && request.action === "project_trust") {
          trustRequests.update(list => [...list, request]);
        }
        break;
      }
      case "permission_resolved":
        trustRequests.update(list => list.filter(r => r.requestId !== event.requestId));
        break;
      case "tool_stage": {
        if (event.sessionId === activeSessionId()) {
          const pct =
            event.progress !== undefined ? ` · ${Math.round(event.progress * 100)}%` : "";
          stageSummary.set(`${taskLabel(event.stage)}${pct}`);
          if (needsContextBreakdown()) {
            maybeRefreshSessionContext(event.sessionId, activeClient);
          }
        }
        sessions.update((list) =>
          list.map((s) =>
            s.id === event.sessionId ? { ...s, running: event.phase === "running" } : s,
          ),
        );
        break;
      }

      case "stream_delta": {
        if (event.sessionId === activeSessionId() && Array.isArray(event.todos)) {
          todos.set(mapSessionTodos(event.todos));
        }
        if (event.done) {
          if (streamDeltaContextRefreshedFor === event.sessionId) {
            streamDeltaContextRefreshedFor = null;
          }
          void refreshSessionsList(activeClient);
          void refreshKnowledgeProposals(activeClient);
          if (event.sessionId === activeSessionId()) {
            void refreshSessionContext(event.sessionId, activeClient);
            void refreshWorkspaceFiles(activeCwd(), activeClient);
          }
        } else if (
          event.sessionId === activeSessionId() &&
          streamDeltaContextRefreshedFor !== event.sessionId &&
          !contextUsage().breakdown
        ) {
          streamDeltaContextRefreshedFor = event.sessionId;
          maybeRefreshSessionContext(event.sessionId, activeClient);
        }
        break;
      }

      case "job_updated": {
        const updated = event.job;
        jobs.update((list) => {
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
    const prev = client();
    const nextClient = isInitialBoot ? prev : createDroneClient(defaultConfig);
    const seq = ++connectSeq;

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
    connectionState.set(isInitialBoot ? "connecting" : "reconnecting");
    unsubscribeEvents = nextClient.events.subscribe((event) => {
      if (seq !== connectSeq) return;
      if (event.type === "connection_state" && (event.state === "disconnected" || event.state === "revoked")) {
        reportFailure(event.detail ?? "");
      } else if (event.type !== "connection_state") {
        handleClientEvent(nextClient, event);
      }
    });

    try {
      await nextClient.connect();
      if (seq !== connectSeq || connectionState() === "disconnected") {
        nextClient.disconnect();
        return;
      }
      pendingClient = undefined;
      retryDelay = 2000;
      batch(() => {
        client.set(nextClient);
        connectionState.set("connected");
        backendIssue.set(null);
      });
      const isCurrent = () => seq === connectSeq && connectionState() === "connected";
      const initialRevision = assistanceRevision;
      const initialModelsSeq = ++modelsRefreshSeq;

      if (activeCwd()) {
        void refreshWorkspaceFiles(activeCwd(), nextClient);
      }

      // Fast first-paint wave: each stream resolves & updates signals independently.
      void nextClient.sessions
        .list()
        .catch(() => [] as SessionSummary[])
        .then((sessionList) => {
          if (!isCurrent()) return;
          let newlySetCwd = "";
          let contextSessionId: string | null = null;
          batch(() => {
            sessions.set(sessionList);
            if (
              activeSessionId() &&
              !sessionList.some((s) => s.id === activeSessionId() && !s.archived)
            ) {
              activeSessionId.set(sessionList.find((s) => !s.archived)?.id ?? null);
            }
            const activeSession = sessionList.find(
              (s) => s.id === activeSessionId() && !s.archived,
            );
            if (!activeCwd() && activeSession?.cwd) {
              activeCwd.set(activeSession.cwd);
              newlySetCwd = activeSession.cwd;
            }
            contextSessionId =
              activeSessionId() ?? sessionList.find((s) => !s.archived)?.id ?? null;
          });
          if (newlySetCwd) {
            void refreshWorkspaceFiles(newlySetCwd, nextClient);
          }
          if (contextSessionId) {
            void refreshSessionContext(contextSessionId, nextClient);
          }
        });

      void nextClient.ops
        .listProjects()
        .catch(() => [] as ProjectSpace[])
        .then((projectList) => {
          if (!isCurrent()) return;
          let newlySetCwd = "";
          batch(() => {
            projects.set(projectList);
            if (!activeCwd()) {
              const firstActiveProject = projectList.find((p) => !p.archived);
              if (firstActiveProject?.cwd) {
                activeCwd.set(firstActiveProject.cwd);
                newlySetCwd = firstActiveProject.cwd;
              }
            }
          });
          if (newlySetCwd) {
            void refreshWorkspaceFiles(newlySetCwd, nextClient);
          }
        });

      void Promise.all([
        nextClient.settings.listModels().catch(() => [] as ModelInfo[]),
        nextClient.settings.listProviders().catch(() => [] as ProviderAuthInfo[]),
        nextClient.settings.get().catch(() => null),
      ]).then(([rawModels, providers, settingsSnap]) => {
        if (!isCurrent()) return;
        const modelList = connectedModels(rawModels, providers);
        const oauthAccount = extractLoggedInAccountLabel(providers);
        batch(() => {
          if (initialModelsSeq === modelsRefreshSeq) {
            models.set(modelList);
            const nextModelId = pickEnabledModelId(modelList, settingsSnap?.defaultModel ?? "");
            selectedModelId.set(nextModelId);
            const configuredWindow = resolveModelContextWindow(modelList, nextModelId);
            if (configuredWindow !== undefined && contextUsage().usedTokens === 0 && !contextUsage().breakdown) {
              contextUsage.set(withContextWindow(contextUsage(), configuredWindow));
            }
          }
          loggedInAccountLabel.set(oauthAccount);
          if (settingsSnap?.fastBrainLatencyMs !== undefined) {
            fastBrainLatencyMs.set(settingsSnap.fastBrainLatencyMs);
          }
          if (initialRevision === assistanceRevision && settingsSnap?.fastBrainEnabled !== undefined) {
            fastBrainEnabled.set(Boolean(settingsSnap.fastBrainEnabled));
          }
        });
      });

      // Background async wave: never blocks sidebar sessions, projects, or composer.
      if (nextClient.statusBar) {
        void nextClient.statusBar
          .quota()
          .catch(() => null)
          .then((quotaSnap) => {
            if (!isCurrent()) return;
            accountQuota.set(quotaSnap);
          });
      } else {
        accountQuota.set(null);
      }

      void nextClient.settings
        .getFastBrain()
        .catch(() => null)
        .then((assistance) => {
          if (!isCurrent()) return;
          if (initialRevision === assistanceRevision) {
            if (assistance) {
              updateAssistance(assistance);
            } else {
              needsJevKey.set(false);
            }
          }
        });

      void nextClient.ops
        .listHosts()
        .catch(() => [] as ComputeHost[])
        .then((hostList) => {
          if (!isCurrent()) return;
          hosts.set(hostList);
        });

      void nextClient.ops
        .listJobs()
        .catch(() => [] as ComputeJob[])
        .then((jobList) => {
          if (!isCurrent()) return;
          jobs.set(jobList);
        });

      if (nextClient.memory) {
        void nextClient.memory
          .list()
          .catch(() => [] as MemoryItem[])
          .then((memList) => {
            if (!isCurrent()) return;
            memoryItems.set(memList);
          });

        void nextClient.memory
          .listProposals()
          .catch(() => [] as MemoryProposal[])
          .then((propList) => {
            if (!isCurrent()) return;
            memoryProposals.set(propList);
          });
      }

      void nextClient.knowledge
        .listProposals()
        .catch(() => [] as KnowledgeProposal[])
        .then((wikiPropList) => {
          if (!isCurrent()) return;
          knowledgeProposals.set(wikiPropList);
        });
    } catch (err) {
      if (seq !== connectSeq) return;
      pendingClient = undefined;
      // A rejected data request does not mean the workspace is offline.
      if (connectionState() !== "connected") {
        reportFailure(err instanceof Error ? err.message : "");
      }
    }
  };

  const reconnect = () => {
    if (!disposed && connectionState() === "disconnected") void mountClient();
  };

  const applyRouteAndInspectorDefault = (next: ShellRoute) => {
    const prev = route();
    batch(() => {
      route.set(next);
      inspectorOpen.set(defaultInspectorOpenForRoute(next));
      customInspector.set(null);
      if (next === "home") {
        todos.set([]);
      }
      if (next !== "conversation" && next !== "projects") {
        artifactPreviewSeq += 1;
        previewArtifact.set(null);
      }
    });
    if (next !== prev) {
      const uiKey = routeToUsageKey(next);
      if (uiKey) trackUsageEvent(client(), "ui", uiKey);
    }
    if (next === "projects" || next === "conversation") {
      void refreshWorkspaceFiles(activeCwd(), client());
    } else if (next === "knowledge") {
      void refreshKnowledgeProposals(client());
    }
    if ((next === "home" || next === "conversation") && (prev === "settings" || models().length === 0)) {
      void refreshModels(client());
    }
  };

  const openSession = (sessionId: string) => {
    if (leavingBlocked()) return;
    streamDeltaContextRefreshedFor = null;
    const prev = route();
    const found = sessions().find((s) => s.id === sessionId);
    const targetCwd = found?.cwd || activeCwd();
    const switchingSession = activeSessionId() !== sessionId;
    batch(() => {
      activeSessionId.set(sessionId);
      stageSummary.set(undefined);
      if (switchingSession) {
        todos.set([]);
        contextUsage.set(createEmptyContextUsage(models(), found?.model || selectedModelId()));
      }
      if (found) {
        activeBot.set(found.botId);
        if (found.cwd) activeCwd.set(found.cwd);
      }
      route.set("conversation");
      inspectorOpen.set(true);
    });
    const cur = client();
    if (prev !== "conversation") {
      trackUsageEvent(cur, "ui", "screen:chat");
    }
    void refreshSessionContext(sessionId, cur);
    if (targetCwd) {
      void refreshWorkspaceFiles(targetCwd, cur);
    }
  };

  const openConversation = () => {
    if (route() !== "conversation" && leavingBlocked()) return;
    const curId = activeSessionId();
    if (curId && sessions().some((s) => s.id === curId && !s.archived)) {
      applyRouteAndInspectorDefault("conversation");
      return;
    }
    const first = sessions().find((s) => !s.archived);
    if (first) {
      openSession(first.id);
    } else {
      void createNewSession();
    }
  };

  const setRoute = (next: ShellRoute) => {
    if (next !== "knowledge" && route() === "knowledge" && canLeaveNote?.() === false) return;
    if (next !== route() && botDocClosingBlocked()) return;
    if (next === "conversation") {
      openConversation();
      return;
    }
    applyRouteAndInspectorDefault(next);
  };

  const openSquadron = (tab?: OpsTabId) => {
    if (tab === "projects") {
      setRoute("projects");
      return;
    }
    if (tab === "bots" || tab === "schedules" || tab === "compute") {
      if (tab !== squadronTab() && botDocClosingBlocked()) return;
      squadronTab.set(tab);
    }
    setRoute("squadron");
  };

  const openSettings = (tab?: SettingsTabId) => {
    if (tab) {
      settingsTab.set(tab);
    }
    setRoute("settings");
  };

  let firstTurn: { sessionId: string; prompt: ResearchComposerSubmitPayload } | undefined;
  const takeFirstTurn = (sessionId: string) => {
    if (firstTurn?.sessionId !== sessionId) return;
    const { prompt } = firstTurn;
    firstTurn = undefined;
    return prompt;
  };

  const createNewSession = async (options?: {
    title?: string;
    initialPrompt?: string;
    home?: ResearchComposerSubmitPayload;
    botId?: InsectId;
    cwd?: string;
  }) => {
    if (leavingBlocked()) return;
    const cur = client();
    const bot = options?.botId ?? activeBot();
    const cwd = options?.cwd ?? activeCwd();
    const created = await cur.sessions.create({
      cwd,
      title: options?.title,
      botId: bot,
      modelRef: options?.home?.modelId || undefined,
      thinkingLevel: options?.home?.thinkingLevel,
    });
    if (client() !== cur) return created;
    streamDeltaContextRefreshedFor = null;
    if (options?.home) firstTurn = { sessionId: created.id, prompt: options.home };
    batch(() => {
      if (!cwd) defaultCwd.set(created.cwd);
      activeBot.set(bot);
      activeCwd.set(cwd);
      sessions.update((list) => [created, ...list.filter((s) => s.id !== created.id)]);
      activeSessionId.set(created.id);
      stageSummary.set(undefined);
      todos.set([]);
      contextUsage.set(createEmptyContextUsage(models(), options?.home?.modelId || selectedModelId()));
      route.set("conversation");
      inspectorOpen.set(true);
    });
    void refreshSessionContext(created.id, cur);
    void refreshWorkspaceFiles(cwd, cur);

    if (options?.initialPrompt) {
      void cur.sessions.send(created.id, options.initialPrompt).catch(() => {});
    }
    return created;
  };

  const createSessionInProject = (project: ProjectSpace) => {
    const isZh = language() === "zh";
    void createNewSession({
      cwd: project.cwd,
      title: isZh ? `${project.name} · 新研究` : `${project.name} · New Study`,
    });
  };

  const selectProjectCwd = (cwd: string) => {
    const cur = client();
    activeCwd.set(cwd);
    if (!cwd.trim()) {
      workspaceFiles.set([]);
      if (previewArtifact()) closeArtifactPreview();
    }
    void refreshWorkspaceFiles(cwd, cur);
    void refreshSessionsList(cur);
  };

  const listWorkspaceSubdir = async (subPath: string): Promise<WorkspaceEntry[]> => {
    const cur = client();
    const cwd = activeCwd().trim();
    if (!cwd) return [];
    const rel = toWorkspaceRelativeSubPath(cwd, subPath);
    const entries = await cur.workspace.listFiles(cwd, rel || undefined);
    if (client() !== cur || activeCwd().trim() !== cwd) return [];
    return entries;
  };

  const selectProject = (project: ProjectSpace) => {
    selectProjectCwd(project.cwd);
  };

  const selectHomeProject = (project: ProjectSpace | null) => {
    selectProjectCwd(project ? project.cwd : "");
  };

  const forkFromMessage = (message: ChatMessage) => {
    const isZh = language() === "zh";
    const snippet = message.content.replaceAll(/\s+/g, " ").trim().slice(0, 32);
    const title = isZh
      ? `分叉 · ${snippet || "新分支"}`
      : `Fork · ${snippet || "New Branch"}`;
    const excerpt = message.content.replaceAll(/\s+/g, " ").trim().slice(0, 180);
    const prompt = isZh
      ? `从上一会话该节点分叉继续分析：\n> ${excerpt}`
      : `Continue analysis forked from previous message:\n> ${excerpt}`;
    void createNewSession({
      cwd: activeCwd(),
      botId: message.botId ?? activeBot(),
      title,
      initialPrompt: prompt,
    });
  };

  const submitFromHome = async (payload: ResearchComposerSubmitPayload) => {
    submittingHome.set(true);
    try {
      batch(() => {
        activeBot.set(payload.botId);
        selectedModelId.set(payload.modelId);
      });
      const rawTitle = payload.text.trim() || payload.attachments[0]?.name || "";
      const title =
        rawTitle.length > 42 ? `${rawTitle.slice(0, 42)}…` : (rawTitle || undefined);
      await createNewSession({
        title,
        home: payload,
        botId: payload.botId,
        cwd: payload.projectCwd,
      });
    } finally {
      submittingHome.set(false);
    }
  };

  const createNewSessionInProject = async (cwd: string) => {
    return createNewSession({ cwd });
  };

  const renameProject = async (projectId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const cur = client();
    const updated = await cur.ops.updateProject(projectId, { name: trimmed });
    if (client() !== cur) return;
    projects.update((list) =>
      list.map((p) => (p.id === projectId ? { ...p, ...updated, name: updated.name || trimmed } : p)),
    );
  };

  const openProjectSpace = (projectIdOrCwd: string) => {
    if (leavingBlocked()) return;
    const target = projects().find(
      (p) => !p.archived && (p.id === projectIdOrCwd || p.cwd === projectIdOrCwd),
    );
    const nextCwd = target?.cwd ?? projectIdOrCwd;
    if (nextCwd) {
      selectProjectCwd(nextCwd);
    }
    setRoute("projects");
  };

  const archiveSession = async (sessionId: string) => {
    const cur = client();
    await cur.sessions.archive(sessionId);
    if (client() !== cur) return;
    const nextList = sessions().map((s) =>
      s.id === sessionId ? { ...s, archived: true, running: false } : s,
    );
    batch(() => {
      sessions.set(nextList);
      if (activeSessionId() === sessionId) {
        const fallback = nextList.find((s) => !s.archived);
        activeSessionId.set(fallback?.id ?? null);
        todos.set([]);
        if (!fallback && route() === "conversation") {
          applyRouteAndInspectorDefault("home");
        }
      }
    });
  };

  const renameSession = async (sessionId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const cur = client();
    const res = cur.sessions.rename
      ? await cur.sessions.rename(sessionId, trimmed)
      : { sessionId, title: trimmed };
    if (client() !== cur) return;
    const finalTitle = res.title || trimmed;
    sessions.update((list) =>
      list.map((s) => (s.id === sessionId ? { ...s, title: finalTitle } : s)),
    );
    void refreshSessionsList(cur);
  };

  const deleteSession = async (sessionId: string) => {
    const cur = client();
    if (cur.sessions.delete) {
      await cur.sessions.delete(sessionId);
    } else {
      await cur.sessions.archive(sessionId);
    }
    if (client() !== cur) return;
    const nextList = sessions().filter((s) => s.id !== sessionId);
    batch(() => {
      sessions.set(nextList);
      if (activeSessionId() === sessionId) {
        const fallback = nextList.find((s) => !s.archived);
        activeSessionId.set(fallback?.id ?? null);
        todos.set([]);
        if (!fallback && route() === "conversation") {
          applyRouteAndInspectorDefault("home");
        }
      }
    });
    void refreshSessionsList(cur);
  };

  const moveSessionToProject = async (sessionId: string, targetCwd: string) => {
    const cur = client();
    if (!cur.sessions.moveToProject) return;
    const wasActive = activeSessionId() === sessionId;
    const res = await cur.sessions.moveToProject(sessionId, targetCwd);
    if (client() !== cur) return;
    const nextSessionId = res.sessionId || sessionId;
    const nextCwd = res.cwd ?? targetCwd;
    batch(() => {
      sessions.update((list) =>
        list.map((s) =>
          s.id === sessionId ? { ...s, id: nextSessionId, cwd: nextCwd, updatedAt: Date.now() } : s,
        ),
      );
      if (wasActive) {
        activeSessionId.set(nextSessionId);
        activeCwd.set(nextCwd);
      }
    });
    void refreshSessionsList(cur);
    void refreshIfCurrent(cur, () => cur.ops.listProjects(), (list) => projects.set(list));
    if (wasActive) {
      void refreshSessionContext(nextSessionId, cur);
      void refreshWorkspaceFiles(nextCwd, cur);
    }
  };

  const citeKnowledgeInConversation = (doc: KnowledgeDocument) => {
    const excerpt = noteBody(doc.content).replaceAll(/\s+/g, " ").trim().slice(0, 180);
    const isZh = language() === "zh";
    const prompt = isZh
      ? `请结合知识库文档「${doc.title}」（${doc.path}）继续分析：\n> ${excerpt}`
      : `Continue analysis referencing knowledge note "${doc.title}" (${doc.path}):\n> ${excerpt}`;
    void createNewSession({
      title: doc.title,
      initialPrompt: prompt,
      botId: "ant",
    });
  };

  const askDroneAboutPaper = (paper: LiteratureRecord) => {
    const isZh = language() === "zh";
    const prompt = isZh
      ? `请精读并核验文献《${paper.title}》（${paper.journal}, ${paper.year}, DOI: ${paper.doi}），提炼核心方法与可复现要点。`
      : `Critically review "${paper.title}" (${paper.journal}, ${paper.year}, DOI: ${paper.doi}) and extract reproducible methods.`;
    void createNewSession({
      title: paper.title.length > 42 ? `${paper.title.slice(0, 42)}…` : paper.title,
      initialPrompt: prompt,
      botId: "dragonfly",
    });
  };

  const sameMemoryKey = (a: Pick<MemoryItem, "scope" | "projectCwd" | "id">, b: Pick<MemoryItem, "scope" | "projectCwd" | "id">) =>
    a.id === b.id && a.scope === b.scope && (a.projectCwd ?? "") === (b.projectCwd ?? "");

  const saveMemoryItem = (input: {
    id?: string;
    scope: "project" | "global";
    title: string;
    content: string;
  }) => {
    const cur = client();
    const payload = {
      id: input.id,
      scope: input.scope,
      title: input.title,
      content: input.content,
      projectCwd: input.scope === "project" ? activeCwd() : undefined,
    };
    if (cur.memory) {
      void cur.memory
        .upsert(payload)
        .then((saved) => {
          if (client() !== cur) return;
          memoryItems.update((list) => {
            const exists = list.some((m) => sameMemoryKey(m, saved));
            return exists
              ? list.map((m) => (sameMemoryKey(m, saved) ? saved : m))
              : [saved, ...list];
          });
        })
        .catch(() => {});
    } else {
      const saved: MemoryItem = {
        id: input.id ?? `mem-${Date.now()}`,
        scope: input.scope,
        title: input.title,
        content: input.content,
        projectCwd: payload.projectCwd,
        updatedAt: Date.now(),
      };
      memoryItems.update((list) => [saved, ...list.filter((m) => !sameMemoryKey(m, saved))]);
    }
  };

  const resolveMemoryProposal = (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => {
    const target = memoryProposals().find((p) => p.id === id);
    if (!target || target.status !== "pending" || resolvingProposalIds.has(id)) return;

    const targetCwd = options?.projectCwd?.trim() || activeCwd().trim() || undefined;
    const resolvedOptions: ResolveProposalOptions = {
      projectCwd: action === "accept_project" ? targetCwd : undefined,
      editedTitle: options?.editedTitle,
      editedContent: options?.editedContent,
    };

    proposalError.set(null);
    const cur = client();
    if (cur.memory) {
      resolvingProposalIds.add(id);
      void cur.memory
        .resolveProposal(id, action, resolvedOptions)
        .then((created) => {
          if (client() !== cur) return;
          batch(() => {
            memoryProposals.update((list) =>
              list.map((p) =>
                p.id === id
                  ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" }
                  : p,
              ),
            );
            if (created) {
              memoryItems.update((list) => [created, ...list.filter((m) => !sameMemoryKey(m, created))]);
            }
            if (action !== "dismiss") {
              memoryRevision.update((n) => n + 1);
            }
          });
        })
        .catch((err) => {
          if (client() !== cur) return;
          proposalError.set(
            actionError(
              err,
              "无法处理该记忆提案，请检查目标项目目录和写入权限后重试。",
              "Could not resolve memory proposal. Check the target project path and permissions.",
            ),
          );
        })
        .finally(() => {
          resolvingProposalIds.delete(id);
        });
    } else {
      batch(() => {
        memoryProposals.update((list) =>
          list.map((p) =>
            p.id === id
              ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" }
              : p,
          ),
        );
        if (action !== "dismiss") {
          const scope = action === "accept_project" ? "project" : "global";
          const created: MemoryItem = {
            id: `mem-prop-${id}`,
            scope,
            title: resolvedOptions.editedTitle ?? target.title,
            content: resolvedOptions.editedContent ?? target.summary,
            projectCwd: scope === "project" ? resolvedOptions.projectCwd : undefined,
            updatedAt: Date.now(),
          };
          memoryItems.update((list) => [created, ...list.filter((m) => !sameMemoryKey(m, created))]);
          memoryRevision.update((n) => n + 1);
        }
      });
    }
  };

  const previewKnowledgeProposal = async (
    id: string,
    projectCwd?: string,
  ): Promise<KnowledgeProposalPreview> => {
    const target = knowledgeProposals().find((p) => p.id === id);
    const resolvedCwd = projectCwd?.trim() || target?.sourceProjectCwd?.trim() || undefined;
    return client().knowledge.previewProposal(id, resolvedCwd);
  };

  const resolveKnowledgeProposal = async (
    id: string,
    decision: "accept" | "reject",
    options?: ResolveKnowledgeProposalOptions,
  ): Promise<boolean> => {
    const target = knowledgeProposals().find((p) => p.id === id);
    if (!target || target.status !== "pending" || resolvingKnowledgeProposalIds.has(id)) {
      return false;
    }

    const proposalHash = options?.proposalHash ?? target.proposalHash;
    const projectCwd = options?.projectCwd?.trim() || target.sourceProjectCwd?.trim() || undefined;
    const resolvedOptions: ResolveKnowledgeProposalOptions = {
      ...(proposalHash ? { proposalHash } : {}),
      ...(projectCwd ? { projectCwd } : {}),
    };

    proposalError.set(null);
    const cur = client();
    resolvingKnowledgeProposalIds.add(id);
    try {
      const res = await cur.knowledge.resolveProposal(id, decision, resolvedOptions);
      if (client() !== cur) return false;
      batch(() => {
        knowledgeProposals.update((list) =>
          list.map((p) =>
            p.id === id
              ? { ...p, status: decision === "reject" ? "rejected" : "applied" }
              : p,
          ),
        );
        if (decision === "accept") {
          knowledgeFocusPath.set(res.targetPath ?? target.targetPath);
          knowledgeRevision.update((n) => n + 1);
        }
      });
      return true;
    } catch (err) {
      if (client() !== cur) return false;
      const code = (err as { code?: unknown } | null)?.code;
      const msg = err instanceof Error ? err.message : String(err ?? "");
      const isConflict = code === "CONFLICT" || /conflict|hash mismatch|modified externally/i.test(msg);
      proposalError.set(
        isConflict
          ? language() === "zh"
            ? "知识提案发生冲突（CONFLICT）：提案已过期或目标笔记已被外部修改，请重新预览确认后再采纳。"
            : "Proposal conflict (CONFLICT): the proposal or target note changed externally. Preview again before accepting."
          : actionError(
              err,
              "无法处理该知识提案，请检查知识库路径与写入权限后重试。",
              "Could not resolve knowledge proposal. Check the knowledge base path and write permissions.",
            ),
      );
      if (isConflict) {
        void refreshKnowledgeProposals(cur);
      }
      return false;
    } finally {
      resolvingKnowledgeProposalIds.delete(id);
    }
  };

  const openArtifactPath = async (info: {
    id: string;
    title: string;
    path: string;
    kind?: string;
    subtitle?: string;
  }) => {
    const seq = ++artifactPreviewSeq;
    const cur = client();
    const fmt = detectArtifactFormat(info.path || info.title);
    const displayKind = info.kind ?? fileExtensionKind(info.title || info.path);
    inspectorOpen.set(true);

    // Binary, image, and PDF files are rendered directly from their local path (never read as UTF-8 text).
    if (fmt.skipTextRead) {
      previewArtifact.set({
        id: info.id,
        title: info.title,
        kind: displayKind,
        subtitle: info.subtitle ?? info.path,
        path: info.path,
        webviewUrl: fmt.kind === "pdf" ? info.path : null,
        webviewKind: fmt.kind === "pdf" ? "pdf" : undefined,
        loading: false,
        error: null,
      });
      return;
    }

    const isHtml = fmt.kind === "html";
    previewArtifact.set({
      id: info.id,
      title: info.title,
      kind: displayKind,
      subtitle: info.subtitle ?? info.path,
      path: info.path,
      webviewUrl: isHtml ? info.path : null,
      webviewKind: isHtml ? "html" : undefined,
      loading: true,
      error: null,
    });

    try {
      const content = await cur.workspace.readFile(info.path);
      if (seq === artifactPreviewSeq && client() === cur && previewArtifact()?.id === info.id) {
        previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: displayKind,
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          webviewUrl: isHtml ? info.path : null,
          webviewKind: isHtml ? "html" : undefined,
          content,
          loading: false,
          error: null,
        });
      }
    } catch (err) {
      if (seq === artifactPreviewSeq && client() === cur && previewArtifact()?.id === info.id) {
        previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: displayKind,
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          webviewUrl: isHtml ? info.path : null,
          webviewKind: isHtml ? "html" : undefined,
          loading: false,
          error: actionError(err, "无法预览文件，请检查文件是否可用。", "Check that the file is available for preview."),
        });
      }
    }
  };

  const openFilePreview = (entry: WorkspaceEntry) => {
    if (entry.kind === "dir") return;
    void openArtifactPath({
      id: `file:${entry.path}`,
      title: entry.name,
      path: resolveWorkspaceFilePath(activeCwd(), entry.path),
      kind: fileExtensionKind(entry.name),
      subtitle: entry.path,
    });
  };

  const openAttachmentPreview = (attachment: AttachmentChipItem) => {
    void openArtifactPath({
      id: `att:${attachment.id}`,
      title: attachment.name,
      path: attachment.path,
      kind: attachment.kind.toUpperCase(),
      subtitle: attachment.path,
    });
  };

  const closeArtifactPreview = () => {
    artifactPreviewSeq += 1;
    previewArtifact.set(null);
  };

  let botDocRequestSeq = 0;
  const openBotDocEditor = (bot: BotSquadronMember, docKind: "soul" | "memory") => {
    botDocRequestSeq += 1;
    batch(() => {
      artifactPreviewSeq += 1;
      previewArtifact.set(null);
      customInspector.set({ kind: "bot-doc", bot, docKind, requestSeq: botDocRequestSeq });
      inspectorOpen.set(true);
    });
  };

  const saveBotDoc = async (botId: InsectId, docKind: "soul" | "memory", content: string) => {
    const cur = client();
    const updated = await cur.ops.updateBotDoc(botId, docKind, content);
    if (client() !== cur) return updated;
    const inspector = customInspector();
    if (inspector?.kind === "bot-doc" && inspector.bot.id === updated.id) {
      // Preserve inspector.docKind so an in-flight SOUL save resolving after switching
      // to MEMORY never hijacks the inspector back to SOUL.
      customInspector.set({ ...inspector, bot: updated });
    }
    squadronRevision.update((n) => n + 1);
    return updated;
  };

  const chatWithBot = (botId: InsectId) => {
    if (leavingBlocked()) return;
    activeBot.set(botId);
    const existing = sessions().find((s) => !s.archived && s.botId === botId);
    if (existing) {
      openSession(existing.id);
      return;
    }
    void createNewSession({ botId }).catch(() => {
      applyRouteAndInspectorDefault("home");
    });
  };

  const openJobLogInspector = (job: ComputeJob, logText: string, result = false) => {
    if (botDocClosingBlocked()) return;
    batch(() => {
      artifactPreviewSeq += 1;
      previewArtifact.set(null);
      customInspector.set({ kind: "job-log", job, logText, result });
      inspectorOpen.set(true);
    });
  };

  const openSkillPreview = (skill: SkillCatalogEntry) => {
    if (botDocClosingBlocked()) return;
    batch(() => {
      artifactPreviewSeq += 1;
      previewArtifact.set(null);
      customInspector.set({ kind: "skill", skill });
      inspectorOpen.set(true);
    });
  };

  const closeCustomInspector = () => {
    batch(() => {
      customInspector.set(null);
      if (!defaultInspectorOpenForRoute(route())) {
        inspectorOpen.set(false);
      }
    });
  };

  const requestCloseCustomInspector = () => {
    if (botDocClosingBlocked()) return false;
    closeCustomInspector();
    return true;
  };

  const selectModel = (modelId: string) => {
    if (!modelId) {
      selectedModelId.set("");
      void client().settings.patch({defaultModel:""}).catch(() => {});
      return;
    }
    if (!models().some(m => m.enabled && modelRef(m) === modelId)) return;
    selectedModelId.set(modelId);
    const configuredWindow = resolveModelContextWindow(models(), modelId);
    if (configuredWindow !== undefined && contextUsage().maxTokens !== configuredWindow) {
      contextUsage.set(withContextWindow(contextUsage(), configuredWindow));
    }
    void client().settings.patch({ defaultModel: modelId }).catch(() => {});
  };

  const handleModelsChanged = (nextModels: ModelInfo[]) => {
    modelsRefreshSeq += 1;
    models.set(nextModels);
    squadronRevision.update(n => n + 1);
    const curId = selectedModelId();
    const nextId = pickEnabledModelId(nextModels, curId);
    // Persist the fallback so a reconnect does not restore the unchecked model
    if (nextId !== curId) {
      selectModel(nextId);
    } else {
      const configuredWindow = resolveModelContextWindow(nextModels, nextId);
      if (configuredWindow !== undefined && contextUsage().maxTokens !== configuredWindow) {
        contextUsage.set(withContextWindow(contextUsage(), configuredWindow));
      }
    }
    const sid = activeSessionId();
    if (sid) {
      void refreshSessionContext(sid, client());
    }
  };

  const applyLanguage = (lang: Language) => {
    setLanguage(lang);
    void client().settings.patch({ language: lang }).catch(() => {});
  };

  const toggleLanguage = () => {
    const next: Language = language() === "zh" ? "en" : "zh";
    applyLanguage(next);
  };

  const statusBarItems = (): StatusBarItem[] => {
    const isZh = language() === "zh";
    const proj = activeProject();
    const projShort = pathTail(proj?.cwd ?? displayCwd(activeCwd()));
    const projLabel = proj?.name ?? (projShort || (isZh ? "默认工作区" : "Default workspace"));

    const q = accountQuota();
    const resolvedAccount = resolveAccountDisplayName(q, loggedInAccountLabel());
    const hasQuotaNumbers =
      q !== null &&
      typeof q.fiveHourRemainingPct === "number" &&
      typeof q.sevenDayRemainingPct === "number";
    const quotaLabel = resolvedAccount
      ? hasQuotaNumbers
        ? isZh
          ? `账号 ${resolvedAccount} · 5h ${q.fiveHourRemainingPct}% · 7d ${q.sevenDayRemainingPct}%`
          : `${resolvedAccount} · 5h ${q.fiveHourRemainingPct}% · 7d ${q.sevenDayRemainingPct}%`
        : isZh
          ? `账号 ${resolvedAccount}`
          : resolvedAccount
      : isZh
        ? "未登录"
        : "—";

    const allHosts = hosts();
    const onlineHosts = allHosts.filter((h) => h.online).length;
    const runningJobs = jobs().filter((j) => j.state === "running").length;
    const hpcLabel = isZh
      ? `HPC ${onlineHosts}/${allHosts.length} 在线 · ${runningJobs} 作业运行中`
      : `HPC ${onlineHosts}/${allHosts.length} online · ${runningJobs} running`;

    const fbOn = fastBrainEnabled();
    const latency = fastBrainLatencyMs() > 0 ? ` · ${fastBrainLatencyMs()}ms` : "";
    const fbLabel = needsJevKey()
      ? (isZh ? "任务辅助待设置密钥" : "Task assistance needs a key")
      : fbOn
      ? (isZh ? `任务辅助已开启${latency}` : `Task assistance enabled${latency}`)
      : (isZh ? "任务辅助已关闭" : "Task assistance disabled");

    const hostSlots: StatusBarItem[] = [
      {
        id: "project",
        align: "left",
        label: projLabel,
        detail: projShort ? `(${projShort})` : undefined,
        tone: "neutral",
        onPress: () => setRoute("projects"),
        testID: "statusbar-project",
        maxWidth: 280,
      },
      {
        id: "quota",
        align: "left",
        label: quotaLabel,
        tone: "neutral",
        testID: "statusbar-quota",
        maxWidth: 420,
      },
      {
        id: "compute",
        align: "right",
        label: hpcLabel,
        tone: runningJobs > 0 ? "working" : onlineHosts > 0 ? "ok" : "warn",
        onPress: () => openSquadron("compute"),
        testID: "statusbar-compute",
      },
      {
        id: "fastbrain",
        align: "right",
        label: fbLabel,
        tone: needsJevKey() ? "warn" : fbOn ? "ok" : "neutral",
        onPress: () => openSettings("fastbrain"),
        testID: "statusbar-fastbrain",
      },
      {
        id: "language",
        align: "right",
        label: "中 / EN",
        tone: "neutral",
        onPress: toggleLanguage,
        testID: "statusbar-lang",
      },
    ];

    return hostSlots;
  };

  const commandActions: CommandPaletteActions = {
    onNavigateScreen: (screen: ScreenId) => setRoute(screen),
    onNewSession: () => void createNewSession(),
    onSelectBot: (botId: InsectId) => activeBot.set(botId),
    onOpenOps: (tab?: OpsTabId) => openSquadron(tab),
    onOpenSettings: () => setRoute("settings"),
    onToggleLanguage: toggleLanguage,
    onSetLanguage: applyLanguage,
  };

  const dispose = () => {
    disposed = true;
    cancelRetry();
    ++connectSeq;
    if (pendingClient && pendingClient !== client()) pendingClient.disconnect();
    pendingClient = undefined;
    if (unsubscribeEvents) {
      unsubscribeEvents();
      unsubscribeEvents = null;
    }
    try {
      client().disconnect();
    } catch {
      // Ignore disconnect errors on dispose
    }
  };

  void mountClient(true);

  return {
    // Signals
    client,
    backendIssue,
    connectionState,
    trustRequests,
    route,
    sessions,
    projects,
    hosts,
    jobs,
    activeSessionId,
    activeBot,
    activeCwd,
    displayCwd,
    activeProject,
    models,
    selectedModelId,
    activeModelLabel,
    workspaceFiles,
    contextUsage,
    stageSummary,
    todos,
    memoryItems,
    memoryProposals,
    knowledgeProposals,
    proposalError,
    clearProposalError,
    registerNoteGuard,
    registerBotDocGuard,
    botDocClosingBlocked,
    requestCloseCustomInspector,
    knowledgeDiffText,
    fastBrainEnabled,
    updateAssistance,
    fastBrainLatencyMs,
    accountQuota,
    loggedInAccountLabel,
    submittingHome,
    sidebarOpen,
    inspectorOpen,
    previewArtifact,
    customInspector,
    squadronTab,
    settingsTab,
    memoryRevision,
    knowledgeRevision,
    knowledgeFocusPath,
    squadronRevision,
    commandOpen,
    statusBarItems,
    commandActions,

    // Actions
    syncContextUsage,
    syncSessionTodos,
    refreshActiveContext,
    setRoute,
    openConversation,
    openSession,
    openSquadron,
    openSettings,
    createNewSession,
    createNewSessionInProject,
    createSessionInProject,
    renameProject,
    openProjectSpace,
    selectProjectCwd,
    selectProject,
    selectHomeProject,
    forkFromMessage,
    takeFirstTurn,
    submitFromHome,
    archiveSession,
    renameSession,
    deleteSession,
    moveSessionToProject,
    selectModel,
    handleModelsChanged,
    citeKnowledgeInConversation,
    askDroneAboutPaper,
    saveMemoryItem,
    resolveMemoryProposal,
    previewKnowledgeProposal,
    resolveKnowledgeProposal,
    openFilePreview,
    listWorkspaceSubdir,
    openAttachmentPreview,
    closeArtifactPreview,
    openBotDocEditor,
    saveBotDoc,
    chatWithBot,
    openJobLogInspector,
    openSkillPreview,
    closeCustomInspector,
    openCommandPalette: () => commandOpen.set(true),
    closeCommandPalette: () => commandOpen.set(false),
    toggleCommandPalette: () => commandOpen.update((v) => !v),
    reconnect,
    applyLanguage,
    toggleLanguage,
    dispose,
  };
}

export type DroneAppController = ReturnType<typeof createDroneApp>;
