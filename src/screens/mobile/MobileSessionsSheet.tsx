import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { EditorialSheet, fieldStyle, formatBadgeCount, InlineCount, inputFocusStyle, PressableRow, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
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
  readonly contained?: boolean;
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
    <EditorialSheet
      open={props.open}
      contained={props.contained}
      side="left"
      hideHeader={true}
      padding={0}
      width={332}
      maxWidth="84%"
      onClose={props.onClose}
      testID={props.testID ?? "mobile-sessions-sheet"}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: palette().surface,
          flexDirection: "column",
        }}
      >
          {/* Header */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: SPACE.lg,
              paddingVertical: SPACE.mdOptical,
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
                size="sm" touchSlop
                onPress={() => startNew()}
              >
                {isZh() ? "+ 新建" : "+ New"}
              </V2Button>
              <V2Button
                testID="mobile-sessions-close"
                variant="ghost"
                size="sm"
                iconOnly
                touchSlop
                accessibilityLabel={isZh() ? "关闭会话列表" : "Close sessions"}
                onPress={props.onClose}
              >
                <UiIcon name="x" size={14} color={palette().inkMuted} strokeWidth={1.8} />
              </V2Button>
            </View>
          </View>

          {/* Search */}
          <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="mobile-sessions-search"
              value={query()}
              returnKeyType="search"
              onChange={(e) => query.set(e.value)}
              placeholder={isZh() ? "搜索会话或项目…" : "Search sessions…"}
              style={fieldStyle({ density: "compact" })}
            />
          </View>

          {/* Grouped sessions list */}
          <Scroll
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{ paddingHorizontal: SPACE.mdOptical, paddingBottom: SPACE.xl, gap: SPACE.md }}
          >
            <If when={runningSessions().length > 0}>
              <View style={{ gap: SPACE.xs }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical, paddingHorizontal: SPACE.xs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ok }}>
                    {isZh() ? "运行中" : "Running"}
                  </Text>
                  <InlineCount count={runningSessions().length} />
                </View>
                <Each of={runningSessions()} key={(s) => s.id}>
                  {(s) => {
                    const active = () => s().id === props.activeSessionId;
                    return (
                      <PressableRow
                        testID={`mobile-session-item-${s().id}`}
                        selected={active()}
                        onPress={() => pickSession(s().id)}
                        style={{
                          minHeight: CONTROL_HEIGHT.touch,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          paddingHorizontal: 10,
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
                              borderRadius: RADIUS.pill,
                              backgroundColor: palette().ok,
                              flexShrink: 0,
                            }}
                          />
                          <Text
                            style={{
                              flex: 1,
                              minWidth: 0,
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: "500",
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
                            flexShrink: 0,
                          }}
                        >
                          {formatBadgeCount(s().messageCount).full}
                        </Text>
                      </PressableRow>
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
                          flexShrink: 1,
                          minWidth: 0,
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          fontWeight: "600",
                          color: palette().inkMuted,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {g().label}
                      </Text>
                      <InlineCount count={g().sessions.length} />
                    </View>
                    <If when={!g().daily && Boolean(props.onNewSessionInProject)}>
                      <PressableRow
                        testID={`mobile-session-group-new-${g().key}`}
                        accessibilityLabel={isZh() ? `在「${g().label}」新建会话` : `New session in ${g().label}`}
                        hitSlop={8}
                        onPress={() => startNew(g().cwd)}
                        style={{
                          minHeight: 28,
                          paddingHorizontal: 6,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <UiIcon name="plus" size={12} color={palette().inkMuted} strokeWidth={1.8} />
                      </PressableRow>
                    </If>
                  </View>

                  <Each of={g().sessions} key={(s) => s.id}>
                    {(s) => {
                      const active = () => s().id === props.activeSessionId;
                      return (
                        <PressableRow
                          testID={`mobile-session-item-${s().id}`}
                          selected={active()}
                          onPress={() => pickSession(s().id)}
                          style={{
                            minHeight: TYPOGRAPHY.touchMinHeight,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingHorizontal: 10,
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
                              fontWeight: "500",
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
                              flexShrink: 0,
                            }}
                          >
                            {formatBadgeCount(s().messageCount).full}
                          </Text>
                        </PressableRow>
                      );
                    }}
                  </Each>
                </View>
              )}
            </Each>
          </Scroll>
      </View>
    </EditorialSheet>
  );
}
