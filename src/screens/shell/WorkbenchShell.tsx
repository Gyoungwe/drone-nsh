import { computed, effect, horizontalSizeClass, keymap, signal, View, windowSize } from "nsh";
import { ResizablePanel, ResizablePanelGroup, type DockAreaLayout } from "nsh/base";
import { language, t } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet } from "../../primitives";
import { shellBackdropStyle, surfaceProps } from "../../theme";
import { isNarrowShellWidth, PAGE } from "../../theme/page";
import { MemorySources } from "../conversation/Sources";
import { sessionTitle, workspaceLabel } from "../conversation/layout";
import { clampLeftSidebarWidth, clampRightInspectorWidth, loadPersistedPanelWidths, saveLeftSidebarWidth, saveRightInspectorWidth } from "./layout-persistence";
import { MobileTabBar } from "./MobileTabBar";
import { RightInspectorPane, type ArtifactPreviewInfo, type InspectorMode, type InspectorTodoItem } from "./RightInspectorPane";
import { isExtraPanelKey } from "./panel-registry";
import { endSessionSplitDrag } from "./session-split-drag";
import { fitCenterSizesToWidth } from "./session-split-layout";
import { orderFunctionTabsFirst } from "./pane-tab-groups";
import { ShellPanelReveal, ShellThemeCrossfade } from "./ShellMotion";
import { SidebarIconRail } from "./SidebarIconRail";
import { SidebarPane, type ShellRoute } from "./SidebarPane";
import { StatusBar } from "./StatusBar";
import { shellStr } from "./strings";
import { TopBar } from "./TopBar";
import { CenterTitleStrip, inspectorToggleVisible } from "./CenterTitleStrip";
import { createMainDockActions } from "./main-dock-actions";
import { SessionMenuHost } from "./session-tab-menu";
import { bindStageAutoRestore, isStageDismissed, preserveHiddenStage, restoreStage, withStageVisibility } from "./stage-dismiss";
import { useWorkbenchDock } from "./use-workbench-dock";
import {
  collectLayoutPanelKeys,
  hasSessionPanelKeys,
  mergeStandardAndSessionLayout,
  stripSessionPanelKeys,
} from "./window-layout-ops";
import { registerWorkbenchCommands, WORKBENCH_SHORTCUTS } from "./workbench-commands";
import { workbenchWindowRegistry } from "./workbench-window-registry";
import { WorkbenchDockChrome } from "./WorkbenchDockChrome";
import {
  DOCK_GAP,
  ICON_RAIL_WIDTH,
  resizeHandleGripStyle,
  centerColumnCardStyle,
  splitHandleStyle,
  workbenchBodyStyle,
  workbenchPanelCardStyle,
} from "./workbench-dock-styles";
import { isShelfRoute, resolveRailTestID, ROUTE_TITLES, type ViewportMode, type WorkbenchShellProps } from "./workbench-shell-types";

export type { ArtifactPreviewInfo, InspectorMode, InspectorTodoItem, ShellRoute, ViewportMode, WorkbenchShellProps };

/**
 * Drone Native Workbench Shell:
 * Free-form dockable panels (drag anywhere, tab-stack, or detach) + responsive anti-squeeze
 * convergence (auto-collapse inspector -> 52px icon rail -> tab-fold, never crushing content).
 * Zero `animateLayout` on shell / split-group / DockArea to prevent #2066 layout reflow drops.
 */
export function WorkbenchShell(props: WorkbenchShellProps) {
  const internalSidebarOpen = signal(props.defaultSidebarOpen ?? true);
  const internalInspectorOpen = signal(props.defaultInspectorOpen ?? false);
  const mobileSessionsOpen = signal(false);
  const mobileInspectorOpen = signal(false);
  const leftWidth = signal<number>(PAGE.sidebar);
  const rightWidth = signal<number>(PAGE.inspector);
  const dismissedTabIds = signal<ReadonlySet<string>>(new Set());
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
    if (mode === "compact") return true;
    if (mode === "desktop") return false;
    return horizontalSizeClass() === "compact" || isNarrowShellWidth(windowSize().width);
  });

  const desktopSidebarOpen = () => (props.sidebarOpen !== undefined ? props.sidebarOpen : internalSidebarOpen());
  const inspectorSupported = () =>
    props.route === "conversation" || props.route === "projects" || props.route === "knowledge" || props.route === "literature" || Boolean(props.hasCustomInspector);
  /** `[◨]` and the inspector belong here only during a conversation / custom inspector (never home or a fresh session). */
  const inspectorHere = () => inspectorToggleVisible({
    route: props.route,
    activeSession: props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null,
    hasCustomInspector: props.hasCustomInspector,
    previewArtifact: Boolean(props.previewArtifact),
  });
  const desktopInspectorOpen = () =>
    (isShelfRoute(props.route) && !props.hasCustomInspector) || !inspectorHere()
      ? false
      : props.inspectorOpen !== undefined
        ? props.inspectorOpen
        : internalInspectorOpen() || Boolean(props.previewArtifact);
  const hideInspectorToggle = () => props.route === "literature" || (isShelfRoute(props.route) && !props.hasCustomInspector);

  const toggleSidebar = () => {
    if (isCompact()) return mobileSessionsOpen.set(!mobileSessionsOpen());
    const next = !desktopSidebarOpen();
    if (props.sidebarOpen === undefined) internalSidebarOpen.set(next);
    props.onSidebarOpenChange?.(next);
  };

  const toggleInspector = () => {
    if (isCompact()) return mobileInspectorOpen.set(!mobileInspectorOpen());
    const next = !desktopInspectorOpen();
    if (props.inspectorOpen === undefined) internalInspectorOpen.set(next);
    props.onInspectorOpenChange?.(next);
  };

  const dock = useWorkbenchDock({
    isCompact,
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

  const toggleInspectorIfHere = () => { if (!hideInspectorToggle() && (isCompact() || inspectorHere())) toggleInspector(); };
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

  let lastDockSyncKey = "";
  let lastRegSyncKey = "";
  effect(() => {
    const next = dock.effectiveDockLayout();
    const key = JSON.stringify(next);
    if (key === lastDockSyncKey) return;
    lastDockSyncKey = key;
    const merged = mergeStandardAndSessionLayout(next, workbenchWindowRegistry.mainLayout());
    lastRegSyncKey = JSON.stringify(merged);
    workbenchWindowRegistry.setMainLayout(merged);
  });
  effect(() => {
    const regLayout = workbenchWindowRegistry.mainLayout();
    const key = JSON.stringify(regLayout);
    if (key === lastRegSyncKey) return;
    lastRegSyncKey = key;
    const standardOnly = stripSessionPanelKeys(regLayout);
    if (!standardOnly) return;
    const stdKey = JSON.stringify(standardOnly);
    if (stdKey !== lastDockSyncKey) {
      lastDockSyncKey = stdKey;
      dock.handleDockLayoutChange(standardOnly);
    }
  });

  /** Registry panels split the center; stale fixed sizes are relaxed so every pane fits beside the inspector. */
  const renderedDockLayout = (): DockAreaLayout => {
    const regLayout = workbenchWindowRegistry.mainLayout();
    const base = hasSessionPanelKeys(regLayout) ? fitCenterSizesToWidth(regLayout, dock.dockAvailableWidth(), DOCK_GAP) : dock.effectiveDockLayout();
    return orderFunctionTabsFirst(withStageVisibility(base), props.route);
  };
  bindStageAutoRestore(() => workbenchWindowRegistry.mainLayout(), () => props.route);

  const handleMainDockLayoutChange = (nextLayout: DockAreaLayout) => {
    const modelLayout = isStageDismissed() ? preserveHiddenStage(nextLayout) : nextLayout;
    lastRegSyncKey = JSON.stringify(modelLayout);
    workbenchWindowRegistry.setMainLayout(modelLayout);
    const standardOnly = stripSessionPanelKeys(modelLayout);
    if (standardOnly) {
      lastDockSyncKey = JSON.stringify(standardOnly);
      dock.handleDockLayoutChange(standardOnly);
    }
  };

  const handleRestoreDockDefault = () => {
    for (const k of collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())) if (isExtraPanelKey(k)) workbenchWindowRegistry.closePanel(k);
    dock.restoreDockDefault();
  };

  const actions = createMainDockActions({
    registry: workbenchWindowRegistry,
    isLocked: () => dock.dockLocked(),
    sessions: () => props.sessions,
    activeSessionId: () => props.activeSessionId,
    closeDockPanel: dock.closeDockPanel,
    onTearOutPanel: props.onTearOutPanel,
    onFocusSession: props.onFocusDockSession,
  });

  const activeSession = () => props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;
  const headerTitle = () =>
    props.route === "conversation" ? sessionTitle(activeSession()?.title ?? t("nav.conversation")) : t(ROUTE_TITLES[props.route]);
  const inspectorMode = (): InspectorMode =>
    props.hasCustomInspector ? "custom" : props.route === "knowledge" ? "knowledge" : props.route === "projects" ? "projects" : "conversation";
  const isRunning = () => Boolean(activeSession()?.running);

  const handleSelectSession = (sessionId: string) => {
    if (dismissedTabIds().has(sessionId)) { const next = new Set(dismissedTabIds()); next.delete(sessionId); dismissedTabIds.set(next); }
    restoreStage(); props.onSelectSession(sessionId);
    if (isCompact()) mobileSessionsOpen.set(false);
  };
  const handleDismissSessionTab = (sessionId: string) => { const next = new Set(dismissedTabIds()); next.add(sessionId); dismissedTabIds.set(next); };
  const handleRouteChange = (next: ShellRoute) => { restoreStage(); props.onRouteChange(next); if (isCompact()) mobileSessionsOpen.set(false); };

  const renderSidebar = (inSheet: boolean) => (
    <SidebarPane
      route={props.route} onRouteChange={handleRouteChange}
      sessions={props.sessions.map((s) => ({ ...s, title: sessionTitle(s.title) }))}
      projects={props.projects} activeSessionId={props.activeSessionId}
      onNewSession={() => { props.onNewSession(); if (isCompact()) mobileSessionsOpen.set(false); }}
      onNewSessionInProject={(cwd) => { (props.onNewSessionInProject ?? (() => props.onNewSession()))(cwd); if (isCompact()) mobileSessionsOpen.set(false); }}
      onSelectSession={handleSelectSession} onArchiveSession={props.onArchiveSession}
      onRenameSession={props.onRenameSession} onDeleteSession={props.onDeleteSession}
      onMoveSessionToProject={props.onMoveSessionToProject} onRenameProject={props.onRenameProject}
      onOpenProjectSpace={(target) => { if (props.onOpenProjectSpace) props.onOpenProjectSpace(target); else props.onRouteChange("projects"); if (isCompact()) mobileSessionsOpen.set(false); }}
      onNewProject={props.onNewProject} onOpenCommandPalette={props.onOpenCommandPalette}
      onOpenSettings={() => handleRouteChange("settings")}
      inSheet={inSheet} fillWidth={!inSheet} onCollapseSidebar={inSheet ? undefined : toggleSidebar}
    />
  );

  const renderInspector = (inSheet: boolean) => (
    <RightInspectorPane
      mode={inspectorMode()} workspaceFiles={props.workspaceFiles ?? []}
      onSelectFile={props.onSelectFile} onListSubdir={props.onListSubdir}
      recentArtifacts={props.recentArtifacts} contextUsage={props.contextUsage}
      stageSummary={props.stageSummary} todos={props.todos} subagents={props.subagents}
      onMentionFile={props.onMentionFile} onCopyFilePath={props.onCopyFilePath} onCompactContext={props.onCompactContext} compactingContext={props.compactingContext}
      linkedNotes={props.linkedNotes} matchedMemories={props.matchedMemories} linkedPapers={props.linkedPapers} onSelectLink={props.onSelectLink}
      computeHosts={props.computeHosts} computeJobs={props.computeJobs} sessions={props.sessions} onOpenGlobalCompute={props.onOpenGlobalCompute ?? (() => handleRouteChange("squadron"))} onSendJobToAssistant={props.onSendJobToAssistant} onRefreshCompute={props.onRefreshCompute}
      isRunning={isRunning()}
      workspacePath={props.route === "conversation" ? workspaceLabel(props.workspacePath || activeSession()?.cwd || "") : (props.workspacePath ?? activeSession()?.cwd)}
      showLegacyMemory={props.showLegacyMemory} memoryItems={props.memoryItems} onSaveMemory={props.onSaveMemory}
      noteContext={props.noteContext} knowledgeDiffText={props.knowledgeDiffText}
      memoryProposals={props.memoryProposals} onResolveMemoryProposal={props.onResolveMemoryProposal}
      knowledgeProposals={props.knowledgeProposals} defaultPreviewProposalId={props.defaultPreviewProposalId}
      onPreviewKnowledgeProposal={props.onPreviewKnowledgeProposal} onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
      proposalError={props.proposalError} onClearProposalError={props.onClearProposalError}
      projects={props.projects} activeProjectCwd={props.activeProjectCwd}
      previewArtifact={props.previewArtifact} artifactPreviewSlot={props.artifactPreviewSlot} onCloseArtifactPreview={props.onCloseArtifactPreview}
      customSlot={props.customInspectorSlot} customTitle={props.customInspectorTitle} inSheet={inSheet} client={props.client} sessionId={props.focusedSessionId ?? props.activeSessionId}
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
        <TopBar
          compact={isCompact()}
          sidebarOpen={isCompact() ? mobileSessionsOpen() : dock.effectiveSidebarOpen()} onToggleSidebar={toggleSidebar}
          inspectorOpen={isCompact() ? mobileInspectorOpen() : dock.effectiveInspectorOpen()} onToggleInspector={toggleInspector}
          inspectorSupported={inspectorSupported()} hideInspectorToggle={hideInspectorToggle()}
          onNewSession={() => props.onNewSession()} title={headerTitle()} isRunning={isRunning()} route={props.route}
          sessions={props.sessions} activeSessionId={props.activeSessionId} dismissedSessionTabIds={dismissedTabIds()}
          onSelectSession={handleSelectSession} onDismissSessionTab={handleDismissSessionTab}
        />
      </If>

      <If when={!isCompact()}>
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

            <ResizablePanel testID="workbench-center-panel" minSize={PAGE.stageMin} style={centerColumnCardStyle()}>
              <CenterTitleStrip
                sidebarOpen={dock.effectiveSidebarOpen()} onToggleSidebar={toggleSidebar}
                showInspectorToggle={inspectorHere() && !hideInspectorToggle()} inspectorOpen={dock.effectiveInspectorOpen()} onToggleInspector={toggleInspector}
                route={props.route} activeCwd={props.activeProjectCwd || props.workspacePath} projects={props.projects} sessions={props.sessions} activeSessionId={props.activeSessionId} dismissedSessionTabIds={dismissedTabIds()}
                onSelectSession={handleSelectSession} onDismissSessionTab={handleDismissSessionTab} onNewSession={() => props.onNewSession()}
              />
              <WorkbenchDockChrome
                route={props.route}
                activeSessionId={props.activeSessionId}
                workspacePath={props.workspacePath}
                activeSessionCwd={activeSession()?.cwd}
                isRunning={isRunning()}
                isZh={isZh()}
                previewArtifact={props.previewArtifact}
                hasCustomInspector={props.hasCustomInspector}
                dockLayout={renderedDockLayout()}
                dockLocked={dock.dockLocked()}
                hideDockTabBar={dock.hideDockTabBar() && !hasSessionPanelKeys(renderedDockLayout())}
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

            <ResizablePanel testID={resolveRailTestID(props.route)} visible={dock.effectiveInspectorOpen()} fixed={true} size={rightWidth()} minSize={PAGE.inspectorMin} maxSize={PAGE.inspectorMax} onResize={(e) => { const c = clampRightInspectorWidth(e.size); rightWidth.set(c); saveRightInspectorWidth(c); }} style={workbenchPanelCardStyle()}>
              <ShellPanelReveal side="right" testID="shell-inspector-reveal">
                <View style={{ flex: 1, minHeight: 0 }}>
                  {renderInspector(true)}
                  <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}><MemorySources session={props.activeSessionId} /></If>
                </View>
              </ShellPanelReveal>
            </ResizablePanel>
          </ResizablePanelGroup>
        </View>
      </If>

      <If when={isCompact()}>
        <View testID="workbench-stage" style={{ ...surfaceProps("stage"), flex: 1, minWidth: 0, minHeight: 0 }}>
          <If when={isRunning()}><HorizonStreamBar testID="workbench-running-stream" active={true} height={2} /></If>
          <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
          <MobileTabBar route={props.route} onRouteChange={handleRouteChange} />
        </View>
      </If>

      <If when={!isCompact()}>
        <StatusBar
          terminalOpen={dock.isTerminalOpen()} onToggleTerminal={dock.toggleTerminal}
          items={(props.statusBarItems ?? []).map((item) => item.id === "project" && workspaceLabel(item.label) !== item.label ? { ...item, label: workspaceLabel(item.label), detail: undefined } : item)}
        />
      </If>

      <If when={isCompact()}>
        <EditorialSheet testID="mobile-sessions-sheet" open={mobileSessionsOpen()} side="left" title={shellStr("mobile.sessionsTitle")} onClose={() => mobileSessionsOpen.set(false)}>{renderSidebar(true)}</EditorialSheet>
        <EditorialSheet testID="mobile-inspector-sheet" open={mobileInspectorOpen()} side="bottom" title={shellStr("mobile.inspectorTitle")} onClose={() => mobileInspectorOpen.set(false)}>
          {renderInspector(true)}
          <If when={props.route === "conversation" && !props.previewArtifact}><MemorySources session={props.activeSessionId} /></If>
        </EditorialSheet>
      </If>
    </View>
  );
}
