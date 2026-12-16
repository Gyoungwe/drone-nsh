import { SystemOs } from "drone-host-nshm";
import { openUrl, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { ContextMenu, CountBadge, StatusChip, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  DEFAULT_VISIBLE_SESSIONS_PER_PROJECT,
  isProjectGroupExpanded,
  type ProjectSortMode,
  type SidebarProjectGroup,
  type SidebarProjectPrefs,
} from "./sidebar-projects";
import { SidebarProjectHeader } from "./SidebarRowActions";
import { SidebarSessionRow } from "./SidebarSessionRow";
import { shellStr } from "./strings";

export interface SidebarProjectListProps {
  readonly route: string;
  readonly activeSessionId?: string | null;
  readonly hasQuery: boolean;
  readonly runningSessions: readonly SessionSummary[];
  readonly groups: readonly SidebarProjectGroup[];
  readonly hiddenCount: number;
  readonly prefs: SidebarProjectPrefs;
  readonly showAllGroups: Readonly<Record<string, boolean>>;
  readonly onCycleSort: () => void;
  readonly onNewProject: () => void;
  readonly onToggleGroup: (groupKey: string) => void;
  readonly onToggleShowAll: (groupKey: string) => void;
  readonly onRestoreHiddenProjects: () => void;
  readonly onNewSessionInProject: (cwd: string) => void;
  readonly buildProjectMenuGroups: (group: SidebarProjectGroup) => readonly (readonly ContextMenuItemSpec[])[];
  readonly onSelectSession: (sessionId: string) => void;
  readonly onArchiveSession: (sessionId: string) => void;
  readonly onOpenSessionInNewWindow?: (session: SessionSummary) => void;
  readonly onRequestRenameSession?: (session: SessionSummary) => void;
  readonly onRequestMoveSession?: (session: SessionSummary) => void;
  readonly onRequestDeleteSession?: (session: SessionSummary) => void;
}

function sortLabel(sort: ProjectSortMode): string {
  if (sort === "name") return shellStr("sidebar.project.sortName");
  if (sort === "count") return shellStr("sidebar.project.sortCount");
  return shellStr("sidebar.project.sortRecent");
}

export function revealProjectDirectory(cwd: string): void {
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

export function buildSidebarProjectMenuGroups(
  group: SidebarProjectGroup,
  actions: {
    readonly onNewSession: (cwd: string) => void;
    readonly onOpenProjectSpace: (group: SidebarProjectGroup) => void;
    readonly onRevealProject: (cwd: string) => void;
    readonly onRenameProject: (group: SidebarProjectGroup) => void;
    readonly onHideProject: (cwd: string) => void;
  },
): readonly (readonly ContextMenuItemSpec[])[] {
  const primary: ContextMenuItemSpec[] = [
    { id: `proj-new-${group.key}`, label: shellStr("sidebar.project.newSession"), onSelect: () => actions.onNewSession(group.cwd) },
    { id: `proj-open-${group.key}`, label: shellStr("sidebar.project.openSpace"), onSelect: () => actions.onOpenProjectSpace(group) },
  ];
  if (!group.daily && group.cwd) {
    primary.push({ id: `proj-reveal-${group.key}`, label: shellStr("sidebar.project.reveal"), onSelect: () => actions.onRevealProject(group.cwd) });
  }
  if (group.daily) return [primary];
  const secondary: ContextMenuItemSpec[] = [
    { id: `proj-rename-${group.key}`, label: shellStr("sidebar.project.rename"), onSelect: () => actions.onRenameProject(group) },
    { id: `proj-hide-${group.key}`, label: shellStr("sidebar.project.hide"), onSelect: () => actions.onHideProject(group.cwd) },
  ];
  return [primary, secondary];
}

/** Running sessions + collapsible project-grouped sessions list extracted from `SidebarPane`. */
export function SidebarProjectList(props: SidebarProjectListProps) {
  const renderRow = (session: () => SessionSummary, showCwdSubtitle: boolean) => (
    <SidebarSessionRow
      session={session()}
      selected={props.route === "conversation" && props.activeSessionId === session().id}
      showCwdSubtitle={showCwdSubtitle}
      onSelect={props.onSelectSession}
      onArchive={props.onArchiveSession}
      onOpenInNewWindow={props.onOpenSessionInNewWindow}
      onRequestRename={props.onRequestRenameSession}
      onRequestMove={props.onRequestMoveSession}
      onRequestDelete={props.onRequestDeleteSession}
    />
  );

  return (
    <>
      <If when={props.runningSessions.length > 0}>
        <View testID="sidebar-group-running" style={{ gap: 3 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 }}>
            <StatusChip tone="working">{shellStr("sidebar.group.running")}</StatusChip>
            <CountBadge count={props.runningSessions.length} />
          </View>
          <Each of={props.runningSessions} key={(s) => s.id}>
            {(session) => renderRow(session, true)}
          </Each>
        </View>
      </If>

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
            <CountBadge count={props.groups.length} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <V2Button
              testID="sidebar-project-sort"
              variant="ghost"
              size="xs"
              accessibilityLabel={shellStr("sidebar.project.sortLabel")}
              onPress={props.onCycleSort}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <UiIcon name="arrow-up-down" size={12} color={palette().inkSubtle} strokeWidth={1.6} />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                  {sortLabel(props.prefs.sort)}
                </Text>
              </View>
            </V2Button>
            <V2Button
              testID="sidebar-new-project"
              variant="ghost"
              size="xs"
              iconOnly
              accessibilityLabel={shellStr("sidebar.project.newProject")}
              onPress={props.onNewProject}
            >
              <UiIcon name="plus" size={13} color={palette().inkMuted} strokeWidth={1.6} />
            </V2Button>
          </View>
        </View>

        <Each of={props.groups} key={(g) => g.key}>
          {(group, groupIdx) => {
            const isExpanded = () =>
              isProjectGroupExpanded(group(), props.prefs, {
                activeSessionId: props.activeSessionId,
                hasQuery: props.hasQuery,
              });
            const containsActive = () =>
              Boolean(props.activeSessionId && group().sessions.some((s) => s.id === props.activeSessionId));
            const isShowingAll = () => props.hasQuery || Boolean(props.showAllGroups[group().key]);
            const visibleGroupSessions = () =>
              isShowingAll() ? group().sessions : group().sessions.slice(0, DEFAULT_VISIBLE_SESSIONS_PER_PROJECT);
            const hasMoreSessions = () => !props.hasQuery && group().sessions.length > DEFAULT_VISIBLE_SESSIONS_PER_PROJECT;

            const projectHeaderRow = (
              <SidebarProjectHeader
                groupIndex={groupIdx()}
                label={group().label}
                daily={group().daily}
                sessionCount={group().sessions.length}
                expanded={isExpanded()}
                containsActive={containsActive()}
                onToggle={() => props.onToggleGroup(group().key)}
                onNewSession={() => props.onNewSessionInProject(group().cwd)}
              />
            );

            return (
              <View testID={`sidebar-project-group-${groupIdx()}`} style={{ gap: 2 }}>
                <ContextMenu
                  testID={`sidebar-project-menu-${groupIdx()}`}
                  trigger={projectHeaderRow}
                  groups={props.buildProjectMenuGroups(group())}
                />

                <If when={isExpanded() && group().sessions.length > 0}>
                  <View style={{ paddingLeft: 12, gap: 2 }}>
                    <Each of={visibleGroupSessions()} key={(s) => s.id}>
                      {(session) => renderRow(session, false)}
                    </Each>

                    <If when={hasMoreSessions()}>
                      <Button
                        testID={`sidebar-project-show-all-${groupIdx()}`}
                        onPress={() => props.onToggleShowAll(group().key)}
                        style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.control }}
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

        <If when={props.runningSessions.length === 0 && props.groups.length === 0}>
          <View style={{ paddingVertical: 18, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {props.hasQuery ? shellStr("sidebar.empty") : shellStr("sidebar.emptyProjects")}
            </Text>
          </View>
        </If>

        <If when={!props.hasQuery && props.hiddenCount > 0}>
          <Button
            testID="sidebar-restore-hidden-projects"
            onPress={props.onRestoreHiddenProjects}
            style={{ marginTop: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: RADIUS.control, alignItems: "center" }}
          >
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {`${shellStr("sidebar.project.hiddenPrefix")} ${props.hiddenCount} ${shellStr("sidebar.project.hiddenSuffix")}`}
            </Text>
          </Button>
        </If>
      </View>
    </>
  );
}
