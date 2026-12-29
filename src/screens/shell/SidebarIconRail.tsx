import { cleanup, effect, signal, Text, View } from "nsh";
import { TitleBar } from "nsh/base";
import { resolvePriorityRailActivity, subscribeAnySessionActivity } from "../../app/session-activity-store";
import type { SessionSummary } from "../../client/types";
import { t } from "../../i18n";
import { ActivityRing, SlidingIndicator } from "../../motion";
import { LabelTooltip, PressableRow, UiIcon } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { computeRailIndicatorY, RAIL_BUTTON_GAP, RAIL_BUTTON_SIZE, RAIL_INDICATOR_HEIGHT } from "./ShellMotion";
import type { ShellRoute } from "./nav-routes";
import { resolveSidebarNavRoutes } from "./sidebar-nav-overrides";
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
  /** True when mounted beneath `WorkbenchMediumShell`'s full-width top drag strip (suppresses duplicate top spacer). */
  readonly inMediumShell?: boolean;
  readonly testID?: string;
}

/**
 * Desktop 52px collapsed icon rail rendered inside the same 14px rounded floating panel card
 * as the expanded sidebar, center stage, and right inspector.
 * Uses a 120Hz solid sliding indicator for route selection and a priority-driven 18x18 `<ActivityRing />`
 * (`waiting_user > error > tool > thinking`) with a compact parallel-session count badge.
 */
export function SidebarIconRail(props: SidebarIconRailProps) {
  const activityTick = signal(0);
  effect(() => {
    const unsub = subscribeAnySessionActivity(() => activityTick.update((n) => n + 1));
    cleanup(unsub);
  });

  const priorityActivity = () => {
    activityTick();
    return resolvePriorityRailActivity(props.sessions);
  };
  const visibleRoutes = () => resolveSidebarNavRoutes(false);
  const activeIndicatorY = () => computeRailIndicatorY(props.route, visibleRoutes().map((r) => r.id));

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
      <If when={Boolean(props.titleBarSpacer) && !props.inMediumShell}>
        <TitleBar testID="sidebar-rail-titlebar" desktop={{ windowDrag: true }} style={{ width: "100%", minHeight: 22, marginTop: -10 }} />
      </If>
      {/* Top primary actions: New Research (+) & Quick Search (⌘K) */}
      <View style={{ alignItems: "center", gap: 6 }}>
        <PressableRow
          testID="sidebar-new-session"
          accessibilityLabel={t("nav.newSession")}
          onPress={props.onNewSession}
          hoverBackground={palette().primary}
          activeBackground={palette().primary}
          style={{
            width: RAIL_BUTTON_SIZE,
            height: RAIL_BUTTON_SIZE,
            backgroundColor: palette().primary,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <UiIcon name="plus" size={16} color={palette().primaryForeground} strokeWidth={2} />
        </PressableRow>

        <PressableRow
          testID="sidebar-cmdk"
          accessibilityLabel={t("nav.commandPalette")}
          onPress={() => props.onOpenCommandPalette?.()}
          style={{
            width: RAIL_BUTTON_SIZE,
            height: RAIL_BUTTON_SIZE,
            backgroundColor: "transparent",
            borderWidth: 1,
            borderColor: palette().border,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <UiIcon name="search" size={14} color={palette().inkMuted} strokeWidth={1.7} />
        </PressableRow>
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
        <Each of={visibleRoutes()} key={(r) => r.id}>
          {(item) => {
            const isSelected = () => props.route === item().id;
            return (
              <PressableRow
                testID={`sidebar-nav-${item().id}`}
                selected={isSelected()}
                accessibilityLabel={t(item().i18nKey)}
                onPress={() => props.onRouteChange(item().id)}
                style={{
                  width: RAIL_BUTTON_SIZE,
                  height: RAIL_BUTTON_SIZE,
                  backgroundColor: isSelected() ? palette().infoSurface : "transparent",
                  borderWidth: isSelected() ? 1 : 0,
                  borderColor: isSelected() ? palette().borderStrong : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <UiIcon
                  name={item().icon}
                  size={15}
                  color={isSelected() ? palette().primary : palette().inkMuted}
                  strokeWidth={isSelected() ? 1.9 : 1.6}
                />
              </PressableRow>
            );
          }}
        </Each>
      </View>

      {/* Priority live-activity ring (`waiting_user > error > tool > thinking`) with parallel session badge */}
      <If when={priorityActivity() !== null}>
        <View style={{ width: 24, height: 1, backgroundColor: palette().border, marginTop: 2 }} />
        <View
          tooltip={<LabelTooltip label={`${priorityActivity()!.session.title} · ${priorityActivity()!.activity.label}`} />}
          style={{ position: "relative" }}
        >
          <PressableRow
            testID="sidebar-icon-rail-running"
            accessibilityLabel={`${priorityActivity()!.session.title} · ${priorityActivity()!.activity.label}`}
            onPress={() => {
              const target = priorityActivity();
              if (target && props.onSelectSession) props.onSelectSession(target.session.id);
              else props.onExpandSidebar?.();
            }}
            style={{
              width: RAIL_BUTTON_SIZE,
              height: RAIL_BUTTON_SIZE,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ActivityRing
              testID="sidebar-icon-rail-running-ring"
              kind={priorityActivity()!.activity.kind}
              size={18}
              accessibilityLabel={priorityActivity()!.activity.label}
            />
          </PressableRow>
          <If when={(priorityActivity()?.activeCount ?? 0) > 1}>
            <View
              testID="sidebar-icon-rail-running-count"
              style={{
                position: "absolute",
                right: -2,
                top: -2,
                minWidth: 16,
                height: 16,
                paddingHorizontal: 4,
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: palette().surface,
                backgroundColor: palette().primary,
                alignItems: "center",
                justifyContent: "center",
                pointerEvents: "none",
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontWeight: "600",
                  color: palette().primaryForeground,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {String(priorityActivity()!.activeCount)}
              </Text>
            </View>
          </If>
        </View>
      </If>

      <View style={{ flex: 1, minHeight: 0 }} />
      <If when={Boolean(props.onOpenSettings)}>
        <SidebarSettingsButton variant="rail" active={props.route === "settings"} onPress={() => props.onOpenSettings?.()} />
      </If>
    </View>
  );
}
