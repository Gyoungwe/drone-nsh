import { SystemOs } from "drone-host-nshm";
import { openUrl, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { language, t, type I18nKey } from "../../i18n";
import { SlidingIndicator } from "../../motion";
import {
  ContextMenu,
  CountBadge,
  EditorialModal,
  fieldStyle,
  StatusChip,
  UiIcon,
  V2Button,
  type ContextMenuItemSpec,
  type UiIconName,
} from "../../primitives";
import { pathTail } from "../../text";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import {
  DEFAULT_SIDEBAR_PROJECT_PREFS,
  DEFAULT_VISIBLE_SESSIONS_PER_PROJECT,
  groupSessionsByProject,
  hideProjectGroup,
  isProjectGroupExpanded,
  loadSidebarProjectPrefs,
  nextProjectSortMode,
  normalizeProjectCwd,
  restoreAllHiddenProjects,
  saveSidebarProjectPrefs,
  setProjectAlias,
  toggleCollapsedGroup,
  type ProjectSortMode,
  type SidebarProjectGroup,
  type SidebarProjectPrefs,
} from "./sidebar-projects";
import { shellStr } from "./strings";

export type ShellRoute =
  | "home"
  | "projects"
  | "conversation"
  | "knowledge"
  | "literature"
  | "squadron"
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
  /** Compact/sheet mode flag (expands to full width inside EditorialSheet). */
  inSheet?: boolean;
  testID?: string;
}

const NAV_ROUTES: readonly { id: Exclude<ShellRoute, "conversation">; i18nKey: I18nKey; icon: UiIconName }[] = [
  { id: "home", i18nKey: "nav.home", icon: "home" },
  { id: "projects", i18nKey: "nav.projects", icon: "folder" },
  { id: "knowledge", i18nKey: "nav.knowledge", icon: "layers" },
  { id: "literature", i18nKey: "nav.literature", icon: "book-open" },
  { id: "squadron", i18nKey: "nav.squadron", icon: "bot" },
  { id: "settings", i18nKey: "nav.settings", icon: "settings" },
];

const NAV_ROW_HEIGHT = 32;

function revealProjectDirectory(cwd: string) {
  const trimmed = cwd.trim();
  if (!trimmed) return;
  const osAny = SystemOs as unknown as {
    openPath?: (path: string) => unknown;
    openLocalPath?: (path: string) => Promise<boolean>;
  };
  if (typeof osAny?.openPath === "function") {
    try {
      void Promise.resolve(osAny.openPath(trimmed)).catch(() => {});
      return;
    } catch {
      // Fallback below
    }
  }
  if (typeof osAny?.openLocalPath === "function") {
    void osAny.openLocalPath(trimmed).catch(() => {
      void openUrl(`file://${encodeURI(trimmed)}`).catch(() => {});
    });
    return;
  }
  void openUrl(`file://${encodeURI(trimmed)}`).catch(() => {});
}

function sortLabel(sort: ProjectSortMode): string {
  if (sort === "name") return shellStr("sidebar.project.sortName");
  if (sort === "count") return shellStr("sidebar.project.sortCount");
  return shellStr("sidebar.project.sortRecent");
}

/**
 * Quiet Paper Light left sidebar rail (`248pt` desktop width, `1px` right hairline).
 * Top: Brand + New Research CTA + ⌘K.
 * Middle: 6 primary routes with 120fps SlidingIndicator.
 * Bottom: Searchable running sessions + collapsible project-grouped sessions accordion
 * with full V2 context-menu management (rename/move/archive/delete session, new/open/reveal/rename/hide project).
 */
export function SidebarPane(props: SidebarPaneProps) {
  const searchQuery = signal("");
  const prefs = signal<SidebarProjectPrefs>(DEFAULT_SIDEBAR_PROJECT_PREFS);
  const showAllGroups = signal<Readonly<Record<string, boolean>>>({});

  // Lightweight modal states for session & project actions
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

  const activeNavIndex = () => NAV_ROUTES.findIndex((r) => r.id === props.route);

  const handleConfirmRenameSession = () => {
    const target = renameSessionTarget();
    const nextTitle = renameSessionDraft().trim();
    if (target && nextTitle) {
      props.onRenameSession?.(target.id, nextTitle);
    }
    renameSessionTarget.set(null);
    renameSessionDraft.set("");
  };

  const handleConfirmRenameProject = () => {
    const target = renameProjectTarget();
    const nextName = renameProjectDraft().trim();
    if (target && !target.daily && nextName) {
      if (target.projectId && props.onRenameProject) {
        props.onRenameProject(target.projectId, nextName);
        if (prefs().aliases[target.key]) {
          updatePrefs((cur) => setProjectAlias(cur, target.cwd, ""));
        }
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
      if (props.onDeleteSession) {
        props.onDeleteSession(target.id);
      } else {
        props.onArchiveSession(target.id);
      }
    }
    deleteSessionTarget.set(null);
  };

  const buildSessionMenuGroups = (session: SessionSummary): readonly (readonly ContextMenuItemSpec[])[] => {
    const group1: ContextMenuItemSpec[] = [
      {
        id: `open-${session.id}`,
        label: shellStr("sidebar.openSession"),
        onSelect: () => props.onSelectSession(session.id),
      },
      {
        id: `rename-${session.id}`,
        label: shellStr("sidebar.renameSession"),
        disabled: !props.onRenameSession,
        onSelect: () => {
          renameSessionDraft.set(session.title);
          renameSessionTarget.set(session);
        },
      },
    ];
    const group2: ContextMenuItemSpec[] = [
      {
        id: `move-${session.id}`,
        label: shellStr("sidebar.moveSession"),
        disabled: !props.onMoveSessionToProject,
        onSelect: () => moveSessionTarget.set(session),
      },
      {
        id: `archive-${session.id}`,
        label: shellStr("sidebar.archiveSession"),
        onSelect: () => props.onArchiveSession(session.id),
      },
    ];
    const group3: ContextMenuItemSpec[] = [
      {
        id: `delete-${session.id}`,
        label: shellStr("sidebar.deleteSession"),
        danger: true,
        disabled: !props.onDeleteSession,
        onSelect: () => deleteSessionTarget.set(session),
      },
    ];
    return [group1, group2, group3];
  };

  const buildProjectMenuGroups = (group: SidebarProjectGroup): readonly (readonly ContextMenuItemSpec[])[] => {
    const primary: ContextMenuItemSpec[] = [
      {
        id: `proj-new-${group.key}`,
        label: shellStr("sidebar.project.newSession"),
        onSelect: () => {
          if (props.onNewSessionInProject) props.onNewSessionInProject(group.cwd);
          else props.onNewSession();
        },
      },
      {
        id: `proj-open-${group.key}`,
        label: shellStr("sidebar.project.openSpace"),
        onSelect: () => {
          if (props.onOpenProjectSpace) {
            props.onOpenProjectSpace(group.projectId ?? group.cwd);
          } else {
            props.onRouteChange("projects");
          }
        },
      },
    ];
    if (!group.daily && group.cwd) {
      primary.push({
        id: `proj-reveal-${group.key}`,
        label: shellStr("sidebar.project.reveal"),
        onSelect: () => {
          if (props.onRevealProject) props.onRevealProject(group.cwd);
          else revealProjectDirectory(group.cwd);
        },
      });
    }
    if (group.daily) return [primary];
    const secondary: ContextMenuItemSpec[] = [
      {
        id: `proj-rename-${group.key}`,
        label: shellStr("sidebar.project.rename"),
        onSelect: () => {
          renameProjectDraft.set(group.label);
          renameProjectTarget.set(group);
        },
      },
      {
        id: `proj-hide-${group.key}`,
        label: shellStr("sidebar.project.hide"),
        onSelect: () => updatePrefs((cur) => hideProjectGroup(cur, group.cwd)),
      },
    ];
    return [primary, secondary];
  };

  const renderSessionRow = (session: () => SessionSummary, showCwdSubtitle: boolean) => {
    const hovered = signal(false);
    const isSelected = () => props.route === "conversation" && props.activeSessionId === session().id;
    const showQuickAction = () => hovered() || isSelected();

    const rowContent = (
      <View
        testID={`sidebar-session-${session().id}`}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: showCwdSubtitle ? 6 : 5,
          borderRadius: RADIUS.control,
          backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
        }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <Button
          testID={`sidebar-session-open-${session().id}`}
          selected={isSelected()}
          onPress={() => props.onSelectSession(session().id)}
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            minWidth: 0,
          }}
        >
          <View
            style={{
              width: 14,
              height: 14,
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              opacity: session().running ? 1 : isSelected() ? 0.8 : 0.45,
            }}
          >
            <If when={session().running}>
              <View
                testID={`sidebar-session-pulse-${session().id}`}
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: RADIUS.pill,
                  backgroundColor: palette().stream.mid,
                }}
              />
            </If>
            <If when={!session().running}>
              <UiIcon
                name="message-square"
                size={12}
                color={isSelected() ? palette().ink : palette().inkSubtle}
                strokeWidth={1.5}
              />
            </If>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: isSelected() ? "600" : "400",
                color: isSelected() ? palette().ink : palette().inkMuted,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {session().title}
            </Text>
            <If when={showCwdSubtitle && Boolean(session().cwd)}>
              <Text
                style={{
                  fontSize: 10,
                  color: palette().inkSubtle,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {pathTail(session().cwd)}
              </Text>
            </If>
          </View>
        </Button>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 2,
            flexShrink: 0,
            opacity: showQuickAction() ? 1 : 0,
          }}
        >
          <V2Button
            testID={`sidebar-session-archive-${session().id}`}
            variant="ghost"
            size="xs"
            iconOnly
            accessibilityLabel={`${shellStr("sidebar.archiveSession")}: ${session().title}`}
            onPress={() => props.onArchiveSession(session().id)}
          >
            <UiIcon name="x" size={12} color={palette().inkSubtle} strokeWidth={1.6} />
          </V2Button>
        </View>
      </View>
    );

    return (
      <ContextMenu
        testID={`sidebar-session-menu-${session().id}`}
        trigger={rowContent}
        groups={buildSessionMenuGroups(session())}
      />
    );
  };

  return (
    <View
      testID={props.testID ?? "workbench-sidebar"}
      style={{
        width: props.inSheet ? "100%" : PAGE.sidebar,
        flex: props.inSheet ? 1 : undefined,
        backgroundColor: palette().surfaceSubtle,
        borderRightWidth: props.inSheet ? 0 : 1,
        borderRightColor: palette().border,
      }}
    >
      {/* Top brand + primary CTA + Cmd+K */}
      <View
        style={{
          paddingHorizontal: 12,
          paddingTop: props.inSheet ? 4 : 12,
          paddingBottom: 10,
          gap: 10,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <If when={!props.inSheet}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
                {t("app.name")}
              </Text>
            </View>
          </View>
        </If>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ flex: 1 }}>
            <V2Button
              testID="sidebar-new-session"
              variant="primary"
              size="sm"
              onPress={props.onNewSession}
            >
              {t("nav.newSession")}
            </V2Button>
          </View>
          <V2Button
            testID="sidebar-cmdk"
            variant="secondary"
            size="sm"
            accessibilityLabel={t("nav.commandPalette")}
            onPress={() => props.onOpenCommandPalette?.()}
          >
            {shellStr("sidebar.cmdK")}
          </V2Button>
        </View>

        {/* 6-item vertical primary navigation with 120fps SlidingIndicator */}
        <View
          testID="sidebar-nav-routes"
          style={{
            position: "relative",
            gap: 2,
          }}
        >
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
          <Each of={NAV_ROUTES} key={(r) => r.id}>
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
                  <UiIcon
                    name={item().icon}
                    size={14}
                    color={isSelected() ? palette().ink : palette().inkSubtle}
                    strokeWidth={1.6}
                  />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: isSelected() ? "600" : "400",
                      color: isSelected() ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {t(item().i18nKey)}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </View>

      {/* Session search filter + scrollable project-grouped session list */}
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
            borderColor: palette().border,
            fontSize: TYPOGRAPHY.fontSize.sm,
          }}
        />
      </View>

      <Scroll
        testID="sidebar-session-list"
        style={{ flex: 1 }}
        contentStyle={{
          paddingHorizontal: 8,
          paddingVertical: 8,
          gap: 10,
        }}
      >
        {/* Running sessions section (pinned above projects) */}
        <If when={runningSessions().length > 0}>
          <View testID="sidebar-group-running" style={{ gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 }}>
              <StatusChip tone="working">{shellStr("sidebar.group.running")}</StatusChip>
              <CountBadge count={runningSessions().length} />
            </View>
            <Each of={runningSessions()} key={(s) => s.id}>
              {(session) => renderSessionRow(session, true)}
            </Each>
          </View>
        </If>

        {/* Projects accordion section header */}
        <View testID="sidebar-group-projects" style={{ gap: 4 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                {shellStr("sidebar.group.projects")}
              </Text>
              <CountBadge count={groupedResult().groups.length} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
              <V2Button
                testID="sidebar-project-sort"
                variant="ghost"
                size="xs"
                accessibilityLabel={shellStr("sidebar.project.sortLabel")}
                onPress={() =>
                  updatePrefs((cur) => ({ ...cur, sort: nextProjectSortMode(cur.sort) }))
                }
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <UiIcon name="arrow-up-down" size={12} color={palette().inkSubtle} strokeWidth={1.6} />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                    {sortLabel(prefs().sort)}
                  </Text>
                </View>
              </V2Button>
              <V2Button
                testID="sidebar-new-project"
                variant="ghost"
                size="xs"
                iconOnly
                accessibilityLabel={shellStr("sidebar.project.newProject")}
                onPress={() => {
                  if (props.onNewProject) props.onNewProject();
                  else props.onRouteChange("projects");
                }}
              >
                <UiIcon name="plus" size={13} color={palette().inkMuted} strokeWidth={1.6} />
              </V2Button>
            </View>
          </View>

          {/* Project accordion groups */}
          <Each of={groupedResult().groups} key={(g) => g.key}>
            {(group, groupIdx) => {
              const isExpanded = () =>
                isProjectGroupExpanded(group(), prefs(), {
                  activeSessionId: props.activeSessionId,
                  hasQuery: hasQuery(),
                });
              const containsActive = () =>
                Boolean(
                  props.activeSessionId &&
                    group().sessions.some((s) => s.id === props.activeSessionId),
                );
              const isShowingAll = () =>
                hasQuery() || Boolean(showAllGroups()[group().key]);
              const visibleGroupSessions = () =>
                isShowingAll()
                  ? group().sessions
                  : group().sessions.slice(0, DEFAULT_VISIBLE_SESSIONS_PER_PROJECT);
              const hasMoreSessions = () =>
                !hasQuery() && group().sessions.length > DEFAULT_VISIBLE_SESSIONS_PER_PROJECT;

              const projectHovered = signal(false);
              const showProjectAdd = () => projectHovered() || containsActive();

              const projectHeaderRow = (
                <View
                  onMouseEnter={() => projectHovered.set(true)}
                  onMouseLeave={() => projectHovered.set(false)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 4,
                    paddingHorizontal: 6,
                    paddingVertical: 5,
                    borderRadius: RADIUS.control,
                    backgroundColor: containsActive() ? palette().surface : "transparent",
                  }}
                  hoverStyle={{ backgroundColor: palette().surfaceHover }}
                >
                  <Button
                    testID={`sidebar-project-toggle-${groupIdx()}`}
                    accessibilityState={{ expanded: isExpanded() }}
                    onPress={() =>
                      updatePrefs((cur) => toggleCollapsedGroup(cur, group().key))
                    }
                    style={{
                      flex: 1,
                      minWidth: 0,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <UiIcon
                      name={isExpanded() ? "chevron-down" : "chevron-right"}
                      size={12}
                      color={palette().inkSubtle}
                      strokeWidth={1.6}
                    />
                    <UiIcon
                      name={group().daily ? "sparkles" : isExpanded() ? "folder-open" : "folder"}
                      size={13}
                      color={containsActive() ? palette().ink : palette().inkSubtle}
                      strokeWidth={1.5}
                    />
                    <Text
                      style={{
                        flex: 1,
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontWeight: containsActive() ? "600" : "500",
                        color: containsActive() ? palette().ink : palette().inkMuted,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {group().label}
                    </Text>
                  </Button>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
                    <CountBadge count={group().sessions.length} />
                    <View style={{ opacity: showProjectAdd() ? 1 : 0 }}>
                      <V2Button
                        testID={`sidebar-project-new-session-${groupIdx()}`}
                        variant="ghost"
                        size="xs"
                        iconOnly
                        accessibilityLabel={`${shellStr("sidebar.project.newSession")}: ${group().label}`}
                        onPress={() => {
                          if (props.onNewSessionInProject) {
                            props.onNewSessionInProject(group().cwd);
                          } else {
                            props.onNewSession();
                          }
                        }}
                      >
                        <UiIcon name="plus" size={13} color={palette().inkSubtle} strokeWidth={1.6} />
                      </V2Button>
                    </View>
                  </View>
                </View>
              );

              return (
                <View testID={`sidebar-project-group-${groupIdx()}`} style={{ gap: 2 }}>
                  <ContextMenu
                    testID={`sidebar-project-menu-${groupIdx()}`}
                    trigger={projectHeaderRow}
                    groups={buildProjectMenuGroups(group())}
                  />

                  <If when={isExpanded() && group().sessions.length > 0}>
                    <View style={{ paddingLeft: 12, gap: 2 }}>
                      <Each of={visibleGroupSessions()} key={(s) => s.id}>
                        {(session) => renderSessionRow(session, false)}
                      </Each>

                      <If when={hasMoreSessions()}>
                        <Button
                          testID={`sidebar-project-show-all-${groupIdx()}`}
                          onPress={() => {
                            const key = group().key;
                            showAllGroups.set({
                              ...showAllGroups(),
                              [key]: !showAllGroups()[key],
                            });
                          }}
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: RADIUS.control,
                          }}
                        >
                          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                            {isShowingAll()
                              ? shellStr("sidebar.project.collapse")
                              : `${shellStr("sidebar.project.showAllPrefix")} ${group().sessions.length}${shellStr("sidebar.project.showAllSuffix") ? ` ${shellStr("sidebar.project.showAllSuffix")}` : ""}`}
                          </Text>
                        </Button>
                      </If>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>

          {/* Empty state */}
          <If when={runningSessions().length === 0 && groupedResult().groups.length === 0}>
            <View style={{ paddingVertical: 18, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                {hasQuery() ? shellStr("sidebar.empty") : shellStr("sidebar.emptyProjects")}
              </Text>
            </View>
          </If>

          {/* Hidden projects restore footer */}
          <If when={!hasQuery() && groupedResult().hiddenCount > 0}>
            <Button
              testID="sidebar-restore-hidden-projects"
              onPress={() => updatePrefs((cur) => restoreAllHiddenProjects(cur))}
              style={{
                marginTop: 4,
                paddingHorizontal: 8,
                paddingVertical: 6,
                borderRadius: RADIUS.control,
                alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                {`${shellStr("sidebar.project.hiddenPrefix")} ${groupedResult().hiddenCount} ${shellStr("sidebar.project.hiddenSuffix")}`}
              </Text>
            </Button>
          </If>
        </View>
      </Scroll>

      {/* Rename Session Modal */}
      <EditorialModal
        testID="sidebar-rename-session-modal"
        open={renameSessionTarget() !== null}
        size="sm"
        title={shellStr("sidebar.renameSessionTitle")}
        onClose={() => {
          renameSessionTarget.set(null);
          renameSessionDraft.set("");
        }}
        footer={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <V2Button
              variant="secondary"
              size="sm"
              testID="sidebar-rename-session-cancel"
              onPress={() => {
                renameSessionTarget.set(null);
                renameSessionDraft.set("");
              }}
            >
              {shellStr("sidebar.modal.cancel")}
            </V2Button>
            <V2Button
              variant="primary"
              size="sm"
              testID="sidebar-rename-session-confirm"
              disabled={renameSessionDraft().trim().length === 0}
              onPress={handleConfirmRenameSession}
            >
              {shellStr("sidebar.modal.confirm")}
            </V2Button>
          </View>
        }
      >
        <Input
          testID="sidebar-rename-session-input"
          value={renameSessionDraft()}
          placeholder={shellStr("sidebar.renameSessionPlaceholder")}
          onChange={(e) => renameSessionDraft.set(e.value)}
          onSubmit={handleConfirmRenameSession}
          style={fieldStyle({ density: "compact" })}
        />
      </EditorialModal>

      {/* Rename Project Modal */}
      <EditorialModal
        testID="sidebar-rename-project-modal"
        open={renameProjectTarget() !== null}
        size="sm"
        title={shellStr("sidebar.project.renameTitle")}
        onClose={() => {
          renameProjectTarget.set(null);
          renameProjectDraft.set("");
        }}
        footer={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <V2Button
              variant="secondary"
              size="sm"
              testID="sidebar-rename-project-cancel"
              onPress={() => {
                renameProjectTarget.set(null);
                renameProjectDraft.set("");
              }}
            >
              {shellStr("sidebar.modal.cancel")}
            </V2Button>
            <V2Button
              variant="primary"
              size="sm"
              testID="sidebar-rename-project-confirm"
              disabled={renameProjectDraft().trim().length === 0}
              onPress={handleConfirmRenameProject}
            >
              {shellStr("sidebar.modal.confirm")}
            </V2Button>
          </View>
        }
      >
        <Input
          testID="sidebar-rename-project-input"
          value={renameProjectDraft()}
          placeholder={shellStr("sidebar.project.renamePlaceholder")}
          onChange={(e) => renameProjectDraft.set(e.value)}
          onSubmit={handleConfirmRenameProject}
          style={fieldStyle({ density: "compact" })}
        />
      </EditorialModal>

      {/* Move Session to Project Modal */}
      <EditorialModal
        testID="sidebar-move-session-modal"
        open={moveSessionTarget() !== null}
        size="sm"
        title={shellStr("sidebar.moveSessionTitle")}
        subtitle={moveSessionTarget()?.title}
        onClose={() => moveSessionTarget.set(null)}
        footer={
          <V2Button
            variant="secondary"
            size="sm"
            testID="sidebar-move-session-cancel"
            onPress={() => moveSessionTarget.set(null)}
          >
            {shellStr("sidebar.modal.cancel")}
          </V2Button>
        }
      >
        <View style={{ gap: 6 }}>
          <If when={moveTargetGroups().length === 0}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {shellStr("sidebar.moveSessionEmpty")}
            </Text>
          </If>
          <Each of={moveTargetGroups()} key={(g) => g.key}>
            {(targetGroup, targetIdx) => (
              <Button
                testID={`sidebar-move-target-${targetIdx()}`}
                onPress={() => {
                  const session = moveSessionTarget();
                  if (session) {
                    props.onMoveSessionToProject?.(session.id, targetGroup().cwd);
                  }
                  moveSessionTarget.set(null);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: "500",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {targetGroup().label}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      color: palette().inkSubtle,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {targetGroup().cwd}
                  </Text>
                </View>
                <CountBadge count={targetGroup().sessions.length} />
              </Button>
            )}
          </Each>
        </View>
      </EditorialModal>

      {/* Delete Session Confirmation Modal */}
      <EditorialModal
        testID="sidebar-delete-session-modal"
        open={deleteSessionTarget() !== null}
        size="sm"
        tone="danger"
        title={shellStr("sidebar.deleteSessionTitle")}
        subtitle={deleteSessionTarget()?.title}
        onClose={() => deleteSessionTarget.set(null)}
        footer={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <V2Button
              variant="secondary"
              size="sm"
              testID="sidebar-delete-session-cancel"
              onPress={() => deleteSessionTarget.set(null)}
            >
              {shellStr("sidebar.modal.cancel")}
            </V2Button>
            <V2Button
              variant="destructive"
              size="sm"
              testID="sidebar-delete-session-confirm"
              onPress={handleConfirmDeleteSession}
            >
              {shellStr("sidebar.modal.deleteConfirm")}
            </V2Button>
          </View>
        }
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted, lineHeight: 20 }}>
          {shellStr("sidebar.deleteSessionBody")}
        </Text>
      </EditorialModal>
    </View>
  );
}
