import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import type { ConnectionState, DroneClient, InterruptedRestartSession } from "../client";
import { language } from "../i18n";
import { PressableRow, V2Button } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";

const MAX_VISIBLE_SESSIONS = 5;
const MAX_LABEL_LEN = 64;
const ANSI_ESCAPE_RE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;
const CONTROL_AND_BIDI_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g;
const EMBEDDED_ABS_PATH_RE = /(?:\\\\\?\\[A-Za-z]:\\|\/Users\/|\/home\/|~\/|[A-Za-z]:[\\/])[^\s"'`<>|]+/g;

function extractSafeBasename(pathLike: string): string {
  const withoutVerbatim = pathLike.replace(/^\\\\\?\\/, "");
  const parts = withoutVerbatim.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.at(-1) ?? "";
}

/** Strips ANSI/control/bidi chars and collapses absolute paths to a safe basename. */
export function sanitizeRestartLabel(raw: unknown, fallback: string, stripPath = false): string {
  const source = typeof raw === "string" ? raw : "";
  const cleaned = source
    .replace(ANSI_ESCAPE_RE, "")
    .replace(CONTROL_AND_BIDI_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  let display = cleaned;
  if (stripPath && (/^(?:\\\\\?\\|\/|~\/|[A-Za-z]:[\\/])/.test(cleaned) || cleaned.includes("/") || cleaned.includes("\\"))) {
    display = extractSafeBasename(cleaned);
  } else {
    display = cleaned.replace(EMBEDDED_ABS_PATH_RE, (match) => extractSafeBasename(match) || match);
  }
  if (!display) return fallback;
  return display.length > MAX_LABEL_LEN ? `${display.slice(0, MAX_LABEL_LEN - 1)}…` : display;
}

export interface InterruptedRestartBannerProps {
  readonly client: DroneClient | null | undefined;
  readonly connectionState: ConnectionState;
  readonly onOpenSession: (sessionId: string) => void;
}

export function InterruptedRestartBanner(props: InterruptedRestartBannerProps) {
  const isZh = () => language() === "zh";
  const sessions = signal<readonly InterruptedRestartSession[]>([]);
  const expanded = signal(true);
  const dismissed = signal(false);
  let fetchedClient: DroneClient | null = null;
  let fetchSeq = 0;
  let disposed = false;

  effect(() => () => {
    disposed = true;
    fetchSeq += 1;
  });

  effect(() => {
    const client = props.client ?? null;
    const connected = props.connectionState === "connected";
    if (!connected || !client) return;
    if (client === fetchedClient) return;
    fetchedClient = client;
    const mySeq = ++fetchSeq;
    cleanup(() => { fetchSeq += 1; });
    const getter = client.updates?.getInterruptedOnRestart;
    if (typeof getter !== "function") return;
    void getter()
      .then((snap) => {
        if (disposed || mySeq !== fetchSeq) return;
        const valid = (snap?.sessions ?? []).filter(
          (item): item is InterruptedRestartSession =>
            Boolean(item && typeof item.sessionId === "string" && item.sessionId.trim().length > 0),
        );
        untracked(() => {
          sessions.set(valid);
          dismissed.set(false);
        });
      })
      .catch(() => {
        // Silent degradation for older hosts or transient errors
      });
  });

  const dismissBanner = () => {
    dismissed.set(true);
    sessions.set([]);
    const clearFn = props.client?.updates?.clearInterruptedOnRestart;
    if (typeof clearFn === "function") {
      void clearFn().catch(() => {});
    }
  };

  const handleResumeSession = (session: InterruptedRestartSession) => {
    props.onOpenSession(session.sessionId);
    const remaining = sessions().filter((item) => item.sessionId !== session.sessionId);
    if (remaining.length === 0) {
      dismissBanner();
    } else {
      sessions.set(remaining);
    }
  };

  const titleText = () => {
    const n = sessions().length;
    if (isZh()) return `上次重启前有 ${n} 个研究会话正在运行，点击可立即续接`;
    return n === 1
      ? "1 research session was running before restart. Click to resume."
      : `${n} research sessions were running before restart. Click to resume.`;
  };

  const visibleSessions = () => sessions().slice(0, MAX_VISIBLE_SESSIONS);
  const overflowCount = () => Math.max(0, sessions().length - MAX_VISIBLE_SESSIONS);

  return (
    <If when={!dismissed() && sessions().length > 0}>
      <View
        testID="interrupted-restart-banner"
        accessibilityLiveRegion="polite"
        style={{ paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.xs, backgroundColor: palette().canvas }}
      >
        <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.mdOptical }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
              <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: palette().warn }} />
              <Text testID="interrupted-restart-title" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, flex: 1, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {titleText()}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <V2Button testID="interrupted-restart-toggle" variant="ghost" size="xs" onPress={() => expanded.set(!expanded())}>
                {expanded() ? (isZh() ? "收起" : "Hide") : (isZh() ? "展开" : "Show")}
              </V2Button>
              <V2Button testID="interrupted-restart-dismiss" variant="secondary" size="xs" onPress={dismissBanner}>
                {isZh() ? "知道了" : "Dismiss"}
              </V2Button>
            </View>
          </View>

          <If when={expanded()}>
            <View testID="interrupted-restart-list" style={{ gap: 4 }}>
              {visibleSessions().map((item) => {
                const title = sanitizeRestartLabel(item.title, isZh() ? "未命名研究会话" : "Untitled research session");
                const ws = sanitizeRestartLabel(item.workspaceLabel, "", true);
                return (
                  <PressableRow
                    testID={`interrupted-restart-session-${item.sessionId}`}
                    onPress={() => handleResumeSession(item)}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, flex: 1 }}>{title}</Text>
                    <If when={ws.length > 0}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{ws}</Text>
                    </If>
                  </PressableRow>
                );
              })}
              <If when={overflowCount() > 0}>
                <Text testID="interrupted-restart-overflow" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, paddingHorizontal: SPACE.sm, paddingTop: SPACE.xxs, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {isZh() ? `等 ${overflowCount()} 个会话` : `and ${overflowCount()} more sessions`}
                </Text>
              </If>
            </View>
          </If>
        </View>
      </View>
    </If>
  );
}
