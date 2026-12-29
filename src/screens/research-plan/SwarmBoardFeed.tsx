import { computed, List, Text, View } from "nsh";
import { shouldHideBotTextLabel } from "../../app/bot-avatar-store";
import type {
  ResearchSwarmBoardPostKind,
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { EmptyState, InlineBanner, MetaTag } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { MemberCapsule } from "./MemberCapsule";
import { basenamePath, shortSha, truncateText } from "./research-plan-helpers";
import { normalizeMemberId } from "./research-plan-receipts";
import { formatPostTime } from "./swarm-strings";

export interface SwarmBoardFeedProps {
  readonly posts: readonly ResearchSwarmBoardPostSnapshot[];
  readonly members?: readonly ResearchSwarmMemberSnapshot[];
  /** The plan's steps, so a receipt names the step it belongs to instead of its id. */
  readonly tickets?: readonly ResearchTicketSnapshot[];
  readonly redactedCount?: number;
  readonly compact?: boolean;
  readonly testID?: string;
}

export function sortBoardPostsDesc(
  posts: readonly ResearchSwarmBoardPostSnapshot[],
): readonly ResearchSwarmBoardPostSnapshot[] {
  if (posts.length <= 1) return posts;
  let descending = true;
  for (let i = 1; i < posts.length; i++) {
    if (posts[i - 1]!.seq < posts[i]!.seq) {
      descending = false;
      break;
    }
  }
  return descending ? posts : [...posts].sort((a, b) => b.seq - a.seq);
}

export function buildTicketTitleIndex(
  tickets?: readonly ResearchTicketSnapshot[],
): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  if (!tickets) return map;
  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i]!;
    const title = ticket.title.trim();
    if (title) map.set(ticket.id, truncateText(title, 40));
  }
  return map;
}

function receiptStatusLabel(kind: ResearchSwarmBoardPostKind, isZh: boolean): string {
  if (isZh) {
    switch (kind) {
      case "handoff": return "已交付可接手";
      case "decision": return "已定稿";
      case "review": return "核验回执";
      case "question": return "待确认";
      case "brief": return "任务分工";
      case "progress": return "进展回执";
      case "system": return "系统记录";
    }
  }
  switch (kind) {
    case "handoff": return "Ready for handoff";
    case "decision": return "Finalized";
    case "review": return "Verified";
    case "question": return "Needs input";
    case "brief": return "Assigned";
    case "progress": return "Update";
    case "system": return "System";
  }
}

function receiptToneColors(kind: ResearchSwarmBoardPostKind): { bg: string; fg: string } {
  const p = palette();
  if (kind === "handoff" || kind === "decision") return { bg: p.okSurface, fg: p.ok };
  if (kind === "question") return { bg: p.warnSurface, fg: p.warn };
  if (kind === "review" || kind === "brief") return { bg: p.infoSurface, fg: p.info };
  return { bg: p.surfaceSubtle, fg: p.inkMuted };
}

/**
 * Streamlined Page 2 Work-Receipt Board (windowed native `<List>`):
 * Clean latest-first receipt rows showing member insect capsule, linked step,
 * receipt status pill, `#seq · HH:MM`, summary text, and delivered file chips.
 */
export function SwarmBoardFeed(props: SwarmBoardFeedProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const ticketTitleById = computed(() => buildTicketTitleIndex(props.tickets));
  const orderedPosts = computed(() => sortBoardPostsDesc(props.posts));
  const memberById = computed(() => {
    const map = new Map<string, ResearchSwarmMemberSnapshot>();
    for (const m of props.members ?? []) {
      map.set(normalizeMemberId(m.memberId), m);
    }
    return map;
  });
  const stepLabel = (ticketId: string): string => ticketTitleById().get(ticketId) ?? ticketId;

  return (
    <View testID={props.testID ?? "swarm-board-feed"} style={{ flex: 1, minHeight: 0, gap: 10 }}>
      <If when={(props.redactedCount ?? 0) > 0}>
        <InlineBanner
          testID="swarm-board-redaction-banner"
          tone="info"
          title={isZh() ? "独立核验保密中" : "Verification drafts hidden"}
        >
          {isZh()
            ? `另有 ${props.redactedCount} 份独立核验中间底稿暂不公开，待全部核验完成后自动展示。`
            : `${props.redactedCount} verification draft(s) will be revealed once all checks complete.`}
        </InlineBanner>
      </If>

      <If
        when={props.posts.length > 0}
        else={
          <EmptyState
            testID="swarm-board-empty"
            title={isZh() ? "暂无工作回执" : "No work receipts yet"}
            hint={
              isZh()
                ? "各成员完成阶段工作、提交文件或完成核验后，回执会按最新顺序展示在这里。"
                : "Structured work receipts and delivered files from active members will appear here."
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
            testID="swarm-board-list"
            each={orderedPosts()}
            keyExtractor={(post) => String(post.seq)}
            estimatedItemSize={118}
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{ paddingBottom: 16 }}
          >
            {(post) => {
              const tone = () => receiptToneColors(post().kind);
              const authorMember = () => memberById().get(normalizeMemberId(post().authorId));

              return (
                <View
                  testID={`swarm-board-post-${post().seq}`}
                  style={{
                    paddingHorizontal: props.compact ? SPACE.md : SPACE.lg,
                    paddingVertical: props.compact ? SPACE.mdOptical : SPACE.md,
                    borderBottomWidth: 1,
                    borderBottomColor: p().border,
                    gap: SPACE.sm,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
                      <MemberCapsule
                        memberId={post().authorId}
                        presetBotId={authorMember()?.presetBotId}
                        ephemeral={authorMember()?.ephemeral}
                      />

                      <If when={Boolean(post().authorName && post().authorName !== post().authorId && !shouldHideBotTextLabel("swarm", post().authorId, { ephemeral: authorMember()?.ephemeral }))}>
                        <Text style={{ fontSize: 12, color: p().inkMuted }}>{post().authorName ?? ""}</Text>
                      </If>

                      <If when={post().targetIds.length > 0}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>
                          {`→ ${post().targetIds.map((t) => t.replace(/^@/, "")).join(", ")}`}
                        </Text>
                      </If>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View
                        style={{
                          paddingHorizontal: SPACE.sm,
                          paddingVertical: SPACE.xxs,
                          borderRadius: RADIUS.tag,
                          backgroundColor: tone().bg,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: tone().fg }}>
                          {receiptStatusLabel(post().kind, isZh())}
                        </Text>
                      </View>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {`#${post().seq} · ${formatPostTime(post().createdAt)}`}
                      </Text>
                    </View>
                  </View>

                  <Text style={{ fontSize: 13, color: p().ink, lineHeight: 20 }}>
                    {post().text}
                  </Text>

                  <If when={Boolean(post().ticketId) || (post().artifacts?.length ?? 0) > 0}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <If when={Boolean(post().ticketId)}>
                        <MetaTag>{stepLabel(post().ticketId ?? "")}</MetaTag>
                      </If>
                      <Each of={post().artifacts ?? []} key={(a) => `${a.path}:${a.sha256}`}>
                        {(art) => (
                          <MetaTag>
                            {`${basenamePath(art().path)}${shortSha(art().sha256) ? ` · ${shortSha(art().sha256)}` : ""}`}
                          </MetaTag>
                        )}
                      </Each>
                    </View>
                  </If>
                </View>
              );
            }}
          </List>
        </View>
      </If>
    </View>
  );
}
