import {
  computed,
  horizontalSizeClass,
  signal,
  View,
  windowSize,
  type JSX,
} from "nsh";
import type {
  ConnectionState,
  ContextUsageSnapshot,
  DriverKind,
  SessionSummary,
  WorkspaceEntry,
} from "../../client/types";
import { t } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet } from "../../primitives";
import { palette, type InsectId } from "../../theme";
import { MobileTabBar } from "./MobileTabBar";
import {
  RightInspectorPane,
  type ArtifactPreviewInfo,
  type InspectorTab,
} from "./RightInspectorPane";
import { SidebarPane, type ShellRoute } from "./SidebarPane";
import { shellStr } from "./strings";
import { TopBar } from "./TopBar";

export type { ArtifactPreviewInfo, InspectorTab, ShellRoute };
export type ViewportMode = "auto" | "desktop" | "compact";

export interface WorkbenchShellProps {
  /** Active top-level route ("home" | "conversation" | "knowledge" | "literature"). */
  route: ShellRoute;
  /** Switch top-level route. */
  onRouteChange: (route: ShellRoute) => void;
  /** Research sessions displayed in the left sidebar. */
  sessions: readonly SessionSummary[];
  /** Currently active session ID (if any). */
  activeSessionId?: string | null;
  /** Create a new research session. */
  onNewSession: () => void;
  /** Select a session from the sidebar. */
  onSelectSession: (sessionId: string) => void;
  /** Archive a session. */
  onArchiveSession: (sessionId: string) => void;
  /** Currently selected insect bot in the 5-insect squadron switcher. */
  activeBot: InsectId;
  /** Switch active insect bot. */
  onSelectBot: (botId: InsectId) => void;
  /** Workspace files shown in RightInspectorPane. */
  workspaceFiles?: readonly WorkspaceEntry[];
  /** Callback when a workspace file is clicked. */
  onSelectFile?: (entry: WorkspaceEntry) => void;
  /** Context window usage snapshot for RightInspectorPane. */
  contextUsage?: ContextUsageSnapshot;
  /** Active session stage summary text. */
  stageSummary?: string;
  /** Optional artifact preview info shown at top of RightInspectorPane. */
  previewArtifact?: ArtifactPreviewInfo | null;
  /** Preview body slot injected by Wave 3. */
  artifactPreviewSlot?: JSX.Element;
  /** Close artifact preview callback. */
  onCloseArtifactPreview?: () => void;
  /** Controlled inspector tab (optional). */
  inspectorTab?: InspectorTab;
  /** Inspector tab change callback. */
  onInspectorTabChange?: (tab: InspectorTab) => void;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  /** Open OpsDrawer. */
  onOpenOpsDrawer?: () => void;
  /** Open SettingsSheet. */
  onOpenSettings?: () => void;
  /** Active backend driver kind. */
  driverKind?: DriverKind;
  /** Current connection state. */
  connectionState?: ConnectionState;
  /** Short active model label for sidebar footer. */
  activeModelLabel?: string;
  /** Initial desktop left sidebar open state (default true). */
  defaultSidebarOpen?: boolean;
  /** Initial desktop right inspector open state (default false, non-intrusive). */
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

const ROUTE_TITLES: Record<ShellRoute, "nav.home" | "nav.conversation" | "nav.knowledge" | "nav.literature"> = {
  home: "nav.home",
  conversation: "nav.conversation",
  knowledge: "nav.knowledge",
  literature: "nav.literature",
};

/**
 * Unified Drone NSH Workbench Shell.
 * - Desktop: coplanar 3-pane Quiet Monochrome v2 workbench (collapsible left rail + center stage + collapsible right inspector, 1px hairline dividers, zero overlapping drawers).
 * - Compact / Mobile: bottom 44pt+ tab bar + left EditorialSheet (sessions) + bottom EditorialSheet (inspector).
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
    return horizontalSizeClass() === "compact" || windowSize().width < 760;
  });

  const desktopSidebarOpen = () =>
    props.sidebarOpen !== undefined ? props.sidebarOpen : internalSidebarOpen();

  const desktopInspectorOpen = () =>
    props.inspectorOpen !== undefined
      ? props.inspectorOpen
      : internalInspectorOpen() || Boolean(props.previewArtifact);

  const toggleSidebar = () => {
    if (isCompact()) {
      mobileSessionsOpen.set(!mobileSessionsOpen());
      return;
    }
    const next = !desktopSidebarOpen();
    if (props.sidebarOpen === undefined) internalSidebarOpen.set(next);
    props.onSidebarOpenChange?.(next);
  };

  const toggleInspector = () => {
    if (isCompact()) {
      mobileInspectorOpen.set(!mobileInspectorOpen());
      return;
    }
    const next = !desktopInspectorOpen();
    if (props.inspectorOpen === undefined) internalInspectorOpen.set(next);
    props.onInspectorOpenChange?.(next);
  };

  const activeSession = () =>
    props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;

  const headerTitle = () => activeSession()?.title ?? t(ROUTE_TITLES[props.route]);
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

  const renderSidebar = (inSheet: boolean) => (
    <SidebarPane
      route={props.route}
      onRouteChange={handleRouteChange}
      sessions={props.sessions}
      activeSessionId={props.activeSessionId}
      onNewSession={handleNewSession}
      onSelectSession={handleSelectSession}
      onArchiveSession={props.onArchiveSession}
      onOpenCommandPalette={props.onOpenCommandPalette}
      onOpenOpsDrawer={props.onOpenOpsDrawer}
      onOpenSettings={props.onOpenSettings}
      driverKind={props.driverKind}
      connectionState={props.connectionState}
      activeModelLabel={props.activeModelLabel}
      inSheet={inSheet}
    />
  );

  const renderInspector = (inSheet: boolean) => (
    <RightInspectorPane
      activeTab={props.inspectorTab}
      onTabChange={props.onInspectorTabChange}
      workspaceFiles={props.workspaceFiles ?? []}
      onSelectFile={props.onSelectFile}
      contextUsage={props.contextUsage}
      stageSummary={props.stageSummary}
      isRunning={isRunning()}
      workspacePath={activeSession()?.cwd}
      activeBot={props.activeBot}
      previewArtifact={props.previewArtifact}
      artifactPreviewSlot={props.artifactPreviewSlot}
      onCloseArtifactPreview={props.onCloseArtifactPreview}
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
        flexDirection: isCompact() ? "column" : "row",
      }}
    >
      {/* Desktop Left Rail (coplanar, never floating over canvas) */}
      <If when={!isCompact() && desktopSidebarOpen()}>
        {renderSidebar(false)}
      </If>

      {/* Center Stage: TopBar + optional luminous stream hairline + Screen content */}
      <View
        testID="workbench-stage"
        style={{
          flex: 1,
          minWidth: 0,
          backgroundColor: palette().canvas,
        }}
      >
        <TopBar
          compact={isCompact()}
          sidebarOpen={isCompact() ? mobileSessionsOpen() : desktopSidebarOpen()}
          onToggleSidebar={toggleSidebar}
          inspectorOpen={isCompact() ? mobileInspectorOpen() : desktopInspectorOpen()}
          onToggleInspector={toggleInspector}
          activeBot={props.activeBot}
          onSelectBot={props.onSelectBot}
          title={headerTitle()}
          isRunning={isRunning()}
          onOpenCommandPalette={props.onOpenCommandPalette}
        />

        <If when={isRunning()}>
          <HorizonStreamBar testID="workbench-running-stream" active={true} height={2} />
        </If>

        <View style={{ flex: 1, minHeight: 0 }}>
          {props.children}
        </View>

        {/* Compact / Mobile Bottom Tab Bar */}
        <If when={isCompact()}>
          <MobileTabBar
            route={props.route}
            onRouteChange={handleRouteChange}
            onOpenOpsDrawer={props.onOpenOpsDrawer}
          />
        </If>
      </View>

      {/* Desktop Right Inspector Rail (coplanar, collapsible) */}
      <If when={!isCompact() && desktopInspectorOpen()}>
        {renderInspector(false)}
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
        </EditorialSheet>
      </If>
    </View>
  );
}
