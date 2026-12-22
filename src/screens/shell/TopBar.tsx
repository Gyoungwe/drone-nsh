import { Text, View, windowSize } from "nsh";
import { TitleBar } from "nsh/base";
import { titleBar as desktopTitleBar } from "nsh/desktop";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { StatusChip, UiIcon, V2Button } from "../../primitives";
import { t } from "../../i18n";
import { palette, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { ActiveSessionTabs } from "./ActiveSessionTabs";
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
  /** Active session title or current route title (shown only in the compact bar; desktop stays clean). */
  title: string;
  /** Start a new session from the minimal `+` after the session tabs. */
  onNewSession?: () => void;
  /** Whether the active session is currently running/streaming. */
  isRunning?: boolean;
  /** Current top-level route name. */
  route?: string;
  /** Active project cwd used to scope top-bar session tabs. */
  activeCwd?: string;
  /** Registered projects used to resolve session project scopes. */
  projects?: readonly ProjectSpace[];
  /** Sessions available for quick-switch capsule tabs. */
  sessions?: readonly SessionSummary[];
  /** Currently active session ID. */
  activeSessionId?: string | null;
  /** Session IDs dismissed from the quick-switch strip. */
  dismissedSessionTabIds?: ReadonlySet<string>;
  /** Click a session tab to switch immediately. */
  onSelectSession?: (sessionId: string) => void;
  /** Dismiss a session tab from the top bar strip. */
  onDismissSessionTab?: (sessionId: string) => void;
  testID?: string;
}

/**
 * Integrated 42px native hidden-titlebar TopBar:
 * - Uses NSH `TitleBar` on desktop to avoid macOS traffic lights / Windows caption controls.
 * - Background is draggable (`windowDrag: true`), while every button & session tab sets `windowDrag: false`.
 * - Applies `surfaceProps("chrome")` for native Liquid Glass / Warm Alabaster parity.
 */
export function TopBar(props: TopBarProps) {
  const maxTabs = () => (windowSize().width >= 1280 ? 5 : 4);
  const chromeStyle = () => surfaceProps("chrome");

  const barContent = () => (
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
      {/* Left: brand + sidebar toggle (desktop keeps no project/title breadcrumb, Orca-clean) */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexShrink: props.compact ? 1 : 0,
          minWidth: 0,
        }}
      >
        <If when={!props.compact}>
          <Text
            testID="topbar-brand"
            style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flexShrink: 0 }}
          >
            {t("app.name")}
          </Text>
        </If>

        <View desktop={{ windowDrag: false }}>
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
        </View>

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

        <If when={props.compact}>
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
        </If>
      </View>

      {/* Center: draggable session tabs + minimal new-session button; right: inspector toggle */}
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 }}>
        <If when={!props.compact && Boolean(props.onSelectSession) && (props.sessions?.length ?? 0) > 0}>
          <ActiveSessionTabs
            sessions={props.sessions ?? []}
            activeSessionId={props.activeSessionId}
            activeRoute={props.route ?? "home"}
            activeCwd={props.activeCwd}
            projects={props.projects}
            dismissedIds={props.dismissedSessionTabIds}
            maxTabs={maxTabs()}
            onSelectSession={(id) => props.onSelectSession?.(id)}
            onDismissTab={props.onDismissSessionTab}
          />
        </If>
        <If when={!props.compact && Boolean(props.onNewSession)}>
          <View desktop={{ windowDrag: false }}>
            <V2Button
              testID="topbar-new-session"
              variant="ghost"
              size="xs"
              iconOnly={true}
              accessibilityLabel={shellStr("topbar.newSession")}
              onPress={() => props.onNewSession?.()}
            >
              <UiIcon name="plus" size={14} color={palette().inkMuted} strokeWidth={1.8} />
            </V2Button>
          </View>
        </If>
        </View>

        <If when={!props.hideInspectorToggle}>
          <View
            desktop={{ windowDrag: false }}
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
    </View>
  );

  if (props.compact) {
    return (
      <View
        testID={props.testID ?? "workbench-topbar"}
        style={{
          ...chromeStyle(),
          minHeight: TYPOGRAPHY.touchMinHeight + 2,
          paddingHorizontal: 10,
          borderBottomWidth: 1,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        {barContent()}
      </View>
    );
  }

  const tb = () => {
    try {
      return desktopTitleBar();
    } catch {
      return { height: PAGE.titleBarHeight, left: 0, right: 0 };
    }
  };

  return (
    <TitleBar
      testID={props.testID ?? "workbench-topbar"}
      desktop={{ windowDrag: true }}
      style={{
        ...chromeStyle(),
        minHeight: Math.max(PAGE.titleBarHeight, tb().height),
        height: Math.max(PAGE.titleBarHeight, tb().height),
        paddingLeft: tb().left > 0 ? tb().left + 8 : 12,
        paddingRight: tb().right > 0 ? tb().right + 8 : 12,
        borderBottomWidth: 1,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      {barContent()}
    </TitleBar>
  );
}
