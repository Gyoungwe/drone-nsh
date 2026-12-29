import { signal, Text, View } from "nsh";
import { resolveSessionDisplayActivity, useSessionActivity } from "../../app/session-activity-store";
import { isPendingCreateSessionId, readRunStartedAt } from "../../app/session-running-state";
import type { SessionLiveActivity, SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { ActivityRing } from "../../motion";
import { CloseButton, TREE_PITCH, ContextMenu, LabelTooltip, PressableRow, UiIcon, type ContextMenuItemSpec } from "../../primitives";
import { pathTail } from "../../text";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { RunningElapsed } from "./RunningElapsed";
import { sessionDragSourceProps } from "./session-split-drag";
import { resolveSessionTypeIcon } from "./sidebar-visuals";
import { shellStr } from "./strings";

const IDLE_TRAILING_WIDTH = 30;
const RUNNING_TRAILING_WIDTH = 84;

export interface SidebarSessionRowProps {
  readonly session: SessionSummary;
  /** Optional authoritative run start timestamp (epoch ms); falls back to session/tracker state. */
  readonly runStartedAt?: number;
  readonly onHover?: (id: string | null) => void;
  readonly selected: boolean;
  readonly showCwdSubtitle: boolean;
  readonly onSelect: (sessionId: string) => void;
  readonly onArchive: (sessionId: string) => void;
  readonly onOpenInNewWindow?: (session: SessionSummary) => void;
  readonly onRequestRename?: (session: SessionSummary) => void;
  readonly onRequestMove?: (session: SessionSummary) => void;
  readonly onRequestDelete?: (session: SessionSummary) => void;
}

export function buildSidebarSessionMenuGroups(props: SidebarSessionRowProps): readonly (readonly ContextMenuItemSpec[])[] {
  const { session } = props;
  const isZh = language() === "zh";
  const group1: ContextMenuItemSpec[] = [
    { id: `open-${session.id}`, label: shellStr("sidebar.openSession"), onSelect: () => props.onSelect(session.id) },
    ...(props.onOpenInNewWindow
      ? [{ id: `open-window-${session.id}`, label: isZh ? "独立窗口打开" : "Open in New Window", onSelect: () => props.onOpenInNewWindow?.(session) }]
      : []),
    { id: `rename-${session.id}`, label: shellStr("sidebar.renameSession"), disabled: !props.onRequestRename, onSelect: () => props.onRequestRename?.(session) },
  ];
  const group2: ContextMenuItemSpec[] = [
    { id: `move-${session.id}`, label: shellStr("sidebar.moveSession"), disabled: !props.onRequestMove, onSelect: () => props.onRequestMove?.(session) },
    { id: `archive-${session.id}`, label: shellStr("sidebar.archiveSession"), onSelect: () => props.onArchive(session.id) },
  ];
  const group3: ContextMenuItemSpec[] = [
    { id: `delete-${session.id}`, label: shellStr("sidebar.deleteSession"), danger: true, disabled: !props.onRequestDelete, onSelect: () => props.onRequestDelete?.(session) },
  ];
  return [group1, group2, group3];
}

export function sessionAge(timestamp: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60000));
  return minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}

function activitySubtitleColor(activity: SessionLiveActivity | null): string {
  const p = palette();
  if (!activity) return p.inkSubtle;
  if (activity.kind === "waiting_user") return p.warn;
  if (activity.kind === "done") return p.ok;
  if (activity.kind === "error") return p.destructive;
  return p.inkSubtle;
}

/**
 * Draggable sidebar session row with single-window split drag (`sessionDragSourceProps`),
 * trailing 22x22 `<ActivityRing />` beside `RunningElapsed` (zero left pulse dot duplication),
 * and hover-reveal archive action.
 */
export function SidebarSessionRow(props: SidebarSessionRowProps) {
  const hovered = signal(false);
  const liveActivity = useSessionActivity(() => props.session.id);
  const showQuickAction = () => hovered();
  const isPendingCreate = () => isPendingCreateSessionId(props.session.id);
  const isActiveRun = () => Boolean(props.session.running) && !isPendingCreate();
  const resolvedRunStartedAt = () => props.runStartedAt ?? readRunStartedAt(props.session);
  const activity = (): SessionLiveActivity | null =>
    resolveSessionDisplayActivity(props.session, liveActivity());
  const showActivityRing = () => activity() !== null;
  const subtitleParts = () => {
    const project = props.session.cwd ? pathTail(props.session.cwd) : "";
    const act = activity();
    if (!act) return { project, action: "" };
    return { project, action: act.label };
  };
  const sessionIcon = () => resolveSessionTypeIcon(props.session);
  const dragProps = sessionDragSourceProps(() => ({ sessionId: props.session.id, title: props.session.title }));

  const rowContent = (
    <View
      testID={`sidebar-session-${props.session.id}`}
      onMouseEnter={() => { hovered.set(true); props.onHover?.(props.session.id); }}
      onMouseLeave={() => { hovered.set(false); props.onHover?.(null); }}
      {...dragProps}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.smOptical,
        marginLeft: props.showCwdSubtitle ? SPACE.none : SPACE.xxl,
        height: props.showCwdSubtitle ? undefined : TREE_PITCH,
        paddingHorizontal: SPACE.smOptical,
        paddingVertical: props.showCwdSubtitle ? SPACE.smOptical : SPACE.none,
        borderRadius: RADIUS.control,
        backgroundColor: props.selected ? palette().surfaceHover : "transparent",
      }}
      hoverStyle={{ backgroundColor: palette().surfaceHover }}
    >
      <PressableRow
        testID={`sidebar-session-open-${props.session.id}`}
        selected={props.selected}
        disablePressOffset
        hoverBackground="transparent"
        activeBackground="transparent"
        onPress={() => props.onSelect(props.session.id)}
        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0 }}
      >
        <View
          testID={`sidebar-session-icon-${props.session.id}`}
          style={{
            width: 14,
            height: 14,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            opacity: props.selected ? 0.85 : 0.6,
          }}
        >
          <UiIcon
            name={sessionIcon()}
            size={12}
            color={props.selected ? palette().ink : palette().inkSubtle}
            strokeWidth={1.55}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: props.selected ? "600" : "400",
              color: props.selected ? palette().ink : palette().inkMuted,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.session.title}
          </Text>
          <If when={props.showCwdSubtitle && (Boolean(props.session.cwd) || Boolean(subtitleParts().action))}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, minWidth: 0 }}>
              <If when={Boolean(subtitleParts().project)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis", flexShrink: 1 }}>
                  {subtitleParts().project}
                </Text>
              </If>
              <If when={Boolean(subtitleParts().project) && Boolean(subtitleParts().action)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, flexShrink: 0 }}>·</Text>
              </If>
              <If when={Boolean(subtitleParts().action)}>
                <Text
                  testID={`sidebar-session-activity-label-${props.session.id}`}
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontWeight: activity()?.kind === "waiting_user" ? "500" : "400",
                    color: activitySubtitleColor(activity()),
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                    flexShrink: 1,
                  }}
                >
                  {subtitleParts().action}
                </Text>
              </If>
            </View>
          </If>
        </View>
      </PressableRow>

      <View
        style={{
          width: showActivityRing() || isPendingCreate() ? RUNNING_TRAILING_WIDTH : IDLE_TRAILING_WIDTH,
          flexShrink: 0,
          alignItems: "flex-end",
          justifyContent: "center",
        }}
      >
        <If when={showActivityRing()}>
          <View
            tooltip={<LabelTooltip label={activity()?.label ?? ""} />}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              opacity: showQuickAction() ? 0 : 1,
              pointerEvents: showQuickAction() ? "none" : "auto",
            }}
          >
            <If when={isActiveRun()}>
              <RunningElapsed sessionId={props.session.id} startedAt={resolvedRunStartedAt()} />
            </If>
            <ActivityRing
              testID={`sidebar-session-ring-${props.session.id}`}
              kind={activity()!.kind}
              size={22}
              accessibilityLabel={activity()!.label}
            />
          </View>
        </If>
        <If when={isPendingCreate() && !showQuickAction()}>
          <Text testID={`sidebar-session-creating-${props.session.id}`} style={{ color: palette().inkSubtle, fontSize: TYPOGRAPHY.fontSize.dense, numberOfLines: 1 }}>
            {language() === "zh" ? "创建中" : "Creating"}
          </Text>
        </If>
        <If when={!showActivityRing() && !isPendingCreate() && !showQuickAction()}>
          <Text style={{ color: palette().inkSubtle, fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {sessionAge(props.session.updatedAt)}
          </Text>
        </If>
        <View style={{ position: "absolute", right: 0, opacity: showQuickAction() ? 1 : 0, pointerEvents: showQuickAction() ? "auto" : "none" }}>
          <CloseButton
            testID={`sidebar-session-archive-${props.session.id}`}
            accessibilityLabel={`${shellStr("sidebar.archiveSession")}: ${props.session.title}`}
            onPress={() => props.onArchive(props.session.id)}
            strokeWidth={1.6}
          />
        </View>
      </View>
    </View>
  );

  return (
    <ContextMenu testID={`sidebar-session-menu-${props.session.id}`} trigger={rowContent} groups={buildSidebarSessionMenuGroups(props)} />
  );
}
