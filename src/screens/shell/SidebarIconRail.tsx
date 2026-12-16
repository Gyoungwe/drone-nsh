import { View } from "nsh";
import { Button } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { t, type I18nKey } from "../../i18n";
import { UiIcon, type UiIconName } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import type { ShellRoute } from "./SidebarPane";

export interface SidebarIconRailProps {
  readonly route: ShellRoute;
  readonly onRouteChange: (route: ShellRoute) => void;
  readonly onNewSession: () => void;
  readonly onOpenCommandPalette?: () => void;
  readonly sessions?: readonly SessionSummary[];
  readonly onSelectSession?: (sessionId: string) => void;
  readonly onExpandSidebar?: () => void;
  readonly testID?: string;
}

const RAIL_ROUTES: readonly { id: Exclude<ShellRoute, "conversation" | "settings">; i18nKey: I18nKey; icon: UiIconName }[] = [
  { id: "home", i18nKey: "nav.home", icon: "home" },
  { id: "projects", i18nKey: "nav.projects", icon: "folder" },
  { id: "knowledge", i18nKey: "nav.knowledge", icon: "layers" },
  { id: "literature", i18nKey: "nav.literature", icon: "book-open" },
  { id: "squadron", i18nKey: "nav.squadron", icon: "bot" },
];

/**
 * Desktop 52px collapsed icon rail rendered inside the same 14px rounded floating panel card
 * as the expanded sidebar, center stage, and right inspector.
 */
export function SidebarIconRail(props: SidebarIconRailProps) {
  const runningSession = () => (props.sessions ?? []).find((s) => !s.archived && s.running) ?? null;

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
      {/* Top primary actions: New Research (+) & Quick Search (⌘K) */}
      <View style={{ alignItems: "center", gap: 6 }}>
        <Button
          testID="sidebar-new-session"
          accessibilityLabel={t("nav.newSession")}
          onPress={props.onNewSession}
          style={{
            width: 34,
            height: 34,
            borderRadius: RADIUS.control,
            backgroundColor: palette().primary,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <UiIcon name="plus" size={16} color={palette().primaryForeground} strokeWidth={2} />
        </Button>

        <Button
          testID="sidebar-cmdk"
          accessibilityLabel={t("nav.commandPalette")}
          onPress={() => props.onOpenCommandPalette?.()}
          style={{
            width: 34,
            height: 34,
            borderRadius: RADIUS.control,
            backgroundColor: "transparent",
            borderWidth: 1,
            borderColor: palette().border,
            alignItems: "center",
            justifyContent: "center",
          }}
          hoverStyle={{ backgroundColor: palette().surfaceHover }}
        >
          <UiIcon name="search" size={14} color={palette().inkMuted} strokeWidth={1.7} />
        </Button>
      </View>

      {/* Soft divider */}
      <View style={{ width: 24, height: 1, backgroundColor: palette().border }} />

      {/* 5 core navigation icons */}
      <View testID="sidebar-icon-rail-nav" style={{ alignItems: "center", gap: 4 }}>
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
                  width: 34,
                  height: 34,
                  borderRadius: RADIUS.control,
                  backgroundColor: isSelected() ? palette().infoSurface : "transparent",
                  borderWidth: isSelected() ? 1 : 0,
                  borderColor: isSelected() ? palette().borderStrong : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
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

      {/* Optional running-session pulse dot */}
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
            width: 34,
            height: 34,
            borderRadius: RADIUS.control,
            alignItems: "center",
            justifyContent: "center",
          }}
          hoverStyle={{ backgroundColor: palette().surfaceHover }}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: RADIUS.pill,
              backgroundColor: palette().stream.mid,
            }}
          />
        </Button>
      </If>
    </View>
  );
}
