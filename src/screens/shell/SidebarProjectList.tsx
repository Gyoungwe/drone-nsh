import { language } from "../../i18n";
import { TreeConnector } from "../../primitives";
import { SystemOs } from "drone-host-nshm";
import { openUrl, signal, Text, View } from "nsh";
import type { SessionSummary } from "../../client/types";
import { ContextMenu, InlineCount, PressableRow, StatusChip, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { motionTransition } from "../../motion";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  DEFAULT_VISIBLE_SESSIONS_PER_PROJECT,
  isProjectGroupExpanded,
  projectDropIndex,
  reorderProjectKeys,
  type SidebarProjectGroup,
  type SidebarProjectPrefs,
} from "./sidebar-projects";
import { ProjectActionsMenu, setGroupsCollapsed } from "./ProjectActionsMenu";
import { SidebarProjectHeader } from "./SidebarRowActions";
import { SidebarSessionRow } from "./SidebarSessionRow";
import { resolveProjectSwatchColor } from "./sidebar-visuals";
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
  readonly query: string;
  readonly updatePrefs: (change: (prefs: SidebarProjectPrefs) => SidebarProjectPrefs) => void;
  readonly onNewProject: () => void;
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
  /** Persist a manual project order (group keys, top to bottom) after a row was dragged. */
  readonly onReorderProjects?: (orderedKeys: readonly string[]) => void;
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
  // Explicit choices override auto-expansion only for this search and active session.
  const scope = () => JSON.stringify([props.query, props.activeSessionId]);
  const explicit = signal({ scope: scope(), keys: new Set<string>() });
  const overrides = () => explicit().scope === scope() ? explicit().keys : new Set<string>();
  const changeGroups = (groups: readonly SidebarProjectGroup[], collapsed: boolean) => {
    const keys = groups.map((group) => group.key);
    explicit.set({ scope: scope(), keys: new Set([...overrides(), ...keys]) });
    props.updatePrefs((cur) => setGroupsCollapsed(cur, keys, collapsed));
  };

  // Manual drag reordering: row frames in the list's coordinates, the dragged key and the pointer.
  const rowFrames = signal<Readonly<Record<string, { y: number; height: number }>>>({});
  const dragKey = signal<string | null>(null);
  const pointerY = signal<number | null>(null);
  const rows = () => props.groups.map((g) => ({ key: g.key, y: rowFrames()[g.key]?.y ?? 0, height: rowFrames()[g.key]?.height ?? 0 }));
  const dropIndex = () => {
    const key = dragKey();
    const y = pointerY();
    return key !== null && y !== null ? projectDropIndex(rows(), key, y) : null;
  };
  /** Insertion line y (list coordinates) for the current drop slot. */
  const insertionY = () => {
    const idx = dropIndex();
    if (idx === null) return null;
    const others = rows().filter((r) => r.key !== dragKey());
    if (others.length === 0) return null;
    return idx < others.length ? others[idx]!.y - 2 : others[others.length - 1]!.y + others[others.length - 1]!.height + 1;
  };
  const recordFrame = (key: string, y: number, height: number) => {
    const prev = rowFrames()[key];
    if (prev && Math.abs(prev.y - y) < 0.5 && Math.abs(prev.height - height) < 0.5) return;
    rowFrames.set({ ...rowFrames(), [key]: { y, height } });
  };
  const finishDrag = (key: string, cancelled: boolean, fallbackY: number | null) => {
    const y = pointerY() ?? fallbackY;
    dragKey.set(null);
    pointerY.set(null);
    if (cancelled || y === null || !props.onReorderProjects || props.hasQuery) return;
    const keys = props.groups.map((g) => g.key);
    const next = reorderProjectKeys(keys, key, projectDropIndex(rows(), key, y));
    if (next.some((k, i) => k !== keys[i])) props.onReorderProjects(next);
  };
  const renderRow = (session: () => SessionSummary, showCwdSubtitle: boolean, onHover?: (id: string | null) => void) => (
    <SidebarSessionRow
      session={session()} onHover={onHover}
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
        <View testID="sidebar-group-running" style={{ width: "100%", minWidth: 0, overflow: "hidden", gap: SPACE.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.xs }}>
            <StatusChip tone="working">{shellStr("sidebar.group.running")}</StatusChip>
            <InlineCount testID="sidebar-running-count" count={props.runningSessions.length} size="dense" />
          </View>
          <Each of={props.runningSessions} key={(s) => s.id}>
            {(session) => renderRow(session, true)}
          </Each>
        </View>
      </If>

      <View
        testID="sidebar-group-projects"
        onMouseMove={(e) => { if (dragKey() !== null) pointerY.set(e.position.y); }}
        style={{ width: "100%", minWidth: 0, overflow: "hidden", gap: SPACE.xs, position: "relative" }}
      >
        <If when={insertionY() !== null}>
          <View
            testID="sidebar-project-insertion-line"
            style={{
              position: "absolute",
              left: SPACE.smOptical,
              right: SPACE.smOptical,
              top: insertionY() ?? 0,
              height: 2,
              borderRadius: RADIUS.pill,
              backgroundColor: palette().primary,
              zIndex: 10,
              pointerEvents: "none",
            }}
          />
        </If>
        <View
          style={{
            width: "100%",
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: SPACE.xs,
            paddingVertical: SPACE.xxs,
          }}
        >
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {language() === "zh" ? "项目与会话" : "Projects & Sessions"}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs, flexShrink: 0 }}>
            <ProjectActionsMenu
              sort={props.prefs.sort}
              setSort={(sort) => props.updatePrefs((cur) => ({ ...cur, sort }))}
              onNewProject={props.onNewProject}
              disabled={!props.groups.length}
              onCollapse={(collapsed) => changeGroups(props.groups, collapsed)}
            />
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
            const hoverId = signal<string | null>(null);
            const isExpanded = () =>
              overrides().has(group().key) ? !props.prefs.collapsedCwds.includes(group().key) :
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
                swatchColor={resolveProjectSwatchColor(group().key, group().daily)}
                sessionCount={group().sessions.length}
                expanded={isExpanded()}
                containsActive={containsActive()}
                onToggle={() => changeGroups([group()], isExpanded())}
                onNewSession={() => props.onNewSessionInProject(group().cwd)}
              />
            );

            return (
              <View
                testID={`sidebar-project-group-${groupIdx()}`}
                onLayout={(e) => recordFrame(group().key, e.bounds.origin.y, e.bounds.size.height)}
                style={{ width: "100%", minWidth: 0, overflow: "hidden", gap: SPACE.xxs, opacity: dragKey() === group().key ? 0.55 : 1, ...motionTransition("opacity", "micro") }}
              >
                <View
                  testID={`sidebar-project-drag-${groupIdx()}`}
                  style={{ width: "100%", minWidth: 0 }}
                  onPanStart={() => { if (props.onReorderProjects && !props.hasQuery) dragKey.set(group().key); }}
                  onPanEnd={(e) => {
                    if (dragKey() !== group().key) return;
                    const frame = rowFrames()[group().key];
                    finishDrag(group().key, e.cancelled, frame ? frame.y + 14 + e.translation.y : null);
                  }}
                >
                  <ContextMenu
                    testID={`sidebar-project-menu-${groupIdx()}`}
                    trigger={projectHeaderRow}
                    groups={props.buildProjectMenuGroups(group())}
                  />
                </View>

                <If when={isExpanded() && group().sessions.length > 0}>
                  <View style={{ marginLeft: SPACE.sm, minWidth: 0, overflow: "hidden", position: "relative" }}>
                    <TreeConnector testID={`sidebar-branches-${groupIdx()}`} depths={visibleGroupSessions().map(() => 0)}
                      active={props.route === "conversation" ? visibleGroupSessions().findIndex(s => s.id === props.activeSessionId) : -1}
                      hover={visibleGroupSessions().findIndex(s => s.id === hoverId())} />
                    <Each of={visibleGroupSessions()} key={(s) => s.id}>
                      {(session) => renderRow(session, false, (id) => {
                        if (id !== null) hoverId.set(id);
                        else if (hoverId() === session().id) hoverId.set(null);
                      })}
                    </Each>

                    <If when={hasMoreSessions()}>
                      <PressableRow
                        testID={`sidebar-project-show-all-${groupIdx()}`}
                        onPress={() => props.onToggleShowAll(group().key)}
                        style={{ paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs }}
                      >
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                          {isShowingAll()
                            ? shellStr("sidebar.project.collapse")
                            : `${shellStr("sidebar.project.showAllPrefix")} ${group().sessions.length}${shellStr("sidebar.project.showAllSuffix") ? ` ${shellStr("sidebar.project.showAllSuffix")}` : ""}`}
                        </Text>
                      </PressableRow>
                    </If>
                  </View>
                </If>
              </View>
            );
          }}
        </Each>

        <If when={props.runningSessions.length === 0 && props.groups.length === 0}>
          <View style={{ paddingVertical: SPACE.xl, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {props.hasQuery ? shellStr("sidebar.empty") : shellStr("sidebar.emptyProjects")}
            </Text>
          </View>
        </If>

        <If when={!props.hasQuery && props.hiddenCount > 0}>
          <PressableRow
            testID="sidebar-restore-hidden-projects"
            onPress={props.onRestoreHiddenProjects}
            style={{ marginTop: SPACE.xs, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, alignItems: "center" }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {`${shellStr("sidebar.project.hiddenPrefix")} ${props.hiddenCount} ${shellStr("sidebar.project.hiddenSuffix")}`}
            </Text>
          </PressableRow>
        </If>
      </View>
    </>
  );
}
