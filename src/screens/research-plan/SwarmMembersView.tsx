import { Scroll, Text, View } from "nsh";
import type {
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchSwarmMemberStatus,
  ResearchTicketSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { EmptyState, StatusChip, UiIcon, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { MemberCapsule } from "./MemberCapsule";
import { truncateText } from "./research-plan-helpers";
import { displayMemberId, latestReceiptForMember } from "./research-plan-receipts";
import {
  formatPostTime,
  isMemberBlindIsolated,
  memberStatusLabel,
} from "./swarm-strings";

export interface SwarmMembersViewProps {
  readonly members: readonly ResearchSwarmMemberSnapshot[];
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly boardPosts?: readonly ResearchSwarmBoardPostSnapshot[];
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

/**
 * Streamlined Page 3 Members List:
 * Shows each member's insect capsule, display name & role summary,
 * latest status note, timestamp, and clean status badge without internal capability jargon.
 */
export function SwarmMembersView(props: SwarmMembersViewProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();

  return (
    <View testID={props.testID ?? "swarm-members-view"} style={{ flex: 1, minHeight: 0 }}>
      <If
        when={props.members.length > 0}
        else={
          <EmptyState
            testID="swarm-members-empty"
            title={isZh() ? "暂无活跃成员" : "No members active yet"}
            hint={
              isZh()
                ? "任务开始拆解执行后，参与分工的各成员与最新状态会展示在这里。"
                : "Collaborating members and their latest statuses will appear here once execution starts."
            }
          />
        }
      >
        <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ paddingBottom: 16 }}>
          <View
            style={{
              ...surfaceProps("card"),
              borderWidth: 1,
              borderRadius: RADIUS.panel,
              overflow: "hidden",
            }}
          >
            <Each of={props.members} key={(m) => m.memberId}>
              {(member) => {
                const cleanId = () => displayMemberId(member().memberId);
                const blindIsolated = () => isMemberBlindIsolated(member(), props.tickets);
                const role = () => (member().roleSummary ?? "").trim();
                // The capsule already names the member: show a display name only when it says more.
                const distinctName = () => {
                  const name = (member().displayName ?? "").trim();
                  return name && name.toLowerCase() !== cleanId().toLowerCase() ? name : "";
                };
                const headline = () => distinctName() || truncateText(role(), 64);
                const roleAside = () => (distinctName() && role() && role() !== distinctName() ? truncateText(role(), 52) : "");
                const latestSummary = () => {
                  if (blindIsolated()) {
                    return isZh() ? "独立核验进行中，完成后公开详情" : "Independent verification in progress";
                  }
                  const receipt = latestReceiptForMember(member().memberId, props.boardPosts ?? []);
                  if (receipt) return truncateText(receipt, 130);
                  const brief = (member().brief ?? "").trim();
                  return brief && brief !== role() ? truncateText(brief, 120) : "";
                };

                return (
                  <View
                    testID={`swarm-member-card-${member().memberId}`}
                    style={{
                      paddingHorizontal: props.compact ? 12 : 16,
                      paddingVertical: props.compact ? 11 : 13,
                      borderBottomWidth: 1,
                      borderBottomColor: p().border,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 11, flex: 1, minWidth: 200 }}>
                      <MemberCapsule memberId={member().memberId} />

                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <If when={Boolean(headline())}>
                            <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink, flexShrink: 0 }}>{headline()}</Text>
                          </If>
                          <If when={Boolean(roleAside())}>
                            <Text style={{ fontSize: 12, color: p().inkSubtle, flex: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                              {`· ${roleAside()}`}
                            </Text>
                          </If>
                        </View>

                        <If when={Boolean(latestSummary())}>
                          <Text style={{ fontSize: 12, color: p().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                            {latestSummary()}
                          </Text>
                        </If>
                      </View>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {formatPostTime(member().updatedAt)}
                      </Text>

                      <If when={blindIsolated()}>
                        <StatusChip testID={`swarm-member-blind-badge-${member().memberId}`} tone="warn">
                          {isZh() ? "核验保密中" : "In review"}
                        </StatusChip>
                      </If>

                      <If when={!blindIsolated()}>
                        <StatusChip tone={memberStatusTone(member().status)}>
                          {memberStatusLabel(member().status, isZh())}
                        </StatusChip>
                      </If>

                      <If when={!blindIsolated() && Boolean(member().childSessionId) && Boolean(props.onInspectMemberSession)}>
                        <V2Button
                          testID={`swarm-member-inspect-${member().memberId}`}
                          accessibilityLabel={isZh() ? `查看 ${cleanId()} 的对话` : `Open ${cleanId()} conversation`}
                          variant="ghost"
                          size="xs"
                          onPress={() => props.onInspectMemberSession?.(member())}
                        >
                          <UiIcon name="chevron-right" size={13} color={p().inkMuted} strokeWidth={1.8} />
                        </V2Button>
                      </If>
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </Scroll>
      </If>
    </View>
  );
}
