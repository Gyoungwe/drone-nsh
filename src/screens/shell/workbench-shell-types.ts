import type { JSX } from "nsh";
import type {
  ContextUsageSnapshot,
  SessionSummary,
  StatusBarItem,
  WorkspaceEntry,
} from "../../client/types";
import type { I18nKey } from "../../i18n";
import type { DockPanelId } from "./DockLayoutManager";
import type { RightInspectorPaneProps } from "./RightInspectorPane";
import type { ShellRoute } from "./SidebarPane";

export type ViewportMode = "auto" | "desktop" | "medium" | "compact";

type InspectorBindings = Pick<
  RightInspectorPaneProps,
  | "activeTab"
  | "onTabChange"
  | "onExpandSwarmSplit"
  | "onLaunchSwarm"
  | "todos"
  | "subagents"
  | "onMentionFile"
  | "onCopyFilePath"
  | "onCompactContext"
  | "compactingContext"
  | "linkedNotes"
  | "matchedMemories"
  | "linkedPapers"
  | "onSelectLink"
  | "computeHosts"
  | "computeJobs"
  | "onOpenGlobalCompute"
  | "onSendJobToAssistant"
  | "onRefreshCompute"
  | "showLegacyMemory"
  | "memoryItems"
  | "onSaveMemory"
  | "noteContext"
  | "knowledgeDiffText"
  | "memoryProposals"
  | "memoryConflicts"
  | "onResolveMemoryConflict"
  | "recentMemoryActivities"
  | "onToggleMemoryLock"
  | "onUndoMemoryActivity"
  | "onOpenMemory"
  | "sessionAcceptedIds"
  | "recentAcceptedMemories"
  | "recentAcceptedScope"
  | "onRecentAcceptedScopeChange"
  | "onResolveMemoryProposal"
  | "knowledgeProposals"
  | "knowledgeHistory"
  | "onOpenChangeSetView"
  | "onOpenNote"
  | "onUndoKnowledgeProposal"
  | "defaultPreviewProposalId"
  | "onPreviewKnowledgeProposal"
  | "onResolveKnowledgeProposal"
  | "proposalError"
  | "onClearProposalError"
  | "projects"
  | "activeProjectCwd"
  | "previewArtifact"
  | "artifactPreviewSlot"
  | "onCloseArtifactPreview"
  | "client"
>;

export interface WorkbenchShellProps extends InspectorBindings {
  /** Active top-level route. */
  route: ShellRoute;
  /** Switch top-level route. */
  onRouteChange: (route: ShellRoute) => void;
  /** Research sessions displayed in the left sidebar. */
  sessions: readonly SessionSummary[];
  /** Currently active session ID (if any). */
  activeSessionId?: string | null;
  /** Currently focused session ID across split panes (defaults to `activeSessionId`). */
  focusedSessionId?: string | null;
  /** Active project name for topbar breadcrumb. */
  activeProjectName?: string;
  /** Create a new research session. */
  onNewSession: () => void;
  /** Create a new research session inside a specific project directory. */
  onNewSessionInProject?: (cwd: string) => void;
  /** Select a session from the sidebar. */
  onSelectSession: (sessionId: string) => void;
  /** Open/sync a session selected into a desktop Dock `session:<id>` tab (keeps `stage` route intact). */
  onSelectSessionTab?: (sessionId: string) => boolean | void;
  /** Focus a session shown in a pane (tab switch in a shared pane, merge, pane click): inspector follows. */
  onFocusDockSession?: (sessionId: string) => void;
  /** Clear focused session when a non-session tab activates or the last session tab closes. */
  onClearFocusedSession?: () => void;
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
  /** Called whenever desktop left sidebar width changes (including drag resize). */
  onSidebarWidthChange?: (width: number) => void;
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
  /** Controlled bottom Terminal dock open state (toggled via Cmd+`). */
  terminalOpen?: boolean;
  /** Callback when bottom Terminal dock open state changes. */
  onTerminalOpenChange?: (open: boolean) => void;
  /** Optional custom slot rendered in the coplanar literature DockArea panel. */
  literatureDockSlot?: JSX.Element;
  /** Optional custom slot rendered in the coplanar knowledge DockArea panel. */
  knowledgeDockSlot?: JSX.Element;
  /** Optional custom slot rendered in the bottom Terminal DockArea panel (Wave 3 `<Terminal>`). */
  terminalDockSlot?: JSX.Element;
  /** Callback when a DockArea tab is dragged outside the main window to tear into a detached `<Window>`. */
  onTearOutPanel?: (panel: DockPanelId, screenPoint: { x: number; y: number } | null) => void;
  /** Optional callback reporting estimated rendered widths (px) for each active DockArea panel. */
  onDockPanelWidthsChange?: (widths: Readonly<Partial<Record<DockPanelId, number>>>) => void;
  /** Optional callback when the set of open DockArea panels changes. */
  onDockPanelsChange?: (panels: readonly DockPanelId[]) => void;
  /** Force viewport layout mode ("auto" | "desktop" | "compact") for responsive testing. */
  viewportMode?: ViewportMode;
  /** Active screen mounted inside the center stage. */
  children?: JSX.Element;
  testID?: string;
}

export const ROUTE_TITLES: Record<ShellRoute, I18nKey> = {
  home: "nav.home",
  projects: "nav.projects",
  conversation: "nav.conversation",
  knowledge: "nav.knowledge",
  literature: "nav.literature",
  slides: "nav.slides",
  squadron: "nav.squadron",
  resources: "nav.resources",
  settings: "nav.settings",
};

/** Settings, 资源库 and 演示工作室: pages whose right rail only opens for a custom preview. */
export function isShelfRoute(route: ShellRoute): boolean {
  return route === "settings" || route === "resources" || route === "slides";
}

export function resolveRailTestID(route: ShellRoute): string {
  if (route === "conversation") return "conversation-rail";
  if (route === "knowledge") return "knowledge-rail";
  if (isShelfRoute(route)) return "settings-rail";
  return "projects-rail";
}
