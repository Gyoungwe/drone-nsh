import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  DroneClient,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
  SubagentHandoffSnapshot,
} from "../../client";
import { reconcilePlanDisplayStatus } from "../../client/research-swarm-normalize";
import { language } from "../../i18n";
import {
  EmptyState,
  InlineBanner,
  StatusChip,
  UnderlineTabs,
  V2Button,
  type StatusTone,
  type UnderlineTabItem,
} from "../../primitives";
import { editorialTitleStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { SubagentChildView } from "../conversation/SubagentChildView";
import { ResearchDependencyGraph } from "./ResearchDependencyGraph";
import { ResearchPlanOverviewSection } from "./ResearchPlanOverviewSection";
import { SwarmBoardFeed } from "./SwarmBoardFeed";
import { SwarmMembersView } from "./SwarmMembersView";
import { SwarmQuickLaunchCard } from "./SwarmQuickLaunchCard";
import {
  buildFallbackHandoff,
  isBlindDraftIsolated,
  truncateText,
} from "./research-plan-helpers";
import {
  buildMemberHandoff,
  isMemberBlindIsolated,
  summarizeSwarmPlan,
  swarmStateLabel,
  type SwarmOverallState,
} from "./swarm-strings";

function swarmChipTone(state?: SwarmOverallState): StatusTone {
  if (state === "completed") return "ok";
  if (state === "blocked") return "err";
  if (state === "awaiting_confirmation") return "warn";
  if (state === "settled") return "idle";
  return "working";
}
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
 * Streamlined, zero-jargon 4-page task collaboration panel:
 * 1. Overview (总览): Task goal, live running steps with progress ring & member capsule, collapsible completed bar
 * 2. Board (看板): Structured member work receipts
 * 3. Members (成员): Clean live status rows for each collaborating member
 * 4. Swarm Status (蜂群状态): Clean stage flow topology & step spotlight
 */
export function ResearchPlanPanel(props: ResearchPlanPanelProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const activeTab = signal<ResearchPlanTab>(props.defaultTab ?? "overview");
  const activeChildHandoff = signal<SubagentHandoffSnapshot | null>(null);
  const memberChildSource = signal<{ readonly planId: string; readonly memberId: string } | null>(null);

  const sync = createResearchPlanSync({
    getClient: () => props.client,
    getProjectDir: () => props.projectDir,
    getInitialPlanId: () => props.initialPlanId,
    onReset: () => {
      activeChildHandoff.set(null);
      memberChildSource.set(null);
    },
  });

  const reconciled = () => {
    const plan = sync.activePlan();
    return plan ? reconcilePlanDisplayStatus(plan) : null;
  };
  const activeSummary = () => {
    const rec = reconciled();
    return rec ? summarizeSwarmPlan(rec.plan, isZh()) : null;
  };
  const allTickets = () => reconciled()?.plan.tickets ?? [];
  const planMembers = () => reconciled()?.plan.members ?? [];
  const boardPosts = () => reconciled()?.plan.boardPosts ?? [];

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

  const tabItems = (): readonly UnderlineTabItem<ResearchPlanTab>[] => [
    { id: "overview", label: isZh() ? "总览" : "Overview", testID: "rp-tab-overview" },
    { id: "board", label: isZh() ? "看板" : "Board", count: boardPosts().length, testID: "rp-tab-board" },
    { id: "members", label: isZh() ? "成员" : "Members", count: planMembers().length, testID: "rp-tab-members" },
    { id: "graph", label: isZh() ? "蜂群状态" : "Swarm", testID: "rp-tab-graph" },
  ];

  return (
    <View testID={props.testID ?? "research-plan-panel"} style={{ flex: 1, minHeight: 0, gap: props.compact ? 8 : 12 }}>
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
        <View style={{ flex: 1, minHeight: 0, gap: props.compact ? 8 : 12 }}>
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
                    {truncateText(item().title, props.compact ? 26 : 44)}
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
                    title={isZh() ? "正在同步任务进度…" : "Loading task board…"}
                    hint={isZh() ? "正在读取当前项目的步骤状态、工作回执与成员进展。" : "Syncing steps, work receipts, and member statuses."}
                  />
                </If>
              </View>
            }
          >
            {() => (
              <View style={{ flex: 1, minHeight: 0, gap: props.compact ? 10 : 14 }}>
                <View testID="research-plan-summary" style={{ gap: 6, paddingHorizontal: props.compact ? 2 : 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <Text
                      style={{
                        ...(props.compact ? { fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700" } : editorialTitleStyle("lg")),
                        color: p().ink,
                        flex: 1,
                        minWidth: 0,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {truncateText(sync.activePlan()?.title, props.compact ? 48 : 88)}
                    </Text>

                    <If
                      when={activeSummary()?.state === "running"}
                      else={
                        <StatusChip testID="research-plan-status-chip" tone={swarmChipTone(activeSummary()?.state)}>
                          {activeSummary() ? swarmStateLabel(activeSummary()!.state, isZh()) : ""}
                        </StatusChip>
                      }
                    >
                      <View testID="research-plan-live-badge" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: p().ok }} />
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: p().inkMuted }}>
                          {isZh() ? "进行中" : "Live"}
                        </Text>
                      </View>
                    </If>
                  </View>

                  <UnderlineTabs<ResearchPlanTab>
                    testID="research-plan-view-toggle"
                    ariaLabel={isZh() ? "任务面板分页" : "Task panel tabs"}
                    value={activeTab()}
                    onChange={(next) => activeTab.set(next)}
                    tabs={tabItems()}
                  />
                </View>

                <If when={activeTab() === "overview"}>
                  <ResearchPlanOverviewSection
                    plan={reconciled()!.plan}
                    tickets={allTickets()}
                    members={planMembers()}
                    compact={props.compact}
                    onOpenChildSession={openChildSession}
                  />
                </If>

                <If when={activeTab() === "board"}>
                  <SwarmBoardFeed
                    posts={boardPosts()}
                    members={planMembers()}
                    tickets={allTickets()}
                    redactedCount={sync.activePlan()?.redactedBoardPostCount}
                    compact={props.compact}
                  />
                </If>

                <If when={activeTab() === "members"}>
                  <SwarmMembersView
                    members={planMembers()}
                    tickets={allTickets()}
                    boardPosts={boardPosts()}
                    compact={props.compact}
                    onInspectMemberSession={inspectMemberSession}
                  />
                </If>

                <If when={activeTab() === "graph"}>
                  <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 12, paddingBottom: 16 }}>
                    <ResearchDependencyGraph
                      tickets={allTickets()}
                      members={planMembers()}
                      boardPosts={boardPosts()}
                      onOpenChildSession={openChildSession}
                    />
                  </Scroll>
                </If>
              </View>
            )}
          </If>
        </View>
      </If>
    </View>
  );
}
