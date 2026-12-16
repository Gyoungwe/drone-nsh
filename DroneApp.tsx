import { computed, signal, effect, keymap, View, windowSize } from "nsh";
import {
  ArtifactPreviewSlot,
  BotDocEditorSlot,
  createDroneApp,
  JobLogPreviewSlot,
  KeepAliveSlot,
  registerDesktopChrome,
  SkillPreviewSlot,
} from "./src/app";
import { createWave2Linkage } from "./src/app/wave2-linkage";
import { registerDesktopIntegration } from "./src/app/desktop-integration";
import {
  closeAllTearOffWindows,
  openTearOffWindow,
  registerLiteratureTearOffListener,
  TearOffWindowsHost,
} from "./src/app/TearOffWindowsHost";
import { QuickCaptureWindow } from "./src/screens/quick-capture/QuickCaptureWindow";
import { language } from "./src/i18n";
import { InlineBanner, V2Button } from "./src/primitives";
import { droneToast, ToastHost } from "./src/primitives/ToastHost";
import { CommandPalette } from "./src/screens/command";
import { ConversationScreen } from "./src/screens/conversation";
import { HomeScreen } from "./src/screens/home";
import { KnowledgeScreen } from "./src/screens/knowledge";
import { LiteratureScreen } from "./src/screens/literature";
import {
  MOBILE_VIEWPORT_MAX_WIDTH,
  MobileAppShell,
  MobilePreviewModal,
} from "./src/screens/mobile";
import { SquadronScheduleScreen } from "./src/screens/ops";
import { ProjectsScreen } from "./src/screens/projects";
import { ExtensionsSettingsScreen } from "./src/screens/settings";
import { WorkbenchShell } from "./src/screens/shell";
import { EmbeddedTerminalPanel } from "./src/screens/terminal/EmbeddedTerminalPanel";
import { applyDroneTheme, palette, stepDroneFontSize } from "./src/theme";
import { isCompactWidth, PAGE } from "./src/theme/page";

applyDroneTheme();

export function DroneApp(config?: import("./src/client").DroneClientConfig) {
  const knowledgeInspector = signal<import("./src/screens/knowledge/notes").NoteContext | null>(null);
  const sidebarWidth = signal<number>(PAGE.sidebar);
  const inspectorWidth = signal<number>(PAGE.inspector);
  const app = createDroneApp(config);
  const knowledgeRailForced = signal(false);
  const mobilePreviewOpen = signal(false);
  const literatureRevision = signal(0);
  const terminalOpen = signal(false);
  const compactingContext = signal(false);
  const quickCaptureOpen = signal(false);
  const dockPanels = signal<ReadonlySet<import("./src/screens/shell/DockLayoutManager").DockPanelId>>(new Set(["stage"]));
  const dockPanelWidths = signal<Readonly<Partial<Record<import("./src/screens/shell/DockLayoutManager").DockPanelId, number>>>>({});
  const syncDockPanels = (panels: readonly import("./src/screens/shell/DockLayoutManager").DockPanelId[]) => {
    const prev = dockPanels();
    if (prev.size === panels.length && panels.every((p) => prev.has(p))) return;
    dockPanels.set(new Set(panels));
  };
  const dockHasLiterature = computed(() => dockPanels().has("literature") && app.route() !== "literature");
  const dockHasKnowledge = computed(() => dockPanels().has("knowledge") && app.route() !== "knowledge");
  const isPhoneViewport = () => windowSize().width <= MOBILE_VIEWPORT_MAX_WIDTH;

  const pendingProposalsCount = () =>
    app.memoryProposals().filter((p) => p.status === "pending").length +
    app.knowledgeProposals().filter((p) => p.status === "pending").length;

  const stageWidth = () => {
    const w = windowSize().width;
    if (isCompactWidth(w)) return w;
    const measuredStage = dockPanelWidths().stage;
    if (typeof measuredStage === "number" && measuredStage > 0) return measuredStage;
    return Math.max(0, w - (app.sidebarOpen() ? sidebarWidth() : 0) - inspectorWidth());
  };
  let prevPendingCount = 0;
  effect(() => {
    const count = pendingProposalsCount();
    if (prevPendingCount > 0 && count === 0) {
      knowledgeRailForced.set(false);
    }
    prevPendingCount = count;
  });

  effect(() => {
    if (app.route() !== "knowledge") {
      knowledgeRailForced.set(false);
      knowledgeInspector.set(null);
      app.knowledgeDiffText.set(null);
      app.clearProposalError();
    }
  });

  const desktopIntegration = registerDesktopIntegration({
    runningJobsCount: () => app.jobs().filter((j) => j.state === "running" || j.state === "queued").length,
    runningSessionsCount: () => app.sessions().filter((s) => s.running && !s.archived).length,
    onOpenSession: (id) => app.openSession(id),
    onOpenJob: (jobId) => {
      app.openSquadron("compute");
      const found = app.jobs().find((j) => j.id === jobId);
      if (found) {
        void app.client().ops.getJobLog(found.id)
          .then((log) => app.openJobLogInspector(found, log))
          .catch(() => app.openJobLogInspector(found, ""));
      }
    },
    onOpenNote: (relPath) => {
      app.knowledgeFocusPath.set(relPath);
      app.setRoute("knowledge");
    },
    onOpenPaper: () => app.setRoute("literature"),
    onNewResearch: () => {
      void app.createNewSession();
    },
    onToggleQuickCapture: () => quickCaptureOpen.update((v) => !v),
    onFallbackNotice: (title, body) =>
      droneToast.push({ title, description: body, tone: "info", durationMs: 3600 }),
  });

  effect(() => {
    const unsubEvents = app.client().events.subscribe((ev) => desktopIntegration.onBackendEvent(ev));
    return () => unsubEvents();
  });

  effect(() => {
    const unsubLitTearOff = registerLiteratureTearOffListener((paperId) => {
      openTearOffWindow({
        kind: "literature",
        title: language() === "zh" ? "文献独立阅读窗" : "Literature Reader Window",
        paperId,
      });
    });
    return () => {
      unsubLitTearOff();
      desktopIntegration.dispose();
      closeAllTearOffWindows();
      app.dispose();
    };
  });

  const setInspectorOpen = (open: boolean) => {
    if (!open) {
      if (!app.requestCloseCustomInspector()) {
        app.inspectorOpen.set(true);
        return;
      }
      app.closeArtifactPreview();
    }
    app.inspectorOpen.set(open);
    if (app.route() === "knowledge") knowledgeRailForced.set(open);
  };

  const handleCompactContext = () => {
    const sid = app.activeSessionId();
    if (!sid || compactingContext() || sid.startsWith("opt-")) return;
    const active = app.sessions().find((s) => s.id === sid);
    if (active?.running) return;
    compactingContext.set(true);
    const activeClient = app.client();
    void activeClient.sessions
      .send(sid, "/compact", [], { modelRef: app.selectedModelId() })
      .then(() => activeClient.sessions.contextUsage(sid).then((u) => app.syncContextUsage(sid, u)).catch(() => {}))
      .then(() => {
        droneToast.push({
          title: language() === "zh" ? "已发起上下文压缩" : "Context compaction started",
          tone: "info",
          durationMs: 2200,
        });
      })
      .catch(() => {
        droneToast.push({
          title: language() === "zh" ? "上下文压缩失败，请稍后重试" : "Failed to compact context",
          tone: "warn",
          durationMs: 2600,
        });
      })
      .finally(() => {
        compactingContext.set(false);
      });
  };

  const linkage = createWave2Linkage({
    client: app.client,
    activeSessionId: app.activeSessionId,
    route: app.route,
    setRoute: app.setRoute,
    setKnowledgeFocusPath: (p) => app.knowledgeFocusPath.set(p),
    setInspectorOpen,
    openFilePreview: app.openFilePreview,
    createNewSession: app.createNewSession,
  });

  // Register native desktop application menu & Dock menu (when supported)
  registerDesktopChrome({
    onNewSession: () => {
      void app.createNewSession();
    },
    onToggleCommandPalette: () => app.toggleCommandPalette(),
    onToggleSidebar: () => app.sidebarOpen.update((v) => !v),
    onToggleInspector: () => {
      if (app.route() === "settings" && !app.customInspector()) return;
      setInspectorOpen(!app.inspectorOpen());
    },
    onRouteChange: app.setRoute,
  });

  const notifyFontScale = (delta: -1 | 1 | 0) => {
    const next = stepDroneFontSize(delta);
    droneToast.push({
      id: "global-font-scale",
      title: language() === "zh" ? `全局字号：${next}px` : `Global font size: ${next}px`,
      tone: "info",
      durationMs: 1800,
    });
  };

  // Register native desktop/hardware-keyboard shortcuts (Quiet Paper Light, no dark-mode toggle)
  keymap.bind({
    "mod+k": () => app.toggleCommandPalette(),
    "mod+1": () => app.setRoute("home"),
    "mod+2": () => app.setRoute("projects"),
    "mod+3": () => app.setRoute("knowledge"),
    "mod+4": () => app.setRoute("literature"),
    "mod+5": () => app.setRoute("squadron"),
    "mod+,": () => app.setRoute("settings"),
    "mod+n": () => {
      void app.createNewSession();
    },
    "mod+=": () => notifyFontScale(1),
    "mod+-": () => notifyFontScale(-1),
    "mod+0": () => notifyFontScale(0),
  });

  const isZh = () => language() === "zh";
  const answeringTrust = signal(false);
  const trustFailed = signal(false);
  const answerTrust = async (decision: "deny" | "always") => {
    const request = app.trustRequests()[0];
    if (!request || answeringTrust()) return;
    answeringTrust.set(true);
    trustFailed.set(false);
    try {
      await app.client().ops.approveAction(request.requestId, decision);
    } catch {
      if (request === app.trustRequests()[0]) trustFailed.set(true);
    } finally {
      answeringTrust.set(false);
    }
  };

  const customInspectorTitle = () => undefined;

  const hasCustomInspector = computed(() => Boolean(app.customInspector()));

  const renderCustomInspectorSlot = () => (
    <View>
      <If when={app.customInspector()?.kind === "bot-doc"}>
        <BotDocEditorSlot
          bot={
            app.customInspector()?.kind === "bot-doc"
              ? (app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "bot-doc" }>).bot
              : ({ id: "bee", nameZh: "", nameEn: "", role: "", status: "idle", progressText: "", soulContent: "", memoryContent: "" })
          }
          kind={
            app.customInspector()?.kind === "bot-doc"
              ? (app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "bot-doc" }>).docKind
              : "soul"
          }
          requestSeq={
            app.customInspector()?.kind === "bot-doc"
              ? (app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "bot-doc" }>).requestSeq
              : 0
          }
          registerCloseGuard={app.registerBotDocGuard}
          onSave={app.saveBotDoc}
          onClose={app.closeCustomInspector}
        />
      </If>
      <If when={app.customInspector()?.kind === "job-log"}>
        <JobLogPreviewSlot
          job={(app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "job-log" }>).job}
          result={(app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "job-log" }>).result}
          logText={(app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "job-log" }>).logText}
          onClose={app.closeCustomInspector}
        />
      </If>
      <If when={app.customInspector()?.kind === "skill"}>
        <SkillPreviewSlot
          skill={(app.customInspector() as Extract<import("./src/app").CustomInspectorState, { kind: "skill" }>).skill}
          onClose={app.closeCustomInspector}
        />
      </If>
    </View>
  );

  return (
    <View
      testID="drone-app-root"
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        backgroundColor: palette().canvas,
      }}
    >
      <If when={app.backendIssue() !== null}>
        <View testID="backend-unavailable" accessibilityLiveRegion="polite"
          style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4, backgroundColor: palette().canvas }}>
          <InlineBanner tone="warn" title={isZh() ? "工作台后台未就绪" : "Workspace unavailable"}
            actions={
              <V2Button testID="backend-retry" variant="secondary" size="sm"
                disabled={app.connectionState() !== "disconnected"} onPress={app.reconnect}>
                {isZh() ? "重试" : "Retry"}
              </V2Button>
            }>
            {app.backendIssue() === "missing"
              ? (isZh() ? "缺少启动所需的文件，请检查安装是否完整。" : "Some required files are missing. Check the installation.")
              : app.backendIssue() === "timeout"
                ? (isZh() ? "启动时间过长，请稍后重试。" : "Startup took too long. Try again shortly.")
                : app.backendIssue() === "stopped"
                  ? (isZh() ? "后台意外停止，暂时无法更新研究数据。" : "The workspace stopped unexpectedly. Research data cannot be updated yet.")
                  : (isZh() ? "后台未能正常启动，请稍后重试。" : "The workspace could not start. Please try again.")}
          </InlineBanner>
        </View>
      </If>

      <If when={app.trustRequests().length > 0}>
        <InlineBanner tone="warn" testID="project-trust"
          title={trustFailed()
            ? (isZh() ? "未能保存选择，请重试" : "Could not save your choice. Try again.")
            : (isZh() ? "是否允许加载此项目的本地扩展和设置？" : "Allow this project’s local extensions and settings?")}
          actions={
            <View style={{ flexDirection: "row", gap: 6 }}>
              <V2Button testID="project-trust-deny" variant="secondary" size="sm"
                disabled={answeringTrust()} onPress={() => void answerTrust("deny")}>
                {isZh() ? "不信任" : "Do not trust"}
              </V2Button>
              <V2Button testID="project-trust-always" variant="ghost" size="sm"
                disabled={answeringTrust()} onPress={() => void answerTrust("always")}>
                {isZh() ? "始终信任" : "Always trust"}
              </V2Button>
            </View>
          }>
          {app.trustRequests()[0]?.subject ?? ""}
        </InlineBanner>
      </If>

      {/* Native Narrow / iPhone 16 Pro Mobile Mode */}
      <If when={isPhoneViewport()}>
        <MobileAppShell
          testID="drone-mobile-shell"
          client={app.client()}
          sessions={app.sessions()}
          projects={app.projects()}
          activeSessionId={app.activeSessionId()}
          activeCwd={app.activeCwd()}
          models={app.models()}
          selectedModelId={app.selectedModelId()}
          memoryProposals={app.memoryProposals()}
          knowledgeProposals={app.knowledgeProposals()}
          onSelectSession={app.openSession}
          onNewSession={app.createNewSession}
          onNewSessionInProject={app.createNewSessionInProject}
          onSelectModel={app.selectModel}
          onResolveMemoryProposal={app.resolveMemoryProposal}
          onResolveKnowledgeProposal={app.resolveKnowledgeProposal}
          displayCwd={app.displayCwd}
        />
      </If>

      {/* Unified Coplanar Paper & Ink Workbench Shell + 7 Native Views + Global StatusBar */}
      <If when={!isPhoneViewport()}>
      <WorkbenchShell
        testID="drone-workbench-shell"
        route={app.route()}
        onRouteChange={app.setRoute}
        sessions={app.sessions().map(s => ({ ...s, cwd: app.displayCwd(s.cwd) }))}
        activeSessionId={app.activeSessionId()}
        activeProjectName={app.activeProject()?.name}
        onNewSession={() => {
          void app.createNewSession();
        }}
        onNewSessionInProject={(cwd) => {
          void app.createNewSessionInProject(cwd);
        }}
        onSelectSession={app.openSession}
        onArchiveSession={(id) => {
          void app.archiveSession(id);
        }}
        onRenameSession={(id, title) => {
          void app.renameSession(id, title);
        }}
        onDeleteSession={(id) => {
          void app.deleteSession(id);
        }}
        onMoveSessionToProject={(id, targetCwd) => {
          void app.moveSessionToProject(id, targetCwd);
        }}
        onRenameProject={(projectId, name) => {
          void app.renameProject(projectId, name);
        }}
        onOpenProjectSpace={app.openProjectSpace}
        onNewProject={() => app.setRoute("projects")}
        workspaceFiles={app.workspaceFiles()}
        workspacePath={app.displayCwd(app.activeCwd())}
        onSelectFile={app.openFilePreview}
        onListSubdir={app.listWorkspaceSubdir}
        onSidebarWidthChange={(w) => sidebarWidth.set(w)}
        onInspectorWidthChange={(w) => inspectorWidth.set(w)}
        contextUsage={app.contextUsage()}
        stageSummary={app.stageSummary()}
        todos={app.todos()}
        onMentionFile={linkage.handleMentionFile}
        onCompactContext={app.activeSessionId() ? handleCompactContext : undefined}
        compactingContext={compactingContext()}
        linkedNotes={linkage.linkedNotes()}
        matchedMemories={app.memoryItems()}
        linkedPapers={linkage.linkedPapers()}
        onSelectLink={linkage.handleSelectInspectorLink}
        computeHosts={app.hosts()}
        computeJobs={app.jobs()}
        onSendJobToAssistant={linkage.handleSendJobToAssistant}
        showLegacyMemory={false}
        noteContext={knowledgeInspector()}
        knowledgeDiffText={app.knowledgeDiffText()}
        memoryProposals={app.memoryProposals()}
        onResolveMemoryProposal={app.resolveMemoryProposal}
        knowledgeProposals={app.knowledgeProposals()}
        onPreviewKnowledgeProposal={app.previewKnowledgeProposal}
        onResolveKnowledgeProposal={app.resolveKnowledgeProposal}
        proposalError={app.proposalError()}
        onClearProposalError={app.clearProposalError}
        projects={app.projects()}
        activeProjectCwd={app.activeCwd()}
        previewArtifact={app.previewArtifact()}
        artifactPreviewSlot={
          app.previewArtifact() ? (
            <ArtifactPreviewSlot
              artifact={app.previewArtifact()!}
              onClose={app.closeArtifactPreview}
            />
          ) : undefined
        }
        onCloseArtifactPreview={app.closeArtifactPreview}
        hasCustomInspector={hasCustomInspector()}
        customInspectorSlot={hasCustomInspector() ? renderCustomInspectorSlot() : undefined}
        customInspectorTitle={customInspectorTitle()}
        sidebarOpen={app.sidebarOpen()}
        onSidebarOpenChange={(open) => app.sidebarOpen.set(open)}
        inspectorOpen={
          app.inspectorOpen() &&
          (app.route() !== "settings" || Boolean(app.customInspector())) &&
          (app.route() !== "knowledge" ||
            pendingProposalsCount() > 0 ||
            knowledgeRailForced() ||
            Boolean(app.proposalError()))
        }
        onInspectorOpenChange={setInspectorOpen}
        terminalOpen={terminalOpen()}
        onTerminalOpenChange={(open) => terminalOpen.set(open)}
        onDockPanelsChange={syncDockPanels}
        onDockPanelWidthsChange={(widths) => dockPanelWidths.set(widths)}
        literatureDockSlot={
          dockHasLiterature() ? (
            <LiteratureScreen
              testID="dock-screen-literature"
              active={dockHasLiterature()}
              onCatalogChanged={() => literatureRevision.update((n) => n + 1)}
              stageWidth={dockPanelWidths().literature ?? Math.max(520, Math.round(stageWidth() * 0.55))}
              client={app.client()}
              onAskDroneAboutPaper={linkage.handleAskDroneAboutPaper}
              onOpenInKnowledge={linkage.handleOpenKnowledgeNote}
              onNotify={linkage.handleLiteratureNotify}
            />
          ) : undefined
        }
        knowledgeDockSlot={
          dockHasKnowledge() ? (
            <KnowledgeScreen
              testID="dock-screen-knowledge"
              active={dockHasKnowledge()}
              stageWidth={dockPanelWidths().knowledge ?? Math.max(420, Math.round(stageWidth() * 0.45))}
              pendingCount={pendingProposalsCount()}
              onShowPending={() => {
                knowledgeRailForced.set(true);
                app.inspectorOpen.set(true);
              }}
              onInspectorChange={(context) => knowledgeInspector.set(context)}
              client={app.client()}
              memoryRevision={app.memoryRevision()}
              knowledgeRevision={app.knowledgeRevision()}
              knowledgeFocusPath={app.knowledgeFocusPath()}
              onOpenInConversation={app.citeKnowledgeInConversation}
              onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)}
            />
          ) : undefined
        }
        terminalDockSlot={
          terminalOpen() ? (
            <EmbeddedTerminalPanel
              activeCwd={app.activeCwd()}
              computeHosts={app.hosts()}
              onSendOutputToChat={linkage.handleTerminalTroubleshoot}
              onHideDock={() => terminalOpen.set(false)}
            />
          ) : undefined
        }
        onOpenCommandPalette={app.openCommandPalette}
        onTearOutPanel={(panel, pos) => {
          if (panel === "stage") return;
          const zh = language() === "zh";
          const notePath = panel === "knowledge" ? (app.knowledgeFocusPath() ?? knowledgeInspector()?.path) : undefined;
          const title =
            panel === "literature"
              ? (zh ? "文献独立阅读窗" : "Literature Window")
              : panel === "knowledge"
                ? (notePath || (zh ? "知识笔记独立窗" : "Knowledge Window"))
                : panel === "terminal"
                  ? (zh ? "独立终端窗口" : "Terminal Window")
                  : (zh ? "独立检查器窗口" : "Inspector Window");
          openTearOffWindow({ kind: panel, title, notePath, position: pos });
        }}
        statusBarItems={app.statusBarItems()}
      >
        <View style={{ flex: 1, minHeight: 0 }}>
          <KeepAliveSlot testID="keepalive-home" active={app.route() === "home"}>
            <HomeScreen
              client={app.client()}
              testID="screen-home"
              active={app.route() === "home"}
              literatureRevision={literatureRevision()}
              project={app.activeProject()?.name}
              projects={app.projects()}
              selectedProjectId={app.activeProject()?.id ?? null}
              onSelectProject={app.selectHomeProject}
              workspaceFiles={app.workspaceFiles()}
              selectedBot={app.activeBot()}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              models={app.models()}
              selectedModelId={app.selectedModelId()}
              onSelectModel={app.selectModel}
              onSubmitPrompt={app.submitFromHome}
              recentSessions={app.sessions()}
              onOpenSession={app.openSession}
              pendingProposalsCount={pendingProposalsCount()}
              onOpenKnowledge={() => app.setRoute("knowledge")}
              onOpenLiterature={() => app.setRoute("literature")}
              submitting={app.submittingHome()}
            />
          </KeepAliveSlot>

          <KeepAliveSlot testID="keepalive-projects" active={app.route() === "projects"}>
            <ProjectsScreen
              testID="screen-projects"
              client={app.client()}
              projects={app.projects()}
              activeCwd={app.activeCwd()}
              sessions={app.sessions()}
              stageWidth={stageWidth()}
              onProjectsChange={(next) => app.projects.set(next)}
              onSelectProjectCwd={app.selectProjectCwd}
              onSelectProject={app.selectProject}
              onOpenSession={app.openSession}
              onCreateSessionInProject={app.createSessionInProject}
            />
          </KeepAliveSlot>

          <KeepAliveSlot
            testID="keepalive-conversation"
            active={app.route() === "conversation"}
            canMount={Boolean(app.activeSessionId())}
          >
            <ConversationScreen
              takeFirstTurn={app.takeFirstTurn}
              testID="screen-conversation"
              active={app.route() === "conversation"}
              client={app.client()}
              sessionId={app.activeSessionId() ?? ""}
              project={app.activeProject()?.name}
              workspacePath={app.displayCwd(app.activeCwd())}
              computeHost={app.hosts().find((h) => h.online)?.label}
              todoDone={app.todos().filter((t) => t.done).length}
              todoTotal={app.todos().length}
              optimisticEntry={app.optimisticEntry(app.activeSessionId())}
              onRetryOptimistic={app.retryOptimisticSession}
              pendingQuote={linkage.pendingQuote()}
              workspaceFiles={app.workspaceFiles()}
              selectedBot={app.activeBot()}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              models={app.models()}
              selectedModelId={app.selectedModelId()}
              onSelectModel={app.selectModel}
              onForkMessage={app.forkFromMessage}
              onOpenAttachment={app.openAttachmentPreview}
              onContextUsageChange={(usage) => {
                const sid = app.activeSessionId();
                if (sid) app.syncContextUsage(sid, usage);
              }}
              onTodosChange={(items) => {
                const sid = app.activeSessionId();
                if (sid) app.syncSessionTodos(sid, items);
              }}
            />
          </KeepAliveSlot>

          <KeepAliveSlot testID="keepalive-knowledge" active={app.route() === "knowledge"}>
            <KnowledgeScreen
              testID="screen-knowledge"
              active={app.route() === "knowledge"}
              stageWidth={stageWidth()}
              registerNoteGuard={app.registerNoteGuard}
              pendingCount={pendingProposalsCount()}
              onShowPending={() => {
                knowledgeRailForced.set(true);
                app.inspectorOpen.set(true);
              }}
              onInspectorChange={(context) => knowledgeInspector.set(context)}
              client={app.client()}
              memoryRevision={app.memoryRevision()}
              knowledgeRevision={app.knowledgeRevision()}
              knowledgeFocusPath={app.knowledgeFocusPath()}
              onOpenInConversation={app.citeKnowledgeInConversation}
              onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)}
            />
          </KeepAliveSlot>

          <KeepAliveSlot testID="keepalive-literature" active={app.route() === "literature"}>
            <LiteratureScreen
              testID="screen-literature"
              active={app.route() === "literature"}
              onCatalogChanged={() => literatureRevision.update((n) => n + 1)}
              stageWidth={stageWidth()}
              client={app.client()}
              onAskDroneAboutPaper={linkage.handleAskDroneAboutPaper}
              onOpenInKnowledge={linkage.handleOpenKnowledgeNote}
              onNotify={linkage.handleLiteratureNotify}
            />
          </KeepAliveSlot>

          <KeepAliveSlot testID="keepalive-squadron" active={app.route() === "squadron"}>
            <SquadronScheduleScreen
              testID="screen-squadron"
              models={app.models()}
              client={app.client()}
              stageWidth={stageWidth()}
              activeTab={app.squadronTab()}
              onTabChange={(tab) => {
                if (tab !== app.squadronTab() && app.botDocClosingBlocked()) return;
                app.squadronTab.set(tab);
              }}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              onChatWithBot={app.chatWithBot}
              onEditBotDoc={app.openBotDocEditor}
              onInspectJobLog={app.openJobLogInspector}
              revision={app.squadronRevision()}
            />
          </KeepAliveSlot>

          <KeepAliveSlot testID="keepalive-settings" active={app.route() === "settings"}>
            <ExtensionsSettingsScreen
              testID="screen-settings"
              active={app.route() === "settings"}
              stageWidth={stageWidth()}
              client={app.client()}
              connectionState={app.connectionState()}
              activeTab={app.settingsTab()}
              onTabChange={(tab) => {
                if (tab !== "skills" && tab !== "extensions") {
                  app.closeCustomInspector();
                }
                app.settingsTab.set(tab);
              }}
              onFastBrainChange={app.updateAssistance}
              onDefaultModelChange={app.selectModel}
              onModelsChanged={app.handleModelsChanged}
              onPreviewSkill={app.openSkillPreview}
              onOpenMobilePreview={() => mobilePreviewOpen.set(true)}
              activeProjectCwd={app.activeCwd()}
            />
          </KeepAliveSlot>
        </View>
      </WorkbenchShell>

      {/* Global Centered Object-Level CommandPalette (Soft Light Glass / Warm Alabaster) */}
      <CommandPalette
        testID="global-command-palette"
        open={app.commandOpen()}
        onClose={app.closeCommandPalette}
        actions={app.commandActions}
        activeScreen={app.route()}
        activeBotId={app.activeBot()}
        client={app.client()}
        sessions={app.sessions()}
        projects={app.projects()}
        workspaceFiles={app.workspaceFiles()}
        activeCwd={app.activeCwd()}
        assetActions={{
          onSelectSession: app.openSession,
          onOpenProject: app.openProjectSpace,
          onOpenNote: (path) => {
            app.knowledgeFocusPath.set(path);
            app.setRoute("knowledge");
          },
          onOpenPaper: () => app.setRoute("literature"),
          onOpenScript: (path, name) => app.openFilePreview({ name, path, kind: "file" }),
          onOpenJob: () => app.openSquadron("compute"),
          onCiteEntity: linkage.handleCommandCite,
          onOpenRightSplit: linkage.handleCommandRightSplit,
        }}
      />

      {/* Desktop iPhone 16 Pro (393×852) Live Interactive Mobile Preview Modal */}
      <MobilePreviewModal
        open={mobilePreviewOpen()}
        onClose={() => mobilePreviewOpen.set(false)}
        client={app.client()}
        sessions={app.sessions()}
        projects={app.projects()}
        activeSessionId={app.activeSessionId()}
        activeCwd={app.activeCwd()}
        models={app.models()}
        selectedModelId={app.selectedModelId()}
        memoryProposals={app.memoryProposals()}
        knowledgeProposals={app.knowledgeProposals()}
        onSelectSession={app.openSession}
        onNewSession={app.createNewSession}
        onNewSessionInProject={app.createNewSessionInProject}
        onSelectModel={app.selectModel}
        onResolveMemoryProposal={app.resolveMemoryProposal}
        onResolveKnowledgeProposal={app.resolveKnowledgeProposal}
        displayCwd={app.displayCwd}
      />
      </If>

      {/* Global Quick Capture Floating Window (Opt+Space) */}
      <QuickCaptureWindow
        open={quickCaptureOpen()}
        client={app.client()}
        activeProjectName={app.activeProject()?.name}
        onClose={() => quickCaptureOpen.set(false)}
        onSavedToKnowledge={(notePath) => {
          app.knowledgeRevision.update((n) => n + 1);
          app.knowledgeFocusPath.set(notePath);
        }}
        onAskInBackground={async (prompt) => {
          await app.createNewSession({
            title: prompt.length > 42 ? `${prompt.slice(0, 42)}…` : prompt,
            initialPrompt: prompt,
          });
        }}
        onFocusMainWindow={() => {
          app.setRoute("conversation");
        }}
      />

      {/* Multi-<Window> Tear-Off Host (shares DroneClient & theme; 0 idle WebViews at rest) */}
      <TearOffWindowsHost
        client={app.client()}
        onAnnotationsChanged={() => literatureRevision.update((n) => n + 1)}
        onNoteSaved={() => app.knowledgeRevision.update((n) => n + 1)}
      />

      {/* Global Bottom-Right Notification Stack (max 3, surfaceProps("floating")) */}
      <ToastHost testID="drone-global-toast-host" />
    </View>
  );
}
