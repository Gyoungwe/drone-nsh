import { batch, signal } from "nsh";
import {
  createDroneClient,
  type ConnectionState,
  type ContextUsageSnapshot,
  type DriverKind,
  type DroneClient,
  type DroneClientConfig,
  type DroneEvent,
  type KnowledgeDocument,
  type LiteratureRecord,
  type ModelInfo,
  type ProjectSpace,
  type SessionSummary,
  type WorkspaceEntry,
} from "../client";
import { language, setLanguage, type Language } from "../i18n";
import type { CommandPaletteActions, ScreenId } from "../screens/command";
import type { AttachmentChipItem, ConversationPerfMetrics } from "../screens/conversation";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import type { OpsTabId } from "../screens/ops";
import type { ArtifactPreviewInfo, InspectorTab, ShellRoute } from "../screens/shell";
import {
  setThemeMode,
  themeMode,
  toggleThemeMode,
  type InsectId,
  type ThemeMode,
} from "../theme";

export interface DriverBannerState {
  readonly tone: "info" | "warn" | "err";
  readonly title: string;
  readonly detail: string;
  readonly showMockFallback: boolean;
}

export interface ArtifactPreviewState extends ArtifactPreviewInfo {
  readonly path?: string;
  readonly content?: string;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly webviewUrl?: string | null;
  readonly webviewKind?: "pdf" | "html" | "mermaid";
}

function isWebViewArtifact(path: string): { isWebView: boolean; kind: "pdf" | "html" } {
  const lower = path.toLowerCase();
  if (lower.endsWith(".pdf")) return { isWebView: true, kind: "pdf" };
  if (lower.endsWith(".html") || lower.endsWith(".htm") || lower.startsWith("drone-html:")) {
    return { isWebView: true, kind: "html" };
  }
  return { isWebView: false, kind: "html" };
}

function fileExtensionKind(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx < 0 || idx === name.length - 1) return "FILE";
  return name.slice(idx + 1).toUpperCase();
}

function normalizeModelId(raw: string): string {
  const slash = raw.indexOf("/");
  return slash >= 0 ? raw.slice(slash + 1) : raw;
}

/**
 * Unified Drone NSH application controller.
 * Manages DroneClient lifecycle (MockFixtureDriver <-> MobileGatewayWsDriver hot-switch),
 * 4-screen routing, 3 global overlays, right-rail inspector preview, and real-time event sync.
 */
export function createDroneApp(initialConfig?: DroneClientConfig) {
  const defaultConfig: DroneClientConfig = initialConfig ?? {
    kind: "mock",
    streamChunkDelayMs: 15,
  };

  const client = signal<DroneClient>(createDroneClient(defaultConfig));
  const driverKind = signal<DriverKind>(client().driverKind);
  const connectionState = signal<ConnectionState>("connecting");
  const driverBanner = signal<DriverBannerState | null>(null);

  const route = signal<ShellRoute>("home");
  const sessions = signal<SessionSummary[]>([]);
  const activeSessionId = signal<string | null>(null);
  const activeBot = signal<InsectId>("bee");
  const activeCwd = signal<string>("/research/lung-gut-atlas");
  const models = signal<ModelInfo[]>([]);
  const selectedModelId = signal<string>("claude-opus-4-6");
  const workspaceFiles = signal<WorkspaceEntry[]>([]);
  const contextUsage = signal<ContextUsageSnapshot>({
    usedTokens: 0,
    maxTokens: 200_000,
    ratio: 0,
  });
  const stageSummary = signal<string | undefined>(undefined);
  const submittingHome = signal(false);

  const sidebarOpen = signal(true);
  const inspectorOpen = signal(false);
  const inspectorTab = signal<InspectorTab>("files");
  const previewArtifact = signal<ArtifactPreviewState | null>(null);

  const opsOpen = signal(false);
  const opsTab = signal<OpsTabId>("bots");
  const settingsOpen = signal(false);
  const commandOpen = signal(false);

  const stressTrigger = signal(0);
  const lastPerfMetrics = signal<ConversationPerfMetrics | null>(null);

  let unsubscribeEvents: (() => void) | null = null;
  let connectSeq = 0;
  let artifactPreviewSeq = 0;

  const activeModelLabel = (): string => {
    const curId = selectedModelId();
    const found = models().find((m) => m.id === curId || `${m.provider}/${m.id}` === curId);
    return found?.label ?? curId;
  };

  const refreshWorkspaceFiles = async (cwd: string, activeClient: DroneClient) => {
    try {
      const entries = await activeClient.workspace.listFiles(cwd);
      if (client() === activeClient) {
        workspaceFiles.set(entries);
      }
    } catch {
      // Keep previous workspace entries if listing fails transiently
    }
  };

  const refreshSessionContext = async (sessionId: string, activeClient: DroneClient) => {
    try {
      const usage = await activeClient.sessions.contextUsage(sessionId);
      if (client() === activeClient && activeSessionId() === sessionId) {
        contextUsage.set(usage);
      }
    } catch {
      // Ignore transient context fetch errors
    }
  };

  const refreshSessionsList = async (activeClient: DroneClient) => {
    try {
      const list = await activeClient.sessions.list();
      if (client() === activeClient) {
        sessions.set(list);
      }
    } catch {
      // Ignore transient session list errors
    }
  };

  const handleClientEvent = (activeClient: DroneClient, event: DroneEvent) => {
    if (client() !== activeClient) return;

    switch (event.type) {
      case "connection_state": {
        connectionState.set(event.state);
        if (
          activeClient.driverKind === "mobile-gateway" &&
          (event.state === "disconnected" || event.state === "revoked")
        ) {
          const isZh = language() === "zh";
          driverBanner.set({
            tone: "err",
            title: isZh ? "MobileGateway 连接异常" : "MobileGateway connection failed",
            detail:
              event.detail ??
              (isZh
                ? "无法连接到远程网关，可一键切回本地 Mock 模式继续使用。"
                : "Unable to reach remote gateway. Switch back to local Mock mode to continue."),
            showMockFallback: true,
          });
        } else if (event.state === "connected") {
          driverBanner.set(null);
        }
        break;
      }

      case "tool_stage": {
        if (event.sessionId === activeSessionId()) {
          const pct =
            event.progress !== undefined ? ` · ${Math.round(event.progress * 100)}%` : "";
          stageSummary.set(`${event.stage}${pct}`);
        }
        sessions.update((list) =>
          list.map((s) =>
            s.id === event.sessionId ? { ...s, running: event.phase === "running" } : s,
          ),
        );
        break;
      }

      case "stream_delta": {
        if (event.done) {
          void refreshSessionsList(activeClient);
          if (event.sessionId === activeSessionId()) {
            void refreshSessionContext(event.sessionId, activeClient);
          }
        }
        break;
      }

      default:
        break;
    }
  };

  const mountClient = async (nextConfig: DroneClientConfig, isInitialBoot = false) => {
    const prev = client();
    let nextClient: DroneClient;
    try {
      nextClient = isInitialBoot ? prev : createDroneClient(nextConfig);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isZh = language() === "zh";
      driverBanner.set({
        tone: "warn",
        title: isZh ? "驱动切换受限" : "Driver switch unavailable",
        detail: msg,
        showMockFallback: driverKind() !== "mock",
      });
      return;
    }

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

    batch(() => {
      client.set(nextClient);
      driverKind.set(nextClient.driverKind);
      connectionState.set("connecting");
      driverBanner.set(null);
      if (!isInitialBoot) {
        artifactPreviewSeq += 1;
        previewArtifact.set(null);
      }
    });

    unsubscribeEvents = nextClient.events.subscribe((ev) => handleClientEvent(nextClient, ev));

    try {
      await nextClient.connect();
      if (seq !== connectSeq) {
        try {
          nextClient.disconnect();
        } catch {
          // Ignore teardown on superseded client
        }
        return;
      }

      const [sessionList, modelList, settingsSnap, fileEntries] = await Promise.all([
        nextClient.sessions.list(),
        nextClient.settings.listModels(),
        nextClient.settings.get(),
        nextClient.workspace.listFiles(activeCwd()),
      ]);
      if (seq !== connectSeq) return;

      batch(() => {
        connectionState.set("connected");
        sessions.set(sessionList);
        models.set(modelList);
        workspaceFiles.set(fileEntries);
        selectedModelId.set(normalizeModelId(settingsSnap.defaultModel));
        if (
          activeSessionId() &&
          !sessionList.some((s) => s.id === activeSessionId() && !s.archived)
        ) {
          activeSessionId.set(sessionList.find((s) => !s.archived)?.id ?? null);
        }
      });

      const firstActive = activeSessionId() ?? sessionList.find((s) => !s.archived)?.id ?? null;
      if (firstActive) {
        void refreshSessionContext(firstActive, nextClient);
      }
    } catch (err) {
      if (seq !== connectSeq) return;
      const msg = err instanceof Error ? err.message : String(err);
      const isZh = language() === "zh";
      batch(() => {
        connectionState.set("disconnected");
        driverBanner.set({
          tone: "err",
          title: isZh ? "连接驱动失败" : "Failed to connect driver",
          detail: msg,
          showMockFallback: nextClient.driverKind !== "mock",
        });
      });
    }
  };

  const switchDriver = (config: DroneClientConfig) => {
    void mountClient(config, false);
  };

  const fallbackToMock = () => {
    void mountClient({ kind: "mock", streamChunkDelayMs: 15 }, false);
  };

  const openSession = (sessionId: string) => {
    const found = sessions().find((s) => s.id === sessionId);
    batch(() => {
      activeSessionId.set(sessionId);
      route.set("conversation");
      stageSummary.set(undefined);
      if (found) {
        activeBot.set(found.botId);
        activeCwd.set(found.cwd);
      }
    });
    const cur = client();
    void refreshSessionContext(sessionId, cur);
    if (found) {
      void refreshWorkspaceFiles(found.cwd, cur);
    }
  };

  const openConversation = () => {
    const curId = activeSessionId();
    if (curId && sessions().some((s) => s.id === curId && !s.archived)) {
      route.set("conversation");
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
    if (next === "conversation") {
      openConversation();
      return;
    }
    route.set(next);
  };

  const createNewSession = async (options?: {
    title?: string;
    initialPrompt?: string;
    botId?: InsectId;
  }) => {
    const cur = client();
    const bot = options?.botId ?? activeBot();
    const created = await cur.sessions.create({
      cwd: activeCwd(),
      title: options?.title,
      botId: bot,
    });
    if (client() !== cur) return created;
    batch(() => {
      activeBot.set(bot);
      sessions.update((list) => [created, ...list.filter((s) => s.id !== created.id)]);
      activeSessionId.set(created.id);
      stageSummary.set(undefined);
      route.set("conversation");
    });
    void refreshSessionContext(created.id, cur);

    if (options?.initialPrompt) {
      void cur.sessions.send(created.id, options.initialPrompt).catch(() => {});
    }
    return created;
  };

  const submitFromHome = async (payload: ResearchComposerSubmitPayload) => {
    submittingHome.set(true);
    try {
      batch(() => {
        activeBot.set(payload.botId);
        selectedModelId.set(payload.modelId);
      });
      const title =
        payload.text.length > 42 ? `${payload.text.slice(0, 42)}…` : payload.text;
      await createNewSession({
        title,
        initialPrompt: payload.text,
        botId: payload.botId,
      });
    } finally {
      submittingHome.set(false);
    }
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
        if (!fallback && route() === "conversation") {
          route.set("home");
        }
      }
    });
  };

  const citeKnowledgeInConversation = (doc: KnowledgeDocument) => {
    const excerpt = doc.content.replace(/\s+/g, " ").trim().slice(0, 180);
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
      ? `请蜻蜓精读并核验文献《${paper.title}》（${paper.journal}, ${paper.year}, DOI: ${paper.doi}），提炼核心方法与可复现要点。`
      : `Ask Dragonfly to critically review "${paper.title}" (${paper.journal}, ${paper.year}, DOI: ${paper.doi}) and extract reproducible methods.`;
    void createNewSession({
      title: paper.title.length > 42 ? `${paper.title.slice(0, 42)}…` : paper.title,
      initialPrompt: prompt,
      botId: "dragonfly",
    });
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
    const webCheck = isWebViewArtifact(info.path);
    batch(() => {
      inspectorOpen.set(true);
      inspectorTab.set("files");
    });

    if (webCheck.isWebView) {
      previewArtifact.set({
        id: info.id,
        title: info.title,
        kind: info.kind ?? webCheck.kind.toUpperCase(),
        subtitle: info.subtitle ?? info.path,
        path: info.path,
        webviewUrl: info.path,
        webviewKind: webCheck.kind,
        loading: false,
        error: null,
      });
      return;
    }

    previewArtifact.set({
      id: info.id,
      title: info.title,
      kind: info.kind ?? fileExtensionKind(info.title),
      subtitle: info.subtitle ?? info.path,
      path: info.path,
      loading: true,
      error: null,
    });

    try {
      const content = await cur.workspace.readFile(info.path);
      if (seq === artifactPreviewSeq && client() === cur && previewArtifact()?.id === info.id) {
        previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: info.kind ?? fileExtensionKind(info.title),
          subtitle: info.subtitle ?? info.path,
          path: info.path,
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
          kind: info.kind ?? fileExtensionKind(info.title),
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  };

  const openFilePreview = (entry: WorkspaceEntry) => {
    if (entry.kind === "dir") return;
    void openArtifactPath({
      id: `file:${entry.path}`,
      title: entry.name,
      path: entry.path,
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

  const selectModel = (modelId: string) => {
    selectedModelId.set(modelId);
    const matched = models().find((m) => m.id === modelId);
    const fullId = matched ? `${matched.provider}/${matched.id}` : modelId;
    void client().settings.patch({ defaultModel: fullId });
  };

  const openOps = (tab?: OpsTabId) => {
    batch(() => {
      if (tab) opsTab.set(tab);
      opsOpen.set(true);
    });
  };

  const selectBotFromOps = (botId: InsectId) => {
    batch(() => {
      activeBot.set(botId);
      opsOpen.set(false);
    });
  };

  const selectProjectFromOps = (project: ProjectSpace) => {
    batch(() => {
      activeCwd.set(project.cwd);
      opsOpen.set(false);
    });
    void refreshWorkspaceFiles(project.cwd, client());
  };

  const runStressTest = () => {
    const ensureAndTrigger = async () => {
      if (!activeSessionId()) {
        const first = sessions().find((s) => !s.archived);
        if (first) {
          openSession(first.id);
        } else {
          await createNewSession({ title: "200-Turn Stress Benchmark" });
        }
      } else {
        route.set("conversation");
      }
      stressTrigger.update((n) => n + 1);
    };
    void ensureAndTrigger();
  };

  const applyTheme = (mode: ThemeMode) => {
    setThemeMode(mode);
    void client().settings.patch({ theme: mode });
  };

  const toggleTheme = () => {
    toggleThemeMode();
    void client().settings.patch({ theme: themeMode() });
  };

  const applyLanguage = (lang: Language) => {
    setLanguage(lang);
    void client().settings.patch({ language: lang });
  };

  const toggleLanguage = () => {
    const next: Language = language() === "zh" ? "en" : "zh";
    applyLanguage(next);
  };

  const commandActions: CommandPaletteActions = {
    onNavigateScreen: (screen: ScreenId) => setRoute(screen),
    onNewSession: () => void createNewSession(),
    onSelectBot: (botId: InsectId) => activeBot.set(botId),
    onOpenOps: (tab?: OpsTabId) => openOps(tab),
    onOpenSettings: () => settingsOpen.set(true),
    onToggleTheme: toggleTheme,
    onSetTheme: applyTheme,
    onToggleLanguage: toggleLanguage,
    onSetLanguage: applyLanguage,
    onRunStressTest: () => runStressTest(),
  };

  const dispose = () => {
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

  // Start initial zero-config Mock boot immediately
  void mountClient(defaultConfig, true);

  return {
    // Signals
    client,
    driverKind,
    connectionState,
    driverBanner,
    route,
    sessions,
    activeSessionId,
    activeBot,
    activeCwd,
    models,
    selectedModelId,
    activeModelLabel,
    workspaceFiles,
    contextUsage,
    stageSummary,
    submittingHome,
    sidebarOpen,
    inspectorOpen,
    inspectorTab,
    previewArtifact,
    opsOpen,
    opsTab,
    settingsOpen,
    commandOpen,
    stressTrigger,
    lastPerfMetrics,
    commandActions,

    // Actions
    setRoute,
    openConversation,
    openSession,
    createNewSession,
    submitFromHome,
    archiveSession,
    selectModel,
    citeKnowledgeInConversation,
    askDroneAboutPaper,
    openFilePreview,
    openAttachmentPreview,
    closeArtifactPreview,
    openOps,
    selectBotFromOps,
    selectProjectFromOps,
    openSettings: () => settingsOpen.set(true),
    closeSettings: () => settingsOpen.set(false),
    openCommandPalette: () => commandOpen.set(true),
    closeCommandPalette: () => commandOpen.set(false),
    toggleCommandPalette: () => commandOpen.update((v) => !v),
    switchDriver,
    fallbackToMock,
    dismissDriverBanner: () => driverBanner.set(null),
    runStressTest,
    applyTheme,
    toggleTheme,
    applyLanguage,
    toggleLanguage,
    dispose,
  };
}

export type DroneAppController = ReturnType<typeof createDroneApp>;
