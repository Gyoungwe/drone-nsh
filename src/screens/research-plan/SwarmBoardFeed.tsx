import { Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  ResearchSwarmBoardPostKind,
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
} from "../../client";
import { language } from "../../i18n";
import {
  EmptyState,
  fieldStyle,
  FilterPillGroup,
  InlineBanner,
  MetaTag,
  UiIcon,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { basenamePath, shortSha } from "./research-plan-helpers";
import { formatPostTime, memberAccentColor, postKindLabel } from "./swarm-strings";

export interface SwarmBoardFeedProps {
  readonly posts: readonly ResearchSwarmBoardPostSnapshot[];
  readonly members?: readonly ResearchSwarmMemberSnapshot[];
  readonly redactedCount?: number;
  readonly compact?: boolean;
  readonly testID?: string;
}

type KindFilterId = "all" | ResearchSwarmBoardPostKind;

const KIND_FILTER_ORDER: readonly KindFilterId[] = [
  "all",
  "brief",
  "progress",
  "handoff",
  "review",
  "question",
  "decision",
];

function kindAccentColor(kind: ResearchSwarmBoardPostKind): string {
  const p = palette();
  if (kind === "handoff" || kind === "decision") return p.ok;
  if (kind === "question" || kind === "review") return p.warn;
  if (kind === "brief") return p.primary;
  return p.inkMuted;
}

function kindSurfaceColor(kind: ResearchSwarmBoardPostKind): string {
  const p = palette();
  if (kind === "handoff" || kind === "decision") return p.okSurface;
  if (kind === "question" || kind === "review") return p.warnSurface;
  if (kind === "brief") return p.infoSurface;
  return p.surfaceSubtle;
}

/**
 * Antigravity-grade real-time Swarm interaction board feed:
 * live keyword search, kind pills, per-member @mention filter chips,
 * chronological/latest order switch, blind-review isolation notice,
 * and structured `@sender → @receiver` `#seq · HH:MM` activity cards.
 */
export function SwarmBoardFeed(props: SwarmBoardFeedProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const query = signal("");
  const kindFilter = signal<KindFilterId>("all");
  const selectedMember = signal<string | null>(null);
  const sortOrder = signal<"asc" | "desc">("asc");

  const memberIds = (): string[] => {
    const seen = new Set<string>();
    const ids: string[] = [];
    const add = (id?: string) => {
      const clean = id?.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      ids.push(clean);
    };
    for (const m of props.members ?? []) add(m.memberId);
    for (const post of props.posts) {
      add(post.authorId);
      for (const target of post.targetIds) add(target);
    }
    return ids;
  };

  const kindItems = (): FilterPillItem[] => {
    const all = props.posts;
    return KIND_FILTER_ORDER.map((id) => ({
      id,
      label: id === "all" ? (isZh() ? "全部" : "All") : postKindLabel(id, isZh()),
      count: id === "all" ? all.length : all.filter((post) => post.kind === id).length,
      active: kindFilter() === id,
      testID: `swarm-board-kind-${id}`,
    }));
  };

  const filteredPosts = (): ResearchSwarmBoardPostSnapshot[] => {
    const q = query().trim().toLowerCase();
    const kind = kindFilter();
    const member = selectedMember();
    const matched = props.posts.filter((post) => {
      if (kind !== "all" && post.kind !== kind) return false;
      if (member && post.authorId !== member && !post.targetIds.includes(member)) return false;
      if (!q) return true;
      const haystack = [
        `@${post.authorId}`,
        post.authorName ?? "",
        ...post.targetIds.map((t) => `@${t}`),
        post.ticketId ?? "",
        post.text,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
    const sorted = [...matched].sort((a, b) => a.seq - b.seq);
    return sortOrder() === "desc" ? sorted.reverse() : sorted;
  };

  const hasActiveFilter = () =>
    Boolean(query().trim()) || kindFilter() !== "all" || selectedMember() !== null;

  return (
    <View testID={props.testID ?? "swarm-board-feed"} style={{ flex: 1, minHeight: 0, gap: 8 }}>
      {/* Search + Sort bar */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Input
            testID="swarm-board-search"
            value={query()}
            onChange={(e) => query.set(e.value)}
            placeholder={
              isZh()
                ? "搜索 @成员、关键词或工单号…"
                : "Search @member, keyword, or ticket…"
            }
            style={{
              ...fieldStyle(),
              flex: 1,
              height: 30,
              fontSize: 12,
              color: p().ink,
              paddingHorizontal: 10,
            }}
          />
          <If when={Boolean(query().trim())}>
            <V2Button
              testID="swarm-board-search-clear"
              variant="ghost"
              size="xs"
              onPress={() => query.set("")}
            >
              <UiIcon name="x" size={12} color={p().inkMuted} strokeWidth={1.7} />
            </V2Button>
          </If>
        </View>
        <V2Button
          testID="swarm-board-order-toggle"
          variant="secondary"
          size="xs"
          onPress={() => sortOrder.update((prev) => (prev === "asc" ? "desc" : "asc"))}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <UiIcon name="arrow-up-down" size={11} color={p().inkMuted} strokeWidth={1.7} />
            <Text style={{ fontSize: 11, color: p().inkMuted }}>
              {sortOrder() === "asc"
                ? (isZh() ? "时间正序" : "Chronological")
                : (isZh() ? "最新优先" : "Latest First")}
            </Text>
          </View>
        </V2Button>
      </View>

      {/* Kind filter pills */}
      <FilterPillGroup
        testID="swarm-board-kind-filters"
        ariaLabel={isZh() ? "按动态类型筛选" : "Filter board posts by kind"}
        items={kindItems()}
        onToggle={(id) => kindFilter.set(id as KindFilterId)}
      />

      {/* Per-member @mention filter strip */}
      <If when={memberIds().length > 0}>
        <View
          testID="swarm-board-member-filters"
          style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" }}
        >
          <Each of={memberIds()} key={(id) => id}>
            {(id) => {
              const active = () => selectedMember() === id();
              return (
                <Button
                  testID={`swarm-board-member-pill-${id()}`}
                  onPress={() => selectedMember.update((cur) => (cur === id() ? null : id()))}
                  style={{
                    flexDirection: "row", alignItems: "center", gap: 4,
                    paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill,
                    borderWidth: 1, borderColor: active() ? p().primary : p().border,
                    backgroundColor: active() ? p().primary : p().surfaceSubtle,
                  }}
                >
                  <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: active() ? p().primaryForeground : memberAccentColor(id()) }} />
                  <Text style={{ fontSize: 11, fontWeight: active() ? "600" : "500", color: active() ? p().primaryForeground : p().ink }}>
                    {`@${id()}`}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </If>

      {/* Blind-review redaction isolation banner */}
      <If when={(props.redactedCount ?? 0) > 0}>
        <InlineBanner
          testID="swarm-board-redaction-banner"
          tone="info"
          title={isZh() ? "盲审隔离保护生效中" : "Blind-review isolation active"}
        >
          {isZh()
            ? `已有 ${props.redactedCount} 条盲审独立评审草稿处于隔离保护中，揭盲前不会在此展示。`
            : `${props.redactedCount} independent blind-review draft(s) are isolated and hidden until reveal.`}
        </InlineBanner>
      </If>

      {/* Chronological interaction stream */}
      <If
        when={filteredPosts().length > 0}
        else={
          <EmptyState
            testID="swarm-board-empty"
            title={
              hasActiveFilter()
                ? (isZh() ? "没有匹配的看板动态" : "No matching board updates")
                : (isZh() ? "实时协作看板暂无动态" : "No board updates yet")
            }
            hint={
              hasActiveFilter()
                ? (isZh() ? "尝试清空关键词或切换筛选条件查看全部交互记录。" : "Clear the search query or filters to view all interactions.")
                : (isZh() ? "当各临时协作角色发布派工、进度、交接或审查消息时，会在此按时间轴实时呈现。" : "Briefs, progress updates, handoffs, and reviews from temporary roles will stream here live.")
            }
          />
        }
      >
        <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 8, paddingBottom: 16 }}>
          <Each of={filteredPosts()} key={(post) => String(post.seq)}>
            {(post) => {
              const accent = () => memberAccentColor(post().authorId);
              const initial = () => (post().authorId[0] ?? "S").toUpperCase();
              return (
                <View
                  testID={`swarm-board-post-${post().seq}`}
                  style={{
                    ...surfaceProps("card"), borderRadius: RADIUS.panel,
                    paddingHorizontal: props.compact ? 10 : 12, paddingVertical: props.compact ? 8 : 10, gap: 6,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
                      <View
                        style={{
                          width: 20, height: 20, borderRadius: RADIUS.tag,
                          backgroundColor: p().surfaceSubtle, borderWidth: 1, borderColor: accent(),
                          alignItems: "center", justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: "700", color: accent() }}>{initial()}</Text>
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink }}>{`@${post().authorId}`}</Text>
                      <If when={Boolean(post().authorName && post().authorName !== post().authorId)}>
                        <Text style={{ fontSize: 11, color: p().inkSubtle }}>{post().authorName ?? ""}</Text>
                      </If>
                      <If when={post().targetIds.length > 0}>
                        <Text style={{ fontSize: 11, fontWeight: "500", color: p().inkMuted }}>
                          {`→ ${post().targetIds.map((t) => `@${t}`).join(", ")}`}
                        </Text>
                      </If>
                      <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: RADIUS.tag, backgroundColor: kindSurfaceColor(post().kind) }}>
                        <Text style={{ fontSize: 10, fontWeight: "600", color: kindAccentColor(post().kind) }}>
                          {postKindLabel(post().kind, isZh())}
                        </Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {`#${post().seq} · ${formatPostTime(post().createdAt)}`}
                    </Text>
                  </View>

                  {/* Readable body text */}
                  <Text style={{ fontSize: 12, color: p().ink, lineHeight: 19 }}>
                    {post().text}
                  </Text>

                  {/* Optional ticket & artifact chips */}
                  <If when={Boolean(post().ticketId) || (post().artifacts?.length ?? 0) > 0}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <If when={Boolean(post().ticketId)}>
                        <MetaTag>{post().ticketId ?? ""}</MetaTag>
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
          </Each>
        </Scroll>
      </If>
    </View>
  );
}
