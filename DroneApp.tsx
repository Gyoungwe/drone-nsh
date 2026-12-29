import { computed, signal, effect, keymap, platform, View, windowSize } from "nsh";
import { createDroneApp, registerDesktopChrome } from "./src/app";
import { renderWiredArtifactPreviewSlot, sessionRecentArtifactsFor } from "./src/app/i576-inspector-wiring";
import { registerDesktopIntegration } from "./src/app/desktop-integration";
import { GlobalUpdatesHost, openGlobalUpdateModal } from "./src/app/GlobalUpdatesHost";
import { focusStageRoute, isFocusedDockConversation, openSessionInDockOrRoute, registerDroneDockPanels } from "./src/app/DockPanelRegistry";
import { inspectorTargetSessionId, runCompactContextForInspector } from "./src/app/session-focus-helpers";
import { createAppSwarmActions } from "./src/app/inspector-routing";
import { CustomInspectorSlotHost, DroneAppMainStage, DroneAppStatusBanners } from "./src/app/DroneAppMainStage";
import { createMemoryLifecycleWiring } from "./src/app/memory-lifecycle-wiring";
import { closeAllTearOffWindows, openTearOffWindow, registerLiteratureTearOffListener, TearOffWindowsHost } from "./src/app/TearOffWindowsHost";
import { UnsavedCloseDialog } from "./src/app/UnsavedCloseDialog";
import { useDroneWindowRouting } from "./src/app/use-drone-window-routing";
import { createWave2Linkage } from "./src/app/wave2-linkage";
import { language } from "./src/i18n";
import { installScrollAreaTheme } from "./src/primitives/ScrollArea";
import { droneToast, ToastHost } from "./src/primitives/ToastHost";
import { CommandPalette } from "./src/screens/command";
import { KnowledgeScreen } from "./src/screens/knowledge";
import { LiteratureScreen } from "./src/screens/literature";
import { MobileAppShell, MobilePreviewModal } from "./src/screens/mobile";
import { QuickCaptureWindow } from "./src/screens/quick-capture/QuickCaptureWindow";
import { WorkbenchShell } from "./src/screens/shell";
import { runWorkbenchCommand, WORKBENCH_SHORTCUTS as KEYS } from "./src/screens/shell/workbench-commands";
import { EmbeddedTerminalPanel } from "./src/screens/terminal/EmbeddedTerminalPanel";
import { terminalControllerRegistry } from "./src/screens/terminal/terminal-controller-registry";
import { applyDroneTheme, isCompactWindow, isExpandedOrLarger, isMediumWindow, palette, SPLIT_PANE_GEOMETRY, stepDroneFontSize } from "./src/theme";
import { PAGE } from "./src/theme/page";

applyDroneTheme(); installScrollAreaTheme();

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
  const isPhoneViewport = () => platform?.os === "ios" && isCompactWindow(windowSize().width);

  const pendingProposalsCount = () =>
    app.memoryProposals().filter((p) => !p.status || p.status === "pending").length +
    app.knowledgeProposals().filter((p) => !p.status || p.status === "pending").length;

  const stageWidth = () => {
    const w = windowSize().width;
    if (isCompactWindow(w)) return w;
    if (isMediumWindow(w)) return Math.max(0, w - SPLIT_PANE_GEOMETRY.sidebar.rail - 24);
    const measuredStage = dockPanelWidths().stage;
    if (typeof measuredStage === "number" && measuredStage > 0) return measuredStage;
    return Math.max(0, w - (app.sidebarOpen() ? sidebarWidth() : 0) - inspectorWidth());
  };

  let prevPendingCount = 0;
  effect(() => {
    const count = pendingProposalsCount();
    if (prevPendingCount > 0 && count === 0) knowledgeRailForced.set(false);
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

  const windowRouting = useDroneWindowRouting({
    openSessionInMain: (id) => openSessionInDockOrRoute(app, id, !isExpandedOrLarger(windowSize().width)),
    openNoteInMain: (relPath) => { if (relPath) app.knowledgeFocusPath.set(relPath); focusStageRoute(app, "knowledge", !isExpandedOrLarger(windowSize().width)); },
    onFocusNoteInMainDock: (relPath) => { if (relPath) app.knowledgeFocusPath.set(relPath); },
    openPaperInMain: () => focusStageRoute(app, "literature", !isExpandedOrLarger(windowSize().width)),
    openTerminalInMain: () => terminalOpen.set(true),
    onSelectInspectorLinkFallback: linkage.handleSelectInspectorLink,
    onRefreshLiterature: () => literatureRevision.update((n) => n + 1),
    onRefreshKnowledge: () => app.knowledgeRevision.update((n) => n + 1),
  });

  const desktopIntegration = registerDesktopIntegration({
    runningJobsCount: () => app.jobs().filter((j) => j.state === "running" || j.state === "queued").length,
    runningSessionsCount: () => app.sessions().filter((s) => s.running && !s.archived).length,
    onOpenSession: (id) => { windowRouting.revealSession(id); },
    onOpenJob: (jobId) => {
      app.openSquadron("compute");
      app.inspectJobById(jobId);
    },
    onOpenNote: (relPath) => { windowRouting.revealNote(relPath); },
    onOpenPaper: (paperId) => { windowRouting.revealPaper(paperId); },
    onNewResearch: () => { void app.createNewSession(); },
    onToggleQuickCapture: () => quickCaptureOpen.update((v) => !v),
    onOpenUpdate: openGlobalUpdateModal,
    shouldFocusMainForLink: (link) =>
      !(link.kind === "paper" && windowRouting.isOwnedBySecondary("literature")) &&
      !(link.kind === "note" && windowRouting.isOwnedBySecondary("knowledge")) &&
      !(link.kind === "session" && windowRouting.isOwnedBySecondary(`session:${link.id}`)),
    onRequestQuit: () => windowRouting.requestMainCloseOrQuit("quit"),
    onFallbackNotice: (title, body) =>
      droneToast.push({ title, description: body, tone: "info", durationMs: 3600 }),
  });

  const swarmActions = createAppSwarmActions({ app, isNarrow: () => !isExpandedOrLarger(windowSize().width) });
  const memoryWiring = createMemoryLifecycleWiring({
    lifecycle: app.memoryLifecycle, getClient: app.client, getKnowledgeProposals: app.knowledgeProposals,
    getReviewingChangeSet: app.knowledgeChangeSetOpen,
    setReviewingChangeSet: (open) => { app.knowledgeChangeSetOpen.set(open); if (open) knowledgeRailForced.set(false); },
    getRequestedTab: app.knowledgeRequestedTab, setRequestedTab: (tab) => app.knowledgeRequestedTab.set(tab),
    onOpenKnowledgeRoute: () => focusStageRoute(app, "knowledge", !isExpandedOrLarger(windowSize().width)),
    onOpenNoteInKnowledge: (p) => { windowRouting.revealNote(p); },
    onPreviewKnowledgeProposal: app.previewKnowledgeProposal, onResolveKnowledgeProposal: app.resolveKnowledgeProposal,
    onRefreshMemory: () => app.memoryRevision.update((n) => n + 1), onRefreshKnowledge: () => app.knowledgeRevision.update((n) => n + 1),
    onKnowledgeProposalsResolved: (resolved) => {
      if (resolved.length > 0) {
        const statusById = new Map(resolved.map((r) => [r.id, r.status]));
        app.knowledgeProposals.update((list) => list.map((p) => (statusById.has(p.id) ? { ...p, status: statusById.get(p.id)! } : p)));
      }
      void app.refreshKnowledgeProposals();
    },
  });
  effect(() => app.client().events.subscribe((ev) => desktopIntegration.onBackendEvent(ev)));
  const unregisterDockPanels = registerDroneDockPanels({ app, linkage, memoryWiring, stageWidth, literatureRevision, pendingProposalsCount, onRevealSession: (id) => { app.focusSession(id); windowRouting.revealSession(id); }, onOpenNoteInKnowledge: (p) => { windowRouting.revealNote(p); }, onBumpLiteratureRevision: () => literatureRevision.update((n) => n + 1), onLaunchSwarm: swarmActions.launchSwarm });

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
      unregisterDockPanels();
      desktopIntegration.dispose();
      closeAllTearOffWindows();
      terminalControllerRegistry.disposeAll();
      app.dispose();
    };
  });

  const handleCompactContext = () => {
    void runCompactContextForInspector({
      focusedSessionId: app.focusedSessionId(), activeSessionId: app.activeSessionId(), sessions: app.sessions(),
      isCompacting: compactingContext, setCompacting: (v) => compactingContext.set(v), client: app.client(),
      modelRef: app.selectedModelId(), syncContextUsage: app.syncContextUsage,
      onStarted: () => droneToast.push({ title: language() === "zh" ? "已发起上下文压缩" : "Context compaction started", tone: "info", durationMs: 2200 }),
      onFailed: () => droneToast.push({ title: language() === "zh" ? "上下文压缩失败，请稍后重试" : "Failed to compact context", tone: "warn", durationMs: 2600 }),
    });
  };

  registerDesktopChrome({
    onNewSession: () => { void app.createNewSession(); },
    onToggleCommandPalette: () => app.toggleCommandPalette(),
    onToggleSidebar: () => app.sidebarOpen.update((v) => !v),
    onToggleInspector: () => {
      if (app.route() === "settings" && !app.customInspector() && !isFocusedDockConversation(app)) return;
      setInspectorOpen(!app.inspectorOpen());
    },
    onToggleTerminal: () => { runWorkbenchCommand("terminal"); },
    onRouteChange: app.setRoute,
  });

  const notifyFontScale = (delta: -1 | 1 | 0) => {
    const next = stepDroneFontSize(delta);
    droneToast.push({ id: "global-font-scale", title: language() === "zh" ? `全局字号：${next}px` : `Global font size: ${next}px`, tone: "info", durationMs: 1800 });
  };

  keymap.bind({
    [KEYS.commandPalette]: () => app.toggleCommandPalette(),
    [KEYS.home]: () => app.setRoute("home"),
    [KEYS.projects]: () => app.setRoute("projects"),
    [KEYS.knowledge]: () => app.setRoute("knowledge"),
    [KEYS.literature]: () => app.setRoute("literature"),
    [KEYS.squadron]: () => app.setRoute("squadron"),
    [KEYS.resources]: () => app.setRoute("resources"),
    [KEYS.settings]: () => app.setRoute("settings"),
    [KEYS.newSession]: () => { void app.createNewSession(); },
    "mod+=": () => notifyFontScale(1),
    "mod+-": () => notifyFontScale(-1),
    "mod+0": () => notifyFontScale(0),
  });

  const hasCustomInspector = computed(() => Boolean(app.customInspector()));
  return (
    <View testID="drone-app-root" style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
      <DroneAppStatusBanners app={app} />
      <If when={isPhoneViewport()}>
        <MobileAppShell
          testID="drone-mobile-shell" client={app.client()} sessions={app.sessions()} projects={app.projects()}
          activeSessionId={app.activeSessionId()} activeCwd={app.activeCwd()} models={app.models()}
          selectedModelId={app.selectedModelId()} memoryProposals={app.memoryProposals()}
          knowledgeProposals={app.knowledgeProposals()} onSelectSession={app.openSession}
          onNewSession={app.createNewSession} onNewSessionInProject={app.createNewSessionInProject}
          onSelectModel={app.selectModel} onResolveMemoryProposal={app.resolveMemoryProposal}
          onResolveKnowledgeProposal={app.resolveKnowledgeProposal} displayCwd={app.displayCwd}
        />
      </If>

      <If when={!isPhoneViewport()}>
        <WorkbenchShell
          testID="drone-workbench-shell" route={app.route()} onRouteChange={app.setRoute}
          sessions={app.sessions().map((s) => ({ ...s, cwd: app.displayCwd(s.cwd) }))}
          activeSessionId={app.activeSessionId()} focusedSessionId={app.focusedSessionId()} activeProjectName={app.activeProject()?.name}
          onNewSession={() => { void app.createNewSession(); }}
          onNewSessionInProject={(cwd) => { void app.createNewSessionInProject(cwd); }}
          onSelectSession={(id) => { app.focusSession(id); windowRouting.revealSession(id); }}
          onSelectSessionTab={(id) => { const ok = app.openSession(id, { keepRoute: app.route() !== "conversation" }); if (ok) app.focusSession(id); return ok; }}
          onFocusDockSession={app.focusSession} onClearFocusedSession={() => app.focusSession(null)}
          onArchiveSession={(id) => { void app.archiveSession(id); }}
          onRenameSession={(id, title) => { void app.renameSession(id, title); }}
          onDeleteSession={(id) => { void app.deleteSession(id); }}
          onMoveSessionToProject={(id, targetCwd) => { void app.moveSessionToProject(id, targetCwd); }}
          onRenameProject={(projectId, name) => { void app.renameProject(projectId, name); }}
          onOpenProjectSpace={app.openProjectSpace} onNewProject={() => app.setRoute("projects")}
          workspaceFiles={app.workspaceFiles()} workspacePath={app.displayCwd(app.activeCwd())}
          recentArtifacts={sessionRecentArtifactsFor(inspectorTargetSessionId(app.focusedSessionId(), app.activeSessionId()), app.client(), app.activeCwd())}
          onSelectFile={app.openFilePreview} onListSubdir={app.listWorkspaceSubdir}
          onSidebarWidthChange={(w) => sidebarWidth.set(w)} onInspectorWidthChange={(w) => inspectorWidth.set(w)}
          contextUsage={app.contextUsage()} stageSummary={app.stageSummary()} todos={app.todos()}
          onMentionFile={linkage.handleMentionFile} client={app.client()}
          onCompactContext={inspectorTargetSessionId(app.focusedSessionId(), app.activeSessionId()) ? handleCompactContext : undefined}
          compactingContext={compactingContext()} linkedNotes={linkage.linkedNotes()}
          matchedMemories={app.memoryItems()} memoryItems={app.memoryItems()} linkedPapers={linkage.linkedPapers()}
          onSelectLink={windowRouting.revealInspectorLink}
          computeHosts={app.hosts()} computeJobs={app.jobs()} onOpenGlobalCompute={() => app.openSquadron("compute")} onRefreshCompute={app.refreshCompute}
          onSendJobToAssistant={linkage.handleSendJobToAssistant} showLegacyMemory={false}
          noteContext={knowledgeInspector()} knowledgeDiffText={app.knowledgeDiffText()}
          memoryProposals={app.memoryProposals()} onResolveMemoryProposal={app.memoryInspector.resolveMemoryProposal}
          memoryConflicts={app.memoryLifecycle.conflicts()} onResolveMemoryConflict={app.memoryLifecycle.resolveConflict}
          recentMemoryActivities={app.memoryLifecycle.activities()} onToggleMemoryLock={app.memoryLifecycle.toggleLock} onUndoMemoryActivity={memoryWiring.onUndoMemoryActivity} onOpenMemory={memoryWiring.openMemoryScreen}
          sessionAcceptedIds={app.memoryInspector.activeSessionAcceptedIds()} recentAcceptedMemories={app.memoryInspector.recentAcceptedMemories()} recentAcceptedScope={app.memoryInspector.recentAcceptedScope()} onRecentAcceptedScopeChange={app.memoryInspector.setRecentAcceptedScope}
          knowledgeProposals={app.knowledgeProposals()} knowledgeHistory={app.memoryLifecycle.knowledgeHistory()} onOpenChangeSetView={memoryWiring.openKnowledgeChangeSets} onOpenNote={(p) => { windowRouting.revealNote(p); }} onUndoKnowledgeProposal={memoryWiring.onUndoKnowledgeProposal} onPreviewKnowledgeProposal={app.previewKnowledgeProposal}
          onResolveKnowledgeProposal={app.resolveKnowledgeProposal} proposalError={app.proposalError()}
          onClearProposalError={app.clearProposalError} projects={app.projects()}
          activeProjectCwd={app.activeCwd()} previewArtifact={app.previewArtifact()}
          artifactPreviewSlot={renderWiredArtifactPreviewSlot({ app, linkage })}
          onCloseArtifactPreview={app.closeArtifactPreview} hasCustomInspector={hasCustomInspector()}
          customInspectorSlot={hasCustomInspector() ? <CustomInspectorSlotHost app={app} /> : undefined}
          sidebarOpen={app.sidebarOpen()} onSidebarOpenChange={(open) => app.sidebarOpen.set(open)}
          activeTab={app.inspectorTab()} onTabChange={(tab) => app.inspectorTab.set(tab)}
          onExpandSwarmSplit={swarmActions.expandSwarmSplit} onLaunchSwarm={swarmActions.launchSwarm}
          inspectorOpen={app.inspectorOpen() && (isFocusedDockConversation(app) || ((app.route() !== "settings" || Boolean(app.customInspector())) &&
            (app.route() !== "knowledge" || (!app.knowledgeChangeSetOpen() && memoryWiring.knowledge.getK3Proposals().length > 0) || knowledgeRailForced() || Boolean(app.proposalError()))))}
          onInspectorOpenChange={setInspectorOpen} terminalOpen={terminalOpen()}
          onTerminalOpenChange={(open) => terminalOpen.set(open)}
          onDockPanelsChange={syncDockPanels} onDockPanelWidthsChange={(widths) => dockPanelWidths.set(widths)}
          literatureDockSlot={dockHasLiterature() ? (
            <LiteratureScreen
              testID="dock-screen-literature" active={dockHasLiterature()}
              onCatalogChanged={() => literatureRevision.update((n) => n + 1)}
              stageWidth={dockPanelWidths().literature ?? Math.max(520, Math.round(stageWidth() * 0.55))}
              client={app.client()} projectCwd={app.activeCwd()} sessionId={app.activeSessionId()} onAskDroneAboutPaper={linkage.handleAskDroneAboutPaper}
              onOpenInKnowledge={(p) => { windowRouting.revealNote(p); }} onNotify={linkage.handleLiteratureNotify}
            />
          ) : undefined}
          knowledgeDockSlot={dockHasKnowledge() ? (
            <KnowledgeScreen
              testID="dock-screen-knowledge" active={dockHasKnowledge()} stageWidth={dockPanelWidths().knowledge ?? Math.max(420, Math.round(stageWidth() * 0.45))}
              pendingCount={pendingProposalsCount()} onShowPending={() => { knowledgeRailForced.set(true); app.inspectorOpen.set(true); }}
              onInspectorChange={(context) => knowledgeInspector.set(context)} client={app.client()} memoryRevision={app.memoryRevision()}
              knowledgeRevision={app.knowledgeRevision()} knowledgeFocusPath={app.knowledgeFocusPath()} onOpenInConversation={app.citeKnowledgeInConversation}
              onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)} lifecycle={memoryWiring.knowledge}
            />
          ) : undefined}
          terminalDockSlot={terminalOpen() ? (
            <EmbeddedTerminalPanel
              activeCwd={app.activeCwd()} computeHosts={app.hosts()}
              inlineStrip={false}
              onAllTabsClosed={() => terminalOpen.set(false)}
            />
          ) : undefined}
          onOpenCommandPalette={app.openCommandPalette}
          onTearOutPanel={(panel, pos) => {
            if (panel === "stage") return;
            const zh = language() === "zh";
            const notePath = panel === "knowledge" ? (app.knowledgeFocusPath() ?? knowledgeInspector()?.path) : undefined;
            const title = panel === "literature" ? (zh ? "文献独立阅读窗" : "Literature Window")
              : panel === "knowledge" ? (notePath || (zh ? "知识笔记独立窗" : "Knowledge Window"))
              : panel === "terminal" ? (zh ? "独立终端窗口" : "Terminal Window")
              : (zh ? "独立检查器窗口" : "Inspector Window");
            openTearOffWindow({ kind: panel, title, notePath, position: pos });
          }}
          statusBarItems={app.statusBarItems()}
        >
          <DroneAppMainStage
            app={app} linkage={linkage} stageWidth={stageWidth()} literatureRevision={literatureRevision()}
            pendingProposalsCount={pendingProposalsCount()}
            onBumpLiteratureRevision={() => literatureRevision.update((n) => n + 1)}
            onForceKnowledgeRail={() => { knowledgeRailForced.set(true); app.inspectorOpen.set(true); }}
            onKnowledgeInspectorChange={(context) => knowledgeInspector.set(context)}
            onOpenMobilePreview={() => mobilePreviewOpen.set(true)}
            onRevealSession={(id) => { windowRouting.revealSession(id); }}
            onRevealKnowledge={() => { windowRouting.revealNote(app.knowledgeFocusPath() ?? undefined); }}
            onRevealLiterature={() => { windowRouting.revealPaper(); }}
            onOpenNoteInKnowledge={(p) => { windowRouting.revealNote(p); }}
            pendingHomeDraft={swarmActions.pendingHomeDraft()} onLaunchSwarm={swarmActions.launchSwarm} memoryWiring={memoryWiring}
          />
        </WorkbenchShell>

        <CommandPalette
          testID="global-command-palette" open={app.commandOpen()} onClose={app.closeCommandPalette}
          actions={app.commandActions} activeScreen={app.route()} activeBotId={app.activeBot()}
          client={app.client()} sessions={app.sessions()} projects={app.projects()}
          workspaceFiles={app.workspaceFiles()} activeCwd={app.activeCwd()}
          assetActions={{
            onSelectSession: (id) => { windowRouting.revealSession(id); },
            onOpenProject: app.openProjectSpace,
            onOpenNote: (path) => { windowRouting.revealNote(path); },
            onOpenPaper: (paper) => { windowRouting.revealPaper(paper.id); },
            onOpenScript: (path, name) => app.openFilePreview({ name, path, kind: "file" }),
            onOpenJob: () => app.openSquadron("compute"),
            onCiteEntity: linkage.handleCommandCite,
            onOpenRightSplit: linkage.handleCommandRightSplit,
          }}
        />

        <MobilePreviewModal
          open={mobilePreviewOpen()} onClose={() => mobilePreviewOpen.set(false)}
          client={app.client()} sessions={app.sessions()} projects={app.projects()}
          activeSessionId={app.activeSessionId()} activeCwd={app.activeCwd()} models={app.models()}
          selectedModelId={app.selectedModelId()} memoryProposals={app.memoryProposals()}
          knowledgeProposals={app.knowledgeProposals()}
          onSelectModel={app.selectModel} onResolveMemoryProposal={app.resolveMemoryProposal}
          onResolveKnowledgeProposal={app.resolveKnowledgeProposal} displayCwd={app.displayCwd}
        />
      </If>

      <QuickCaptureWindow
        open={quickCaptureOpen()} client={app.client()} activeProjectName={app.activeProject()?.name}
        onClose={() => quickCaptureOpen.set(false)}
        onSavedToKnowledge={(notePath) => { app.knowledgeRevision.update((n) => n + 1); app.knowledgeFocusPath.set(notePath); }}
        onAskInBackground={async (prompt) => {
          await app.createNewSession({ title: prompt.length > 42 ? `${prompt.slice(0, 42)}…` : prompt, initialPrompt: prompt, background: true });
        }}
        onFocusMainWindow={() => app.setRoute("conversation")}
      />

      <TearOffWindowsHost
        client={app.client()} activeCwd={app.activeCwd()} computeHosts={app.hosts()}
        onAnnotationsChanged={() => literatureRevision.update((n) => n + 1)}
        onNoteSaved={() => app.knowledgeRevision.update((n) => n + 1)}
        onSendTerminalOutputToChat={linkage.handleTerminalTroubleshoot}
      />

      <If when={windowRouting.pendingQuitDirtyPanels().length > 0}>
        <UnsavedCloseDialog
          testID="app-quit-unsaved-dialog"
          open={true}
          scope="app"
          dirtyPanelLabels={windowRouting.pendingQuitDirtyLabels()}
          onSaveAndClose={windowRouting.handleQuitSaveAndClose}
          onDiscardAndClose={windowRouting.handleQuitDiscardAndClose}
          onCancel={windowRouting.handleQuitCancel}
        />
      </If>

      <GlobalUpdatesHost client={app.client()} connected={app.connectionState() === "connected"} notifyDesktop={desktopIntegration.notify} />
      <ToastHost testID="drone-global-toast-host" />
    </View>
  );
}
