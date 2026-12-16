import { computed, effect, horizontalSizeClass, keymap, signal, View, windowSize } from "nsh";
import { DockArea, ResizablePanel, ResizablePanelGroup, type DockTab } from "nsh/base";
import { language, t } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet } from "../../primitives";
import { palette, RADIUS, shellBackdropStyle, surfaceProps } from "../../theme";
import { isNarrowShellWidth, PAGE } from "../../theme/page";
import { MemorySources } from "../conversation/Sources";
import { sessionTitle, workspaceLabel } from "../conversation/layout";
import { DOCK_PANEL_OPTIONS, type DockPanelId } from "./DockLayoutManager";
import { clampLeftSidebarWidth, clampRightInspectorWidth, loadPersistedPanelWidths, saveLeftSidebarWidth, saveRightInspectorWidth } from "./layout-persistence";
import { MobileTabBar } from "./MobileTabBar";
import { RightInspectorPane, type ArtifactPreviewInfo, type InspectorMode, type InspectorTodoItem } from "./RightInspectorPane";
import { SidebarIconRail } from "./SidebarIconRail";
import { SidebarPane, type ShellRoute } from "./SidebarPane";
import { StatusBar } from "./StatusBar";
import { shellStr } from "./strings";
import { TopBar } from "./TopBar";
import { useWorkbenchDock } from "./use-workbench-dock";
import { DockPanelFrame, DockSplitFallback, DockTabItem, DockTerminalFallback, type DockContextMenuActions } from "./WorkbenchDockParts";
import {
  dockGroupCardStyle, dockHandleStyle, dockTabBarStyle, ICON_RAIL_WIDTH,
  resizeHandleGripStyle, splitHandleStyle, workbenchBodyStyle, workbenchPanelCardStyle,
} from "./workbench-dock-styles";
import { resolveRailTestID, ROUTE_TITLES, type ViewportMode, type WorkbenchShellProps } from "./workbench-shell-types";

export type { ArtifactPreviewInfo, InspectorMode, InspectorTodoItem, ShellRoute, ViewportMode, WorkbenchShellProps };

/**
 * Drone Native Workbench Shell:
 * Free-form dockable panels (drag anywhere, tab-stack, or detach) + responsive anti-squeeze
 * convergence (auto-collapse inspector -> 52px icon rail -> tab-fold, never crushing content).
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
  const desktopInspectorOpen = () =>
    props.route === "settings" && !props.hasCustomInspector
      ? false
      : props.inspectorOpen !== undefined
        ? props.inspectorOpen
        : internalInspectorOpen() || Boolean(props.previewArtifact);
  const hideInspectorToggle = () => props.route === "literature" || (props.route === "settings" && !props.hasCustomInspector);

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

  keymap.bind({
    "mod+b": () => toggleSidebar(),
    "mod+shift+b": () => { if (!hideInspectorToggle()) toggleInspector(); },
    "mod+`": () => dock.toggleTerminal(),
  });

  const activeSession = () => props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;
  const headerTitle = () =>
    props.route === "conversation" ? sessionTitle(activeSession()?.title ?? t("nav.conversation")) : t(ROUTE_TITLES[props.route]);
  const breadcrumbPrefix = () => (props.route === "conversation" && props.activeProjectName ? props.activeProjectName : undefined);
  const inspectorMode = (): InspectorMode =>
    props.hasCustomInspector ? "custom" : props.route === "knowledge" ? "knowledge" : props.route === "projects" ? "projects" : "conversation";
  const isRunning = () => Boolean(activeSession()?.running);

  const handleSelectSession = (sessionId: string) => {
    if (dismissedTabIds().has(sessionId)) { const next = new Set(dismissedTabIds()); next.delete(sessionId); dismissedTabIds.set(next); }
    props.onSelectSession(sessionId);
    if (isCompact()) mobileSessionsOpen.set(false);
  };
  const handleDismissSessionTab = (sessionId: string) => { const next = new Set(dismissedTabIds()); next.add(sessionId); dismissedTabIds.set(next); };
  const handleRouteChange = (next: ShellRoute) => { props.onRouteChange(next); if (isCompact()) mobileSessionsOpen.set(false); };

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
      inSheet={inSheet} fillWidth={!inSheet}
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
      computeHosts={props.computeHosts} computeJobs={props.computeJobs} onSendJobToAssistant={props.onSendJobToAssistant} onRefreshCompute={props.onRefreshCompute}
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
      customSlot={props.customInspectorSlot} customTitle={props.customInspectorTitle} inSheet={inSheet}
    />
  );

  const dockMenuActions = (): DockContextMenuActions => ({
    openPanels: dock.openMenuPanels(),
    locked: dock.dockLocked(),
    isZh: isZh(),
    onSplitPanel: dock.splitDockPanel,
    onTogglePanel: dock.toggleDockPanel,
    onTearOutPanel: props.onTearOutPanel ? dock.handleTearOutPanel : undefined,
    onClosePanel: dock.closeDockPanel,
    onToggleLocked: dock.toggleDockLocked,
    onResetLayout: dock.restoreDockDefault,
  });

  const renderDockPanel = (panelId: string) => {
    const pid = panelId as DockPanelId;
    if (pid === "stage") {
      return (
        <DockPanelFrame panelId="stage" closable={false} menuActions={dockMenuActions()}>
          <View testID="workbench-stage" style={{ flex: 1, flexDirection: "column", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
            <If when={isRunning()}><HorizonStreamBar testID="workbench-running-stream" active={true} height={2} /></If>
            <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
          </View>
        </DockPanelFrame>
      );
    }
    if (pid === "inspector") {
      return (
        <DockPanelFrame panelId="inspector" closable={true} menuActions={dockMenuActions()}>
          <View testID={resolveRailTestID(props.route)} style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
            {renderInspector(true)}
            <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}><MemorySources session={props.activeSessionId} /></If>
          </View>
        </DockPanelFrame>
      );
    }
    if (pid === "terminal") {
      return (
        <DockPanelFrame panelId="terminal" closable={true} menuActions={dockMenuActions()}>
          <View style={{ flex: 1, minHeight: 0 }}>
            <If when={dock.isTerminalOpen()}>
              {(() => props.terminalDockSlot ?? <DockTerminalFallback cwd={props.workspacePath || activeSession()?.cwd || "~"} isZh={isZh()} onHide={dock.toggleTerminal} />)()}
            </If>
          </View>
        </DockPanelFrame>
      );
    }
    const targetPanel: "literature" | "knowledge" = pid === "literature" ? "literature" : "knowledge";
    const dockActive = computed(() => dock.visibleDockPanels().has(targetPanel) && props.route !== targetPanel);
    const fallback = () => <DockSplitFallback panel={targetPanel} isZh={isZh()} onOpenRoute={handleRouteChange} />;
    return (
      <DockPanelFrame panelId={targetPanel} closable={true} menuActions={dockMenuActions()}>
        <View testID={`dock-panel-${panelId}`} style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
          <If when={dockActive()} else={fallback()}>
            {(() => (targetPanel === "literature" ? props.literatureDockSlot : props.knowledgeDockSlot) ?? fallback())()}
          </If>
        </View>
      </DockPanelFrame>
    );
  };

  const renderDockTab = (tab: DockTab) => (
    <DockTabItem tab={tab} naturalStageTitle={t(ROUTE_TITLES[props.route])} menuActions={dockMenuActions()} />
  );

  return (
    <View testID={props.testID ?? "workbench-shell"} style={{ ...shellBackdropStyle(), flex: 1, width: "100%", height: "100%", flexDirection: "column" }}>
      <TopBar
        compact={isCompact()}
        sidebarOpen={isCompact() ? mobileSessionsOpen() : dock.effectiveSidebarOpen()} onToggleSidebar={toggleSidebar}
        inspectorOpen={isCompact() ? mobileInspectorOpen() : dock.effectiveInspectorOpen()} onToggleInspector={toggleInspector}
        inspectorSupported={inspectorSupported()} hideInspectorToggle={hideInspectorToggle()}
        breadcrumbPrefix={breadcrumbPrefix()} title={headerTitle()} isRunning={isRunning()} route={props.route}
        sessions={props.sessions} activeSessionId={props.activeSessionId} dismissedSessionTabIds={dismissedTabIds()}
        onSelectSession={handleSelectSession} onDismissSessionTab={handleDismissSessionTab}
        openDockPanels={dock.openMenuPanels()} onToggleDockPanel={dock.toggleDockPanel}
        dockLocked={dock.dockLocked()} onToggleDockLocked={dock.toggleDockLocked} onRestoreDockDefault={dock.restoreDockDefault}
      />

      <If when={!isCompact()}>
        <View style={workbenchBodyStyle()}>
          <ResizablePanelGroup
            testID="workbench-split-group"
            axis="horizontal"
            handleStyle={splitHandleStyle()}
            renderHandle={(ctx) => {
              const isRightHandle = dock.effectiveInspectorOpen() && ctx.index === 1;
              return <View testID={isRightHandle ? "rail-resize" : "sidebar-resize"} style={resizeHandleGripStyle("horizontal")} />;
            }}
          >
            <ResizablePanel testID="workbench-left-panel" visible={true} fixed={true} size={dock.effectiveSidebarOpen() ? leftWidth() : ICON_RAIL_WIDTH} minSize={dock.effectiveSidebarOpen() ? PAGE.sidebarMin : ICON_RAIL_WIDTH} maxSize={dock.effectiveSidebarOpen() ? PAGE.sidebarMax : ICON_RAIL_WIDTH} onResize={(e) => { if (!dock.effectiveSidebarOpen()) return; const c = clampLeftSidebarWidth(e.size); leftWidth.set(c); saveLeftSidebarWidth(c); }} style={workbenchPanelCardStyle()}>
              <If when={dock.effectiveSidebarOpen()} else={<SidebarIconRail route={props.route} onRouteChange={handleRouteChange} onNewSession={() => props.onNewSession()} onOpenCommandPalette={props.onOpenCommandPalette} sessions={props.sessions} onSelectSession={handleSelectSession} onExpandSidebar={toggleSidebar} />}>
                {renderSidebar(false)}
              </If>
            </ResizablePanel>

            <ResizablePanel testID="workbench-center-panel" minSize={PAGE.stageMin} style={{ flex: 1, flexDirection: "column", minWidth: 0, minHeight: 0 }}>
              <DockArea
                testID="workbench-dock-area"
                layout={dock.effectiveDockLayout()}
                locked={dock.dockLocked()}
                panels={DOCK_PANEL_OPTIONS}
                onLayoutChange={(e) => dock.handleDockLayoutChange(e.layout)}
                renderPanel={(p) => renderDockPanel(p.id)}
                renderTab={renderDockTab}
                renderHandle={(ctx) => <View style={resizeHandleGripStyle(ctx.axis)} />}
                renderDropIndicator={() => (
                  <View style={{ flex: 1, backgroundColor: palette().terminalTheme.selection, borderWidth: 2, borderColor: palette().primary, borderRadius: RADIUS.panel }} />
                )}
                groupStyle={dockGroupCardStyle()}
                tabBarStyle={dockTabBarStyle(dock.hideDockTabBar())}
                handleStyle={dockHandleStyle()}
                style={{ flex: 1, width: "100%", height: "100%" }}
              />
            </ResizablePanel>

            <ResizablePanel testID={resolveRailTestID(props.route)} visible={dock.effectiveInspectorOpen()} fixed={true} size={rightWidth()} minSize={PAGE.inspectorMin} maxSize={PAGE.inspectorMax} onResize={(e) => { const c = clampRightInspectorWidth(e.size); rightWidth.set(c); saveRightInspectorWidth(c); }} style={workbenchPanelCardStyle()}>
              <View style={{ flex: 1, minHeight: 0 }}>
                {renderInspector(true)}
                <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}><MemorySources session={props.activeSessionId} /></If>
              </View>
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
          settingsActive={props.route === "settings"}
          onOpenSettings={() => handleRouteChange("settings")}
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
