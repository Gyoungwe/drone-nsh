import { PAGE, isCompactWidth } from "../../theme/page";
import {
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  PanResponder,
  signal,
  View,
  windowSize,
  type JSX,
} from "nsh";
import type {
  ContextUsageSnapshot,
  SessionSummary,
  StatusBarItem,
  WorkspaceEntry,
} from "../../client/types";
import { t, type I18nKey } from "../../i18n";
import {MemorySources} from "../conversation/Sources";
import {railWidth,sessionTitle,workspaceLabel} from "../conversation/layout";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet } from "../../primitives";
import { palette, RADIUS } from "../../theme";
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

export type { ArtifactPreviewInfo, InspectorMode, InspectorTodoItem, ShellRoute };
export type ViewportMode = "auto" | "desktop" | "compact";

type InspectorBindings = Pick<import("./RightInspectorPane").RightInspectorPaneProps,
  "todos" | "showLegacyMemory" | "memoryItems" | "onSaveMemory" | "noteContext" | "knowledgeDiffText" |
  "memoryProposals" | "onResolveMemoryProposal" |
  "knowledgeProposals" | "defaultPreviewProposalId" | "onPreviewKnowledgeProposal" | "onResolveKnowledgeProposal" |
  "proposalError" | "onClearProposalError" |
  "projects" | "activeProjectCwd" | "previewArtifact" | "artifactPreviewSlot" | "onCloseArtifactPreview">;

export interface WorkbenchShellProps extends InspectorBindings {
  /** Active top-level route. */
  route: ShellRoute;
  /** Switch top-level route. */
  onRouteChange: (route: ShellRoute) => void;
  /** Research sessions displayed in the left sidebar. */
  sessions: readonly SessionSummary[];
  /** Currently active session ID (if any). */
  activeSessionId?: string | null;
  /** Active project name for topbar breadcrumb. */
  activeProjectName?: string;
  /** Create a new research session. */
  onNewSession: () => void;
  /** Create a new research session inside a specific project directory. */
  onNewSessionInProject?: (cwd: string) => void;
  /** Select a session from the sidebar. */
  onSelectSession: (sessionId: string) => void;
  /** Archive a session. */
  onArchiveSession: (sessionId: string) => void;
  /** Rename a session title. */
  onRenameSession?: (sessionId: string, title: string) => void;
  /** Permanently delete a session. */
  onDeleteSession?: (sessionId: string) => void;
  /** Move a session to another project directory. */
  onMoveSessionToProject?: (sessionId: string, targetCwd: string) => void;
  /** Rename a registered project space. */
  onRenameProject?: (projectId: string, name: string) => void;
  /** Open the Projects screen focused on a specific project. */
  onOpenProjectSpace?: (projectIdOrCwd: string) => void;
  /** Trigger creating a new project. */
  onNewProject?: () => void;
  /** Workspace files shown in RightInspectorPane. */
  workspaceFiles?: readonly WorkspaceEntry[];
  /** Callback when a workspace file is clicked. */
  onSelectFile?: (entry: WorkspaceEntry) => void;
  /** Lazy subdirectory loader for expandable file trees in RightInspectorPane. */
  onListSubdir?: (subPath: string) => Promise<WorkspaceEntry[]>;
  /** Optional explicit recent deliverables for Projects mode inspector. */
  recentArtifacts?: readonly WorkspaceEntry[];
  /** Called whenever desktop right inspector width changes (including drag resize). */
  onInspectorWidthChange?: (width: number) => void;
  /** Context window usage snapshot for RightInspectorPane. */
  contextUsage?: ContextUsageSnapshot;
  /** Active session stage summary text. */
  stageSummary?: string;
  /** Active workspace directory path for inspector display. */
  workspacePath?: string;
  /** Whether a custom coplanar inspector slot is active. */
  hasCustomInspector?: boolean;
  /** Generic coplanar right-pane custom slot (Bot SOUL/MEMORY, HPC Logs, Skill Guide). */
  customInspectorSlot?: JSX.Element;
  /** Title for `customInspectorSlot`. */
  customInspectorTitle?: string;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  /** Global bottom plugin status bar slots. */
  statusBarItems?: readonly StatusBarItem[];
  /** Initial desktop left sidebar open state (default true). */
  defaultSidebarOpen?: boolean;
  /** Initial desktop right inspector open state. */
  defaultInspectorOpen?: boolean;
  /** Controlled desktop left sidebar open state. */
  sidebarOpen?: boolean;
  /** Controlled desktop left sidebar toggle callback. */
  onSidebarOpenChange?: (open: boolean) => void;
  /** Controlled desktop right inspector open state. */
  inspectorOpen?: boolean;
  /** Controlled desktop right inspector toggle callback. */
  onInspectorOpenChange?: (open: boolean) => void;
  /** Force viewport layout mode ("auto" | "desktop" | "compact") for responsive testing. */
  viewportMode?: ViewportMode;
  /** Active screen mounted inside the center stage. */
  children?: JSX.Element;
  testID?: string;
}

const ROUTE_TITLES: Record<ShellRoute, I18nKey> = {
  home: "nav.home",
  projects: "nav.projects",
  conversation: "nav.conversation",
  knowledge: "nav.knowledge",
  literature: "nav.literature",
  squadron: "nav.squadron",
  settings: "nav.settings",
};

/**
 * Unified Drone NSH Workbench Shell (Quiet Paper Light):
 * - Desktop: coplanar 3-pane workbench (6-item left rail + ultra-slim topbar & stage + adaptive right inspector)
 *   seated cleanly above a 27px full-width global plugin `StatusBar`.
 * - Compact / Mobile: bottom 44pt+ tab bar + EditorialSheet drawers.
 */
export function WorkbenchShell(props: WorkbenchShellProps) {
  const internalSidebarOpen = signal(props.defaultSidebarOpen ?? true);
  const internalInspectorOpen = signal(props.defaultInspectorOpen ?? false);
  const mobileSessionsOpen = signal(false);
  const mobileInspectorOpen = signal(false);

  const isCompact = computed(() => {
    const mode = props.viewportMode ?? "auto";
    if (mode === "compact") return true;
    if (mode === "desktop") return false;
    return horizontalSizeClass() === "compact" || isCompactWidth(windowSize().width);
  });

  const desktopSidebarOpen = () =>
    props.sidebarOpen !== undefined ? props.sidebarOpen : internalSidebarOpen();

  const requestedWidth = signal<number>(PAGE.inspector);
  const available = () => windowSize().width - (desktopSidebarOpen() ? PAGE.sidebar : 0);
  const width=()=>railWidth(requestedWidth(),available());
  let start: number = PAGE.inspector;
  const pan=PanResponder.create({
    onStartShouldSetPanResponder:()=>true,
    onMoveShouldSetPanResponder:()=>true,
    onPanResponderGrant:()=>{start=width();},
    onPanResponderMove:(_,gesture)=>requestedWidth.set(railWidth(start-gesture.dx,available())),
  });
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

  const resizableRail = () =>
    props.route === "conversation" ||
    props.route === "projects" ||
    props.route === "knowledge" ||
    props.route === "squadron" ||
    (props.route === "settings" && Boolean(props.hasCustomInspector));

  effect(() => {
    const activeWidth =
      !isCompact() && desktopInspectorOpen()
        ? resizableRail()
          ? width()
          : PAGE.inspector
        : 0;
    props.onInspectorWidthChange?.(activeWidth);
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
      ? (sessionTitle(activeSession()?.title ?? t("nav.conversation")))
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
    props.onSelectSession(sessionId);
    if (isCompact()) mobileSessionsOpen.set(false);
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
      workspacePath={props.route==="conversation" ? workspaceLabel(props.workspacePath||activeSession()?.cwd||"") : props.workspacePath ?? activeSession()?.cwd}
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
        flex: 1,
        width: "100%",
        height: "100%",
        backgroundColor: palette().canvas,
        flexDirection: "column",
      }}
    >
      {/* Full-width Coplanar TopBar (fixed outer left/right panel toggles, zero jump) */}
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
      />

      {/* Main 3-Pane Coplanar Body (desktop push/split with zero scrim) */}
      <View
        style={{
          flex: 1,
          minHeight: 0,
          flexDirection: isCompact() ? "column" : "row",
        }}
      >
        <If when={!isCompact() && desktopSidebarOpen()}>
          {renderSidebar(false)}
        </If>

        <View
          testID="workbench-stage"
          style={{
            flex: 1,
            minWidth: 0,
            backgroundColor: palette().canvas,
          }}
        >
          <If when={isRunning()}>
            <HorizonStreamBar testID="workbench-running-stream" active={true} height={2} />
          </If>

          <View style={{ flex: 1, minHeight: 0 }}>
            {props.children}
          </View>

          <If when={isCompact()}>
            <MobileTabBar
              route={props.route}
              onRouteChange={handleRouteChange}
            />
          </If>
        </View>

        <If when={!isCompact() && desktopInspectorOpen()}>
          <If when={resizableRail()}>
            <View
              testID={
                props.route === "conversation"
                  ? "conversation-rail"
                  : props.route === "knowledge"
                    ? "knowledge-rail"
                    : props.route === "settings"
                      ? "settings-rail"
                      : "projects-rail"
              }
              style={{ width: width(), borderLeftWidth: 1, borderLeftColor: palette().border }}
            >
              {renderInspector(true)}
              <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}>
                <MemorySources session={props.activeSessionId} />
              </If>
              <View
                testID="rail-resize"
                {...pan.panHandlers}
                style={{ position: "absolute", top: 0, bottom: 0, left: -5, width: 12, justifyContent: "center", alignItems: "center" }}
              >
                <View style={{ height: 38, width: 3, backgroundColor: palette().borderStrong, borderRadius: RADIUS.pill }} />
              </View>
            </View>
          </If>
          <If when={!resizableRail()}>{renderInspector(false)}</If>
        </If>
      </View>

      {/* Global Bottom Plugin StatusBar (desktop) */}
      <If when={!isCompact() && (props.statusBarItems?.length ?? 0) > 0}>
        <StatusBar items={(props.statusBarItems ?? []).map(item=>item.id==="project" && workspaceLabel(item.label)!==item.label?{...item,label:workspaceLabel(item.label),detail:undefined}:item)} />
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
          <If when={props.route==="conversation" && !props.previewArtifact}><MemorySources session={props.activeSessionId}/></If>
        </EditorialSheet>
      </If>
    </View>
  );
}
