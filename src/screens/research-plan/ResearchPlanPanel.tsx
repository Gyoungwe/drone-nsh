import { batch, effect, Scroll, signal, Text, View } from "nsh";
import {
  getResearchPlan,
  listResearchPlans,
  parseResearchPlanUpdatedEvent,
  type DroneClient,
  type ResearchPlanSnapshot,
  type ResearchTicketSnapshot,
  type SubagentHandoffSnapshot,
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
import { SwarmOverviewBanner } from "./SwarmOverviewBanner";
import { SwarmQuickLaunchCard } from "./SwarmQuickLaunchCard";
import {
  buildFallbackHandoff,
  formatBudgetCompact,
  isAttentionTicket,
  isBlindDraftIsolated,
  matchesProjectDir,
  matchesTicketFilter,
  mergePlanUpdate,
  planStatusTone,
  reconcilePlanRefresh,
  shortSha,
  truncateText,
  type ResearchPlanFilterId,
} from "./research-plan-helpers";

export type ResearchPlanViewMode = "ledger" | "graph";

export interface ResearchPlanPanelProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly initialPlanId?: string;
  readonly onOpenChildSession?: (childSessionId: string, ticket: ResearchTicketSnapshot) => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly testID?: string;
}

/**
 * Single-page high-signal research ticket & evidence board (Item #523 Phase 2).
 * Zero chat-stream clutter: compact summary bar, pinned parameter/blocker cards,
 * ticket ledger with taint/rework/sha256 badges, on-demand DAG invalidation graph,
 * live `researchPlan.updated` sync with reconnect recovery, and coplanar `SubagentChildView`.
 */
export function ResearchPlanPanel(props: ResearchPlanPanelProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();

  const plans = signal<ResearchPlanSnapshot[]>([]);
  const selectedPlanId = signal<string | null>(props.initialPlanId ?? null);
  const filter = signal<ResearchPlanFilterId>("all");
  const viewMode = signal<ResearchPlanViewMode>("ledger");
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const activeChildHandoff = signal<SubagentHandoffSnapshot | null>(null);
  const launcherOpen = signal(false);
  let loadEpoch = 0;
  let inFlightLivePlanIds = new Set<string>();
  let needsReconnectRefresh = false;

  const refreshFullSnapshot = async (
    client: DroneClient,
    projectDir: string | undefined,
    targetPlanId?: string | null,
  ) => {
    const epoch = ++loadEpoch;
    const liveDuringFetch = new Set<string>();
    inFlightLivePlanIds = liveDuringFetch;
    loading.set(true);
    loadError.set(null);
    try {
      const trimmedDir = projectDir?.trim();
      const listed = await listResearchPlans(client, trimmedDir ? { projectDir: trimmedDir } : undefined);
      if (epoch !== loadEpoch) return;
      let merged = listed;
      const focusId = targetPlanId ?? props.initialPlanId ?? null;
      if (focusId && !merged.some((item) => item.planId === focusId)) {
        const single = await getResearchPlan(client, focusId);
        if (epoch !== loadEpoch) return;
        if (single) merged = [single, ...merged];
      }
      const nextPlans = reconcilePlanRefresh(plans(), merged, liveDuringFetch);
      batch(() => {
        plans.set(nextPlans);
        const preferred = focusId ?? selectedPlanId();
        selectedPlanId.set(
          preferred && nextPlans.some((item) => item.planId === preferred)
            ? preferred
            : (nextPlans[0]?.planId ?? null),
        );
      });
    } catch (err) {
      if (epoch === loadEpoch) {
        needsReconnectRefresh = true;
        loadError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (epoch === loadEpoch) loading.set(false);
    }
  };

  effect(() => {
    const client = props.client;
    const initId = props.initialPlanId ?? null;
    const activeProjectDir = props.projectDir;
    let alive = true;
    needsReconnectRefresh = false;
    batch(() => {
      plans.set([]);
      selectedPlanId.set(initId);
      activeChildHandoff.set(null);
      launcherOpen.set(false);
    });
    void refreshFullSnapshot(client, activeProjectDir, initId);

    const unsubscribe = client.events.subscribe((event) => {
      if (!alive) return;
      const parsed = parseResearchPlanUpdatedEvent(event);
      if (parsed) {
        const incoming = parsed.plan;
        const alreadyTracked = plans().some((item) => item.planId === incoming.planId);
        if (!alreadyTracked && incoming.planId !== initId && !matchesProjectDir(incoming.projectDir, activeProjectDir)) {
          return;
        }
        inFlightLivePlanIds.add(incoming.planId);
        plans.update((prev) => mergePlanUpdate(prev, incoming));
        if (!selectedPlanId()) selectedPlanId.set(incoming.planId);
        return;
      }
      if (event.type === "connection_state") {
        if (event.state === "disconnected" || event.state === "connecting") {
          needsReconnectRefresh = true;
        } else if (event.state === "connected" && needsReconnectRefresh) {
          needsReconnectRefresh = false;
          void refreshFullSnapshot(client, activeProjectDir, selectedPlanId() ?? initId);
        }
      }
    });
    return () => {
      alive = false;
      loadEpoch += 1;
      inFlightLivePlanIds = new Set<string>();
      unsubscribe();
    };
  });

  const activePlan = (): ResearchPlanSnapshot | null => {
    const all = plans();
    const curId = selectedPlanId();
    return (curId ? all.find((item) => item.planId === curId) : null) ?? all[0] ?? null;
  };

  const openChildSession = (ticket: ResearchTicketSnapshot) => {
    if (isBlindDraftIsolated(ticket)) return;
    const childId = ticket.childSessionId;
    if (!childId) return;
    if (props.onOpenChildSession) {
      props.onOpenChildSession(childId, ticket);
      return;
    }
    activeChildHandoff.set(buildFallbackHandoff(ticket));
  };

  const allTickets = () => activePlan()?.tickets ?? [];
  const filteredTickets = () => allTickets().filter((t) => matchesTicketFilter(t, filter()));
  const pinnedParamCards = () =>
    filteredTickets().filter((t) => !isBlindDraftIsolated(t) && Boolean(t.pendingParamCard));
  const pinnedBlockers = () =>
    filteredTickets().filter((t) => !isBlindDraftIsolated(t) && (t.kind === "blocker" || t.status === "blocked"));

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
    const plan = activePlan();
    if (!plan || plan.rootBudgetLimit <= 0) return 0;
    return Math.round(Math.min(1, Math.max(0, plan.rootBudgetUsed / plan.rootBudgetLimit)) * 100);
  };

  return (
    <View testID={props.testID ?? "research-plan-panel"} style={{ flex: 1, minHeight: 0, gap: 10 }}>
      <If when={activeChildHandoff() !== null}>
        {() => (
          <SubagentChildView
            testID="research-plan-child-view"
            parentSessionId={activePlan()?.planId ?? "research-plan"}
            client={props.client}
            handoff={activeChildHandoff()!}
            onBack={() => activeChildHandoff.set(null)}
          />
        )}
      </If>

      <If when={activeChildHandoff() === null}>
        <View style={{ flex: 1, minHeight: 0, gap: 10 }}>
          <If when={Boolean(loadError())}>
            <InlineBanner testID="research-plan-error" tone="err">{loadError() ?? ""}</InlineBanner>
          </If>

          <If when={plans().length > 1}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Each of={plans()} key={(item) => item.planId}>
                {(item) => (
                  <V2Button
                    testID={`research-plan-select-${item().planId}`}
                    variant={activePlan()?.planId === item().planId ? "primary" : "secondary"}
                    size="xs"
                    onPress={() => selectedPlanId.set(item().planId)}
                  >
                    {truncateText(item().title, 40)}
                  </V2Button>
                )}
              </Each>
            </View>
          </If>

          <If
            when={activePlan() !== null}
            else={
              <View testID="research-plan-empty" style={{ flex: 1, minHeight: 0, gap: 10 }}>
                <If
                  when={loading()}
                  else={
                    <SwarmQuickLaunchCard
                      testID="research-plan-empty-launcher"
                      onLaunchSwarm={props.onLaunchSwarm}
                    />
                  }
                >
                  <EmptyState
                    title={isZh() ? "正在加载研究工单…" : "Loading research plans…"}
                    hint={isZh()
                      ? "正在同步当前项目的研究工单账本与协作状态。"
                      : "Syncing research ticket ledgers and collaboration state for this project."}
                  />
                </If>
              </View>
            }
          >
            {() => (
              <View style={{ flex: 1, minHeight: 0, gap: 10 }}>
                <SwarmOverviewBanner
                  plan={activePlan()!}
                  launcherOpen={launcherOpen()}
                  onLaunchSwarm={props.onLaunchSwarm ? () => launcherOpen.update((v) => !v) : undefined}
                />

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

                <View
                  testID="research-plan-summary"
                  style={{ ...surfaceProps("card"), borderRadius: RADIUS.panel, paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
                      <Text style={{ fontSize: 14, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {truncateText(activePlan()?.title, 72)}
                      </Text>
                      <MetaTag testID="research-plan-storage-badge">
                        {activePlan()?.storageBackend === "jsonl" ? "JSONL" : "SQLite WAL"}
                      </MetaTag>
                      <If when={Boolean(shortSha(activePlan()?.planHash))}>
                        <MetaTag>{`#${shortSha(activePlan()?.planHash)}`}</MetaTag>
                      </If>
                      <StatusChip tone={planStatusTone(activePlan()?.status)}>
                        {activePlan()?.status ?? "active"}
                      </StatusChip>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <View testID="research-plan-budget" style={{ gap: 2, minWidth: 112 }}>
                        <Text style={{ fontSize: 11, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                          {`${isZh() ? "预算" : "Budget"} ${formatBudgetCompact(activePlan()?.rootBudgetUsed ?? 0, activePlan()?.rootBudgetLimit ?? 0)} (${budgetPct()}%)`}
                        </Text>
                        <View style={{ height: 4, borderRadius: RADIUS.pill, backgroundColor: p().surfaceSubtle, overflow: "hidden" }}>
                          <View
                            style={{
                              height: 4,
                              width: `${budgetPct()}%`,
                              backgroundColor: budgetPct() >= 90 ? p().destructive : budgetPct() >= 75 ? p().warn : p().primary,
                            }}
                          />
                        </View>
                      </View>

                      <Segmented<ResearchPlanViewMode>
                        testID="research-plan-view-toggle"
                        label={isZh() ? "研究工单视图切换" : "Research plan view mode"}
                        value={viewMode()}
                        onChange={(next) => viewMode.set(next)}
                        options={[
                          { value: "ledger" as const, label: isZh() ? "工单流" : "Tickets" },
                          { value: "graph" as const, label: isZh() ? "依赖失效图" : "DAG Graph" },
                        ]}
                      />

                      <V2Button
                        testID="research-plan-refresh"
                        variant="ghost"
                        size="xs"
                        onPress={() => {
                          const pid = activePlan()?.planId;
                          void refreshFullSnapshot(props.client, props.projectDir, pid ?? props.initialPlanId);
                        }}
                      >
                        <UiIcon name="refresh-cw" size={13} color={p().inkMuted} strokeWidth={1.7} />
                      </V2Button>
                    </View>
                  </View>

                  <If when={viewMode() === "ledger"}>
                    <FilterPillGroup
                      testID="research-plan-filters"
                      ariaLabel={isZh() ? "工单状态筛选" : "Filter tickets by status"}
                      items={filterItems()}
                      onToggle={(id) => filter.set(id as ResearchPlanFilterId)}
                    />
                  </If>
                </View>

                <If when={viewMode() === "ledger"}>
                  <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 10, paddingBottom: 16 }}>
                    <If when={pinnedParamCards().length > 0 || pinnedBlockers().length > 0}>
                      <View testID="research-plan-pinned-zone" style={{ gap: 8 }}>
                        <Each of={pinnedBlockers()} key={(t) => `blk:${t.id}`}>
                          {(ticket) => <BlockerDecisionCard ticket={ticket()} onOpenChildSession={openChildSession} />}
                        </Each>
                        <Each of={pinnedParamCards()} key={(t) => `pc:${t.id}`}>
                          {(ticket) => (
                            <ParameterCardView
                              ticket={ticket()}
                              card={ticket().pendingParamCard!}
                              onOpenChildSession={openChildSession}
                            />
                          )}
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

                <If when={viewMode() === "graph"}>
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
