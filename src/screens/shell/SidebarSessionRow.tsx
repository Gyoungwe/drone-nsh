import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { TREE_PITCH, ContextMenu, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { pathTail } from "../../text";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { sessionDragSourceProps } from "./session-split-drag";
import { shellStr } from "./strings";

export interface SidebarSessionRowProps {
  readonly session: SessionSummary;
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
    {
      id: `open-${session.id}`,
      label: shellStr("sidebar.openSession"),
      onSelect: () => props.onSelect(session.id),
    },
    ...(props.onOpenInNewWindow
      ? [
          {
            id: `open-window-${session.id}`,
            label: isZh ? "独立窗口打开" : "Open in New Window",
            onSelect: () => props.onOpenInNewWindow?.(session),
          },
        ]
      : []),
    {
      id: `rename-${session.id}`,
      label: shellStr("sidebar.renameSession"),
      disabled: !props.onRequestRename,
      onSelect: () => props.onRequestRename?.(session),
    },
  ];
  const group2: ContextMenuItemSpec[] = [
    {
      id: `move-${session.id}`,
      label: shellStr("sidebar.moveSession"),
      disabled: !props.onRequestMove,
      onSelect: () => props.onRequestMove?.(session),
    },
    {
      id: `archive-${session.id}`,
      label: shellStr("sidebar.archiveSession"),
      onSelect: () => props.onArchive(session.id),
    },
  ];
  const group3: ContextMenuItemSpec[] = [
    {
      id: `delete-${session.id}`,
      label: shellStr("sidebar.deleteSession"),
      danger: true,
      disabled: !props.onRequestDelete,
      onSelect: () => props.onRequestDelete?.(session),
    },
  ];
  return [group1, group2, group3];
}

/**
 * Draggable sidebar session row with single-window split drag (`sessionDragSourceProps`)
 * and context menu including "Open in New Window".
 */
export function sessionAge(timestamp: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60000));
  return minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}

export function SidebarSessionRow(props: SidebarSessionRowProps) {
  const hovered = signal(false);
  const showQuickAction = () => hovered();
  const dragProps = sessionDragSourceProps(() => ({
    sessionId: props.session.id,
    title: props.session.title,
  }));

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
        gap: 6,
        marginLeft: props.showCwdSubtitle ? 0 : 25,
        height: props.showCwdSubtitle ? undefined : TREE_PITCH,
        paddingHorizontal: 5,
        paddingVertical: props.showCwdSubtitle ? 6 : 0,
        borderRadius: RADIUS.control,
        backgroundColor: props.selected ? palette().surfaceHover : "transparent",
      }}
      hoverStyle={{ backgroundColor: palette().surfaceHover }}
    >
      <Button
        testID={`sidebar-session-open-${props.session.id}`}
        selected={props.selected}
        onPress={() => props.onSelect(props.session.id)}
        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}
      >
        <If when={props.showCwdSubtitle || props.session.running}>
        <View
          style={{
            width: 14,
            height: 14,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            opacity: props.session.running ? 1 : props.selected ? 0.8 : 0.45,
          }}
        >
          <If when={props.session.running}>
            <View
              testID={`sidebar-session-pulse-${props.session.id}`}
              style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().stream.mid }}
            />
          </If>
          <If when={!props.session.running}>
            <UiIcon
              name="message-square"
              size={12}
              color={props.selected ? palette().ink : palette().inkSubtle}
              strokeWidth={1.5}
            />
          </If>
        </View>
        </If>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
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
          <If when={props.showCwdSubtitle && Boolean(props.session.cwd)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {pathTail(props.session.cwd)}
            </Text>
          </If>
        </View>
      </Button>

      <View style={{ width: 30, alignItems: "flex-end", justifyContent: "center" }}>
        <If when={!showQuickAction()}>
          <Text style={{ color: palette().inkSubtle, fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{sessionAge(props.session.updatedAt)}</Text>
        </If>
        <View style={{ position: "absolute", right: 0, opacity: showQuickAction() ? 1 : 0 }}>
        <V2Button
          testID={`sidebar-session-archive-${props.session.id}`}
          variant="ghost"
          size="xs"
          iconOnly
          accessibilityLabel={`${shellStr("sidebar.archiveSession")}: ${props.session.title}`}
          onPress={() => props.onArchive(props.session.id)}
        >
          <UiIcon name="x" size={12} color={palette().inkSubtle} strokeWidth={1.6} />
        </V2Button>
        </View>
      </View>
    </View>
  );

  return (
    <ContextMenu
      testID={`sidebar-session-menu-${props.session.id}`}
      trigger={rowContent}
      groups={buildSidebarSessionMenuGroups(props)}
    />
  );
}
