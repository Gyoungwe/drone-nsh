import { Text, View } from "nsh";
import { ActionChip, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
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
  /** Optional breadcrumb prefix (e.g. current project or section). */
  breadcrumbPrefix?: string;
  /** Active session title or current route title. */
  title: string;
  /** Whether the active session is currently running/streaming. */
  isRunning?: boolean;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  testID?: string;
}

/**
 * Ultra-slim Quiet Paper Light coplanar top bar (1px bottom hairline, zero elevation shadow).
 * Left: sidebar toggle + breadcrumb + compact 6px StatusChip.
 * Right: ⌘K command trigger + right-rail toggle.
 */
export function TopBar(props: TopBarProps) {
  return (
    <View
      testID={props.testID ?? "workbench-topbar"}
      style={{
        minHeight: props.compact ? TYPOGRAPHY.touchMinHeight + 2 : 42,
        paddingHorizontal: props.compact ? 10 : 14,
        backgroundColor: palette().canvas,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
      }}
    >
      {/* Left: sidebar toggle + breadcrumb + compact status chip */}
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
          selected={props.sidebarOpen}
          accessibilityLabel={shellStr("topbar.toggleSidebar")}
          onPress={props.onToggleSidebar}
        >
          {props.compact ? shellStr("topbar.openSessions") : props.sidebarOpen ? "◧" : "☰"}
        </V2Button>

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
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: "600",
            color: palette().ink,
            flexShrink: 1,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.title}
        </Text>

        <StatusChip
          testID="topbar-status"
          tone={props.isRunning ? "working" : "ok"}
        >
          {props.isRunning ? shellStr("topbar.statusRunning") : shellStr("topbar.statusReady")}
        </StatusChip>
      </View>

      {/* Right: ⌘K command palette + right inspector toggle */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          flexShrink: 0,
        }}
      >
        <If when={!props.compact && Boolean(props.onOpenCommandPalette)}>
          <ActionChip
            testID="topbar-cmdk-chip"
            label={shellStr("sidebar.cmdK")}
            onPress={() => props.onOpenCommandPalette?.()}
          />
        </If>

        <If when={!props.compact && !props.onOpenCommandPalette}>
          <MetaTag testID="topbar-cmdk-hint">{shellStr("sidebar.cmdK")}</MetaTag>
        </If>

        <V2Button
          testID="topbar-toggle-inspector"
          variant={props.inspectorSupported && props.inspectorOpen ? "secondary" : "ghost"}
          size={props.compact ? "touch" : "xs"}
          selected={props.inspectorOpen}
          accessibilityLabel={shellStr("topbar.toggleInspector")}
          onPress={props.onToggleInspector}
        >
          {props.compact ? shellStr("topbar.openInspector") : props.inspectorOpen ? "◨" : "▤"}
        </V2Button>
      </View>
    </View>
  );
}
