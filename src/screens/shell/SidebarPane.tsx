import { Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { t, type I18nKey } from "../../i18n";
import { SlidingIndicator } from "../../motion";
import { ContextMenu, CountBadge, MetaTag, StatusChip, V2Button } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export type ShellRoute =
  | "home"
  | "projects"
  | "conversation"
  | "knowledge"
  | "literature"
  | "squadron"
  | "settings";

export interface SidebarPaneProps {
  /** Active top-level route. */
  route: ShellRoute;
  /** Change active route. */
  onRouteChange: (route: ShellRoute) => void;
  /** All known research sessions (archived sessions are hidden automatically). */
  sessions: readonly SessionSummary[];
  /** Currently selected session ID (if any). */
  activeSessionId?: string | null;
  /** Create a new research session. */
  onNewSession: () => void;
  /** Select an existing session (opens conversation route). */
  onSelectSession: (sessionId: string) => void;
  /** Archive a session. */
  onArchiveSession: (sessionId: string) => void;
  /** Open Cmd+K command palette. */
  onOpenCommandPalette?: () => void;
  /** Compact/sheet mode flag (expands to full width inside EditorialSheet). */
  inSheet?: boolean;
  testID?: string;
}

const NAV_ROUTES: readonly { id: Exclude<ShellRoute, "conversation">; i18nKey: I18nKey; glyph: string }[] = [
  { id: "home", i18nKey: "nav.home", glyph: "⌂" },
  { id: "projects", i18nKey: "nav.projects", glyph: "◫" },
  { id: "knowledge", i18nKey: "nav.knowledge", glyph: "▤" },
  { id: "literature", i18nKey: "nav.literature", glyph: "§" },
  { id: "squadron", i18nKey: "nav.squadron", glyph: "◈" },
  { id: "settings", i18nKey: "nav.settings", glyph: "⚙" },
];

const NAV_ROW_HEIGHT = 32;

function shortDirLabel(cwd: string): string {
  const parts = cwd.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

/**
 * Quiet Paper Light left sidebar rail (`248pt` desktop width, `1px` right hairline).
 * Top: Brand + New Research CTA + ⌘K.
 * Middle: 6 primary routes with 120fps SlidingIndicator.
 * Bottom: Searchable grouped sessions (clicking any session opens Conversation).
 * Bottom status clutter is moved to the global full-width `StatusBar`.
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

  const activeNavIndex = () => NAV_ROUTES.findIndex((r) => r.id === props.route);

  const renderSessionRow = (session: () => SessionSummary) => {
    const isSelected = () => props.route === "conversation" && props.activeSessionId === session().id;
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
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: RADIUS.pill,
              backgroundColor: insect().fill,
              borderWidth: 1,
              borderColor: insect().stroke,
              flexShrink: 0,
            }}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: isSelected() ? "600" : "400",
                color: isSelected() ? palette().ink : palette().inkMuted,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {session().title}
            </Text>
            <Text
              style={{
                fontSize: 10,
                color: palette().inkSubtle,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {shortDirLabel(session().cwd)}
            </Text>
          </View>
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
        width: props.inSheet ? "100%" : 248,
        flex: props.inSheet ? 1 : undefined,
        backgroundColor: palette().surfaceSubtle,
        borderRightWidth: props.inSheet ? 0 : 1,
        borderRightColor: palette().border,
      }}
    >
      {/* Top brand + primary CTA + Cmd+K */}
      <View
        style={{
          paddingHorizontal: 12,
          paddingTop: props.inSheet ? 4 : 12,
          paddingBottom: 10,
          gap: 10,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <If when={!props.inSheet}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
                {t("app.name")}
              </Text>
              <MetaTag>NSH</MetaTag>
            </View>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {t("app.tagline")}
            </Text>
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

        {/* 6-item vertical primary navigation with 120fps SlidingIndicator */}
        <View
          testID="sidebar-nav-routes"
          style={{
            position: "relative",
            gap: 2,
          }}
        >
          <If when={activeNavIndex() >= 0}>
            <SlidingIndicator
              testID="sidebar-nav-indicator"
              variant="bar"
              x={0}
              y={activeNavIndex() * (NAV_ROW_HEIGHT + 2) + 7}
              width={2.5}
              height={18}
              color={palette().ink}
            />
          </If>
          <Each of={NAV_ROUTES} key={(r) => r.id}>
            {(item) => {
              const isSelected = () => props.route === item().id;
              return (
                <Button
                  testID={`sidebar-nav-${item().id}`}
                  selected={isSelected()}
                  onPress={() => props.onRouteChange(item().id)}
                  style={{
                    height: NAV_ROW_HEIGHT,
                    paddingHorizontal: 10,
                    borderRadius: RADIUS.control,
                    backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      width: 14,
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: isSelected() ? palette().ink : palette().inkSubtle,
                      textAlign: "center",
                    }}
                  >
                    {item().glyph}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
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
        </View>
      </View>

      {/* Session search filter + scrollable grouped session list */}
      <View style={{ paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4 }}>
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

      <Scroll
        testID="sidebar-session-list"
        style={{ flex: 1 }}
        contentStyle={{
          paddingHorizontal: 8,
          paddingVertical: 8,
          gap: 10,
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
          <View style={{ paddingVertical: 18, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {shellStr("sidebar.empty")}
            </Text>
          </View>
        </If>
      </Scroll>
    </View>
  );
}
