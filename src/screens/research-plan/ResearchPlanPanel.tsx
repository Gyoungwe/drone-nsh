import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  DroneClient,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
  SubagentHandoffSnapshot,
} from "../../client";
import { language } from "../../i18n";
import {
  EmptyState,
  FilterPillGroup,
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  UiIcon,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { SubagentChildView } from "../conversation/SubagentChildView";
import { ResearchDependencyGraph } from "./ResearchDependencyGraph";
import { BlockerDecisionCard, ParameterCardView, ResearchTicketRow } from "./ResearchPlanCards";
import { SwarmBoardFeed } from "./SwarmBoardFeed";
import { SwarmMembersView } from "./SwarmMembersView";
import { SwarmOverviewBanner } from "./SwarmOverviewBanner";
import { SwarmQuickLaunchCard } from "./SwarmQuickLaunchCard";
import {
  buildFallbackHandoff,
  formatBudgetCompact,
  isAttentionTicket,
  isBlindDraftIsolated,
  matchesTicketFilter,
  planStatusTone,
  shortSha,
  truncateText,
  type ResearchPlanFilterId,
} from "./research-plan-helpers";
import { buildMemberHandoff, isMemberBlindIsolated } from "./swarm-strings";
import { createResearchPlanSync } from "./use-research-plan-sync";

export type ResearchPlanTab = "overview" | "board" | "members" | "graph";
export type ResearchPlanViewMode = ResearchPlanTab;

export interface ResearchPlanPanelProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly initialPlanId?: string;
  readonly compact?: boolean;
  readonly defaultTab?: ResearchPlanTab;
  readonly onOpenChildSession?: (childSessionId: string, ticket: ResearchTicketSnapshot) => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly testID?: string;
}

/**
 * Antigravity-grade 4-tab live Swarm board (Overview / Board / Members / Graph):
 * live `researchPlan.updated` sync with reconnect recovery, real-time `@sender -> @receiver`
 * board feed, dynamic ephemeral role roster, pinned parameter/blocker cards,
 * on-demand DAG invalidation graph, and coplanar `SubagentChildView`.
 */
export function ResearchPlanPanel(props: ResearchPlanPanelProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const filter = signal<ResearchPlanFilterId>("all");
  const activeTab = signal<ResearchPlanTab>(props.defaultTab ?? "overview");
  const activeChildHandoff = signal<SubagentHandoffSnapshot | null>(null);
  const memberChildSource = signal<{ readonly planId: string; readonly memberId: string } | null>(null);
  const launcherOpen = signal(false);

  const sync = createResearchPlanSync({
    getClient: () => props.client,
    getProjectDir: () => props.projectDir,
    getInitialPlanId: () => props.initialPlanId,
    onReset: () => {
      activeChildHandoff.set(null);
      memberChildSource.set(null);
      launcherOpen.set(false);
    },
  });

  const openChildSession = (ticket: ResearchTicketSnapshot) => {
    if (isBlindDraftIsolated(ticket) || !ticket.childSessionId) return;
    if (props.onOpenChildSession) {
      props.onOpenChildSession(ticket.childSessionId, ticket);
      return;
    }
    memberChildSource.set(null);
    activeChildHandoff.set(buildFallbackHandoff(ticket));
  };

  const inspectMemberSession = (member: ResearchSwarmMemberSnapshot) => {
    const planId = sync.activePlan()?.planId;
    if (!planId || !member.childSessionId || isMemberBlindIsolated(member, allTickets())) return;
    memberChildSource.set({ planId, memberId: member.memberId });
    activeChildHandoff.set(buildMemberHandoff(member));
  };

  // Live re-check: close an open member sub-session once a push moves that member onto an
  // unrevealed blind-review ticket, drops/changes its child session, or the shown plan changes.
  effect(() => {
    const source = memberChildSource();
    const handoff = activeChildHandoff();
    if (!source || !handoff) return;
    const plan = sync.activePlan();
    const member = plan?.planId === source.planId ? plan.members?.find((m) => m.memberId === source.memberId) : undefined;
    const stillVisible =
      member !== undefined &&
      member.childSessionId === handoff.childSessionId &&
      !isMemberBlindIsolated(member, plan?.tickets ?? []);
    if (!stillVisible) {
      activeChildHandoff.set(null);
      memberChildSource.set(null);
    }
  });

  const allTickets = () => sync.activePlan()?.tickets ?? [];
  const planMembers = () => sync.activePlan()?.members ?? [];
  const boardPosts = () => sync.activePlan()?.boardPosts ?? [];
  const filteredTickets = () => allTickets().filter((t) => matchesTicketFilter(t, filter()));
  const pinnedParamCards = () => filteredTickets().filter((t) => !isBlindDraftIsolated(t) && Boolean(t.pendingParamCard));
  const pinnedBlockers = () => filteredTickets().filter((t) => !isBlindDraftIsolated(t) && (t.kind === "blocker" || t.status === "blocked"));

  const filterItems = (): FilterPillItem[] => {
    const list = allTickets();
    return [
      { id: "all", label: isZh() ? "全部" : "All", count: list.length, active: filter() === "all", testID: "rp-filter-all" },
      { id: "attention", label: isZh() ? "待决与参数卡" : "Decisions", count: list.filter(isAttentionTicket).length, active: filter() === "attention", testID: "rp-filter-attention" },
      { id: "active", label: isZh() ? "进行中" : "In Progress", count: list.filter((t) => matchesTicketFilter(t, "active")).length, active: filter() === "active", testID: "rp-filter-active" },
      { id: "invalidated", label: isZh() ? "已失效" : "Invalidated", count: list.filter((t) => t.status === "invalidated").length, active: filter() === "invalidated", testID: "rp-filter-invalidated" },
      { id: "done", label: isZh() ? "已完成" : "Done", count: list.filter((t) => t.status === "done").length, active: filter() === "done", testID: "rp-filter-done" },
    ];
  };

  const budgetPct = () => {
    const plan = sync.activePlan();
    if (!plan || plan.rootBudgetLimit <= 0) return 0;
    return Math.round(Math.min(1, Math.max(0, plan.rootBudgetUsed / plan.rootBudgetLimit)) * 100);
  };

  return (
    <View testID={props.testID ?? "research-plan-panel"} style={{ flex: 1, minHeight: 0, gap: props.compact ? 8 : 10 }}>
      <If when={activeChildHandoff() !== null}>
        {() => (
          <SubagentChildView
            testID="research-plan-child-view"
            parentSessionId={sync.activePlan()?.planId ?? "research-plan"}
            client={props.client}
            handoff={activeChildHandoff()!}
            onBack={() => {
              activeChildHandoff.set(null);
              memberChildSource.set(null);
            }}
          />
        )}
      </If>

      <If when={activeChildHandoff() === null}>
        <View style={{ flex: 1, minHeight: 0, gap: props.compact ? 8 : 10 }}>
          <If when={Boolean(sync.loadError())}>
            <InlineBanner testID="research-plan-error" tone="err">{sync.loadError() ?? ""}</InlineBanner>
          </If>

          <If when={sync.plans().length > 1}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Each of={sync.plans()} key={(item) => item.planId}>
                {(item) => (
                  <V2Button
                    testID={`research-plan-select-${item().planId}`}
                    variant={sync.activePlan()?.planId === item().planId ? "primary" : "secondary"}
                    size="xs"
                    onPress={() => sync.selectedPlanId.set(item().planId)}
                  >
                    {truncateText(item().title, props.compact ? 26 : 40)}
                  </V2Button>
                )}
              </Each>
            </View>
          </If>

          <If
            when={sync.activePlan() !== null}
            else={
              <View testID="research-plan-empty" style={{ flex: 1, minHeight: 0, gap: 10 }}>
                <If
                  when={sync.loading()}
                  else={<SwarmQuickLaunchCard testID="research-plan-empty-launcher" compact={props.compact} onLaunchSwarm={props.onLaunchSwarm} />}
                >
                  <EmptyState
                    title={isZh() ? "正在加载研究协同看板…" : "Loading Swarm board…"}
                    hint={isZh() ? "正在同步当前项目的协作角色、实时动态与工单账本。" : "Syncing collaborating roles, live updates, and ticket ledgers."}
                  />
                </If>
              </View>
            }
          >
            {() => (
              <View style={{ flex: 1, minHeight: 0, gap: props.compact ? 8 : 10 }}>
                <View
                  testID="research-plan-summary"
                  style={{ ...surfaceProps("card"), borderRadius: RADIUS.panel, paddingHorizontal: 12, paddingVertical: props.compact ? 8 : 10, gap: 8 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
                      <Text style={{ fontSize: props.compact ? 13 : 14, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {truncateText(sync.activePlan()?.title, props.compact ? 42 : 72)}
                      </Text>
                      <If
                        when={sync.activePlan()?.status === "active"}
                        else={<StatusChip tone={planStatusTone(sync.activePlan()?.status)}>{sync.activePlan()?.status ?? "active"}</StatusChip>}
                      >
                        <View
                          testID="research-plan-live-badge"
                          style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: RADIUS.pill, backgroundColor: p().okSurface }}
                        >
                          <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: p().ok }} />
                          <Text style={{ fontSize: 11, fontWeight: "600", color: p().ok }}>Live</Text>
                        </View>
                      </If>
                      <If when={Boolean(shortSha(sync.activePlan()?.planHash))}>
                        <MetaTag>{`#${shortSha(sync.activePlan()?.planHash)}`}</MetaTag>
                      </If>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <View testID="research-plan-budget" style={{ gap: 2, minWidth: props.compact ? 92 : 112 }}>
                        <Text style={{ fontSize: 11, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                          {`${isZh() ? "预算" : "Budget"} ${formatBudgetCompact(sync.activePlan()?.rootBudgetUsed ?? 0, sync.activePlan()?.rootBudgetLimit ?? 0)} (${budgetPct()}%)`}
                        </Text>
                        <View style={{ height: 4, borderRadius: RADIUS.pill, backgroundColor: p().surfaceSubtle, overflow: "hidden" }}>
                          <View style={{ height: 4, width: `${budgetPct()}%`, backgroundColor: budgetPct() >= 90 ? p().destructive : budgetPct() >= 75 ? p().warn : p().primary }} />
                        </View>
                      </View>
                      <If when={Boolean(props.onLaunchSwarm) && !props.compact && activeTab() !== "overview"}>
                        <V2Button testID="research-plan-launch-toggle" variant={launcherOpen() ? "primary" : "secondary"} size="xs" onPress={() => launcherOpen.update((v) => !v)}>
                          {isZh() ? "+ 发起新 Swarm" : "+ New Swarm"}
                        </V2Button>
                      </If>
                      <V2Button
                        testID="research-plan-refresh"
                        variant="ghost"
                        size="xs"
                        onPress={() => void sync.refresh(props.client, props.projectDir, sync.activePlan()?.planId ?? props.initialPlanId)}
                      >
                        <UiIcon name="refresh-cw" size={13} color={p().inkMuted} strokeWidth={1.7} />
                      </V2Button>
                    </View>
                  </View>

                  <Segmented<ResearchPlanTab>
                    testID="research-plan-view-toggle"
                    label={isZh() ? "Swarm 看板页签切换" : "Swarm board tabs"}
                    size={props.compact ? "sm" : "md"}
                    value={activeTab()}
                    onChange={(next) => activeTab.set(next)}
                    options={[
                      { value: "overview" as const, label: isZh() ? "概览" : "Overview", testID: "rp-tab-overview" },
                      { value: "board" as const, label: isZh() ? "看板" : "Board", count: boardPosts().length, testID: "rp-tab-board" },
                      { value: "members" as const, label: isZh() ? "成员" : "Members", count: planMembers().length, testID: "rp-tab-members" },
                      { value: "graph" as const, label: isZh() ? "依赖图" : "Graph", testID: "rp-tab-graph" },
                    ]}
                  />
                </View>

                <If when={launcherOpen() && Boolean(props.onLaunchSwarm)}>
                  <SwarmQuickLaunchCard
                    testID="research-plan-inline-launcher"
                    compact={true}
                    onLaunchSwarm={(prompt) => {
                      launcherOpen.set(false);
                      props.onLaunchSwarm?.(prompt);
                    }}
                  />
                </If>

                <If when={activeTab() === "overview"}>
                  <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 10, paddingBottom: 16 }}>
                    <SwarmOverviewBanner
                      plan={sync.activePlan()!}
                      launcherOpen={launcherOpen()}
                      onLaunchSwarm={props.onLaunchSwarm ? () => launcherOpen.update((v) => !v) : undefined}
                    />
                    <FilterPillGroup
                      testID="research-plan-filters"
                      ariaLabel={isZh() ? "工单状态筛选" : "Filter tickets by status"}
                      items={filterItems()}
                      onToggle={(id) => filter.set(id as ResearchPlanFilterId)}
                    />
                    <If when={pinnedParamCards().length > 0 || pinnedBlockers().length > 0}>
                      <View testID="research-plan-pinned-zone" style={{ gap: 8 }}>
                        <Each of={pinnedBlockers()} key={(t) => `blk:${t.id}`}>
                          {(ticket) => <BlockerDecisionCard ticket={ticket()} onOpenChildSession={openChildSession} />}
                        </Each>
                        <Each of={pinnedParamCards()} key={(t) => `pc:${t.id}`}>
                          {(ticket) => <ParameterCardView ticket={ticket()} card={ticket().pendingParamCard!} onOpenChildSession={openChildSession} />}
                        </Each>
                      </View>
                    </If>
                    <View testID="research-plan-ticket-list" style={{ gap: 6 }}>
                      <Each of={filteredTickets()} key={(t) => t.id}>
                        {(ticket) => <ResearchTicketRow ticket={ticket()} onOpenChildSession={openChildSession} />}
                      </Each>
                    </View>
                  </Scroll>
                </If>

                <If when={activeTab() === "board"}>
                  <SwarmBoardFeed posts={boardPosts()} members={planMembers()} redactedCount={sync.activePlan()?.redactedBoardPostCount} compact={props.compact} />
                </If>

                <If when={activeTab() === "members"}>
                  <SwarmMembersView members={planMembers()} tickets={allTickets()} compact={props.compact} onInspectMemberSession={inspectMemberSession} />
                </If>

                <If when={activeTab() === "graph"}>
                  <ResearchDependencyGraph tickets={allTickets()} onOpenChildSession={openChildSession} />
                </If>
              </View>
            )}
          </If>
        </View>
      </If>
    </View>
  );
}
