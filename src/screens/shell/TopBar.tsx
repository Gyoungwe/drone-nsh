import { Text, View } from "nsh";
import { StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { shellStr } from "./strings";

export interface TopBarProps {
  /** Compact/mobile layout flag. */
  compact: boolean;
  /** Whether the left sidebar is open (desktop) or sessions sheet is open (compact). */
  sidebarOpen: boolean;
  /** Toggle left sidebar / mobile sessions drawer. */
  onToggleSidebar: () => void;
  /** Whether the right inspector is open (desktop) or inspector sheet is open (compact). */
  inspectorOpen: boolean;
  /** Toggle right inspector / mobile inspector sheet. */
  onToggleInspector: () => void;
  /** Whether the active route supports the coplanar right inspector rail. */
  inspectorSupported?: boolean;
  /** Hide the right inspector toggle icon completely on routes without a global inspector (e.g. Literature). */
  hideInspectorToggle?: boolean;
  /** Optional breadcrumb prefix (e.g. current project or section). */
  breadcrumbPrefix?: string;
  /** Active session title or current route title. */
  title: string;
  /** Whether the active session is currently running/streaming. */
  isRunning?: boolean;
  testID?: string;
}

/**
 * Full-width Quiet Paper Light coplanar top bar (1px bottom hairline, zero elevation shadow).
 * Anchors the left & right panel toggles at invariant outer window corners (Orca-aligned),
 * using symmetric borderless `ghost` buttons with thin-stroke `<UiIcon>` glyphs.
 */
export function TopBar(props: TopBarProps) {
  return (
    <View
      testID={props.testID ?? "workbench-topbar"}
      style={{
        minHeight: props.compact ? TYPOGRAPHY.touchMinHeight + 2 : 46,
        paddingHorizontal: props.compact ? 10 : 12,
        backgroundColor: palette().canvas,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
      }}
    >
      {/* Left: fixed-position left sidebar toggle + breadcrumb + title + running chip */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
        }}
      >
        <V2Button
          testID="topbar-toggle-sidebar"
          variant="ghost"
          size={props.compact ? "touch" : "xs"}
          iconOnly={!props.compact}
          selected={props.sidebarOpen}
          accessibilityLabel={shellStr("topbar.toggleSidebar")}
          onPress={props.onToggleSidebar}
        >
          {props.compact ? (
            shellStr("topbar.openSessions")
          ) : (
            <UiIcon
              name="panel-left"
              size={15}
              color={props.sidebarOpen ? palette().ink : palette().inkSubtle}
              strokeWidth={1.6}
            />
          )}
        </V2Button>

        <If when={!props.compact}>
          <View
            style={{
              width: 1,
              height: 14,
              backgroundColor: palette().border,
              flexShrink: 0,
            }}
          />
        </If>

        <If when={Boolean(props.breadcrumbPrefix) && !props.compact}>
          <Text
            testID="topbar-breadcrumb-prefix"
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              color: palette().inkSubtle,
              numberOfLines: 1,
            }}
          >
            {`${props.breadcrumbPrefix} /`}
          </Text>
        </If>

        <Text
          testID="topbar-title"
          style={{
            fontSize: PAGE.title,
            fontWeight: "600",
            color: palette().ink,
            flexShrink: 1,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.title}
        </Text>

        <If when={Boolean(props.isRunning)}>
          <StatusChip testID="topbar-status" tone="working">
            {shellStr("topbar.statusRunning")}
          </StatusChip>
        </If>
      </View>

      {/* Right: fixed-position symmetric right inspector toggle (borderless ghost, zero box/scrim) */}
      <If when={!props.hideInspectorToggle}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
          }}
        >
          <V2Button
            testID="topbar-toggle-inspector"
            variant="ghost"
            size={props.compact ? "touch" : "xs"}
            iconOnly={!props.compact}
            selected={props.inspectorOpen}
            accessibilityLabel={shellStr("topbar.toggleInspector")}
            onPress={props.onToggleInspector}
          >
            {props.compact ? (
              shellStr("topbar.openInspector")
            ) : (
              <UiIcon
                name="panel-right"
                size={15}
                color={props.inspectorOpen ? palette().ink : palette().inkSubtle}
                strokeWidth={1.6}
              />
            )}
          </V2Button>
        </View>
      </If>
    </View>
  );
}
