import { View } from "nsh";
import { Button, TitleBar } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { t, type I18nKey } from "../../i18n";
import { BreathingPulse, motionTransition, SlidingIndicator } from "../../motion";
import { UiIcon, type UiIconName } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { computeRailIndicatorY, RAIL_BUTTON_GAP, RAIL_BUTTON_SIZE, RAIL_INDICATOR_HEIGHT } from "./ShellMotion";
import type { ShellRoute } from "./SidebarPane";
import { SidebarSettingsButton } from "./SidebarSettingsButton";

export interface SidebarIconRailProps {
  readonly route: ShellRoute;
  readonly onRouteChange: (route: ShellRoute) => void;
  readonly onNewSession: () => void;
  readonly onOpenCommandPalette?: () => void;
  readonly sessions?: readonly SessionSummary[];
  readonly onSelectSession?: (sessionId: string) => void;
  readonly onExpandSidebar?: () => void;
  /** Open System Settings from the gear pinned at the bottom of the rail. */
  readonly onOpenSettings?: () => void;
  /** Reserve the window title bar band at the top (traffic lights sit over it). */
  readonly titleBarSpacer?: boolean;
  readonly testID?: string;
}

const RAIL_ROUTES: readonly { id: Exclude<ShellRoute, "conversation" | "settings">; i18nKey: I18nKey; icon: UiIconName }[] = [
  { id: "home", i18nKey: "nav.home", icon: "home" },
  { id: "projects", i18nKey: "nav.projects", icon: "folder" },
  { id: "knowledge", i18nKey: "nav.knowledge", icon: "layers" },
  { id: "literature", i18nKey: "nav.literature", icon: "book-open" },
  { id: "squadron", i18nKey: "nav.squadron", icon: "bot" },
  { id: "resources", i18nKey: "nav.resources", icon: "package" },
];

/**
 * Desktop 52px collapsed icon rail rendered inside the same 14px rounded floating panel card
 * as the expanded sidebar, center stage, and right inspector.
 * Uses a 120Hz solid sliding indicator for route selection and a 30Hz `BreathingPulse`
 * for active running sessions (static under `reduceMotion`).
 */
export function SidebarIconRail(props: SidebarIconRailProps) {
  const runningSession = () => (props.sessions ?? []).find((s) => !s.archived && s.running) ?? null;
  const activeIndicatorY = () => computeRailIndicatorY(props.route);

  return (
    <View
      testID={props.testID ?? "sidebar-icon-rail"}
      style={{
        flex: 1,
        width: "100%",
        minHeight: 0,
        paddingVertical: 10,
        paddingHorizontal: 8,
        alignItems: "center",
        justifyContent: "flex-start",
        gap: 8,
      }}
    >
      <If when={Boolean(props.titleBarSpacer)}>
        <TitleBar testID="sidebar-rail-titlebar" desktop={{ windowDrag: true }} style={{ width: "100%", minHeight: 22, marginTop: -10 }} />
      </If>
      {/* Top primary actions: New Research (+) & Quick Search (⌘K) */}
      <View style={{ alignItems: "center", gap: 6 }}>
        <Button
          testID="sidebar-new-session"
          accessibilityLabel={t("nav.newSession")}
          onPress={props.onNewSession}
          style={{
            width: RAIL_BUTTON_SIZE,
            height: RAIL_BUTTON_SIZE,
            borderRadius: RADIUS.control,
            backgroundColor: palette().primary,
            alignItems: "center",
            justifyContent: "center",
            ...motionTransition("colors", "micro"),
          }}
        >
          <UiIcon name="plus" size={16} color={palette().primaryForeground} strokeWidth={2} />
        </Button>

        <Button
          testID="sidebar-cmdk"
          accessibilityLabel={t("nav.commandPalette")}
          onPress={() => props.onOpenCommandPalette?.()}
          style={{
            width: RAIL_BUTTON_SIZE,
            height: RAIL_BUTTON_SIZE,
            borderRadius: RADIUS.control,
            backgroundColor: "transparent",
            borderWidth: 1,
            borderColor: palette().border,
            alignItems: "center",
            justifyContent: "center",
            ...motionTransition("colors", "micro"),
          }}
          hoverStyle={{ backgroundColor: palette().surfaceHover }}
        >
          <UiIcon name="search" size={14} color={palette().inkMuted} strokeWidth={1.7} />
        </Button>
      </View>

      {/* Soft divider */}
      <View style={{ width: 24, height: 1, backgroundColor: palette().border }} />

      {/* 5 core navigation icons with smooth vertical SlidingIndicator */}
      <View
        testID="sidebar-icon-rail-nav"
        style={{
          position: "relative",
          alignItems: "center",
          gap: RAIL_BUTTON_GAP,
        }}
      >
        <If when={activeIndicatorY() !== null}>
          <SlidingIndicator
            testID="sidebar-icon-rail-indicator"
            variant="bar"
            x={-6}
            y={activeIndicatorY() ?? 0}
            width={3}
            height={RAIL_INDICATOR_HEIGHT}
            color={palette().primary}
          />
        </If>
        <Each of={RAIL_ROUTES} key={(r) => r.id}>
          {(item) => {
            const isSelected = () => props.route === item().id;
            return (
              <Button
                testID={`sidebar-nav-${item().id}`}
                selected={isSelected()}
                accessibilityLabel={t(item().i18nKey)}
                onPress={() => props.onRouteChange(item().id)}
                style={{
                  width: RAIL_BUTTON_SIZE,
                  height: RAIL_BUTTON_SIZE,
                  borderRadius: RADIUS.control,
                  backgroundColor: isSelected() ? palette().infoSurface : "transparent",
                  borderWidth: isSelected() ? 1 : 0,
                  borderColor: isSelected() ? palette().borderStrong : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                  ...motionTransition("colors", "micro"),
                }}
                hoverStyle={{ backgroundColor: palette().surfaceHover }}
              >
                <UiIcon
                  name={item().icon}
                  size={15}
                  color={isSelected() ? palette().primary : palette().inkMuted}
                  strokeWidth={isSelected() ? 1.9 : 1.6}
                />
              </Button>
            );
          }}
        </Each>
      </View>

      {/* Optional running-session 30Hz BreathingPulse indicator */}
      <If when={runningSession() !== null}>
        <View style={{ width: 24, height: 1, backgroundColor: palette().border, marginTop: 2 }} />
        <Button
          testID="sidebar-icon-rail-running"
          accessibilityLabel={runningSession()?.title ?? t("nav.conversation")}
          onPress={() => {
            const s = runningSession();
            if (s && props.onSelectSession) props.onSelectSession(s.id);
            else props.onExpandSidebar?.();
          }}
          style={{
            width: RAIL_BUTTON_SIZE,
            height: RAIL_BUTTON_SIZE,
            borderRadius: RADIUS.control,
            alignItems: "center",
            justifyContent: "center",
            ...motionTransition("colors", "micro"),
          }}
          hoverStyle={{ backgroundColor: palette().surfaceHover }}
        >
          <BreathingPulse
            testID="sidebar-icon-rail-running-dot"
            active={true}
            color={palette().stream.mid}
            size={8}
          />
        </Button>
      </If>

      <View style={{ flex: 1, minHeight: 0 }} />
      <If when={Boolean(props.onOpenSettings)}>
        <SidebarSettingsButton variant="rail" active={props.route === "settings"} onPress={() => props.onOpenSettings?.()} />
      </If>
    </View>
  );
}
