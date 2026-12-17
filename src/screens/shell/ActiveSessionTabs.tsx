import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { BreathingPulse, motionAllowed, motionTransition } from "../../motion";
import { ContextMenu, type ContextMenuItemSpec } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { sessionTitle } from "../conversation/layout";
import { sessionDragSourceProps } from "./session-split-drag";
import {
  isPendingSessionTab,
  nextClosingTabGhost,
  reconcileStableSessionTabs,
  resolveActiveTabRect,
  selectInitialSessionTabs,
  SessionTabActiveIndicator,
  SessionTabClosingGhost,
  type ClosingTabGhost,
  type TabBounds,
} from "./SessionTabMarker";
import { workbenchWindowRegistry } from "./workbench-window-registry";

export interface ActiveSessionTabsProps {
  readonly sessions: readonly SessionSummary[];
  readonly activeSessionId?: string | null;
  readonly activeRoute: string;
  readonly pendingSessionIds?: ReadonlySet<string>;
  readonly dismissedIds?: ReadonlySet<string>;
  readonly maxTabs?: number;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onDismissTab?: (sessionId: string) => void;
  /** Optional override for opening a session capsule in a standalone secondary window. */
  readonly onOpenInNewWindow?: (session: SessionSummary) => void;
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
  return selectInitialSessionTabs(
    sessions,
    activeSessionId,
    dismissedIds,
    maxTabs,
    pendingIds,
  );
}

function statusDotColor(session: SessionSummary, pendingIds?: ReadonlySet<string>): string {
  if (session.running) return palette().ok;
  if (isPendingSessionTab(session, pendingIds)) return palette().warn;
  return palette().idle;
}

/**
 * TopBar active session tabs (up to 4–5 items):
 * - Stable slot ordering: streaming `updatedAt` ticks never shuffle existing tabs.
 * - Single static glass track (`pillTrack()`) + solid 120Hz sliding pill indicator (zero per-tab blur).
 * - Dismiss executes business logic immediately and leaves only a brief solid retracting marker.
 */
export function ActiveSessionTabs(props: ActiveSessionTabsProps) {
  let committedOrder: readonly string[] = [];
  const boundsById = signal<Readonly<Record<string, TabBounds>>>({});
  const closingGhost = signal<ClosingTabGhost | null>(null);

  const tabs = () => {
    const next = reconcileStableSessionTabs(
      committedOrder,
      props.sessions,
      props.activeSessionId,
      props.dismissedIds,
      props.maxTabs ?? 5,
      props.pendingSessionIds,
    );
    committedOrder = next.map((s) => s.id);
    return next;
  };

  const activeRect = () =>
    resolveActiveTabRect(tabs(), props.activeSessionId, props.activeRoute, boundsById());

  const recordTabBounds = (id: string, x: number, width: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0) return;
    const prev = boundsById();
    const existing = prev[id];
    if (existing && Math.abs(existing.x - x) < 0.5 && Math.abs(existing.width - width) < 0.5) {
      return;
    }
    boundsById.set({ ...prev, [id]: { x, width } });
  };

  const handleDismiss = (id: string) => {
    if (motionAllowed() && tabs().length > 1) {
      const ghost = nextClosingTabGhost(closingGhost(), id, boundsById()[id]);
      if (ghost) closingGhost.set(ghost);
    } else if (closingGhost() !== null) {
      closingGhost.set(null);
    }
    props.onDismissTab?.(id);
  };

  const handleOpenInNewWindow = (session: SessionSummary) => {
    if (props.onOpenInNewWindow) {
      props.onOpenInNewWindow(session);
      return;
    }
    workbenchWindowRegistry.openPanelInSecondaryWindow(`session:${session.id}`, {
      title: sessionTitle(session.title),
      sessionId: session.id,
    });
  };

  const buildTabMenuGroups = (session: SessionSummary): readonly (readonly ContextMenuItemSpec[])[] => {
    const isZh = language() === "zh";
    const items: ContextMenuItemSpec[] = [
      {
        id: `open-window-${session.id}`,
        label: isZh ? "独立窗口打开" : "Open in New Window",
        onSelect: () => handleOpenInNewWindow(session),
      },
    ];
    if (props.onDismissTab) {
      items.push({
        id: `dismiss-tab-${session.id}`,
        label: isZh ? "隐藏此标签" : "Dismiss Tab",
        onSelect: () => handleDismiss(session.id),
      });
    }
    return [items];
  };

  return (
    <If when={tabs().length > 0}>
      <View
        testID="topbar-session-tabs"
        desktop={{ windowDrag: false }}
        style={{
          position: "relative",
          flexDirection: "row",
          alignItems: "center",
          height: 30,
          paddingVertical: 2,
          gap: 4,
          flexShrink: 1,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <SessionTabActiveIndicator rect={activeRect()} />
        <SessionTabClosingGhost
          ghost={closingGhost()}
          onDone={(token) => {
            if (closingGhost()?.token === token) closingGhost.set(null);
          }}
        />
        <Each of={tabs()} key={(s) => s.id}>
          {(session) => {
            const isCurrent = () =>
              props.activeRoute === "conversation" && props.activeSessionId === session().id;
            const hovered = signal(false);
            const emphasized = () => isCurrent() || hovered();
            const dragProps = sessionDragSourceProps(() => ({
              sessionId: session().id,
              title: sessionTitle(session().title),
            }));
            const capsule = (
              <View
                testID={`topbar-session-tab-${session().id}`}
                desktop={{ windowDrag: false }}
                {...dragProps}
                onLayout={(e) => recordTabBounds(session().id, e.bounds.origin.x, e.bounds.size.width)}
                onMouseEnter={() => hovered.set(true)}
                onMouseLeave={() => hovered.set(false)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  height: 26,
                  maxWidth: 156,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1,
                  // Unselected tabs keep a quiet hairline frame; hover previews the selected capsule.
                  borderColor: isCurrent() ? palette().primary : hovered() ? palette().borderStrong : palette().border,
                  backgroundColor: isCurrent() ? "transparent" : hovered() ? palette().surfaceHover : "transparent",
                  paddingLeft: 8,
                  paddingRight: props.onDismissTab ? 4 : 8,
                  gap: 5,
                  ...motionTransition("colors", "micro"),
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
                  <If
                    when={Boolean(session().running)}
                    else={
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
                    }
                  >
                    <BreathingPulse
                      testID={`topbar-session-dot-${session().id}`}
                      active={true}
                      color={palette().ok}
                      size={6}
                    />
                  </If>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: isCurrent() ? "600" : "500",
                      color: emphasized() ? palette().ink : palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                      flexShrink: 1,
                      ...motionTransition("colors", "micro"),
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
                    onPress={() => handleDismiss(session().id)}
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: RADIUS.pill,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: "transparent",
                      flexShrink: 0,
                      ...motionTransition("colors", "micro"),
                    }}
                    hoverStyle={{ backgroundColor: palette().surfaceHover }}
                  >
                    <Text style={{ fontSize: 10, color: palette().inkSubtle }}>×</Text>
                  </Button>
                </If>
              </View>
            );
            return (
              <ContextMenu
                testID={`topbar-session-tab-menu-${session().id}`}
                trigger={capsule}
                groups={buildTabMenuGroups(session())}
              />
            );
          }}
        </Each>
      </View>
    </If>
  );
}
