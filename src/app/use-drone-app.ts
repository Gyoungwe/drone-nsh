import { batch, effect, signal, untracked } from "nsh";
import {
  createDroneClient, type AccountQuotaSnapshot, type ComputeHost, type ComputeJob, type ConnectionState,
  type ContextUsageSnapshot, type DroneClient, type DroneClientConfig, type FastBrainStatus,
  type KnowledgeProposal, type MemoryItem, type MemoryProposal, type ModelInfo, type PermissionRequest,
  type ProjectSpace, type SessionSummary, type WorkspaceEntry,
} from "../client";
import { DEFAULT_CONTEXT_WINDOW } from "../client/model-options";
import type { CommandPaletteActions, ScreenId } from "../screens/command";
import type { OpsTabId, SquadronTabId } from "../screens/ops";
import type { SettingsTabId } from "../screens/settings";
import type { InspectorTabId, InspectorTodoItem, ShellRoute } from "../screens/shell";
import type { DockNewSessionBridge } from "../screens/shell/reveal-new-stage";
import type { InsectId } from "../theme";
import {
  defaultInspectorOpenForRoute,
  type ArtifactPreviewState,
  type BackendIssue,
  type CustomInspectorState,
  type DroneAppState,
} from "./app-helpers";
import { createAppClientSync } from "./use-app-client-sync";
import { createAppKnowledgeInspector } from "./use-app-knowledge-inspector";
import { createAppMemoryLifecycle } from "./use-app-memory-lifecycle";
import { createMemoryInspectorSync } from "./memory-inspector-sync";
import { createAppSessionActions } from "./use-app-sessions";
import { createAppStatusBar } from "./use-app-statusbar";
import { isJobInProject, isSameProjectScope, normalizeScopePath } from "./job-project-scope";
import { createFocusSessionHandler } from "./session-focus-helpers";
import { openInspectorTab } from "./inspector-routing";
import { createProjectScopedCwd, createWorkspaceFocus, normalizeWorkspaceCwd, resolveSessionProjectCwd } from "./session-workspace-focus";

export {
  extractAccountFromHint,
  extractLoggedInAccountLabel,
  isGenericAccountName,
  mapSessionTodos,
  pickEnabledModelId,
  resolveAccountDisplayName,
  type ArtifactPreviewState,
  type BackendIssue,
  type CustomInspectorState,
} from "./app-helpers";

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
  const workspaceFiles = signal<WorkspaceEntry[]>([]);
  const activeCwd = createProjectScopedCwd(client().driverKind === "mock" ? "/research/lung-gut-atlas" : "", workspaceFiles);
  // The controlled host may resolve an empty cwd to a non-temporary installation directory.
  const defaultCwd = signal("");
  const displayCwd = (path: string) => (path === defaultCwd() ? "" : path);
  const models = signal<ModelInfo[]>([]);
  const selectedModelId = signal<string>("");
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

  let canLeaveNoteGuard: (() => boolean) | undefined;
  const registerNoteGuard = (guard: () => boolean) => {
    canLeaveNoteGuard = guard;
    return () => {
      if (canLeaveNoteGuard === guard) canLeaveNoteGuard = undefined;
    };
  };
  let canCloseBotDocGuard: (() => boolean) | undefined;
  const registerBotDocGuard = (guard: () => boolean) => {
    canCloseBotDocGuard = guard;
    return () => {
      if (canCloseBotDocGuard === guard) canCloseBotDocGuard = undefined;
    };
  };
  const canLeaveNote = () => canLeaveNoteGuard?.() !== false;
  const botDocClosingBlocked = () =>
    customInspector()?.kind === "bot-doc" && canCloseBotDocGuard?.() === false;
  const leavingBlocked = () =>
    (route() === "knowledge" && !canLeaveNote()) || botDocClosingBlocked();

  const knowledgeDiffText = signal<string | null>(null);
  const fastBrainEnabled = signal(false);
  const needsJevKey = signal(false);
  let assistanceRevision = 0;
  const updateAssistance = (status: FastBrainStatus) => {
    assistanceRevision += 1;
    const missingKey = status.mode === "jev" && !status.keySet;
    needsJevKey.set(missingKey);
    fastBrainEnabled.set(Boolean(status.mode) && !missingKey);
  };
  const fastBrainLatencyMs = signal<number>(0);
  const accountQuota = signal<AccountQuotaSnapshot | null>(null);
  const loggedInAccountLabel = signal<string>("");

  const sidebarOpen = signal(true);
  const inspectorOpen = signal(defaultInspectorOpenForRoute("home"));
  const inspectorTab = signal<InspectorTabId>("overview");
  const previewArtifact = signal<ArtifactPreviewState | null>(null);
  const customInspector = signal<CustomInspectorState | null>(null);

  const squadronTab = signal<SquadronTabId>("bots");
  const settingsTab = signal<SettingsTabId>("models");
  const memoryRevision = signal(0);
  const knowledgeRevision = signal(0);
  const knowledgeFocusPath = signal<string | null>(null);
  const knowledgeChangeSetOpen = signal(false);
  const knowledgeRequestedTab = signal<"vault" | "graph" | "memory" | null>(null);
  const squadronRevision = signal(0);
  const commandOpen = signal(false);
  const focusedSessionId = signal<string | null>(null);
  const memoryLifecycle = createAppMemoryLifecycle({
    getClient: client,
    getSessionId: () => focusedSessionId() ?? activeSessionId(),
    getProjectCwd: activeCwd,
  });

  const activeProject = (): ProjectSpace | null =>
    projects().find((p) => !p.archived && p.cwd === activeCwd()) ?? null;

  const state: DroneAppState = {
    defaultConfig,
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
    focusedSessionId,
    activeBot,
    activeCwd,
    defaultCwd,
    displayCwd,
    activeProject,
    models,
    selectedModelId,
    workspaceFiles,
    contextUsage,
    stageSummary,
    todos,
    submittingHome,
    memoryItems,
    memoryProposals,
    knowledgeProposals,
    proposalError,
    knowledgeDiffText,
    fastBrainEnabled,
    needsJevKey,
    fastBrainLatencyMs,
    accountQuota,
    loggedInAccountLabel,
    sidebarOpen,
    inspectorOpen, inspectorTab,
    previewArtifact,
    customInspector,
    squadronTab,
    settingsTab,
    memoryRevision,
    knowledgeRevision,
    knowledgeFocusPath,
    squadronRevision,
    commandOpen,
    getAssistanceRevision: () => assistanceRevision,
    updateAssistance,
    canLeaveNote,
    botDocClosingBlocked,
    leavingBlocked,
  };

  let onProjectSwitchHook: ((nextCwd: string, options?: { readonly focusStage?: boolean }) => void) | undefined;
  let newSessionRevealHook: DockNewSessionBridge | undefined;
  let lastActiveSessionId: string | null = null;
  let focusSessionRef: (sessionId: string | null) => void = (id) => focusedSessionId.set(id);
  const sync = createAppClientSync(state);
  const knowledgeInspector = createAppKnowledgeInspector(state, sync);
  const memoryInspector = createMemoryInspectorSync({ state, sync, getSessionAcceptedIds: knowledgeInspector.getSessionAcceptedIds, resolveMemoryProposal: knowledgeInspector.resolveMemoryProposal });
  const sessionActions = createAppSessionActions(state, sync, {
    closeArtifactPreview: knowledgeInspector.closeArtifactPreview,
    invalidateArtifactPreview: knowledgeInspector.invalidateArtifactPreview,
    onDetachSession: () => focusSessionRef(null),
    onProjectSwitch: (nextCwd, options) => onProjectSwitchHook?.(nextCwd, options),
    onSessionRemoved: (id) => { if (focusedSessionId() === id) focusSessionRef(null); },
    onRevealNewSession: (id) => newSessionRevealHook?.revealStage(id),
    isStageActiveForPending: () => (newSessionRevealHook ? newSessionRevealHook.isStageActive() : true),
    onSilentReplaceSessionId: (pid, nextId) => { if (activeSessionId() === pid) { lastActiveSessionId = nextId; activeSessionId.set(nextId); } },
  });
  const statusBar = createAppStatusBar(state, sync, {
    setRoute: sessionActions.setRoute,
    openSquadron: sessionActions.openSquadron,
    openSettings: sessionActions.openSettings,
  });

  const commandActions: CommandPaletteActions = {
    onNavigateScreen: (screen: ScreenId) => sessionActions.setRoute(screen),
    onNewSession: () => void sessionActions.createNewSession(),
    onSelectBot: (botId: InsectId) => activeBot.set(botId),
    onOpenOps: (tab?: OpsTabId) => sessionActions.openSquadron(tab),
    onOpenSettings: () => sessionActions.setRoute("settings"),
    onToggleLanguage: statusBar.toggleLanguage,
    onSetLanguage: statusBar.applyLanguage,
  };

  // Item #544: the right inspector follows the focused session's own project, never a stale one.
  const workspaceFocus = createWorkspaceFocus({
    activeCwd,
    workspaceFiles,
    listFiles: (cwd) => client().workspace.listFiles(cwd),
  });
  const syncWorkspaceToSession = (sessionId: string | null) => {
    const found = sessionId ? sessions().find((s) => s.id === sessionId) : undefined;
    if (!found) return;
    const cwd = resolveSessionProjectCwd(found, projects(), activeCwd());
    const projectChanged = !isSameProjectScope(cwd, activeCwd());
    if (projectChanged) {
      if (previewArtifact()) { knowledgeInspector.invalidateArtifactPreview(); previewArtifact.set(null); }
      const inspector = customInspector();
      if (inspector?.kind === "job-log" && !isJobInProject(inspector.job, cwd, sessions(), projects())) {
        customInspector.set(null);
      }
    }
    if (normalizeWorkspaceCwd(cwd) !== normalizeWorkspaceCwd(activeCwd()) || cwd !== activeCwd()) {
      void workspaceFocus.switchCwd(cwd);
    }
  };
  const inspectJobById = (jobId: string) => {
    const reqCwd = activeCwd().trim();
    if (!reqCwd || !normalizeScopePath(reqCwd)) return;
    const found = jobs().find((j) => j.id === jobId);
    if (!found || !isJobInProject(found, reqCwd, sessions(), projects())) return;
    const reqClient = client();
    void reqClient.ops.getJobLog(found.id, { projectDir: reqCwd })
      .then((log) => {
        if (client() !== reqClient || !isSameProjectScope(activeCwd(), reqCwd)) return;
        knowledgeInspector.openJobLogInspector(found, log);
      })
      .catch(() => {});
  };
  effect(() => {
    const id = activeSessionId();
    untracked(() => {
      if (id === lastActiveSessionId) return;
      lastActiveSessionId = id;
      focusedSessionId.set(id);
      syncWorkspaceToSession(id);
    });
  });
  /** Focus a session shown side by side (dock panel, own window): inspector + project follow it. */
  const focusSession = createFocusSessionHandler({
    route, sessions, models, selectedModelId, activeSessionId, focusedSessionId,
    activeBot, stageSummary, todos, contextUsage, previewArtifact, client,
    closeArtifactPreview: knowledgeInspector.closeArtifactPreview,
    createEmptyContextUsage: sync.createEmptyContextUsage,
    refreshSessionContext: sync.refreshSessionContext,
    syncWorkspaceToSession,
    setLastActiveSessionId: (id) => { lastActiveSessionId = id; },
  });
  focusSessionRef = focusSession;

  void sync.mountClient(true);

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
    focusedSessionId,
    activeBot,
    activeCwd,
    displayCwd,
    activeProject,
    models,
    selectedModelId,
    activeModelLabel: statusBar.activeModelLabel,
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
    requestCloseCustomInspector: knowledgeInspector.requestCloseCustomInspector,
    knowledgeDiffText,
    fastBrainEnabled,
    updateAssistance,
    fastBrainLatencyMs,
    accountQuota,
    setAccountQuota: sync.setAccountQuota,
    loggedInAccountLabel,
    setLoggedInAccountLabel: sync.setLoggedInAccountLabel,
    submittingHome,
    sidebarOpen, inspectorOpen, inspectorTab,
    previewArtifact, customInspector,
    squadronTab, settingsTab,
    memoryRevision, knowledgeRevision, knowledgeFocusPath, knowledgeChangeSetOpen, knowledgeRequestedTab, memoryLifecycle, squadronRevision, commandOpen,
    statusBarItems: statusBar.statusBarItems,
    commandActions,

    // Actions
    openInspectorTab: (tab: InspectorTabId) => openInspectorTab({
      inspectorOpen, inspectorTab, customInspector,
      closeArtifactPreview: knowledgeInspector.closeArtifactPreview, botDocClosingBlocked,
    }, tab),
    syncContextUsage: sync.syncContextUsage,
    syncSessionTodos: sync.syncSessionTodos,
    refreshActiveContext: sync.refreshActiveContext,
    setRoute: sessionActions.setRoute,
    openConversation: sessionActions.openConversation,
    openSession: sessionActions.openSession,
    focusSession,
    setProjectSwitchHook: (fn: ((nextCwd: string, options?: { readonly focusStage?: boolean }) => void) | undefined) => { onProjectSwitchHook = fn; },
    setNewSessionRevealHook: (bridge: DockNewSessionBridge | undefined) => { newSessionRevealHook = bridge; },
    openSquadron: sessionActions.openSquadron, openSettings: sessionActions.openSettings,
    createNewSession: sessionActions.createNewSession, optimisticEntry: sessionActions.optimisticEntry,
    retryOptimisticSession: sessionActions.retryOptimisticSession, dismissOptimisticSession: sessionActions.dismissOptimisticSession,
    createNewSessionInProject: sessionActions.createNewSessionInProject, createSessionInProject: sessionActions.createSessionInProject,
    renameProject: sessionActions.renameProject,
    openProjectSpace: sessionActions.openProjectSpace,
    selectProjectCwd: sessionActions.selectProjectCwd,
    selectProject: sessionActions.selectProject,
    selectHomeProject: sessionActions.selectHomeProject,
    forkFromMessage: sessionActions.forkFromMessage,
    takeFirstTurn: sessionActions.takeFirstTurn,
    submitFromHome: sessionActions.submitFromHome,
    archiveSession: sessionActions.archiveSession,
    renameSession: sessionActions.renameSession,
    deleteSession: sessionActions.deleteSession,
    moveSessionToProject: sessionActions.moveSessionToProject,
    selectModel: statusBar.selectModel,
    handleModelsChanged: statusBar.handleModelsChanged,
    citeKnowledgeInConversation: sessionActions.citeKnowledgeInConversation,
    askDroneAboutPaper: sessionActions.askDroneAboutPaper,
    saveMemoryItem: knowledgeInspector.saveMemoryItem,
    resolveMemoryProposal: knowledgeInspector.resolveMemoryProposal,
    memoryInspector,
    previewKnowledgeProposal: knowledgeInspector.previewKnowledgeProposal,
    resolveKnowledgeProposal: knowledgeInspector.resolveKnowledgeProposal,
    refreshKnowledgeProposals: () => sync.refreshKnowledgeProposals(client()), refreshCompute: sync.refreshCompute,
    openFilePreview: knowledgeInspector.openFilePreview,
    listWorkspaceSubdir: sessionActions.listWorkspaceSubdir,
    openAttachmentPreview: knowledgeInspector.openAttachmentPreview,
    closeArtifactPreview: knowledgeInspector.closeArtifactPreview, openBotDocEditor: knowledgeInspector.openBotDocEditor, saveBotDoc: knowledgeInspector.saveBotDoc,
    chatWithBot: sessionActions.chatWithBot, openJobLogInspector: knowledgeInspector.openJobLogInspector, inspectJobById, openSkillPreview: knowledgeInspector.openSkillPreview,
    openGovernanceInspector: (onChanged?: () => void) => {
      if (botDocClosingBlocked()) return;
      batch(() => { previewArtifact.set(null); customInspector.set({ kind: "governance", onChanged }); inspectorOpen.set(true); });
    },
    closeCustomInspector: knowledgeInspector.closeCustomInspector,
    openCommandPalette: () => commandOpen.set(true), closeCommandPalette: () => commandOpen.set(false), toggleCommandPalette: () => commandOpen.update((v) => !v),
    reconnect: sync.reconnect, applyLanguage: statusBar.applyLanguage, toggleLanguage: statusBar.toggleLanguage,
    dispose: () => { memoryLifecycle.dispose(); sync.dispose(); },
  };
}

export type DroneAppController = ReturnType<typeof createDroneApp>;
