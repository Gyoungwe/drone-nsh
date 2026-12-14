import { Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { CountBadge, V2Button } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { sessionTitle } from "../conversation/layout";
import {
  DEFAULT_SIDEBAR_PROJECT_PREFS,
  groupSessionsByProject,
} from "../shell/sidebar-projects";

export interface MobileSessionsSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly sessions: readonly SessionSummary[];
  readonly projects: readonly ProjectSpace[];
  readonly activeSessionId: string | null;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onNewSession: () => void;
  readonly onNewSessionInProject?: (cwd: string) => void;
  readonly testID?: string;
}

/**
 * In-frame session switcher drawer grouped by project via `groupSessionsByProject`.
 */
export function MobileSessionsSheet(props: MobileSessionsSheetProps) {
  const isZh = () => language() === "zh";
  const query = signal("");

  const runningSessions = () => {
    const q = query().trim().toLowerCase();
    return props.sessions.filter((s) => {
      if (s.archived || !s.running) return false;
      if (!q) return true;
      return sessionTitle(s.title).toLowerCase().includes(q);
    });
  };

  const grouped = () =>
    groupSessionsByProject(props.sessions, props.projects, DEFAULT_SIDEBAR_PROJECT_PREFS, {
      query: query(),
      locale: isZh() ? "zh-CN" : "en-US",
      dailyLabel: isZh() ? "日常空间" : "Daily Space",
    }).groups;

  const pickSession = (sessionId: string) => {
    props.onSelectSession(sessionId);
    props.onClose();
  };

  const startNew = (cwd?: string) => {
    if (cwd && props.onNewSessionInProject) {
      props.onNewSessionInProject(cwd);
    } else {
      props.onNewSession();
    }
    props.onClose();
  };

  return (
    <If when={props.open}>
      <View
        testID={props.testID ?? "mobile-sessions-sheet"}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 35,
          backgroundColor: palette().backdrop,
          flexDirection: "row",
        }}
      >
        <View
          style={{
            width: "84%",
            maxWidth: 332,
            height: "100%",
            backgroundColor: palette().surface,
            borderRightWidth: 1,
            borderRightColor: palette().border,
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "研究会话" : "Sessions"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <V2Button
                testID="mobile-sessions-new-btn"
                variant="primary"
                size="xs"
                onPress={() => startNew()}
              >
                {isZh() ? "+ 新建" : "+ New"}
              </V2Button>
              <V2Button
                testID="mobile-sessions-close"
                variant="ghost"
                size="xs"
                accessibilityLabel={isZh() ? "关闭会话列表" : "Close sessions"}
                onPress={props.onClose}
              >
                ✕
              </V2Button>
            </View>
          </View>

          {/* Search */}
          <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 }}>
            <Input
              testID="mobile-sessions-search"
              value={query()}
              onChange={(e) => query.set(e.value)}
              placeholder={isZh() ? "搜索会话或项目…" : "Search sessions…"}
              style={fieldStyle({ density: "compact" })}
            />
          </View>

          {/* Grouped sessions list */}
          <Scroll
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{ paddingHorizontal: 10, paddingBottom: 18, gap: 12 }}
          >
            <If when={runningSessions().length > 0}>
              <View style={{ gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ok }}>
                    {isZh() ? "运行中" : "Running"}
                  </Text>
                  <CountBadge count={runningSessions().length} />
                </View>
                <Each of={runningSessions()} key={(s) => s.id}>
                  {(s) => {
                    const active = () => s().id === props.activeSessionId;
                    return (
                      <Button
                        testID={`mobile-session-item-${s().id}`}
                        selected={active()}
                        onPress={() => pickSession(s().id)}
                        style={{
                          minHeight: TYPOGRAPHY.touchMinHeight,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          paddingHorizontal: 10,
                          borderRadius: RADIUS.control,
                          backgroundColor: active() ? palette().surfaceHover : palette().canvas,
                          borderWidth: 1,
                          borderColor: active() ? palette().borderStrong : palette().border,
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <View
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: 999,
                              backgroundColor: palette().ok,
                            }}
                          />
                          <Text
                            style={{
                              flex: 1,
                              minWidth: 0,
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: active() ? "600" : "400",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {sessionTitle(s().title)}
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.xs,
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {String(s().messageCount)}
                        </Text>
                      </Button>
                    );
                  }}
                </Each>
              </View>
            </If>

            <Each of={grouped()} key={(g) => g.key}>
              {(g) => (
                <View testID={`mobile-session-group-${g().key}`} style={{ gap: 4 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 4,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          fontWeight: "600",
                          color: palette().inkMuted,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {g().label}
                      </Text>
                      <CountBadge count={g().sessions.length} />
                    </View>
                    <If when={!g().daily && Boolean(props.onNewSessionInProject)}>
                      <Button
                        testID={`mobile-session-group-new-${g().key}`}
                        onPress={() => startNew(g().cwd)}
                        style={{
                          minHeight: 28,
                          paddingHorizontal: 6,
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>+</Text>
                      </Button>
                    </If>
                  </View>

                  <Each of={g().sessions} key={(s) => s.id}>
                    {(s) => {
                      const active = () => s().id === props.activeSessionId;
                      return (
                        <Button
                          testID={`mobile-session-item-${s().id}`}
                          selected={active()}
                          onPress={() => pickSession(s().id)}
                          style={{
                            minHeight: TYPOGRAPHY.touchMinHeight,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingHorizontal: 10,
                            borderRadius: RADIUS.control,
                            backgroundColor: active() ? palette().surfaceHover : palette().canvas,
                            borderWidth: 1,
                            borderColor: active() ? palette().borderStrong : palette().border,
                            gap: 8,
                          }}
                        >
                          <Text
                            style={{
                              flex: 1,
                              minWidth: 0,
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: active() ? "600" : "400",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {sessionTitle(s().title)}
                          </Text>
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.xs,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {String(s().messageCount)}
                          </Text>
                        </Button>
                      );
                    }}
                  </Each>
                </View>
              )}
            </Each>
          </Scroll>
        </View>

        {/* Tap backdrop to dismiss */}
        <Button
          testID="mobile-sessions-backdrop"
          accessibilityLabel={isZh() ? "点击遮罩关闭" : "Dismiss sessions"}
          onPress={props.onClose}
          style={{ flex: 1, height: "100%" }}
        >
          <View />
        </Button>
      </View>
    </If>
  );
}
