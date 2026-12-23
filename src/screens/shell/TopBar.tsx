import { Text, View } from "nsh";
import { StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { shellStr } from "./strings";

export interface TopBarProps {
  /** Compact/mobile layout flag (desktop uses the Dock pane tab bars directly — Item #568). */
  compact: boolean;
  /** Whether the mobile sessions sheet is open. */
  sidebarOpen: boolean;
  /** Toggle mobile sessions drawer. */
  onToggleSidebar: () => void;
  /** Whether the mobile inspector sheet is open. */
  inspectorOpen: boolean;
  /** Toggle mobile inspector sheet. */
  onToggleInspector: () => void;
  /** Hide the right inspector toggle icon completely on routes without a global inspector. */
  hideInspectorToggle?: boolean;
  /** Active session title or current route title. */
  title: string;
  /** Whether the active session is currently running/streaming. */
  isRunning?: boolean;
  testID?: string;
}

/**
 * Compact/mobile TopBar (desktop no longer renders a global top strip — Item #568).
 */
export function TopBar(props: TopBarProps) {
  return (
    <View
      testID={props.testID ?? "workbench-topbar"}
      style={{
        ...surfaceProps("chrome"),
        minHeight: TYPOGRAPHY.touchMinHeight + 2,
        paddingHorizontal: 10,
        borderBottomWidth: 1,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          minWidth: 0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 }}>
          <View desktop={{ windowDrag: false }}>
            <V2Button
              testID="topbar-toggle-sidebar"
              variant="ghost"
              size="touch"
              selected={props.sidebarOpen}
              accessibilityLabel={shellStr("topbar.toggleSidebar")}
              onPress={props.onToggleSidebar}
            >
              {shellStr("topbar.openSessions")}
            </V2Button>
          </View>
          <Text
            testID="topbar-title"
            style={{ fontSize: PAGE.title, fontWeight: "600", color: palette().ink, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis" }}
          >
            {props.title}
          </Text>
          <If when={Boolean(props.isRunning)}>
            <StatusChip testID="topbar-status" tone="working">
              {shellStr("topbar.statusRunning")}
            </StatusChip>
          </If>
        </View>

        <If when={!props.hideInspectorToggle}>
          <View desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <V2Button
              testID="topbar-toggle-inspector"
              variant="ghost"
              size="touch"
              selected={props.inspectorOpen}
              accessibilityLabel={shellStr("topbar.toggleInspector")}
              onPress={props.onToggleInspector}
            >
              {props.compact ? shellStr("topbar.openInspector") : <UiIcon name="panel-right" size={15} color={palette().inkSubtle} strokeWidth={1.6} />}
            </V2Button>
          </View>
        </If>
      </View>
    </View>
  );
}
