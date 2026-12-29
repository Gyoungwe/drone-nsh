import { computed, List, Text, View } from "nsh";
import type {
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchSwarmMemberStatus,
  ResearchTicketSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { EmptyState, StatusChip, UiIcon, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { MemberCapsule } from "./MemberCapsule";
import { isBlindDraftIsolated, truncateText } from "./research-plan-helpers";
import { displayMemberId, normalizeMemberId } from "./research-plan-receipts";
import { formatPostTime, memberStatusLabel } from "./swarm-strings";

export interface SwarmMembersViewProps {
  readonly active?: boolean;
  readonly members: readonly ResearchSwarmMemberSnapshot[];
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly boardPosts?: readonly ResearchSwarmBoardPostSnapshot[];
  readonly compact?: boolean;
  readonly onInspectMemberSession?: (member: ResearchSwarmMemberSnapshot) => void;
  readonly testID?: string;
}

export interface BlindIsolationIndex {
  readonly ticketIds: ReadonlySet<string>;
  readonly childSessionIds: ReadonlySet<string>;
  readonly assigneeBotIds: ReadonlySet<string>;
}

/** Single-pass O(P) newest receipt lookup per normalized memberId (avoids O(M * P log P)). */
export function buildLatestReceiptIndex(
  posts?: readonly ResearchSwarmBoardPostSnapshot[],
): ReadonlyMap<string, string> {
  const bestSeq = new Map<string, number>();
  const bestText = new Map<string, string>();
  if (!posts) return bestText;
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i]!;
    if (post.kind === "brief") continue;
    const text = post.text.trim();
    if (!text) continue;
    const author = normalizeMemberId(post.authorId);
    if (!author) continue;
    const prevSeq = bestSeq.get(author);
    if (prevSeq === undefined || post.seq > prevSeq) {
      bestSeq.set(author, post.seq);
      bestText.set(author, text);
    }
  }
  return bestText;
}

/** Single-pass O(T) blind-review isolation index matching `isMemberBlindIsolated`. */
export function buildBlindIsolationIndex(
  tickets: readonly ResearchTicketSnapshot[],
): BlindIsolationIndex {
  const ticketIds = new Set<string>();
  const childSessionIds = new Set<string>();
  const assigneeBotIds = new Set<string>();
  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i]!;
    if (!isBlindDraftIsolated(ticket)) continue;
    ticketIds.add(ticket.id);
    if (ticket.childSessionId) childSessionIds.add(ticket.childSessionId);
    if (ticket.assigneeBotId) assigneeBotIds.add(ticket.assigneeBotId);
  }
  return { ticketIds, childSessionIds, assigneeBotIds };
}

function isIsolatedByIndex(
  member: ResearchSwarmMemberSnapshot,
  index: BlindIsolationIndex,
): boolean {
  if (member.currentTicketId && index.ticketIds.has(member.currentTicketId)) return true;
  if (member.childSessionId && index.childSessionIds.has(member.childSessionId)) return true;
  return index.assigneeBotIds.has(member.memberId);
}

function memberStatusTone(status: ResearchSwarmMemberStatus): StatusTone {
  if (status === "working") return "working";
  if (status === "done") return "ok";
  if (status === "failed") return "err";
  if (status === "waiting") return "warn";
  return "idle";
}

/**
 * Streamlined Page 3 Members List (windowed native `<List>`):
 * Shows each member's insect capsule, display name & role summary,
 * latest status note, timestamp, and clean status badge without internal capability jargon.
 */
export function SwarmMembersView(props: SwarmMembersViewProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const receiptByMember = computed(() => buildLatestReceiptIndex(props.boardPosts));
  const blindIndex = computed(() => buildBlindIsolationIndex(props.tickets));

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
        <View
          style={{
            ...surfaceProps("card"),
            flex: 1,
            minHeight: 0,
            borderWidth: 1,
            borderRadius: RADIUS.panel,
            overflow: "hidden",
          }}
        >
          <List
            testID="swarm-members-list"
            each={props.members}
            keyExtractor={(m) => m.memberId}
            estimatedItemSize={74}
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{ paddingBottom: 16 }}
          >
            {(member) => {
              const cleanId = () => displayMemberId(member().memberId);
              const blindIsolated = () => isIsolatedByIndex(member(), blindIndex());
              const role = () => (member().roleSummary ?? "").trim();
              // The capsule already names the member: show a display name only when it says more.
              const distinctName = () => {
                const name = (member().displayName ?? "").trim();
                return name && normalizeMemberId(name) !== cleanId().toLowerCase() ? name : "";
              };
              const headline = () => distinctName() || truncateText(role(), 64);
              const roleAside = () => (distinctName() && role() && role() !== distinctName() ? truncateText(role(), 52) : "");
              const latestSummary = () => {
                if (blindIsolated()) {
                  return isZh() ? "独立核验进行中，完成后公开详情" : "Independent verification in progress";
                }
                const receipt = receiptByMember().get(normalizeMemberId(member().memberId));
                if (receipt) return truncateText(receipt, 130);
                const brief = (member().brief ?? "").trim();
                return brief && brief !== role() ? truncateText(brief, 120) : "";
              };

              return (
                <View
                  testID={`swarm-member-card-${member().memberId}`}
                  style={{
                    paddingHorizontal: props.compact ? SPACE.md : SPACE.lg,
                    paddingVertical: props.compact ? SPACE.mdOptical : SPACE.md,
                    borderBottomWidth: 1,
                    borderBottomColor: p().border,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: SPACE.md,
                    flexWrap: "wrap",
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.md, flex: 1, minWidth: 200 }}>
                    <MemberCapsule
                      memberId={member().memberId}
                      presetBotId={member().presetBotId}
                      ephemeral={member().ephemeral}
                      size="md"
                      liveEyes={props.active !== false && (member().status === "working" || member().status === "waiting")}
                      activityKind={
                        member().status === "waiting"
                          ? "waiting_user"
                          : member().status === "working"
                            ? "subagent"
                            : undefined
                      }
                    />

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
          </List>
        </View>
      </If>
    </View>
  );
}
