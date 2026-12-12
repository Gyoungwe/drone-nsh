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
  type DriverKind,
  type DroneClient,
  type DroneClientConfig,
  type DroneEvent,
  type KnowledgeDocument,
  type LiteratureRecord,
  type MemoryItem,
  type MemoryProposal,
  type ModelInfo,
  type ProjectSpace,
  type ResolveProposalOptions,
  type SessionSummary,
  type SkillCatalogEntry,
  type StatusBarItem,
  type WorkspaceEntry,
} from "../client";
import { language, setLanguage, type Language } from "../i18n";
import type { CommandPaletteActions, ScreenId } from "../screens/command";
import type { AttachmentChipItem, ConversationPerfMetrics } from "../screens/conversation";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import type { OpsTabId, SquadronTabId } from "../screens/ops";
import type { SettingsTabId } from "../screens/settings";
import { shellStr, type ArtifactPreviewInfo, type ShellRoute } from "../screens/shell";
import type { InsectId } from "../theme";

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

export type CustomInspectorState =
  | {
      readonly kind: "bot-doc";
      readonly bot: BotSquadronMember;
      readonly docKind: "soul" | "memory";
    }
  | {
      readonly kind: "job-log";
      readonly job: ComputeJob;
      readonly logText: string;
    }
  | {
      readonly kind: "skill";
      readonly skill: SkillCatalogEntry;
    };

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
 * Returns `preferred` when it names an enabled model, otherwise the first enabled model's id
 * (or `preferred` unchanged when no model is enabled / the list is empty).
 */
export function pickEnabledModelId(models: readonly ModelInfo[], preferred: string): string {
  const enabled = models.filter((m) => m.enabled !== false);
  if (enabled.length === 0) return preferred;
  const hit = enabled.some((m) => m.id === preferred || `${m.provider}/${m.id}` === preferred);
  return hit ? preferred : enabled[0]!.id;
}

function shortPathSegment(cwd: string): string {
  const parts = cwd.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

function defaultInspectorOpenForRoute(route: ShellRoute): boolean {
  return route === "conversation" || route === "projects" || route === "knowledge";
}

/**
 * Unified Drone NSH application controller (Quiet Paper Light).
 * Manages DroneClient lifecycle, 7-view routing, route-adaptive right inspector,
 * shared memory & proposals, extension-driven bottom StatusBar, and real-time event sync.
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
  const projects = signal<ProjectSpace[]>([]);
  const hosts = signal<ComputeHost[]>([]);
  const jobs = signal<ComputeJob[]>([]);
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

  const memoryItems = signal<MemoryItem[]>([]);
  const memoryProposals = signal<MemoryProposal[]>([]);
  const knowledgeDiffText = signal<string | null>(null);
  const fastBrainEnabled = signal<boolean>(true);
  const fastBrainLatencyMs = signal<number>(12);
  const accountQuota = signal<AccountQuotaSnapshot>({
    accountName: "Gyoungwe",
    fiveHourRemainingPct: 78,
    sevenDayRemainingPct: 42,
  });
  const extensionStatusItems = signal<StatusBarItem[]>([]);

  const sidebarOpen = signal(true);
  const inspectorOpen = signal(defaultInspectorOpenForRoute("home"));
  const previewArtifact = signal<ArtifactPreviewState | null>(null);
  const customInspector = signal<CustomInspectorState | null>(null);

  const squadronTab = signal<SquadronTabId>("bots");
  const settingsTab = signal<SettingsTabId>("models");
  const memoryRevision = signal(0);
  const squadronRevision = signal(0);
  const commandOpen = signal(false);

  const stressTrigger = signal(0);
  const lastPerfMetrics = signal<ConversationPerfMetrics | null>(null);

  let unsubscribeEvents: (() => void) | null = null;
  let connectSeq = 0;
  let artifactPreviewSeq = 0;
  const resolvingProposalIds = new Set<string>();

  const activeProject = (): ProjectSpace | null =>
    projects().find((p) => p.cwd === activeCwd()) ?? projects()[0] ?? null;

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
        customInspector.set(null);
        knowledgeDiffText.set(null);
        resolvingProposalIds.clear();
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

      const [
        sessionList,
        modelList,
        settingsSnap,
        fileEntries,
        projectList,
        hostList,
        jobList,
        memList,
        propList,
        quotaSnap,
        extItems,
      ] = await Promise.all([
        nextClient.sessions.list(),
        nextClient.settings.listModels(),
        nextClient.settings.get(),
        nextClient.workspace.listFiles(activeCwd()),
        nextClient.ops.listProjects(),
        nextClient.ops.listHosts(),
        nextClient.ops.listJobs(),
        nextClient.memory?.list() ?? Promise.resolve([]),
        nextClient.memory?.listProposals() ?? Promise.resolve([]),
        nextClient.statusBar?.quota() ??
          Promise.resolve({ accountName: "Gyoungwe", fiveHourRemainingPct: 78, sevenDayRemainingPct: 42 }),
        nextClient.statusBar?.listItems() ?? Promise.resolve([]),
      ]);
      if (seq !== connectSeq) return;

      batch(() => {
        connectionState.set("connected");
        sessions.set(sessionList);
        models.set(modelList);
        workspaceFiles.set(fileEntries);
        projects.set(projectList);
        hosts.set(hostList);
        jobs.set(jobList);
        memoryItems.set(memList);
        memoryProposals.set(propList);
        accountQuota.set(quotaSnap);
        extensionStatusItems.set(extItems);
        selectedModelId.set(pickEnabledModelId(modelList, normalizeModelId(settingsSnap.defaultModel)));
        if (settingsSnap.fastBrainEnabled !== undefined) {
          fastBrainEnabled.set(settingsSnap.fastBrainEnabled);
        }
        if (settingsSnap.fastBrainLatencyMs !== undefined) {
          fastBrainLatencyMs.set(settingsSnap.fastBrainLatencyMs);
        }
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

  const applyRouteAndInspectorDefault = (next: ShellRoute) => {
    batch(() => {
      route.set(next);
      inspectorOpen.set(defaultInspectorOpenForRoute(next));
      customInspector.set(null);
      if (next !== "conversation" && next !== "projects") {
        artifactPreviewSeq += 1;
        previewArtifact.set(null);
      }
    });
    if (next === "projects") {
      void refreshWorkspaceFiles(activeCwd(), client());
    }
  };

  const openSession = (sessionId: string) => {
    const found = sessions().find((s) => s.id === sessionId);
    batch(() => {
      activeSessionId.set(sessionId);
      stageSummary.set(undefined);
      if (found) {
        activeBot.set(found.botId);
        activeCwd.set(found.cwd);
      }
      route.set("conversation");
      inspectorOpen.set(true);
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

  const createNewSession = async (options?: {
    title?: string;
    initialPrompt?: string;
    botId?: InsectId;
    cwd?: string;
  }) => {
    const cur = client();
    const bot = options?.botId ?? activeBot();
    const cwd = options?.cwd ?? activeCwd();
    const created = await cur.sessions.create({
      cwd,
      title: options?.title,
      botId: bot,
    });
    if (client() !== cur) return created;
    batch(() => {
      activeBot.set(bot);
      activeCwd.set(cwd);
      sessions.update((list) => [created, ...list.filter((s) => s.id !== created.id)]);
      activeSessionId.set(created.id);
      stageSummary.set(undefined);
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
    void refreshWorkspaceFiles(cwd, cur);
    void refreshSessionsList(cur);
  };

  const selectProject = (project: ProjectSpace) => {
    selectProjectCwd(project.cwd);
  };

  const forkFromMessage = (message: ChatMessage) => {
    const isZh = language() === "zh";
    const snippet = message.content.replace(/\s+/g, " ").trim().slice(0, 32);
    const title = isZh
      ? `分叉 · ${snippet || "新分支"}`
      : `Fork · ${snippet || "New Branch"}`;
    const excerpt = message.content.replace(/\s+/g, " ").trim().slice(0, 180);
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
          applyRouteAndInspectorDefault("home");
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
            const exists = list.some((m) => m.id === saved.id);
            return exists
              ? list.map((m) => (m.id === saved.id ? saved : m))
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
      memoryItems.update((list) => [saved, ...list.filter((m) => m.id !== saved.id)]);
    }
  };

  const resolveMemoryProposal = (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => {
    const target = memoryProposals().find((p) => p.id === id);
    if (!target || target.status !== "pending" || resolvingProposalIds.has(id)) return;

    const resolvedOptions: ResolveProposalOptions = {
      projectCwd: options?.projectCwd ?? activeCwd(),
      editedTitle: options?.editedTitle,
      editedContent: options?.editedContent,
    };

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
              memoryItems.update((list) => [created, ...list.filter((m) => m.id !== created.id)]);
            }
            if (action !== "dismiss") {
              memoryRevision.update((n) => n + 1);
            }
          });
        })
        .catch(() => {})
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
          memoryItems.update((list) => [created, ...list.filter((m) => m.id !== created.id)]);
          memoryRevision.update((n) => n + 1);
        }
      });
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
    const webCheck = isWebViewArtifact(info.path);
    inspectorOpen.set(true);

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

  const openBotDocEditor = (bot: BotSquadronMember, docKind: "soul" | "memory") => {
    batch(() => {
      artifactPreviewSeq += 1;
      previewArtifact.set(null);
      customInspector.set({ kind: "bot-doc", bot, docKind });
      inspectorOpen.set(true);
    });
  };

  const saveBotDoc = async (botId: InsectId, docKind: "soul" | "memory", content: string) => {
    const cur = client();
    await cur.ops.updateBotDoc(botId, docKind, content);
    if (client() !== cur) return;
    squadronRevision.update((n) => n + 1);
  };

  const openJobLogInspector = (job: ComputeJob, logText: string) => {
    batch(() => {
      artifactPreviewSeq += 1;
      previewArtifact.set(null);
      customInspector.set({ kind: "job-log", job, logText });
      inspectorOpen.set(true);
    });
  };

  const openSkillPreview = (skill: SkillCatalogEntry) => {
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

  const selectModel = (modelId: string) => {
    selectedModelId.set(modelId);
    const matched = models().find((m) => m.id === modelId);
    const fullId = matched ? `${matched.provider}/${matched.id}` : modelId;
    void client().settings.patch({ defaultModel: fullId }).catch(() => {});
  };

  const handleModelsChanged = (nextModels: ModelInfo[]) => {
    models.set(nextModels);
    const curId = selectedModelId();
    const nextId = pickEnabledModelId(nextModels, curId);
    // Persist the fallback so a reconnect / driver hot-switch does not restore the unchecked model
    if (nextId !== curId) selectModel(nextId);
  };

  const setFastBrainEnabled = (enabled: boolean) => {
    fastBrainEnabled.set(enabled);
    void client().settings.patch({ fastBrainEnabled: enabled }).catch(() => {});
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
        applyRouteAndInspectorDefault("conversation");
      }
      stressTrigger.update((n) => n + 1);
    };
    void ensureAndTrigger();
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
    const dk = driverKind();
    const cs = connectionState();
    const connTone: StatusBarItem["tone"] =
      dk === "mock" || cs === "connected"
        ? "ok"
        : cs === "connecting"
          ? "working"
          : cs === "reconnecting"
            ? "warn"
            : "err";
    const connLabel =
      dk === "mock"
        ? shellStr("conn.mock")
        : cs === "connected"
          ? shellStr("conn.connected")
          : cs === "connecting"
            ? shellStr("conn.connecting")
            : cs === "reconnecting"
              ? shellStr("conn.reconnecting")
              : cs === "revoked"
                ? shellStr("conn.revoked")
                : shellStr("conn.disconnected");

    const proj = activeProject();
    const projLabel = proj?.name ?? shortPathSegment(activeCwd());
    const projShort = shortPathSegment(proj?.cwd ?? activeCwd());

    const q = accountQuota();
    const quotaLabel = isZh
      ? `账号 ${q.accountName} · 5h ${q.fiveHourRemainingPct}% · 7d ${q.sevenDayRemainingPct}%`
      : `${q.accountName} · 5h ${q.fiveHourRemainingPct}% · 7d ${q.sevenDayRemainingPct}%`;

    const allHosts = hosts();
    const onlineHosts = allHosts.filter((h) => h.online).length;
    const runningJobs = jobs().filter((j) => j.state === "running").length;
    const hpcLabel = isZh
      ? `HPC ${onlineHosts}/${allHosts.length || 2} 在线 · ${runningJobs} 作业运行中`
      : `HPC ${onlineHosts}/${allHosts.length || 2} online · ${runningJobs} running`;

    const fbOn = fastBrainEnabled();
    const fbLabel = fbOn
      ? (isZh ? `快脑 ON · ${fastBrainLatencyMs()}ms` : `Fast-Brain ON · ${fastBrainLatencyMs()}ms`)
      : (isZh ? "快脑 OFF" : "Fast-Brain OFF");

    const hostSlots: StatusBarItem[] = [
      {
        id: "driver",
        align: "left",
        label: connLabel,
        tone: connTone,
        onPress: () => openSettings("sync"),
        testID: "statusbar-driver",
      },
      {
        id: "project",
        align: "left",
        label: projLabel,
        detail: `(${projShort})`,
        tone: "neutral",
        onPress: () => setRoute("projects"),
        testID: "statusbar-project",
      },
      {
        id: "quota",
        align: "left",
        label: quotaLabel,
        tone: "neutral",
        testID: "statusbar-quota",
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
        tone: fbOn ? "ok" : "neutral",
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

    return [...hostSlots, ...extensionStatusItems()];
  };

  const commandActions: CommandPaletteActions = {
    onNavigateScreen: (screen: ScreenId) => setRoute(screen),
    onNewSession: () => void createNewSession(),
    onSelectBot: (botId: InsectId) => activeBot.set(botId),
    onOpenOps: (tab?: OpsTabId) => openSquadron(tab),
    onOpenSettings: () => setRoute("settings"),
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
    projects,
    hosts,
    jobs,
    activeSessionId,
    activeBot,
    activeCwd,
    activeProject,
    models,
    selectedModelId,
    activeModelLabel,
    workspaceFiles,
    contextUsage,
    stageSummary,
    memoryItems,
    memoryProposals,
    knowledgeDiffText,
    fastBrainEnabled,
    fastBrainLatencyMs,
    accountQuota,
    submittingHome,
    sidebarOpen,
    inspectorOpen,
    previewArtifact,
    customInspector,
    squadronTab,
    settingsTab,
    memoryRevision,
    squadronRevision,
    commandOpen,
    stressTrigger,
    lastPerfMetrics,
    statusBarItems,
    commandActions,

    // Actions
    setRoute,
    openConversation,
    openSession,
    openSquadron,
    openSettings,
    createNewSession,
    createSessionInProject,
    selectProjectCwd,
    selectProject,
    forkFromMessage,
    submitFromHome,
    archiveSession,
    selectModel,
    handleModelsChanged,
    setFastBrainEnabled,
    citeKnowledgeInConversation,
    askDroneAboutPaper,
    saveMemoryItem,
    resolveMemoryProposal,
    openFilePreview,
    openAttachmentPreview,
    closeArtifactPreview,
    openBotDocEditor,
    saveBotDoc,
    openJobLogInspector,
    openSkillPreview,
    closeCustomInspector,
    openCommandPalette: () => commandOpen.set(true),
    closeCommandPalette: () => commandOpen.set(false),
    toggleCommandPalette: () => commandOpen.update((v) => !v),
    switchDriver,
    fallbackToMock,
    dismissDriverBanner: () => driverBanner.set(null),
    runStressTest,
    applyLanguage,
    toggleLanguage,
    dispose,
  };
}

export type DroneAppController = ReturnType<typeof createDroneApp>;
