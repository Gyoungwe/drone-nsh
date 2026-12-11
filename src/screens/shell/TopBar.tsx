import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { ActionChip, MetaTag, StatusChip, V2Button } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { insectShortName, shellStr } from "./strings";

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
  /** Currently active insect bot in the 5-insect squadron bar. */
  activeBot: InsectId;
  /** Switch active insect bot. */
  onSelectBot: (botId: InsectId) => void;
  /** Active session title or current route title. */
  title: string;
  /** Whether the active session is currently running/streaming. */
  isRunning?: boolean;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  testID?: string;
}

const SQUADRON_ORDER: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];

/**
 * Quiet Monochrome v2 coplanar top bar (1px bottom hairline, zero elevation shadow).
 * Hosts left/right rail toggles, 5-insect squadron quick switcher, active session status, and ⌘K hint.
 */
export function TopBar(props: TopBarProps) {
  return (
    <View
      testID={props.testID ?? "workbench-topbar"}
      style={{
        minHeight: props.compact ? TYPOGRAPHY.touchMinHeight + 4 : 44,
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
      {/* Left: sidebar toggle + active title & status */}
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

      {/* Center (Desktop): 5-insect squadron quick switcher */}
      <If when={!props.compact}>
        <View
          testID="topbar-insect-squadron"
          accessibilityLabel={shellStr("topbar.squadronLabel")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
          }}
        >
          <Each of={SQUADRON_ORDER} key={(id) => id}>
            {(botId) => {
              const isSelected = () => props.activeBot === botId();
              const colors = () => INSECT_COLORS[botId()];
              return (
                <Button
                  testID={`topbar-bot-${botId()}`}
                  selected={isSelected()}
                  accessibilityLabel={insectShortName(botId())}
                  onPress={() => props.onSelectBot(botId())}
                  style={{
                    height: 28,
                    paddingHorizontal: 9,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().borderStrong : "transparent",
                    backgroundColor: isSelected() ? palette().surfaceSubtle : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: RADIUS.pill,
                      backgroundColor: colors().fill,
                      borderWidth: 1,
                      borderColor: colors().stroke,
                    }}
                  />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: isSelected() ? "600" : "400",
                      color: isSelected() ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {insectShortName(botId())}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </If>

      {/* Right: ⌘K hint + right inspector toggle */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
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
          variant="ghost"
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
