import { computed, effect, horizontalSizeClass, keymap, signal, View, windowSize } from "nsh";
import { ResizablePanel, ResizablePanelGroup, type DockAreaLayout } from "nsh/base";
import { language, t } from "../../i18n";
import { isCompactWindow, isMediumWindow, shellBackdropStyle } from "../../theme";
import { PAGE } from "../../theme/page";
import { MemorySources } from "../conversation/Sources";
import { sessionTitle, workspaceLabel } from "../conversation/layout";
import { clampLeftSidebarWidth, clampRightInspectorWidth, loadPersistedPanelWidths, saveLeftSidebarWidth, saveRightInspectorWidth } from "./layout-persistence";
import { requestOpenPluginDetail } from "../settings/resource-route";
import { RightInspectorPane, type ArtifactPreviewInfo, type InspectorMode, type InspectorTodoItem } from "./RightInspectorPane";
import { isExtraPanelKey } from "./panel-registry";
import { endSessionSplitDrag } from "./session-split-drag";
import { fitCenterSizesToWidth } from "./session-split-layout";
import { orderFunctionTabsFirst } from "./pane-tab-groups";
import { ShellPanelReveal, ShellThemeCrossfade } from "./ShellMotion";
import { SidebarIconRail } from "./SidebarIconRail";
import { SidebarPane, type ShellRoute } from "./SidebarPane";
import { StatusBar } from "./StatusBar";
import { inspectorToggleVisible } from "./sidebar-toggle-button";
import {
  bindMainDockRegistrySync,
  bindSessionTabPruning,
  createMainDockActions,
  resolveFocusedDockSession,
  routeSessionSelection,
} from "./main-dock-actions";
import { SessionMenuHost } from "./session-tab-menu";
import { bindStageAutoRestore, restoreStage, withStageVisibility } from "./stage-dismiss";
import { useWorkbenchDock } from "./use-workbench-dock";
import { collectLayoutPanelKeys, focusPanelKey, hasSessionPanelKeys } from "./window-layout-ops";
import { registerWorkbenchCommands, WORKBENCH_SHORTCUTS } from "./workbench-commands";
import { workbenchWindowRegistry } from "./workbench-window-registry";
import { WorkbenchCompactShell } from "./WorkbenchCompactShell";
import { WorkbenchDockChrome } from "./WorkbenchDockChrome";
import { WorkbenchMediumShell } from "./WorkbenchMediumShell";
import {
  DOCK_GAP,
  ICON_RAIL_WIDTH,
  resizeHandleGripStyle,
  workbenchCenterSlotStyle,
  splitHandleStyle,
  workbenchBodyStyle,
  workbenchPanelCardStyle,
} from "./workbench-dock-styles";
import { isShelfRoute, resolveRailTestID, ROUTE_TITLES, type ViewportMode, type WorkbenchShellProps } from "./workbench-shell-types";

export type { ArtifactPreviewInfo, InspectorMode, InspectorTodoItem, ShellRoute, ViewportMode, WorkbenchShellProps };

/** Drone Native Workbench Shell: dockable panels + responsive anti-squeeze (zero animateLayout on shell/DockArea, #2066). */
export function WorkbenchShell(props: WorkbenchShellProps) {
  const internalSidebarOpen = signal(props.defaultSidebarOpen ?? true);
  const internalInspectorOpen = signal(props.defaultInspectorOpen ?? false);
  const mobileSessionsOpen = signal(false);
  const mobileInspectorOpen = signal(false);
  const leftWidth = signal<number>(PAGE.sidebar);
  const rightWidth = signal<number>(PAGE.inspector);
  const isZh = () => language() === "zh";

  effect(() => {
    let disposed = false;
    const timer = setTimeout(() => {
      void loadPersistedPanelWidths().then(({ left, right }) => {
        if (disposed) return;
        if (left !== null) leftWidth.set(left);
        if (right !== null) rightWidth.set(right);
      });
    }, 50);
    return () => { disposed = true; clearTimeout(timer); };
  });

  const isCompact = computed(() => {
    const mode = props.viewportMode ?? "auto";
    return mode === "compact" ? true : mode === "desktop" || mode === "medium" ? false : horizontalSizeClass() === "compact" || isCompactWindow(windowSize().width);
  });
  const isMedium = computed(() => {
    const mode = props.viewportMode ?? "auto";
    return mode === "medium" ? true : mode === "desktop" || mode === "compact" ? false : !isCompact() && isMediumWindow(windowSize().width);
  });
  const isOverlayShell = () => isCompact() || isMedium();
  effect(() => { if (!isOverlayShell()) { mobileSessionsOpen.set(false); mobileInspectorOpen.set(false); } });

  const desktopSidebarOpen = () => (props.sidebarOpen !== undefined ? props.sidebarOpen : internalSidebarOpen());
  const focusedDockState = () =>
    resolveFocusedDockSession({ layout: workbenchWindowRegistry.mainLayout(), route: props.route, sessions: props.sessions, activeSessionId: props.activeSessionId, focusedSessionId: props.focusedSessionId });
  const effectiveRoute = () => focusedDockState().effectiveRoute as ShellRoute;
  /** `[◨]` and the inspector belong here only during a conversation / custom inspector (never home or a fresh session). */
  const inspectorHere = () =>
    inspectorToggleVisible({
      route: effectiveRoute(),
      activeSession: focusedDockState().session,
      hasCustomInspector: props.hasCustomInspector,
      previewArtifact: Boolean(props.previewArtifact) || (effectiveRoute() === "conversation" && props.activeTab === "swarm"),
    });
  const desktopInspectorOpen = () =>
    (isShelfRoute(effectiveRoute()) && !props.hasCustomInspector) || !inspectorHere()
      ? false
      : props.inspectorOpen !== undefined
        ? props.inspectorOpen
        : internalInspectorOpen() || Boolean(props.previewArtifact);
  const hideInspectorToggle = () => effectiveRoute() === "literature" || (isShelfRoute(effectiveRoute()) && !props.hasCustomInspector);

  const toggleSidebar = () => {
    if (isOverlayShell()) {
      const next = !mobileSessionsOpen();
      if (next) mobileInspectorOpen.set(false);
      return mobileSessionsOpen.set(next);
    }
    const next = !desktopSidebarOpen();
    if (props.sidebarOpen === undefined) internalSidebarOpen.set(next);
    props.onSidebarOpenChange?.(next);
  };

  const toggleInspector = () => {
    if (isOverlayShell()) {
      const next = !mobileInspectorOpen();
      if (next) mobileSessionsOpen.set(false);
      return mobileInspectorOpen.set(next);
    }
    const next = !desktopInspectorOpen();
    if (props.inspectorOpen === undefined) internalInspectorOpen.set(next);
    props.onInspectorOpenChange?.(next);
  };

  const dock = useWorkbenchDock({
    isCompact,
    isMedium,
    desktopSidebarOpen,
    desktopInspectorOpen,
    leftWidth,
    rightWidth,
    terminalOpenProp: () => props.terminalOpen,
    onTerminalOpenChange: props.onTerminalOpenChange,
    onToggleInspector: toggleInspector,
    onCloseInspector: () => {
      if (props.inspectorOpen === undefined) internalInspectorOpen.set(false);
      props.onInspectorOpenChange?.(false);
    },
    onDockPanelsChange: props.onDockPanelsChange,
    onDockPanelWidthsChange: props.onDockPanelWidthsChange,
    onSidebarWidthChange: props.onSidebarWidthChange,
    onInspectorWidthChange: props.onInspectorWidthChange,
    onTearOutPanel: props.onTearOutPanel,
  });

  const toggleInspectorIfHere = () => { if (!hideInspectorToggle() && inspectorHere()) toggleInspector(); };
  keymap.bind({
    [WORKBENCH_SHORTCUTS.sidebar]: () => toggleSidebar(),
    [WORKBENCH_SHORTCUTS.inspector]: toggleInspectorIfHere,
    [WORKBENCH_SHORTCUTS.terminal]: () => dock.toggleTerminal(),
  });
  effect(() => registerWorkbenchCommands({ terminal: () => dock.toggleTerminal(), sidebar: toggleSidebar, inspector: toggleInspectorIfHere }));
  keymap.bind(
    "escape",
    () => {
      workbenchWindowRegistry.setDockDragging(false);
      endSessionSplitDrag();
    },
    { when: "always", passThrough: true },
  );

  const handleMainDockLayoutChange = bindMainDockRegistrySync(
    workbenchWindowRegistry,
    dock.effectiveDockLayout,
    dock.handleDockLayoutChange,
  );

  /** Registry panels split the center; stale fixed sizes are relaxed so every pane fits beside the inspector. */
  const renderedDockLayout = (): DockAreaLayout => {
    const regLayout = workbenchWindowRegistry.mainLayout();
    const base = hasSessionPanelKeys(regLayout) ? fitCenterSizesToWidth(regLayout, dock.dockAvailableWidth(), DOCK_GAP) : dock.effectiveDockLayout();
    return orderFunctionTabsFirst(withStageVisibility(base), props.route);
  };
  bindStageAutoRestore(() => workbenchWindowRegistry.mainLayout(), () => props.route);

  const handleRestoreDockDefault = () => {
    for (const k of collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())) if (isExtraPanelKey(k)) workbenchWindowRegistry.closePanel(k);
    dock.restoreDockDefault();
  };

  const actions = createMainDockActions({
    registry: workbenchWindowRegistry,
    isLocked: () => dock.dockLocked(),
    sessions: () => props.sessions,
    activeSessionId: () => props.activeSessionId,
    route: () => props.route,
    closeDockPanel: dock.closeDockPanel,
    onTearOutPanel: props.onTearOutPanel,
    onFocusSession: props.onFocusDockSession,
    onClearFocusedSession: props.onClearFocusedSession,
  });

  const activeSession = () => props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;
  const focusedOrActiveSession = () => focusedDockState().session ?? activeSession();
  const headerTitle = () =>
    props.route === "conversation" ? sessionTitle(activeSession()?.title ?? t("nav.conversation")) : t(ROUTE_TITLES[props.route]);
  const inspectorMode = (): InspectorMode =>
    props.hasCustomInspector ? "custom" : effectiveRoute() === "knowledge" ? "knowledge" : effectiveRoute() === "projects" ? "projects" : "conversation";
  const isRunning = () => Boolean(focusedOrActiveSession()?.running);

  const handleSelectSession = (sessionId: string) => {
    restoreStage();
    routeSessionSelection({
      registry: workbenchWindowRegistry,
      sessionId,
      sessions: props.sessions,
      compact: isOverlayShell(),
      onSelectSession: props.onSelectSession,
      onSelectSessionTab: props.onSelectSessionTab,
      onCloseMobileSheet: () => mobileSessionsOpen.set(false),
    });
  };
  const handleRouteChange = (next: ShellRoute) => {
    restoreStage();
    if (next !== "conversation") props.onClearFocusedSession?.();
    if (!isOverlayShell() && collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout()).includes("stage")) {
      workbenchWindowRegistry.setMainLayout(focusPanelKey(workbenchWindowRegistry.mainLayout(), "stage"));
    }
    props.onRouteChange(next);
    if (isOverlayShell()) mobileSessionsOpen.set(false);
  };
  bindSessionTabPruning(
    workbenchWindowRegistry,
    () => props.sessions,
    () => props.route,
    isOverlayShell,
    (prunedId) => { if (props.focusedSessionId === prunedId) props.onClearFocusedSession?.(); },
  );

  const renderSidebar = (inSheet: boolean) => (
    <SidebarPane
      route={props.route} onRouteChange={handleRouteChange}
      sessions={props.sessions.map((s) => ({ ...s, title: sessionTitle(s.title) }))}
      projects={props.projects} activeSessionId={props.activeSessionId}
      onNewSession={() => { props.onNewSession(); if (isOverlayShell()) mobileSessionsOpen.set(false); }}
      onNewSessionInProject={(cwd) => { (props.onNewSessionInProject ?? (() => props.onNewSession()))(cwd); if (isOverlayShell()) mobileSessionsOpen.set(false); }}
      onSelectSession={handleSelectSession} onArchiveSession={props.onArchiveSession}
      onRenameSession={props.onRenameSession} onDeleteSession={props.onDeleteSession}
      onMoveSessionToProject={props.onMoveSessionToProject} onRenameProject={props.onRenameProject}
      onOpenProjectSpace={(target) => { restoreStage(); props.onClearFocusedSession?.(); if (props.onOpenProjectSpace) props.onOpenProjectSpace(target); else props.onRouteChange("projects"); if (isOverlayShell()) mobileSessionsOpen.set(false); }}
      onNewProject={props.onNewProject} onOpenCommandPalette={props.onOpenCommandPalette}
      onOpenSettings={() => handleRouteChange("settings")}
      inSheet={inSheet} fillWidth={!inSheet} onCollapseSidebar={inSheet ? undefined : toggleSidebar}
    />
  );

  const renderInspector = (inSheet: boolean) => (
    <RightInspectorPane
      mode={inspectorMode()} activeTab={props.activeTab} onTabChange={props.onTabChange} onExpandSwarmSplit={props.onExpandSwarmSplit} onLaunchSwarm={props.onLaunchSwarm}
      workspaceFiles={props.workspaceFiles ?? []} onSelectFile={props.onSelectFile} onListSubdir={props.onListSubdir}
      recentArtifacts={props.recentArtifacts} contextUsage={props.contextUsage} stageSummary={props.stageSummary} todos={props.todos} subagents={props.subagents}
      onMentionFile={props.onMentionFile} onCopyFilePath={props.onCopyFilePath} onCompactContext={props.onCompactContext} compactingContext={props.compactingContext}
      linkedNotes={props.linkedNotes} matchedMemories={props.matchedMemories} linkedPapers={props.linkedPapers} onSelectLink={props.onSelectLink}
      computeHosts={props.computeHosts} computeJobs={props.computeJobs} sessions={props.sessions} onOpenGlobalCompute={props.onOpenGlobalCompute ?? (() => handleRouteChange("squadron"))} onSendJobToAssistant={props.onSendJobToAssistant} onRefreshCompute={props.onRefreshCompute}
      isRunning={isRunning()}
      workspacePath={effectiveRoute() === "conversation" ? workspaceLabel(props.workspacePath || focusedOrActiveSession()?.cwd || "") : (props.workspacePath ?? focusedOrActiveSession()?.cwd)}
      showLegacyMemory={props.showLegacyMemory} memoryItems={props.memoryItems} onSaveMemory={props.onSaveMemory}
      noteContext={props.noteContext} knowledgeDiffText={props.knowledgeDiffText}
      memoryProposals={props.memoryProposals} onResolveMemoryProposal={props.onResolveMemoryProposal}
      memoryConflicts={props.memoryConflicts} onResolveMemoryConflict={props.onResolveMemoryConflict}
      recentMemoryActivities={props.recentMemoryActivities} onToggleMemoryLock={props.onToggleMemoryLock} onUndoMemoryActivity={props.onUndoMemoryActivity} onOpenMemory={props.onOpenMemory}
      sessionAcceptedIds={props.sessionAcceptedIds} recentAcceptedMemories={props.recentAcceptedMemories} recentAcceptedScope={props.recentAcceptedScope} onRecentAcceptedScopeChange={props.onRecentAcceptedScopeChange}
      knowledgeProposals={props.knowledgeProposals} knowledgeHistory={props.knowledgeHistory} onOpenChangeSetView={props.onOpenChangeSetView} onOpenNote={props.onOpenNote} onUndoKnowledgeProposal={props.onUndoKnowledgeProposal} defaultPreviewProposalId={props.defaultPreviewProposalId}
      onPreviewKnowledgeProposal={props.onPreviewKnowledgeProposal} onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
      proposalError={props.proposalError} onClearProposalError={props.onClearProposalError}
      projects={props.projects} activeProjectCwd={props.activeProjectCwd}
      previewArtifact={props.previewArtifact} artifactPreviewSlot={props.artifactPreviewSlot} onCloseArtifactPreview={props.onCloseArtifactPreview}
      customSlot={props.customInspectorSlot} customTitle={props.customInspectorTitle} inSheet={inSheet} client={props.client} sessionId={props.focusedSessionId ?? props.activeSessionId} onOpenPlugin={(pluginKey) => { requestOpenPluginDetail(pluginKey, "accounts"); handleRouteChange("resources"); }}
    />
  );

  return (
    <View testID={props.testID ?? "workbench-shell"} style={{ ...shellBackdropStyle(), position: "relative", flex: 1, width: "100%", height: "100%", flexDirection: "column" }}>
      <ShellThemeCrossfade />
      <SessionMenuHost deps={{
        sessions: props.sessions, projects: props.projects, terminalOpen: dock.isTerminalOpen(), onSelectSession: handleSelectSession, onArchiveSession: props.onArchiveSession,
        onRenameSession: props.onRenameSession, onDeleteSession: props.onDeleteSession, onMoveSessionToProject: props.onMoveSessionToProject,
      }} />
      <If when={isCompact()}>
        <WorkbenchCompactShell
          route={props.route} headerTitle={headerTitle()} isRunning={isRunning()} activeSessionId={props.activeSessionId}
          previewArtifact={Boolean(props.previewArtifact)} sessionsOpen={mobileSessionsOpen()} inspectorOpen={mobileInspectorOpen()}
          hideInspectorToggle={hideInspectorToggle() || !inspectorHere()} onRouteChange={handleRouteChange} onToggleSidebar={toggleSidebar}
          onCloseSessions={() => mobileSessionsOpen.set(false)} onToggleInspector={toggleInspector} onCloseInspector={() => mobileInspectorOpen.set(false)}
          renderSidebar={renderSidebar} renderInspector={renderInspector}
        >
          {props.children}
        </WorkbenchCompactShell>
      </If>

      <If when={isMedium()}>
        <WorkbenchMediumShell
          route={props.route} effectiveRoute={effectiveRoute()} headerTitle={headerTitle()} isRunning={isRunning()}
          activeSessionId={props.activeSessionId} previewArtifact={Boolean(props.previewArtifact)} sessions={props.sessions}
          sessionsOpen={mobileSessionsOpen()} inspectorOpen={mobileInspectorOpen()} hideInspectorToggle={hideInspectorToggle() || !inspectorHere()}
          onRouteChange={handleRouteChange} onNewSession={() => props.onNewSession()} onSelectSession={handleSelectSession}
          onOpenCommandPalette={props.onOpenCommandPalette} onToggleSidebar={toggleSidebar} onCloseSessions={() => mobileSessionsOpen.set(false)}
          onToggleInspector={toggleInspector} onCloseInspector={() => mobileInspectorOpen.set(false)}
          renderSidebar={renderSidebar} renderInspector={renderInspector}
        >
          {props.children}
        </WorkbenchMediumShell>
      </If>

      <If when={!isOverlayShell()}>
        <View style={workbenchBodyStyle()}>
          <ResizablePanelGroup
            testID="workbench-split-group"
            axis="horizontal"
            handleStyle={splitHandleStyle()}
            renderHandle={(ctx) => {
              const isRightHandle = dock.effectiveInspectorOpen() && ctx.index === 1;
              return <View testID={isRightHandle ? "rail-resize" : "sidebar-resize"} style={resizeHandleGripStyle("horizontal", ctx.state)} />;
            }}
          >
            <ResizablePanel testID="workbench-left-panel" visible={true} fixed={true} size={dock.effectiveSidebarOpen() ? leftWidth() : ICON_RAIL_WIDTH} minSize={dock.effectiveSidebarOpen() ? PAGE.sidebarMin : ICON_RAIL_WIDTH} maxSize={dock.effectiveSidebarOpen() ? PAGE.sidebarMax : ICON_RAIL_WIDTH} onResize={(e) => { if (!dock.effectiveSidebarOpen()) return; const c = clampLeftSidebarWidth(e.size); leftWidth.set(c); saveLeftSidebarWidth(c); }} style={workbenchPanelCardStyle()}>
              <If
                when={dock.effectiveSidebarOpen()}
                else={
                  <ShellPanelReveal side="left" testID="shell-rail-reveal">
                    <SidebarIconRail route={props.route} onRouteChange={handleRouteChange} onNewSession={() => props.onNewSession()} onOpenCommandPalette={props.onOpenCommandPalette} sessions={props.sessions} onSelectSession={handleSelectSession} onExpandSidebar={toggleSidebar} titleBarSpacer={true} onOpenSettings={() => handleRouteChange("settings")} />
                  </ShellPanelReveal>
                }
              >
                <ShellPanelReveal side="left" testID="shell-sidebar-reveal">
                  {renderSidebar(false)}
                </ShellPanelReveal>
              </If>
            </ResizablePanel>

            <ResizablePanel testID="workbench-center-panel" minSize={PAGE.stageMin} style={workbenchCenterSlotStyle()}>
              <WorkbenchDockChrome
                route={props.route}
                inspectorRoute={effectiveRoute()}
                activeSessionId={props.focusedSessionId ?? props.activeSessionId}
                stageSessionId={props.activeSessionId}
                workspacePath={props.workspacePath}
                activeSessionCwd={focusedOrActiveSession()?.cwd}
                isRunning={isRunning()}
                isZh={isZh()}
                previewArtifact={props.previewArtifact}
                hasCustomInspector={props.hasCustomInspector}
                dockLayout={renderedDockLayout()}
                dockLocked={dock.dockLocked()}
                hideDockTabBar={false}
                sidebarOpen={dock.effectiveSidebarOpen()}
                onToggleSidebar={toggleSidebar}
                showInspectorToggle={inspectorHere() && !hideInspectorToggle()}
                inspectorOpen={dock.effectiveInspectorOpen()}
                onToggleInspector={toggleInspector}
                openMenuPanels={dock.openMenuPanels()}
                visibleDockPanels={dock.visibleDockPanels()}
                isTerminalOpen={dock.isTerminalOpen()}
                onDockLayoutChange={handleMainDockLayoutChange}
                onPanelDropOutside={actions.dropOutside}
                onDockDragActiveChange={(active) => workbenchWindowRegistry.setDockDragging(active)}
                onDropSessionSplit={actions.dropSessionSplit}
                onMergeSessionIntoPane={actions.mergeSession}
                onPanelActivated={actions.panelActivated}
                onSelectSession={handleSelectSession}
                resolvePanelTitle={actions.resolveTitle}
                onSplitPanel={dock.splitDockPanel}
                onTogglePanel={dock.toggleDockPanel}
                onTearOutPanel={actions.tearOut}
                onClosePanel={actions.close}
                onToggleLocked={dock.toggleDockLocked}
                onOpenRegistryPanel={actions.openRegistryPanel}
                onRestoreDefault={handleRestoreDockDefault}
                onToggleTerminal={dock.toggleTerminal}
                onOpenRoute={handleRouteChange}
                renderInspector={renderInspector}
                terminalDockSlot={props.terminalDockSlot}
                literatureDockSlot={props.literatureDockSlot}
                knowledgeDockSlot={props.knowledgeDockSlot}
              >
                {props.children}
              </WorkbenchDockChrome>
            </ResizablePanel>

            <ResizablePanel testID={resolveRailTestID(effectiveRoute())} visible={dock.effectiveInspectorOpen()} fixed={true} size={rightWidth()} minSize={PAGE.inspectorMin} maxSize={PAGE.inspectorMax} onResize={(e) => { const c = clampRightInspectorWidth(e.size); rightWidth.set(c); saveRightInspectorWidth(c); }} style={workbenchPanelCardStyle()}>
              <ShellPanelReveal side="right" testID="shell-inspector-reveal">
                <View style={{ flex: 1, minHeight: 0 }}>
                  {renderInspector(true)}
                  <If when={effectiveRoute() === "conversation" && !props.previewArtifact && !props.hasCustomInspector}><MemorySources session={props.focusedSessionId ?? props.activeSessionId} /></If>
                </View>
              </ShellPanelReveal>
            </ResizablePanel>
          </ResizablePanelGroup>
        </View>
      </If>

      <If when={!isOverlayShell()}>
        <StatusBar
          terminalOpen={dock.isTerminalOpen()} onToggleTerminal={dock.toggleTerminal}
          items={(props.statusBarItems ?? []).map((item) => item.id === "project" && workspaceLabel(item.label) !== item.label ? { ...item, label: workspaceLabel(item.label), detail: undefined } : item)}
        />
      </If>
    </View>
  );
}
