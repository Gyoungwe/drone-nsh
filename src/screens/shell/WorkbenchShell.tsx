import { isNarrowShellWidth, PAGE } from "../../theme/page";
import {
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  signal,
  View,
  windowSize,
} from "nsh";
import { ResizablePanel, ResizablePanelGroup } from "nsh/base";
import { t } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet } from "../../primitives";
import { palette, RADIUS, shellBackdropStyle, surfaceProps } from "../../theme";
import { MemorySources } from "../conversation/Sources";
import { sessionTitle, workspaceLabel } from "../conversation/layout";
import {
  clampLeftSidebarWidth,
  clampRightInspectorWidth,
  loadPersistedPanelWidths,
  saveLeftSidebarWidth,
  saveRightInspectorWidth,
} from "./layout-persistence";
import { MobileTabBar } from "./MobileTabBar";
import {
  RightInspectorPane,
  type ArtifactPreviewInfo,
  type InspectorMode,
  type InspectorTodoItem,
} from "./RightInspectorPane";
import { SidebarPane, type ShellRoute } from "./SidebarPane";
import { StatusBar } from "./StatusBar";
import { shellStr } from "./strings";
import { TopBar } from "./TopBar";
import {
  ROUTE_TITLES,
  resolveRailTestID,
  type ViewportMode,
  type WorkbenchShellProps,
} from "./workbench-shell-types";

export type { ArtifactPreviewInfo, InspectorMode, InspectorTodoItem, ShellRoute, ViewportMode, WorkbenchShellProps };

/**
 * Unified Drone v0.41 Native Workbench Shell ("Warm Alabaster x Soft Light Glass"):
 * - Desktop: 42px integrated hidden-titlebar TopBar with active session capsule tabs,
 *   native dual-side `ResizablePanelGroup` (persisted widths), and 14px floating-card stage.
 * - Compact (< 900px): bottom 44pt+ tab bar + EditorialSheet drawers.
 */
export function WorkbenchShell(props: WorkbenchShellProps) {
  const internalSidebarOpen = signal(props.defaultSidebarOpen ?? true);
  const internalInspectorOpen = signal(props.defaultInspectorOpen ?? false);
  const mobileSessionsOpen = signal(false);
  const mobileInspectorOpen = signal(false);
  const leftWidth = signal<number>(PAGE.sidebar);
  const rightWidth = signal<number>(PAGE.inspector);
  const dismissedTabIds = signal<ReadonlySet<string>>(new Set());

  // Hydrate persisted left/right panel widths from Storage once
  void loadPersistedPanelWidths().then(({ left, right }) => {
    if (left !== null) leftWidth.set(left);
    if (right !== null) rightWidth.set(right);
  });

  const isCompact = computed(() => {
    const mode = props.viewportMode ?? "auto";
    if (mode === "compact") return true;
    if (mode === "desktop") return false;
    return horizontalSizeClass() === "compact" || isNarrowShellWidth(windowSize().width);
  });

  const desktopSidebarOpen = () =>
    props.sidebarOpen !== undefined ? props.sidebarOpen : internalSidebarOpen();

  const inspectorSupported = () =>
    props.route === "conversation" ||
    props.route === "projects" ||
    props.route === "knowledge" ||
    Boolean(props.hasCustomInspector);

  const desktopInspectorOpen = () => {
    if (props.route === "settings" && !props.hasCustomInspector) return false;
    return props.inspectorOpen !== undefined
      ? props.inspectorOpen
      : internalInspectorOpen() || Boolean(props.previewArtifact);
  };

  effect(() => {
    props.onSidebarWidthChange?.(!isCompact() && desktopSidebarOpen() ? leftWidth() : 0);
  });

  effect(() => {
    props.onInspectorWidthChange?.(!isCompact() && desktopInspectorOpen() ? rightWidth() : 0);
  });

  const toggleSidebar = () => {
    if (isCompact()) {
      mobileSessionsOpen.set(!mobileSessionsOpen());
      return;
    }
    const next = !desktopSidebarOpen();
    if (props.sidebarOpen === undefined) internalSidebarOpen.set(next);
    props.onSidebarOpenChange?.(next);
  };

  const hideInspectorToggle = () =>
    props.route === "literature" ||
    (props.route === "settings" && !props.hasCustomInspector);

  const toggleInspector = () => {
    if (isCompact()) {
      mobileInspectorOpen.set(!mobileInspectorOpen());
      return;
    }
    const next = !desktopInspectorOpen();
    if (props.inspectorOpen === undefined) internalInspectorOpen.set(next);
    props.onInspectorOpenChange?.(next);
  };

  keymap.bind({
    "mod+b": () => toggleSidebar(),
    "mod+shift+b": () => {
      if (!hideInspectorToggle()) toggleInspector();
    },
  });

  const activeSession = () =>
    props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;

  const headerTitle = () =>
    props.route === "conversation"
      ? sessionTitle(activeSession()?.title ?? t("nav.conversation"))
      : t(ROUTE_TITLES[props.route]);

  const breadcrumbPrefix = () => {
    if (props.route === "conversation" && props.activeProjectName) {
      return props.activeProjectName;
    }
    return undefined;
  };

  const inspectorMode = (): InspectorMode => {
    if (props.hasCustomInspector) return "custom";
    if (props.route === "knowledge") return "knowledge";
    if (props.route === "projects") return "projects";
    return "conversation";
  };

  const isRunning = () => Boolean(activeSession()?.running);

  const handleSelectSession = (sessionId: string) => {
    if (dismissedTabIds().has(sessionId)) {
      const next = new Set(dismissedTabIds());
      next.delete(sessionId);
      dismissedTabIds.set(next);
    }
    props.onSelectSession(sessionId);
    if (isCompact()) mobileSessionsOpen.set(false);
  };

  const handleDismissSessionTab = (sessionId: string) => {
    const next = new Set(dismissedTabIds());
    next.add(sessionId);
    dismissedTabIds.set(next);
  };

  const handleNewSession = () => {
    props.onNewSession();
    if (isCompact()) mobileSessionsOpen.set(false);
  };

  const handleRouteChange = (next: ShellRoute) => {
    props.onRouteChange(next);
    if (isCompact()) mobileSessionsOpen.set(false);
  };

  const handleNewSessionInProject = (cwd: string) => {
    if (props.onNewSessionInProject) {
      props.onNewSessionInProject(cwd);
    } else {
      props.onNewSession();
    }
    if (isCompact()) mobileSessionsOpen.set(false);
  };

  const handleOpenProjectSpace = (projectIdOrCwd: string) => {
    if (props.onOpenProjectSpace) {
      props.onOpenProjectSpace(projectIdOrCwd);
    } else {
      props.onRouteChange("projects");
    }
    if (isCompact()) mobileSessionsOpen.set(false);
  };

  const renderSidebar = (inSheet: boolean) => (
    <SidebarPane
      route={props.route}
      onRouteChange={handleRouteChange}
      sessions={props.sessions.map((s) => ({ ...s, title: sessionTitle(s.title) }))}
      projects={props.projects}
      activeSessionId={props.activeSessionId}
      onNewSession={handleNewSession}
      onNewSessionInProject={handleNewSessionInProject}
      onSelectSession={handleSelectSession}
      onArchiveSession={props.onArchiveSession}
      onRenameSession={props.onRenameSession}
      onDeleteSession={props.onDeleteSession}
      onMoveSessionToProject={props.onMoveSessionToProject}
      onRenameProject={props.onRenameProject}
      onOpenProjectSpace={handleOpenProjectSpace}
      onNewProject={props.onNewProject}
      onOpenCommandPalette={props.onOpenCommandPalette}
      inSheet={inSheet}
      fillWidth={!inSheet}
    />
  );

  const renderInspector = (inSheet: boolean) => (
    <RightInspectorPane
      mode={inspectorMode()}
      workspaceFiles={props.workspaceFiles ?? []}
      onSelectFile={props.onSelectFile}
      onListSubdir={props.onListSubdir}
      recentArtifacts={props.recentArtifacts}
      contextUsage={props.contextUsage}
      stageSummary={props.stageSummary}
      todos={props.todos}
      isRunning={isRunning()}
      workspacePath={
        props.route === "conversation"
          ? workspaceLabel(props.workspacePath || activeSession()?.cwd || "")
          : (props.workspacePath ?? activeSession()?.cwd)
      }
      showLegacyMemory={props.showLegacyMemory}
      memoryItems={props.memoryItems}
      onSaveMemory={props.onSaveMemory}
      noteContext={props.noteContext}
      knowledgeDiffText={props.knowledgeDiffText}
      memoryProposals={props.memoryProposals}
      onResolveMemoryProposal={props.onResolveMemoryProposal}
      knowledgeProposals={props.knowledgeProposals}
      defaultPreviewProposalId={props.defaultPreviewProposalId}
      onPreviewKnowledgeProposal={props.onPreviewKnowledgeProposal}
      onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
      proposalError={props.proposalError}
      onClearProposalError={props.onClearProposalError}
      projects={props.projects}
      activeProjectCwd={props.activeProjectCwd}
      previewArtifact={props.previewArtifact}
      artifactPreviewSlot={props.artifactPreviewSlot}
      onCloseArtifactPreview={props.onCloseArtifactPreview}
      customSlot={props.customInspectorSlot}
      customTitle={props.customInspectorTitle}
      inSheet={inSheet}
    />
  );

  return (
    <View
      testID={props.testID ?? "workbench-shell"}
      style={{
        ...shellBackdropStyle(),
        flex: 1,
        width: "100%",
        height: "100%",
        flexDirection: "column",
      }}
    >
      {/* Integrated 42px Native TitleBar TopBar with active session capsule tabs */}
      <TopBar
        compact={isCompact()}
        sidebarOpen={isCompact() ? mobileSessionsOpen() : desktopSidebarOpen()}
        onToggleSidebar={toggleSidebar}
        inspectorOpen={isCompact() ? mobileInspectorOpen() : desktopInspectorOpen()}
        onToggleInspector={toggleInspector}
        inspectorSupported={inspectorSupported()}
        hideInspectorToggle={hideInspectorToggle()}
        breadcrumbPrefix={breadcrumbPrefix()}
        title={headerTitle()}
        isRunning={isRunning()}
        route={props.route}
        sessions={props.sessions}
        activeSessionId={props.activeSessionId}
        dismissedSessionTabIds={dismissedTabIds()}
        onSelectSession={handleSelectSession}
        onDismissSessionTab={handleDismissSessionTab}
      />

      {/* Desktop: Native 3-Pane ResizablePanelGroup with Floating-Card Stage */}
      <If when={!isCompact()}>
        <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
          <ResizablePanelGroup
            testID="workbench-split-group"
            axis="horizontal"
            handleStyle={{ backgroundColor: "transparent", width: 1 }}
            renderHandle={(ctx) => {
              const isRightHandle =
                desktopInspectorOpen() &&
                ((desktopSidebarOpen() && ctx.index === 1) ||
                  (!desktopSidebarOpen() && ctx.index === 0));
              return (
                <View
                  testID={isRightHandle ? "rail-resize" : "sidebar-resize"}
                  style={{
                    height: 36,
                    width: 3,
                    borderRadius: RADIUS.pill,
                    backgroundColor: palette().borderStrong,
                  }}
                />
              );
            }}
          >
            <ResizablePanel
              testID="workbench-left-panel"
              visible={desktopSidebarOpen()}
              fixed={true}
              size={leftWidth()}
              minSize={PAGE.sidebarMin}
              maxSize={PAGE.sidebarMax}
              onResize={(e) => {
                const clamped = clampLeftSidebarWidth(e.size);
                leftWidth.set(clamped);
                saveLeftSidebarWidth(clamped);
              }}
              style={{ flexDirection: "column", minHeight: 0, overflow: "hidden" }}
            >
              {renderSidebar(false)}
            </ResizablePanel>

            <ResizablePanel
              testID="workbench-center-panel"
              minSize={PAGE.stageMin}
              style={{
                flexDirection: "column",
                minWidth: 0,
                minHeight: 0,
                padding: 6,
              }}
            >
              <View
                testID="workbench-stage"
                style={{
                  ...surfaceProps("stage"),
                  flex: 1,
                  flexDirection: "column",
                  minWidth: 0,
                  minHeight: 0,
                  borderRadius: RADIUS.panel,
                  borderWidth: 1,
                  overflow: "hidden",
                }}
              >
                <If when={isRunning()}>
                  <HorizonStreamBar testID="workbench-running-stream" active={true} height={2} />
                </If>
                <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
              </View>
            </ResizablePanel>

            <ResizablePanel
              testID={resolveRailTestID(props.route)}
              visible={desktopInspectorOpen()}
              fixed={true}
              size={rightWidth()}
              minSize={PAGE.inspectorMin}
              maxSize={PAGE.inspectorMax}
              onResize={(e) => {
                const clamped = clampRightInspectorWidth(e.size);
                rightWidth.set(clamped);
                saveRightInspectorWidth(clamped);
              }}
              style={{
                ...surfaceProps("chrome"),
                flexDirection: "column",
                minHeight: 0,
                borderLeftWidth: 1,
                overflow: "hidden",
              }}
            >
              <View style={{ flex: 1, minHeight: 0 }}>
                {renderInspector(true)}
                <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}>
                  <MemorySources session={props.activeSessionId} />
                </If>
              </View>
            </ResizablePanel>
          </ResizablePanelGroup>
        </View>
      </If>

      {/* Compact (< 900px): Single-column stage + bottom tab bar */}
      <If when={isCompact()}>
        <View
          testID="workbench-stage"
          style={{
            ...surfaceProps("stage"),
            flex: 1,
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <If when={isRunning()}>
            <HorizonStreamBar testID="workbench-running-stream" active={true} height={2} />
          </If>
          <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
          <MobileTabBar route={props.route} onRouteChange={handleRouteChange} />
        </View>
      </If>

      {/* Global Bottom Plugin StatusBar (desktop) */}
      <If when={!isCompact() && (props.statusBarItems?.length ?? 0) > 0}>
        <StatusBar
          items={(props.statusBarItems ?? []).map((item) =>
            item.id === "project" && workspaceLabel(item.label) !== item.label
              ? { ...item, label: workspaceLabel(item.label), detail: undefined }
              : item,
          )}
        />
      </If>

      {/* Compact / Mobile Sheets */}
      <If when={isCompact()}>
        <EditorialSheet
          testID="mobile-sessions-sheet"
          open={mobileSessionsOpen()}
          side="left"
          title={shellStr("mobile.sessionsTitle")}
          onClose={() => mobileSessionsOpen.set(false)}
        >
          {renderSidebar(true)}
        </EditorialSheet>

        <EditorialSheet
          testID="mobile-inspector-sheet"
          open={mobileInspectorOpen()}
          side="bottom"
          title={shellStr("mobile.inspectorTitle")}
          onClose={() => mobileInspectorOpen.set(false)}
        >
          {renderInspector(true)}
          <If when={props.route === "conversation" && !props.previewArtifact}>
            <MemorySources session={props.activeSessionId} />
          </If>
        </EditorialSheet>
      </If>
    </View>
  );
}
