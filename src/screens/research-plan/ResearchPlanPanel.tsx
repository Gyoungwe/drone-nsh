import { batch, effect, Scroll, signal, Text, View } from "nsh";
import {
  getResearchPlan,
  isResearchPlanUpdatedEvent,
  listResearchPlans,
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
import {
  buildFallbackHandoff,
  formatBudgetCompact,
  isAttentionTicket,
  matchesTicketFilter,
  mergePlanUpdate,
  shortSha,
  type ResearchPlanFilterId,
} from "./research-plan-helpers";

export type ResearchPlanViewMode = "ledger" | "graph";

export interface ResearchPlanPanelProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly initialPlanId?: string;
  readonly onOpenChildSession?: (childSessionId: string, ticket: ResearchTicketSnapshot) => void;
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
  let loadEpoch = 0;

  const refreshFullSnapshot = async (client: DroneClient, targetPlanId?: string | null) => {
    const epoch = ++loadEpoch;
    loading.set(true);
    loadError.set(null);
    try {
      const listed = await listResearchPlans(client, props.projectDir ? { projectDir: props.projectDir } : undefined);
      if (epoch !== loadEpoch) return;
      let merged = listed;
      const focusId = targetPlanId ?? selectedPlanId() ?? props.initialPlanId;
      if (focusId && !merged.some((item) => item.planId === focusId)) {
        const single = await getResearchPlan(client, focusId);
        if (epoch !== loadEpoch) return;
        if (single) merged = [single, ...merged];
      }
      batch(() => {
        plans.set(merged);
        selectedPlanId.set(
          focusId && merged.some((item) => item.planId === focusId) ? focusId : (merged[0]?.planId ?? null),
        );
      });
    } catch (err) {
      if (epoch === loadEpoch) loadError.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (epoch === loadEpoch) loading.set(false);
    }
  };

  effect(() => {
    const client = props.client;
    const initId = props.initialPlanId ?? null;
    void props.projectDir;
    let alive = true;
    let sawDisconnect = false;
    void refreshFullSnapshot(client, initId);

    const unsubscribe = client.events.subscribe((event) => {
      if (!alive) return;
      const rawEvent: unknown = event;
      if (isResearchPlanUpdatedEvent(rawEvent)) {
        plans.update((prev) => mergePlanUpdate(prev, rawEvent.plan));
        if (!selectedPlanId()) selectedPlanId.set(rawEvent.plan.planId);
        return;
      }
      if (event.type === "connection_state") {
        if (event.state === "disconnected" || event.state === "connecting") {
          sawDisconnect = true;
        } else if (event.state === "connected" && sawDisconnect) {
          sawDisconnect = false;
          void refreshFullSnapshot(client, selectedPlanId());
        }
      }
    });
    return () => {
      alive = false;
      loadEpoch += 1;
      unsubscribe();
    };
  });

  const activePlan = (): ResearchPlanSnapshot | null => {
    const all = plans();
    const curId = selectedPlanId();
    return (curId ? all.find((item) => item.planId === curId) : null) ?? all[0] ?? null;
  };

  const openChildSession = (ticket: ResearchTicketSnapshot) => {
    const childId = ticket.childSessionId;
    if (!childId) return;
    if (props.onOpenChildSession) {
      props.onOpenChildSession(childId, ticket);
      return;
    }
    const fallback = buildFallbackHandoff(ticket);
    activeChildHandoff.set(fallback);
    void props.client.sessions.getChild(childId).then((fresh) => {
      if (fresh && activeChildHandoff()?.childSessionId === childId) {
        activeChildHandoff.set({ ...fallback, ...fresh });
      }
    }).catch(() => { /* Keep fallback handoff if child messages are not persisted yet. */ });
  };

  const allTickets = () => activePlan()?.tickets ?? [];
  const filteredTickets = () => allTickets().filter((t) => matchesTicketFilter(t, filter()));
  const pinnedParamCards = () => filteredTickets().filter((t) => Boolean(t.pendingParamCard));
  const pinnedBlockers = () => filteredTickets().filter((t) => t.kind === "blocker" || t.status === "blocked");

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
                    {item().title}
                  </V2Button>
                )}
              </Each>
            </View>
          </If>

          <If
            when={activePlan() !== null}
            else={
              <EmptyState
                testID="research-plan-empty"
                title={loading()
                  ? (isZh() ? "正在加载研究工单…" : "Loading research plans…")
                  : (isZh() ? "暂无活跃研究工单计划" : "No active research plans")}
                hint={isZh()
                  ? "当科研协作编队启动确定性工单账本后，此处将实时展示参数对比卡、盲审隔离状态与 DAG 依赖失效图。"
                  : "When a research plan ledger is active, parameter cards, blind-review states, and the DAG invalidation graph appear here."}
              />
            }
          >
            {() => (
              <View style={{ flex: 1, minHeight: 0, gap: 10 }}>
                <View
                  testID="research-plan-summary"
                  style={{ ...surfaceProps("card"), borderRadius: RADIUS.panel, paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, flexWrap: "wrap" }}>
                      <Text style={{ fontSize: 14, fontWeight: "600", color: p().ink }}>{activePlan()?.title ?? ""}</Text>
                      <MetaTag testID="research-plan-storage-badge">
                        {activePlan()?.storageBackend === "jsonl" ? "JSONL" : "SQLite WAL"}
                      </MetaTag>
                      <MetaTag>{`#${shortSha(activePlan()?.planHash)}`}</MetaTag>
                      <StatusChip tone={activePlan()?.status === "completed" ? "ok" : activePlan()?.status === "failed" ? "err" : "working"}>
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
                          if (pid) void refreshFullSnapshot(props.client, pid);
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
                        <Each of={pinnedBlockers()} key={(t) => `blk:${t.ticketId}`}>
                          {(ticket) => <BlockerDecisionCard ticket={ticket()} onOpenChildSession={openChildSession} />}
                        </Each>
                        <Each of={pinnedParamCards()} key={(t) => `pc:${t.ticketId}`}>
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
                      <Each of={filteredTickets()} key={(t) => t.ticketId}>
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
