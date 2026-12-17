import { Scroll, signal, Text, View } from "nsh";
import type {
  ResearchSwarmMemberSnapshot,
  ResearchSwarmMemberStatus,
  ResearchTicketSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { EmptyState, MetaTag, StatusChip, UiIcon, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { truncateText } from "./research-plan-helpers";
import { isMemberBlindIsolated, memberAccentColor, memberStatusLabel } from "./swarm-strings";

export interface SwarmMembersViewProps {
  readonly members: readonly ResearchSwarmMemberSnapshot[];
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly compact?: boolean;
  readonly onInspectMemberSession?: (member: ResearchSwarmMemberSnapshot) => void;
  readonly testID?: string;
}

function memberStatusTone(status: ResearchSwarmMemberStatus): StatusTone {
  if (status === "working") return "working";
  if (status === "done") return "ok";
  if (status === "failed") return "err";
  if (status === "waiting") return "warn";
  return "idle";
}

function memberStatusDotColor(status: ResearchSwarmMemberStatus): string {
  const p = palette();
  if (status === "working") return p.primary;
  if (status === "done") return p.ok;
  if (status === "failed") return p.destructive;
  if (status === "waiting") return p.warn;
  return p.idle;
}

/**
 * Dynamic ephemeral Swarm roster view:
 * highlights task-scoped one-shot roles (`@busco-qc`, `@hic-scaffold`, etc.)
 * spawned for the current run, their capability boundaries, live status,
 * expandable brief, and blind-review-guarded sub-session inspection.
 */
export function SwarmMembersView(props: SwarmMembersViewProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const expandedBriefs = signal<Record<string, boolean>>({});

  const toggleBrief = (memberId: string) => {
    expandedBriefs.update((prev) => ({ ...prev, [memberId]: !prev[memberId] }));
  };

  const ephemeralCount = () => props.members.filter((m) => m.ephemeral).length;
  const workingCount = () => props.members.filter((m) => m.status === "working").length;

  const summaryLine = () => {
    const total = props.members.length;
    const eph = ephemeralCount();
    const working = workingCount();
    if (isZh()) {
      if (eph > 0) {
        return `${eph} 个任务专属临时角色${total > eph ? `（共 ${total} 位成员）` : ""} · 完成后自动回收，不污染常用助手列表${working > 0 ? ` · ${working} 位运行中` : ""}`;
      }
      return `${total} 位协作角色${working > 0 ? ` · ${working} 位运行中` : ""}`;
    }
    if (eph > 0) {
      return `${eph} task-scoped temporary role(s)${total > eph ? ` (${total} total)` : ""} · auto-reclaimed on completion${working > 0 ? ` · ${working} active` : ""}`;
    }
    return `${total} collaborating role(s)${working > 0 ? ` · ${working} active` : ""}`;
  };

  return (
    <View testID={props.testID ?? "swarm-members-view"} style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <If
        when={props.members.length > 0}
        else={
          <EmptyState
            testID="swarm-members-empty"
            title={isZh() ? "尚未创建任务专属角色" : "No task roles spawned yet"}
            hint={
              isZh()
                ? "Swarm 拆解目标后会按需组建一次性临时协作角色，任务结束后自动回收。"
                : "Once the Swarm plans its steps, temporary task-specific roles will appear here and retire automatically afterward."
            }
          />
        }
      >
        <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
          {/* Top explanation strip */}
          <View
            testID="swarm-members-summary"
            style={{
              ...surfaceProps("card"),
              borderRadius: RADIUS.control,
              paddingHorizontal: 11,
              paddingVertical: 8,
              flexDirection: "row",
              alignItems: "center",
              gap: 7,
            }}
          >
            <UiIcon name="sparkles" size={13} color={p().primary} strokeWidth={1.8} />
            <Text style={{ fontSize: 12, color: p().inkMuted, flex: 1, lineHeight: 17 }}>
              {summaryLine()}
            </Text>
          </View>

          <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 8, paddingBottom: 16 }}>
            <Each of={props.members} key={(m) => m.memberId}>
              {(member) => {
                const accent = () => memberAccentColor(member().memberId);
                const initial = () => (member().memberId[0] ?? "R").toUpperCase();
                const blindIsolated = () => isMemberBlindIsolated(member(), props.tickets);
                const briefExpanded = () => Boolean(expandedBriefs()[member().memberId]);
                const hasLongBrief = () => member().brief.length > 110;
                const readOnlyCaps = () => !member().capabilities.exec && !member().capabilities.egress;

                return (
                  <View
                    testID={`swarm-member-card-${member().memberId}`}
                    style={{
                      ...surfaceProps("card"), borderRadius: RADIUS.panel,
                      paddingHorizontal: props.compact ? 10 : 12, paddingVertical: props.compact ? 9 : 11, gap: 7,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
                        <View
                          style={{
                            width: 24, height: 24, borderRadius: RADIUS.tag,
                            backgroundColor: p().surfaceSubtle, borderWidth: 1, borderColor: accent(),
                            alignItems: "center", justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "700", color: accent() }}>{initial()}</Text>
                        </View>
                        <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink }}>{`@${member().memberId}`}</Text>
                        <If when={Boolean(member().displayName && member().displayName !== member().memberId)}>
                          <Text style={{ fontSize: 12, color: p().inkMuted }}>{member().displayName}</Text>
                        </If>
                        <View
                          testID={`swarm-member-kind-${member().memberId}`}
                          style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: RADIUS.tag, backgroundColor: member().ephemeral ? p().infoSurface : p().surfaceSubtle }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: "600", color: member().ephemeral ? p().info : p().inkMuted }}>
                            {member().ephemeral ? (isZh() ? "临时角色" : "Ephemeral") : (isZh() ? "预置角色" : "Preset")}
                          </Text>
                        </View>
                      </View>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: memberStatusDotColor(member().status) }} />
                        <StatusChip tone={memberStatusTone(member().status)}>
                          {memberStatusLabel(member().status, isZh())}
                        </StatusChip>
                      </View>
                    </View>

                    {/* Role summary */}
                    <If when={Boolean(member().roleSummary)}>
                      <Text style={{ fontSize: 12, color: p().ink, lineHeight: 18 }}>
                        {member().roleSummary}
                      </Text>
                    </If>

                    {/* Expandable ownership brief */}
                    <If when={Boolean(member().brief)}>
                      <View
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 6,
                          borderRadius: RADIUS.control,
                          backgroundColor: p().surfaceSubtle,
                          gap: 4,
                        }}
                      >
                        <Text style={{ fontSize: 11, color: p().inkMuted, lineHeight: 17 }}>
                          {briefExpanded() || !hasLongBrief()
                            ? member().brief
                            : truncateText(member().brief, 110)}
                        </Text>
                        <If when={hasLongBrief()}>
                          <V2Button
                            testID={`swarm-member-brief-toggle-${member().memberId}`}
                            variant="ghost"
                            size="xs"
                            onPress={() => toggleBrief(member().memberId)}
                          >
                            <Text style={{ fontSize: 11, color: p().primary }}>
                              {briefExpanded()
                                ? (isZh() ? "收起职责说明" : "Collapse brief")
                                : (isZh() ? "展开完整职责" : "Read full brief")}
                            </Text>
                          </V2Button>
                        </If>
                      </View>
                    </If>

                    {/* Footer: model, capability boundary chips, current ticket, and inspect action */}
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                        <If when={Boolean(member().model)}>
                          <MetaTag>{member().model ?? ""}</MetaTag>
                        </If>
                        <If when={readOnlyCaps()}>
                          <MetaTag testID={`swarm-member-cap-readonly-${member().memberId}`}>
                            {isZh() ? "仅读" : "Read-only"}
                          </MetaTag>
                        </If>
                        <If when={member().capabilities.exec}>
                          <MetaTag testID={`swarm-member-cap-exec-${member().memberId}`}>
                            {isZh() ? "可执行" : "Exec"}
                          </MetaTag>
                        </If>
                        <If when={member().capabilities.egress}>
                          <MetaTag testID={`swarm-member-cap-egress-${member().memberId}`}>
                            {isZh() ? "可联网" : "Egress"}
                          </MetaTag>
                        </If>
                        <If when={Boolean(member().currentTicketId)}>
                          <MetaTag>
                            {`${isZh() ? "工单" : "Ticket"} ${member().currentTicketId}`}
                          </MetaTag>
                        </If>
                      </View>

                      <If when={blindIsolated()}>
                        <View
                          testID={`swarm-member-blind-badge-${member().memberId}`}
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: RADIUS.pill,
                            backgroundColor: p().warnSurface,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "600", color: p().warn, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {isZh() ? "盲审隔离中" : "Blind Isolated"}
                          </Text>
                        </View>
                      </If>

                      <If when={!blindIsolated() && Boolean(member().childSessionId) && Boolean(props.onInspectMemberSession)}>
                        <V2Button
                          testID={`swarm-member-inspect-${member().memberId}`}
                          variant="secondary"
                          size="xs"
                          onPress={() => props.onInspectMemberSession?.(member())}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <UiIcon name="message-square" size={11} color={p().ink} strokeWidth={1.7} />
                            <Text style={{ fontSize: 11, fontWeight: "500", color: p().ink }}>
                              {isZh() ? "查看子会话" : "Inspect Session"}
                            </Text>
                          </View>
                        </V2Button>
                      </If>
                    </View>
                  </View>
                );
              }}
            </Each>
          </Scroll>
        </View>
      </If>
    </View>
  );
}
