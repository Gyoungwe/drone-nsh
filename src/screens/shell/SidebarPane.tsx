import { signal, Text, View } from "nsh";
import { Button, Input, TitleBar } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { language, t, type I18nKey } from "../../i18n";
import { SlidingIndicator } from "../../motion";
import { fieldStyle, ScrollArea, UiIcon, V2Button, type UiIconName } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import {
  DEFAULT_SIDEBAR_PROJECT_PREFS,
  groupSessionsByProject,
  hideProjectGroup,
  loadSidebarProjectPrefs,
  normalizeProjectCwd,
  restoreAllHiddenProjects,
  saveSidebarProjectPrefs,
  setProjectAlias,
  type SidebarProjectGroup,
  type SidebarProjectPrefs,
} from "./sidebar-projects";
import { SidebarModals } from "./SidebarModals";
import { buildSidebarProjectMenuGroups, revealProjectDirectory, SidebarProjectList } from "./SidebarProjectList";
import { SidebarSettingsButton } from "./SidebarSettingsButton";
import { SidebarToggleButton } from "./sidebar-toggle-button";
import { shellStr } from "./strings";
import { workbenchWindowRegistry } from "./workbench-window-registry";

export type ShellRoute =
  | "home"
  | "projects"
  | "conversation"
  | "knowledge"
  | "literature"
  | "squadron"
  | "resources"
  | "settings";

export interface SidebarPaneProps {
  /** Active top-level route. */
  route: ShellRoute;
  /** Change active route. */
  onRouteChange: (route: ShellRoute) => void;
  /** All known research sessions (archived sessions are hidden automatically). */
  sessions: readonly SessionSummary[];
  /** Registered project spaces used to group and label sessions. */
  projects?: readonly ProjectSpace[];
  /** Currently selected session ID (if any). */
  activeSessionId?: string | null;
  /** Create a new research session. */
  onNewSession: () => void;
  /** Create a new research session inside a specific project directory. */
  onNewSessionInProject?: (cwd: string) => void;
  /** Select an existing session (opens conversation route). */
  onSelectSession: (sessionId: string) => void;
  /** Archive a session. */
  onArchiveSession: (sessionId: string) => void;
  /** Optional override for opening a session in a standalone secondary window. */
  onOpenSessionInNewWindow?: (session: SessionSummary) => void;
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
  /** Trigger creating a new project (defaults to navigating to Projects route). */
  onNewProject?: () => void;
  /** Optional override for revealing a project directory in the OS file manager. */
  onRevealProject?: (cwd: string) => void;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  /** Collapse the sidebar from the `[◧]` at the header's right (desktop). */
  onCollapseSidebar?: () => void;
  /** Open System Settings from the row pinned at the bottom of the sidebar card (desktop). */
  onOpenSettings?: () => void;
  /** Compact/sheet mode flag (expands to full width inside EditorialSheet). */
  inSheet?: boolean;
  /** Fill parent ResizablePanel width on desktop. */
  fillWidth?: boolean;
  testID?: string;
}

const NAV_ROUTES: readonly { id: Exclude<ShellRoute, "conversation" | "settings">; i18nKey: I18nKey; icon: UiIconName }[] = [
  { id: "home", i18nKey: "nav.home", icon: "home" },
  { id: "projects", i18nKey: "nav.projects", icon: "folder" },
  { id: "knowledge", i18nKey: "nav.knowledge", icon: "layers" },
  { id: "literature", i18nKey: "nav.literature", icon: "book-open" },
  { id: "squadron", i18nKey: "nav.squadron", icon: "bot" },
  { id: "resources", i18nKey: "nav.resources", icon: "package" },
];

/** Compact/mobile drawer includes System Settings because the desktop StatusBar is hidden in compact mode. */
const COMPACT_NAV_ROUTES: readonly { id: Exclude<ShellRoute, "conversation">; i18nKey: I18nKey; icon: UiIconName }[] = [
  ...NAV_ROUTES,
  { id: "settings", i18nKey: "nav.settings", icon: "settings" },
];

const NAV_ROW_HEIGHT = 32;

/**
 * Quiet Paper Light left sidebar rail (`248pt` desktop width, `1px` right hairline).
 * Top: Brand + New Research CTA + ⌘K.
 * Middle: 6 primary routes with 120fps SlidingIndicator.
 * Bottom: Searchable running sessions + draggable project-grouped sessions accordion
 * with context-menu management (open in new window, rename, move, archive, delete).
 */
export function SidebarPane(props: SidebarPaneProps) {
  const searchQuery = signal("");
  const prefs = signal<SidebarProjectPrefs>(DEFAULT_SIDEBAR_PROJECT_PREFS);
  const showAllGroups = signal<Readonly<Record<string, boolean>>>({});

  const renameSessionTarget = signal<SessionSummary | null>(null);
  const renameSessionDraft = signal("");
  const moveSessionTarget = signal<SessionSummary | null>(null);
  const deleteSessionTarget = signal<SessionSummary | null>(null);
  const renameProjectTarget = signal<SidebarProjectGroup | null>(null);
  const renameProjectDraft = signal("");

  let userMutatedPrefs = false;
  void loadSidebarProjectPrefs().then((loaded) => {
    if (!userMutatedPrefs) prefs.set(loaded);
  });

  const updatePrefs = (updater: (cur: SidebarProjectPrefs) => SidebarProjectPrefs) => {
    userMutatedPrefs = true;
    const next = updater(prefs());
    prefs.set(next);
    void saveSidebarProjectPrefs(next);
  };

  const hasQuery = () => searchQuery().trim().length > 0;

  const runningSessions = () => {
    const q = searchQuery().trim().toLowerCase();
    return props.sessions
      .filter((s) => {
        if (s.archived || !s.running) return false;
        if (!q) return true;
        return s.title.toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q);
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  };

  const groupedResult = () =>
    groupSessionsByProject(props.sessions, props.projects ?? [], prefs(), {
      query: searchQuery(),
      locale: language() === "zh" ? "zh-CN" : "en-US",
      dailyLabel: shellStr("sidebar.dailySpace"),
    });

  const moveTargetGroups = (): readonly SidebarProjectGroup[] => {
    const target = moveSessionTarget();
    if (!target) return [];
    const targetNorm = normalizeProjectCwd(target.cwd);
    const all = groupSessionsByProject(props.sessions, props.projects ?? [], prefs(), {
      locale: language() === "zh" ? "zh-CN" : "en-US",
      dailyLabel: shellStr("sidebar.dailySpace"),
    }).groups;
    return all.filter((g) => normalizeProjectCwd(g.cwd) !== targetNorm && !g.daily);
  };

  const navRoutes = () => (props.inSheet ? COMPACT_NAV_ROUTES : NAV_ROUTES);
  const activeNavIndex = () => navRoutes().findIndex((r) => r.id === props.route);

  const handleOpenSessionInNewWindow = (session: SessionSummary) => {
    if (props.onOpenSessionInNewWindow) {
      props.onOpenSessionInNewWindow(session);
      return;
    }
    workbenchWindowRegistry.openPanelInSecondaryWindow(`session:${session.id}`, {
      title: session.title,
      sessionId: session.id,
    });
  };

  const handleConfirmRenameSession = () => {
    const target = renameSessionTarget();
    const nextTitle = renameSessionDraft().trim();
    if (target && nextTitle) props.onRenameSession?.(target.id, nextTitle);
    renameSessionTarget.set(null);
    renameSessionDraft.set("");
  };

  const handleConfirmRenameProject = () => {
    const target = renameProjectTarget();
    const nextName = renameProjectDraft().trim();
    if (target && !target.daily && nextName) {
      if (target.projectId && props.onRenameProject) {
        props.onRenameProject(target.projectId, nextName);
        if (prefs().aliases[target.key]) updatePrefs((cur) => setProjectAlias(cur, target.cwd, ""));
      } else {
        updatePrefs((cur) => setProjectAlias(cur, target.cwd, nextName));
      }
    }
    renameProjectTarget.set(null);
    renameProjectDraft.set("");
  };

  const handleConfirmDeleteSession = () => {
    const target = deleteSessionTarget();
    if (target) {
      if (props.onDeleteSession) props.onDeleteSession(target.id);
      else props.onArchiveSession(target.id);
    }
    deleteSessionTarget.set(null);
  };

  const buildProjectMenuGroups = (group: SidebarProjectGroup) =>
    buildSidebarProjectMenuGroups(group, {
      onNewSession: (cwd) => (props.onNewSessionInProject ? props.onNewSessionInProject(cwd) : props.onNewSession()),
      onOpenProjectSpace: (g) => (props.onOpenProjectSpace ? props.onOpenProjectSpace(g.projectId ?? g.cwd) : props.onRouteChange("projects")),
      onRevealProject: (cwd) => (props.onRevealProject ? props.onRevealProject(cwd) : revealProjectDirectory(cwd)),
      onRenameProject: (g) => { renameProjectDraft.set(g.label); renameProjectTarget.set(g); },
      onHideProject: (cwd) => updatePrefs((cur) => hideProjectGroup(cur, cwd)),
    });

  const searchButton = () => (
    <V2Button testID="sidebar-cmdk" variant="ghost" size="xs" iconOnly height={28}
      accessibilityLabel={t("nav.commandPalette") + " ⌘K"} onPress={() => props.onOpenCommandPalette?.()}>
      <UiIcon name="search" size={15} color={palette().inkMuted} strokeWidth={1.6} />
    </V2Button>
  );
  return (
    <View
      testID={props.testID ?? "workbench-sidebar"}
      style={{
        ...(props.inSheet
          ? { backgroundColor: palette().surfaceSubtle }
          : props.fillWidth
            ? { backgroundColor: "transparent" }
            : surfaceProps("panel")),
        width: props.inSheet || props.fillWidth ? "100%" : PAGE.sidebar,
        minWidth: 0,
        overflow: "hidden",
        flex: 1,
        minHeight: 0,
        borderRightWidth: props.inSheet || props.fillWidth ? 0 : 1,
        borderRightColor: palette().border,
      }}
    >
      <View
        style={{
          paddingHorizontal: 10,
          paddingTop: props.inSheet ? 4 : 10,
          paddingBottom: 10,
          gap: 10,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <If when={!props.inSheet}>
          <TitleBar testID="sidebar-header-titlebar" desktop={{ windowDrag: true }} style={{ width: "100%", minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, minHeight: 28, marginTop: -4 }}>
            <View style={{ flex: 1, minWidth: 0, overflow: "hidden", flexDirection: "row", alignItems: "center", gap: 5 }}>
              <UiIcon name="sparkles" size={15} color={palette().accent} />
              <Text testID="sidebar-brand-title" style={{ flexShrink: 0, fontFamily: "Georgia", fontSize: 17, fontWeight: "600", color: palette().ink, numberOfLines: 1 }}>Drone</Text>
            </View>
            <View desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
              {searchButton()}
              <If when={Boolean(props.onCollapseSidebar)}>
                <View testID="sidebar-header-toggle-slot" style={{ flexShrink: 0 }}>
                  <SidebarToggleButton open={true} onPress={() => props.onCollapseSidebar?.()} />
                </View>
              </If>
            </View>
          </TitleBar>
        </If>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ flex: 1 }}>
            <V2Button testID="sidebar-new-session" variant="primary" onPress={props.onNewSession}>
              <View style={{ width: "100%", flexDirection: "row", alignItems: "center", gap: 7 }}>
                <UiIcon name="sparkles" size={14} color={palette().primaryForeground} />
                <Text style={{ flex: 1, color: palette().primaryForeground, fontWeight: "600", fontSize: 13 }}>
                  {language() === "zh" ? "新建研究" : "New research"}
                </Text>
                <Text style={{ fontSize: 11, color: palette().primaryForeground, opacity: 0.7 }}>⌘N</Text>
              </View>
            </V2Button>
          </View>
          <If when={props.inSheet}>{searchButton()}</If>
        </View>

        <View testID="sidebar-nav-routes" style={{ position: "relative", gap: 2 }}>
          <If when={activeNavIndex() >= 0}>
            <SlidingIndicator
              testID="sidebar-nav-indicator"
              variant="bar"
              x={0}
              y={activeNavIndex() * (NAV_ROW_HEIGHT + 2) + 7}
              width={2.5}
              height={18}
              color={palette().ink}
            />
          </If>
          <Each of={navRoutes()} key={(r) => r.id}>
            {(item) => {
              const isSelected = () => props.route === item().id;
              return (
                <Button
                  testID={`sidebar-nav-${item().id}`}
                  selected={isSelected()}
                  onPress={() => props.onRouteChange(item().id)}
                  style={{
                    height: NAV_ROW_HEIGHT,
                    paddingHorizontal: 10,
                    borderRadius: RADIUS.control,
                    backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                  hoverStyle={{ backgroundColor: palette().surfaceHover }}
                >
                  <UiIcon name={item().icon} size={14} color={isSelected() ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: isSelected() ? "600" : "400", color: isSelected() ? palette().ink : palette().inkMuted }}>
                    {t(item().i18nKey)}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </View>

      <View style={{ paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4 }}>
        <Input
          testID="sidebar-session-search"
          accessibilityLabel={shellStr("sidebar.searchPlaceholder")}
          value={searchQuery()}
          placeholder={shellStr("sidebar.searchPlaceholder")}
          onChange={(e) => searchQuery.set(e.value)}
          style={{
            ...fieldStyle({ density: "compact", tone: "surface" }),
            height: 30,
            paddingHorizontal: 9,
            borderWidth: 0, backgroundColor: palette().paperTint,
            fontSize: TYPOGRAPHY.fontSize.sm,
          }}
        />
      </View>

      <ScrollArea testID="sidebar-session-list" scrollbarInsetRight={2} contentStyle={{ paddingLeft: 8, paddingRight: 14, paddingVertical: 8, gap: 10 }}>
        <SidebarProjectList
          route={props.route}
          activeSessionId={props.activeSessionId}
          hasQuery={hasQuery()}
          runningSessions={runningSessions()}
          groups={groupedResult().groups}
          hiddenCount={groupedResult().hiddenCount}
          prefs={prefs()}
          showAllGroups={showAllGroups()}
          query={searchQuery()}
          updatePrefs={updatePrefs}
          onReorderProjects={(keys) => updatePrefs((cur) => ({ ...cur, sort: "manual", manualOrder: [...keys] }))}
          onNewProject={() => (props.onNewProject ? props.onNewProject() : props.onRouteChange("projects"))}
          onToggleShowAll={(key) => showAllGroups.set({ ...showAllGroups(), [key]: !showAllGroups()[key] })}
          onRestoreHiddenProjects={() => updatePrefs((cur) => restoreAllHiddenProjects(cur))}
          onNewSessionInProject={(cwd) => (props.onNewSessionInProject ? props.onNewSessionInProject(cwd) : props.onNewSession())}
          buildProjectMenuGroups={buildProjectMenuGroups}
          onSelectSession={props.onSelectSession}
          onArchiveSession={props.onArchiveSession}
          onOpenSessionInNewWindow={handleOpenSessionInNewWindow}
          onRequestRenameSession={props.onRenameSession ? (s) => { renameSessionDraft.set(s.title); renameSessionTarget.set(s); } : undefined}
          onRequestMoveSession={props.onMoveSessionToProject ? (s) => moveSessionTarget.set(s) : undefined}
          onRequestDeleteSession={props.onDeleteSession ? (s) => deleteSessionTarget.set(s) : undefined}
        />
      </ScrollArea>

      <If when={!props.inSheet && Boolean(props.onOpenSettings)}>
        <SidebarSettingsButton variant="row" active={props.route === "settings"} onPress={() => props.onOpenSettings?.()} />
      </If>

      <SidebarModals
        renameSessionTarget={renameSessionTarget()}
        renameSessionDraft={renameSessionDraft()}
        onRenameSessionDraftChange={(v) => renameSessionDraft.set(v)}
        onCloseRenameSession={() => { renameSessionTarget.set(null); renameSessionDraft.set(""); }}
        onConfirmRenameSession={handleConfirmRenameSession}
        renameProjectTarget={renameProjectTarget()}
        renameProjectDraft={renameProjectDraft()}
        onRenameProjectDraftChange={(v) => renameProjectDraft.set(v)}
        onCloseRenameProject={() => { renameProjectTarget.set(null); renameProjectDraft.set(""); }}
        onConfirmRenameProject={handleConfirmRenameProject}
        moveSessionTarget={moveSessionTarget()}
        moveTargetGroups={moveTargetGroups()}
        onCloseMoveSession={() => moveSessionTarget.set(null)}
        onSelectMoveTarget={(session, targetCwd) => { props.onMoveSessionToProject?.(session.id, targetCwd); moveSessionTarget.set(null); }}
        deleteSessionTarget={deleteSessionTarget()}
        onCloseDeleteSession={() => deleteSessionTarget.set(null)}
        onConfirmDeleteSession={handleConfirmDeleteSession}
      />
    </View>
  );
}
