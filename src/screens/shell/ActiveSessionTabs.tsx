import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { sessionTitle } from "../conversation/layout";

export interface ActiveSessionTabsProps {
  readonly sessions: readonly SessionSummary[];
  readonly activeSessionId?: string | null;
  readonly activeRoute: string;
  readonly pendingSessionIds?: ReadonlySet<string>;
  readonly dismissedIds?: ReadonlySet<string>;
  readonly maxTabs?: number;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onDismissTab?: (sessionId: string) => void;
}

function isPendingSession(session: SessionSummary, pendingIds?: ReadonlySet<string>): boolean {
  return Boolean(pendingIds?.has(session.id)) || session.id.startsWith("optimistic-");
}

/**
 * Select up to `maxTabs` sessions for the TopBar quick-switch capsule strip:
 * prioritizes running/pending sessions, then the currently active session, then most recent.
 */
export function selectTopBarSessionTabs(
  sessions: readonly SessionSummary[],
  activeSessionId: string | null | undefined,
  dismissedIds?: ReadonlySet<string>,
  maxTabs = 5,
  pendingIds?: ReadonlySet<string>,
): readonly SessionSummary[] {
  const visible = sessions.filter(
    (s) => !s.archived && !(dismissedIds?.has(s.id) && s.id !== activeSessionId),
  );
  const score = (s: SessionSummary): number => {
    if (s.running) return 3;
    if (isPendingSession(s, pendingIds)) return 2;
    if (s.id === activeSessionId) return 1;
    return 0;
  };
  const sorted = [...visible].sort((a, b) => {
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  });
  return sorted.slice(0, Math.max(0, maxTabs));
}

function statusDotColor(session: SessionSummary, pendingIds?: ReadonlySet<string>): string {
  if (session.running) return palette().ok;
  if (isPendingSession(session, pendingIds)) return palette().warn;
  return palette().idle;
}

/**
 * TopBar active session capsule tabs (up to 4–5 items).
 * Uses `surfaceProps("pill")` (`glassEffect: "regular interactive"` in light-glass)
 * and explicitly disables `windowDrag` so clicks never drag the window.
 */
export function ActiveSessionTabs(props: ActiveSessionTabsProps) {
  const tabs = () =>
    selectTopBarSessionTabs(
      props.sessions,
      props.activeSessionId,
      props.dismissedIds,
      props.maxTabs ?? 5,
      props.pendingSessionIds,
    );

  return (
    <If when={tabs().length > 0}>
      <View
        testID="topbar-session-tabs"
        desktop={{ windowDrag: false }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          flexShrink: 1,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <Each of={tabs()} key={(s) => s.id}>
          {(session) => {
            const isCurrent = () =>
              props.activeRoute === "conversation" && props.activeSessionId === session().id;
            const pillStyle = () => surfaceProps("pill");
            return (
              <View
                testID={`topbar-session-tab-${session().id}`}
                desktop={{ windowDrag: false }}
                style={{
                  ...pillStyle(),
                  flexDirection: "row",
                  alignItems: "center",
                  height: 26,
                  maxWidth: 148,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1,
                  borderColor: isCurrent() ? palette().primary : pillStyle().borderColor,
                  backgroundColor: isCurrent()
                    ? palette().surfaceHover
                    : pillStyle().backgroundColor,
                  paddingLeft: 8,
                  paddingRight: props.onDismissTab ? 4 : 8,
                  gap: 5,
                }}
              >
                <Button
                  testID={`topbar-session-tab-open-${session().id}`}
                  desktop={{ windowDrag: false }}
                  accessibilityLabel={sessionTitle(session().title)}
                  onPress={() => props.onSelectSession(session().id)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    flexShrink: 1,
                    minWidth: 0,
                    backgroundColor: "transparent",
                  }}
                >
                  <View
                    testID={`topbar-session-dot-${session().id}`}
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: RADIUS.pill,
                      backgroundColor: statusDotColor(session(), props.pendingSessionIds),
                      flexShrink: 0,
                    }}
                  />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: isCurrent() ? "600" : "500",
                      color: isCurrent() ? palette().ink : palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                      flexShrink: 1,
                    }}
                  >
                    {sessionTitle(session().title)}
                  </Text>
                </Button>
                <If when={Boolean(props.onDismissTab)}>
                  <Button
                    testID={`topbar-session-tab-close-${session().id}`}
                    desktop={{ windowDrag: false }}
                    accessibilityLabel={language() === "zh" ? "隐藏此标签" : "Dismiss tab"}
                    onPress={() => props.onDismissTab?.(session().id)}
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: RADIUS.pill,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: "transparent",
                      flexShrink: 0,
                    }}
                  >
                    <Text style={{ fontSize: 10, color: palette().inkSubtle }}>×</Text>
                  </Button>
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
