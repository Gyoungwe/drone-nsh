import { Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { ConnectionState, DriverKind, SessionSummary } from "../../client/types";
import { t, toggleLanguage } from "../../i18n";
import { SlidingIndicator } from "../../motion";
import {
  ContextMenu,
  CountBadge,
  MetaTag,
  StatusChip,
  V2Button,
  type StatusTone,
} from "../../primitives";
import {
  INSECT_COLORS,
  palette,
  RADIUS,
  resolvedColorScheme,
  toggleThemeMode,
  TYPOGRAPHY,
} from "../../theme";
import { shellStr } from "./strings";

export type ShellRoute = "home" | "conversation" | "knowledge" | "literature";

export interface SidebarPaneProps {
  /** Active top-level route. */
  route: ShellRoute;
  /** Change active route. */
  onRouteChange: (route: ShellRoute) => void;
  /** All known research sessions (archived sessions are hidden automatically). */
  sessions: readonly SessionSummary[];
  /** Currently selected session ID (if any). */
  activeSessionId?: string | null;
  /** Create a new research session (typically focuses Home or creates immediately). */
  onNewSession: () => void;
  /** Select an existing session. */
  onSelectSession: (sessionId: string) => void;
  /** Archive a session (triggered via right-click ContextMenu or inline archive button). */
  onArchiveSession: (sessionId: string) => void;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  /** Open OpsDrawer (bots / projects / compute / schedules). */
  onOpenOpsDrawer?: () => void;
  /** Open SettingsSheet. */
  onOpenSettings?: () => void;
  /** Current backend driver kind. */
  driverKind?: DriverKind;
  /** Current connection state. */
  connectionState?: ConnectionState;
  /** Active model short label shown in footer status strip. */
  activeModelLabel?: string;
  /** Compact/sheet mode flag (expands to full width inside EditorialSheet). */
  inSheet?: boolean;
  testID?: string;
}

const INSECT_DOT_STYLE = (fill: string, stroke: string) => ({
  width: 7,
  height: 7,
  borderRadius: RADIUS.pill,
  backgroundColor: fill,
  borderWidth: 1,
  borderColor: stroke,
  flexShrink: 0,
});

const NAV_ROUTES: readonly { id: ShellRoute; i18nKey: "nav.home" | "nav.conversation" | "nav.knowledge" | "nav.literature" }[] = [
  { id: "home", i18nKey: "nav.home" },
  { id: "conversation", i18nKey: "nav.conversation" },
  { id: "knowledge", i18nKey: "nav.knowledge" },
  { id: "literature", i18nKey: "nav.literature" },
];

function resolveConnectionBadge(
  driverKind: DriverKind,
  state: ConnectionState,
): { tone: StatusTone; label: string } {
  if (driverKind === "mock") {
    return { tone: "ok", label: shellStr("conn.mock") };
  }
  switch (state) {
    case "connected":
      return { tone: "ok", label: shellStr("conn.connected") };
    case "connecting":
      return { tone: "working", label: shellStr("conn.connecting") };
    case "reconnecting":
      return { tone: "warn", label: shellStr("conn.reconnecting") };
    case "revoked":
      return { tone: "err", label: shellStr("conn.revoked") };
    default:
      return { tone: "idle", label: shellStr("conn.disconnected") };
  }
}

/**
 * Coplanar left sidebar rail (`252pt` desktop width, `1px` right hairline).
 * Contains primary New Research CTA, Cmd+K trigger, 4-screen nav with 120fps SlidingIndicator,
 * searchable grouped session list with archive actions, and compact bottom status strip.
 */
export function SidebarPane(props: SidebarPaneProps) {
  const searchQuery = signal("");

  const visibleSessions = () => {
    const q = searchQuery().trim().toLowerCase();
    return props.sessions.filter((s) => {
      if (s.archived) return false;
      if (!q) return true;
      return s.title.toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q);
    });
  };

  const runningSessions = () =>
    visibleSessions()
      .filter((s) => s.running)
      .sort((a, b) => b.updatedAt - a.updatedAt);

  const recentSessions = () =>
    visibleSessions()
      .filter((s) => !s.running)
      .sort((a, b) => b.updatedAt - a.updatedAt);

  const activeNavIndex = () =>
    Math.max(0, NAV_ROUTES.findIndex((r) => r.id === props.route));

  const conn = () =>
    resolveConnectionBadge(props.driverKind ?? "mock", props.connectionState ?? "connected");

  const renderSessionRow = (session: () => SessionSummary) => {
    const isSelected = () => props.activeSessionId === session().id;
    const insect = () => INSECT_COLORS[session().botId];

    const rowContent = (
      <View
        testID={`sidebar-session-${session().id}`}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: 7,
          borderRadius: RADIUS.control,
          backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
        }}
      >
        <Button
          testID={`sidebar-session-open-${session().id}`}
          selected={isSelected()}
          onPress={() => props.onSelectSession(session().id)}
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            minWidth: 0,
          }}
        >
          <View style={INSECT_DOT_STYLE(insect().fill, insect().stroke)} />
          <Text
            style={{
              flex: 1,
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: isSelected() ? "600" : "400",
              color: isSelected() ? palette().ink : palette().inkMuted,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {session().title}
          </Text>
        </Button>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <If when={session().running}>
            <View
              testID={`sidebar-session-pulse-${session().id}`}
              style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().stream.mid }}
            />
          </If>
          <CountBadge count={session().messageCount} />
          <V2Button
            testID={`sidebar-session-archive-${session().id}`}
            variant="ghost"
            size="xs"
            accessibilityLabel={`${shellStr("sidebar.archiveSession")}: ${session().title}`}
            onPress={() => props.onArchiveSession(session().id)}
          >
            ×
          </V2Button>
        </View>
      </View>
    );

    return (
      <ContextMenu
        trigger={rowContent}
        groups={[
          [
            {
              id: `archive-${session().id}`,
              label: shellStr("sidebar.archiveSession"),
              danger: true,
              onSelect: () => props.onArchiveSession(session().id),
            },
          ],
        ]}
      />
    );
  };

  return (
    <View
      testID={props.testID ?? "workbench-sidebar"}
      style={{
        width: props.inSheet ? "100%" : 256,
        flex: props.inSheet ? 1 : undefined,
        backgroundColor: palette().surfaceSubtle,
        borderRightWidth: props.inSheet ? 0 : 1,
        borderRightColor: palette().border,
        justifyContent: "space-between",
      }}
    >
      {/* Top brand + primary CTA + Cmd+K */}
      <View style={{ paddingHorizontal: 12, paddingTop: props.inSheet ? 4 : 12, paddingBottom: 10, gap: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}>
        <If when={!props.inSheet}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
                {t("app.name")}
              </Text>
              <MetaTag>NSH</MetaTag>
            </View>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{t("app.tagline")}</Text>
          </View>
        </If>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ flex: 1 }}>
            <V2Button
              testID="sidebar-new-session"
              variant="primary"
              size="sm"
              onPress={props.onNewSession}
            >
              {t("nav.newSession")}
            </V2Button>
          </View>
          <V2Button
            testID="sidebar-cmdk"
            variant="secondary"
            size="sm"
            accessibilityLabel={t("nav.commandPalette")}
            onPress={() => props.onOpenCommandPalette?.()}
          >
            {shellStr("sidebar.cmdK")}
          </V2Button>
        </View>

        {/* 4-screen compact horizontal nav rail with 120fps SlidingIndicator */}
        <View
          testID="sidebar-nav-routes"
          style={{
            position: "relative",
            flexDirection: "row",
            alignItems: "center",
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
            paddingBottom: 4,
          }}
        >
          <Each of={NAV_ROUTES} key={(r) => r.id}>
            {(item) => {
              const isSelected = () => props.route === item().id;
              return (
                <Button
                  testID={`sidebar-nav-${item().id}`}
                  selected={isSelected()}
                  onPress={() => props.onRouteChange(item().id)}
                  style={{
                    flex: 1,
                    minHeight: 28,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 2,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: isSelected() ? "600" : "400",
                      color: isSelected() ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {t(item().i18nKey)}
                  </Text>
                </Button>
              );
            }}
          </Each>
          <SlidingIndicator
            testID="sidebar-nav-indicator"
            variant="underline"
            x={activeNavIndex() * 58}
            width={54}
            color={palette().ink}
            height={1.5}
          />
        </View>

        {/* Session search filter */}
        <Input
          testID="sidebar-session-search"
          accessibilityLabel={shellStr("sidebar.searchPlaceholder")}
          value={searchQuery()}
          placeholder={shellStr("sidebar.searchPlaceholder")}
          onChange={(e) => searchQuery.set(e.value)}
          style={{
            height: 30,
            paddingHorizontal: 9,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            fontSize: TYPOGRAPHY.fontSize.sm,
            color: palette().ink,
          }}
        />
      </View>

      {/* Scrollable grouped session list */}
      <Scroll
        testID="sidebar-session-list"
        style={{ flex: 1 }}
        contentStyle={{
          paddingHorizontal: 8,
          paddingVertical: 10,
          gap: 12,
        }}
      >
        <If when={runningSessions().length > 0}>
          <View testID="sidebar-group-running" style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 }}>
              <StatusChip tone="working">{shellStr("sidebar.group.running")}</StatusChip>
              <CountBadge count={runningSessions().length} />
            </View>
            <Each of={runningSessions()} key={(s) => s.id}>
              {(session) => renderSessionRow(session)}
            </Each>
          </View>
        </If>

        <If when={recentSessions().length > 0}>
          <View testID="sidebar-group-recent" style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkSubtle }}>
                {shellStr("sidebar.group.recent")}
              </Text>
              <CountBadge count={recentSessions().length} />
            </View>
            <Each of={recentSessions()} key={(s) => s.id}>
              {(session) => renderSessionRow(session)}
            </Each>
          </View>
        </If>

        <If when={visibleSessions().length === 0}>
          <View style={{ paddingVertical: 20, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {shellStr("sidebar.empty")}
            </Text>
          </View>
        </If>
      </Scroll>

      {/* Compact bottom status strip */}
      <View testID="sidebar-footer" style={{ paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: palette().border, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <StatusChip testID="sidebar-connection-status" tone={conn().tone}>{conn().label}</StatusChip>
          <If when={Boolean(props.activeModelLabel)}>
            <MetaTag testID="sidebar-active-model">{props.activeModelLabel ?? ""}</MetaTag>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <V2Button testID="sidebar-open-ops" variant="ghost" size="xs" onPress={() => props.onOpenOpsDrawer?.()}>
              {shellStr("sidebar.ops")}
            </V2Button>
            <V2Button testID="sidebar-open-settings" variant="ghost" size="xs" onPress={() => props.onOpenSettings?.()}>
              {shellStr("sidebar.settings")}
            </V2Button>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <V2Button testID="sidebar-toggle-theme" variant="ghost" size="xs" onPress={() => toggleThemeMode()}>
              {resolvedColorScheme() === "dark" ? shellStr("sidebar.themeLight") : shellStr("sidebar.themeDark")}
            </V2Button>
            <V2Button testID="sidebar-toggle-lang" variant="ghost" size="xs" onPress={() => toggleLanguage()}>
              {shellStr("sidebar.langSwitch")}
            </V2Button>
          </View>
        </View>
      </View>
    </View>
  );
}
