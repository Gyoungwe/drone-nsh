import { signal, Text, View } from "nsh";
import type { BotHandoffRecord, BotRunRecord } from "../../client";
import { language } from "../../i18n";
import { Fold, MetaTag, StatusChip, type StatusTone } from "../../primitives";
import { assistantTheme, palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";
import { opsT } from "./strings";

const KNOWN_INSECTS = new Set<InsectId>(["bee", "dragonfly", "beetle", "mantis", "ant"]);

function formatDurationMs(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return "";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}m ${String(sec).padStart(2, "0")}s` : `${min}m`;
}

function formatRunTimestamp(value: string | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  const now = new Date();
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();
  const hhmm = `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
  if (sameDay) return language() === "zh" ? `今天 ${hhmm}` : `Today ${hhmm}`;
  return `${parsed.getMonth() + 1}/${parsed.getDate()} ${hhmm}`;
}

export function formatRunSummary(
  status: BotRunRecord["status"] | "passed" | undefined,
  summary: string | undefined,
): string {
  const raw = summary?.trim() ?? "";
  if (status === "skipped") {
    if (!raw || /background-off|background jobs are switched off/i.test(raw)) {
      return opsT("scheduleSkippedBackgroundOff");
    }
  }
  return raw;
}

function mapRunStatus(status: BotRunRecord["status"]): { tone: StatusTone; label: string } {
  const zh = language() === "zh";
  switch (status) {
    case "running":
      return { tone: "working", label: zh ? "运行中" : "Running" };
    case "failed":
      return { tone: "err", label: zh ? "已失败" : "Failed" };
    case "skipped":
      return { tone: "idle", label: opsT("scheduleOutcomeSkipped") };
    case "queued":
      return { tone: "idle", label: zh ? "排队中" : "Queued" };
    case "blocked":
      return { tone: "warn", label: zh ? "待审批" : "Blocked" };
    default:
      return { tone: "ok", label: zh ? "已完成" : "Done" };
  }
}

export function mapHandoffStatusChip(
  status: string | undefined,
  zh: boolean,
): { readonly tone: StatusTone; readonly label: string } | null {
  const raw = (status ?? "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "pass" || lower === "passed" || lower === "ok" || lower === "completed" || lower === "done") {
    return { tone: "ok", label: zh ? "通过" : "Pass" };
  }
  if (lower === "issue" || lower === "warn" || lower === "warning" || lower === "blocked" || lower === "pending") {
    return { tone: "warn", label: zh ? "待处理" : "Issue" };
  }
  if (lower === "fail" || lower === "failed" || lower === "error") {
    return { tone: "err", label: zh ? "失败" : "Failed" };
  }
  return { tone: "idle", label: raw };
}

function resolvePeer(ho: BotHandoffRecord): { name: string; color?: { fill: string; stroke: string } } {
  const zh = language() === "zh";
  const rawId = ho.peerBotId ?? ho.toBotId;
  if (rawId && KNOWN_INSECTS.has(rawId as InsectId)) {
    const theme = assistantTheme(rawId as InsectId);
    return {
      name: ho.peerName || (zh ? theme.labelZh : theme.labelEn),
      color: { fill: theme.fill, stroke: theme.stroke },
    };
  }
  return { name: ho.peerName || String(rawId ?? (zh ? "协作助手" : "Peer")) };
}

export function BotActivitySections(props: {
  runs: readonly BotRunRecord[];
  handoffs: readonly BotHandoffRecord[];
}) {
  const expandedHandoffs = signal<Record<string, boolean>>({});
  const zh = () => language() === "zh";

  const toggleHandoff = (id: string) => {
    expandedHandoffs.update((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <View style={{ gap: 16 }}>
      {/* Recent Runs: Paper Light single-layer hairline section */}
      <View testID="ops-bot-runs-card" style={{ gap: SPACE.sm }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: SPACE.smOptical,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
            {opsT("botRunsHeading")}
          </Text>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${props.runs.length}`}
          </Text>
        </View>

        <If when={props.runs.length === 0}>
          <Text
            testID="ops-bot-runs-empty"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingVertical: SPACE.smOptical }}
          >
            {opsT("botRunsEmpty")}
          </Text>
        </If>

        <If when={props.runs.length > 0}>
          <View
            style={{
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
            }}
          >
            <Each of={props.runs} key={(r) => r.id}>
              {(run, idx) => {
                const st = () => mapRunStatus(run().status);
                const title = () => run().title || run().taskTitle || run().id;
                const timeMeta = () => {
                  const parts: string[] = [];
                  const ts = formatRunTimestamp(run().startedAt);
                  if (ts) parts.push(ts);
                  const dur = run().durationText || formatDurationMs(run().durationMs);
                  if (dur) parts.push(dur);
                  return parts.join(" · ");
                };

                return (
                  <View
                    testID={`ops-bot-run-${run().id}`}
                    style={{
                      paddingHorizontal: SPACE.md,
                      paddingVertical: SPACE.mdOptical,
                      gap: SPACE.xs,
                      borderTopWidth: idx() === 0 ? 0 : 1,
                      borderTopColor: palette().border,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: SPACE.sm,
                        flexWrap: "wrap",
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 160 }}>
                        <StatusChip testID={`ops-bot-run-status-${run().id}`} tone={st().tone}>
                          {st().label}
                        </StatusChip>
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.sm,
                            fontWeight: "600",
                            color: palette().ink,
                            flex: 1,
                          }}
                        >
                          {title()}
                        </Text>
                      </View>
                      <If when={Boolean(timeMeta())}>
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.dense,
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {timeMeta()}
                        </Text>
                      </If>
                    </View>
                    <If when={Boolean(formatRunSummary(run().status, run().summary))}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 17, color: palette().inkMuted }}>
                        {formatRunSummary(run().status, run().summary)}
                      </Text>
                    </If>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </View>

      {/* Assistant Handoffs: clickable expand/collapse summary */}
      <View testID="ops-bot-handoffs-card" style={{ gap: SPACE.sm }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: SPACE.smOptical,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
            {opsT("botHandoffsHeading")}
          </Text>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${props.handoffs.length}`}
          </Text>
        </View>

        <If when={props.handoffs.length === 0}>
          <Text
            testID="ops-bot-handoffs-empty"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingVertical: SPACE.smOptical }}
          >
            {opsT("botHandoffsEmpty")}
          </Text>
        </If>

        <If when={props.handoffs.length > 0}>
          <View
            style={{
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
            }}
          >
            <Each of={props.handoffs} key={(h) => h.id}>
              {(ho, idx) => {
                const peer = () => resolvePeer(ho());
                const dirLabel = () => {
                  const dir = ho().direction ?? "out";
                  return dir === "in"
                    ? (zh() ? `接收自 ${peer().name}` : `From ${peer().name}`)
                    : opsT("botHandoffTo", { bot: peer().name });
                };
                const isOpen = () => Boolean(expandedHandoffs()[ho().id]);
                const timeText = () => formatRunTimestamp(ho().updatedAt || ho().at);

                return (
                  <View
                    testID={`ops-bot-handoff-${ho().id}`}
                    style={{
                      borderTopWidth: idx() === 0 ? 0 : 1,
                      borderTopColor: palette().border,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                    }}
                  >
                    <Fold
                      borderless
                      open={isOpen()}
                      onToggle={() => toggleHandoff(ho().id)}
                      triggerTestID={`ops-bot-handoff-toggle-${ho().id}`}
                      triggerLabel={ho().title}
                      header={
                        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <If when={Boolean(peer().color)}>
                              <View
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: RADIUS.pill,
                                  backgroundColor: peer().color?.fill ?? palette().surfaceSubtle,
                                  borderWidth: 1.5,
                                  borderColor: peer().color?.stroke ?? palette().borderStrong,
                                  flexShrink: 0,
                                }}
                              />
                            </If>
                            <MetaTag>{dirLabel()}</MetaTag>
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.sm,
                                fontWeight: "600",
                                color: palette().ink,
                                flex: 1,
                              }}
                            >
                              {ho().title}
                            </Text>
                          </View>
                          <If when={!isOpen() && Boolean(ho().summary)}>
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.xs,
                                color: palette().inkMuted,
                                numberOfLines: 1,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {ho().summary ?? ""}
                            </Text>
                          </If>
                        </View>
                      }
                      trailing={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <If when={mapHandoffStatusChip(ho().status, zh()) !== null}>
                            {() => {
                              const chip = mapHandoffStatusChip(ho().status, zh())!;
                              return (
                                <StatusChip testID={`ops-bot-handoff-status-${ho().id}`} tone={chip.tone}>
                                  {chip.label}
                                </StatusChip>
                              );
                            }}
                          </If>
                          <If when={Boolean(timeText())}>
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.dense,
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {timeText()}
                            </Text>
                          </If>
                        </View>
                      }
                    >
                      <View
                        testID={`ops-bot-handoff-detail-${ho().id}`}
                        style={{
                          paddingHorizontal: SPACE.md,
                          paddingBottom: SPACE.smOptical,
                          paddingTop: SPACE.xxs,
                          gap: SPACE.xs,
                        }}
                      >
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().ink }}>
                          {ho().summary || (zh() ? "暂无更多交接摘要" : "No additional handoff summary.")}
                        </Text>
                      </View>
                    </Fold>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </View>
    </View>
  );
}
