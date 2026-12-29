import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  DroneClient,
  ResearchPlanSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
  SubagentHandoffSnapshot,
} from "../../client";
import { reconcilePlanDisplayStatus } from "../../client/research-swarm-normalize";
import { language } from "../../i18n";
import {
  EmptyState,
  InlineBanner,
  Select,
  SlidingTabBar,
  StatusChip,
  V2Button,
  type SelectOption,
  type SlidingTabItem,
  type StatusTone,
} from "../../primitives";
import { editorialTitleStyle, palette, RADIUS, SPACE, TYPOGRAPHY, WINDOW_BREAKPOINTS } from "../../theme";
import { SubagentChildView } from "../conversation/SubagentChildView";
import { ResearchDependencyGraph } from "./ResearchDependencyGraph";
import { ResearchPlanOverviewSection } from "./ResearchPlanOverviewSection";
import { SwarmBoardFeed } from "./SwarmBoardFeed";
import { SwarmDirectoryTree } from "./SwarmDirectoryTree";
import { SwarmMembersView } from "./SwarmMembersView";
import { SwarmQuickLaunchCard } from "./SwarmQuickLaunchCard";
import { buildFallbackHandoff, isBlindDraftIsolated, truncateText } from "./research-plan-helpers";
import {
  formatRelativeTime,
  normalizeScopePath,
  projectDisplayLabel,
  sortPlansByPriorityAndTime,
} from "./swarm-project-scope";
import {
  buildMemberHandoff,
  isMemberBlindIsolated,
  summarizeSwarmPlan,
  swarmStateLabel,
  type SwarmOverallState,
} from "./swarm-strings";
import { createResearchPlanSync } from "./use-research-plan-sync";
import { createSwarmDirectoryController } from "./use-swarm-directory";

function swarmChipTone(state?: SwarmOverallState): StatusTone {
  if (state === "completed") return "ok";
  if (state === "blocked") return "err";
  if (state === "awaiting_confirmation") return "warn";
  if (state === "settled") return "idle";
  return "working";
}

export type ResearchPlanTab = "overview" | "board" | "members" | "graph";
export type ResearchPlanViewMode = ResearchPlanTab;
export type ProjectScopeMode = "tree" | "current-only";

export interface ResearchPlanPanelProps {
  readonly active?: boolean;
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly sessionId?: string;
  readonly initialPlanId?: string;
  readonly compact?: boolean;
  readonly projectScopeMode?: ProjectScopeMode;
  readonly stageWidth?: number;
  readonly defaultTab?: ResearchPlanTab;
  readonly onOpenChildSession?: (childSessionId: string, ticket: ResearchTicketSnapshot) => void;
  readonly selectedPlanId?: string | null;
  readonly onSelectPlanId?: (planId: string | null) => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly testID?: string;
}

/**
 * Isolated 4-page Swarm collaboration panel with optional two-layer project tree:
 * - `tree` mode (default when not compact): collapsible "Project -> Swarm Run" sidebar
 *   defaulting strictly to the active project (never falls back to unrelated projects).
 * - `current-only` mode (compact dock / inspector / session entry): strictly scoped to
 *   the active project (preferring `sessionId` when present).
 */
export function ResearchPlanPanel(props: ResearchPlanPanelProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const activeTab = signal<ResearchPlanTab>(props.defaultTab ?? "overview");
  const activeChildHandoff = signal<SubagentHandoffSnapshot | null>(null);
  const memberChildSource = signal<{ readonly planId: string; readonly memberId: string } | null>(null);

  const scopeMode = (): ProjectScopeMode => props.projectScopeMode ?? (props.compact ? "current-only" : "tree");
  const isTreeMode = () => scopeMode() === "tree";
  const isNarrow = () => props.stageWidth !== undefined && props.stageWidth < WINDOW_BREAKPOINTS.expandedMin;

  const clearChildView = () => {
    activeChildHandoff.set(null);
    memberChildSource.set(null);
  };

  let resetDirPreview: (() => void) | undefined;
  const sync = createResearchPlanSync({
    getClient: () => props.client,
    getProjectDir: () => props.projectDir,
    getSessionId: () => props.sessionId,
    getInitialPlanId: () => props.initialPlanId,
    getStrictSessionScope: () => Boolean(props.compact && props.sessionId),
    onReset: () => {
      clearChildView();
      resetDirPreview?.();
    },
  });

  const directory = createSwarmDirectoryController({
    getClient: () => props.client,
    getProjectDir: () => props.projectDir,
    getIsTreeMode: isTreeMode,
    getIsZh: isZh,
    getLivePlans: sync.plans,
    onSelectActivePlan: (planId) => {
      sync.selectedPlanId.set(planId);
      props.onSelectPlanId?.(planId);
    },
    onClearChildView: clearChildView,
  });
  resetDirPreview = directory.resetPreview;

  effect(() => {
    if (props.selectedPlanId !== undefined && sync.selectedPlanId() !== props.selectedPlanId) {
      sync.selectedPlanId.set(props.selectedPlanId);
    }
  });

  const displayedPlan = (): ResearchPlanSnapshot | null =>
    directory.preview() !== null ? directory.preview()!.plan : sync.activePlan();
  const displayedError = () => directory.preview()?.error ?? sync.loadError();
  const displayedLoading = () => (directory.preview() ? directory.preview()!.loading : sync.loading());

  const reconciled = () => {
    const plan = displayedPlan();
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
    const planId = displayedPlan()?.planId;
    if (!planId || !member.childSessionId || isMemberBlindIsolated(member, allTickets())) return;
    memberChildSource.set({ planId, memberId: member.memberId });
    activeChildHandoff.set(buildMemberHandoff(member));
  };

  effect(() => {
    const source = memberChildSource();
    const handoff = activeChildHandoff();
    if (!source || !handoff) return;
    const plan = displayedPlan();
    const member = plan?.planId === source.planId ? plan.members?.find((m) => m.memberId === source.memberId) : undefined;
    const stillVisible = member !== undefined && member.childSessionId === handoff.childSessionId && !isMemberBlindIsolated(member, plan?.tickets ?? []);
    if (!stillVisible) clearChildView();
  });

  const currentOnlySelectOptions = (): SelectOption[] =>
    sortPlansByPriorityAndTime(sync.plans()).map((item) => ({
      value: item.planId,
      label: truncateText(item.title, 40),
      detail: formatRelativeTime(item.updatedAt, isZh()),
    }));

  const tabItems = (): readonly SlidingTabItem<ResearchPlanTab>[] => [
    { id: "overview", label: isZh() ? "总览" : "Overview", icon: "file-text", testID: "rp-tab-overview" },
    { id: "board", label: isZh() ? "看板" : "Board", icon: "message-square", count: allTickets().length, testID: "rp-tab-board" },
    { id: "members", label: isZh() ? "成员" : "Members", icon: "bot", count: planMembers().length, testID: "rp-tab-members" },
    { id: "graph", label: isZh() ? "蜂群状态" : "Swarm", icon: "layers", testID: "rp-tab-graph" },
  ];

  const activeProjectHint = () => {
    if (!normalizeScopePath(props.projectDir)) {
      return isZh() ? "未选择当前项目：新建任务前请选择项目，或从左侧目录浏览历史运行。" : "No active project selected. Select a project to start a Swarm.";
    }
    const name = projectDisplayLabel(props.projectDir, undefined, isZh());
    const projectPlanCount = sync.plans().length;
    if (projectPlanCount > 0 && props.sessionId) {
      return isZh()
        ? `当前会话尚无 Swarm 运行（项目「${name}」已有 ${projectPlanCount} 条历史运行）`
        : `No Swarm run in this session (${projectPlanCount} historical in "${name}")`;
    }
    return isZh() ? `当前项目「${name}」尚无 Swarm 运行` : `No Swarm runs yet in "${name}"`;
  };

  return (
    <View testID={props.testID ?? "research-plan-panel"} style={{ flex: 1, minHeight: 0, gap: props.compact ? 8 : 12 }}>
      <If when={activeChildHandoff() !== null}>
        {() => (
          <SubagentChildView
            testID="research-plan-child-view"
            active={props.active}
            parentSessionId={displayedPlan()?.planId ?? "research-plan"}
            client={props.client}
            handoff={activeChildHandoff()!}
            onBack={clearChildView}
          />
        )}
      </If>

      <If when={activeChildHandoff() === null}>
        <View style={{ flex: 1, minHeight: 0, flexDirection: isTreeMode() && !isNarrow() ? "row" : "column", gap: isTreeMode() && !isNarrow() ? 12 : (props.compact ? 8 : 10) }}>
          <If when={isTreeMode()}>
            {() => (
              <SwarmDirectoryTree
                groups={directory.groups()}
                activeProjectDir={props.projectDir}
                selectedPlanId={directory.preview()?.planId ?? sync.activePlan()?.planId ?? null}
                selectedProjectDir={directory.preview() ? directory.preview()!.projectDir : sync.activePlan()?.projectDir}
                expandedGroupKeys={directory.expandedGroupKeys()}
                collapsed={directory.collapsed()}
                narrow={isNarrow()}
                previewActive={directory.preview() !== null}
                loading={directory.groupsLoading()}
                onExpandedChange={(keys) => directory.expandedGroupKeys.set(keys)}
                onSelectRun={(run, group) => void directory.selectRun(run, group)}
                onToggleCollapsed={() => directory.collapsed.update((v) => !v)}
                onRefresh={() => {
                  void sync.refresh();
                  void directory.refreshGroups();
                }}
                onBackToCurrentProject={directory.backToCurrentProject}
              />
            )}
          </If>

          <View style={{ flex: 1, minWidth: 0, minHeight: 0, gap: props.compact ? 8 : 12 }}>
            <If when={directory.preview() !== null}>
              <InlineBanner
                testID="swarm-preview-project-banner"
                tone="info"
                actions={
                  <V2Button testID="swarm-preview-back-btn" variant="secondary" size="xs" onPress={directory.backToCurrentProject}>
                    {isZh() ? "切回当前项目" : "Back to Current"}
                  </V2Button>
                }
              >
                {isZh() ? `当前切换预览项目：${directory.preview()!.projectName}` : `Previewing project: ${directory.preview()!.projectName}`}
              </InlineBanner>
            </If>

            <If when={Boolean(displayedError())}>
              <InlineBanner testID="research-plan-error" tone="err">{displayedError() ?? ""}</InlineBanner>
            </If>

            <If when={!isTreeMode() && sync.plans().length > 1 && displayedPlan() !== null}>
              <Select
                testID="research-plan-current-select"
                size="sm"
                value={displayedPlan()?.planId ?? null}
                options={currentOnlySelectOptions()}
                onChange={(val) => {
                  sync.selectedPlanId.set(val);
                  props.onSelectPlanId?.(val);
                }}
                label={isZh() ? "切换当前项目 Swarm 运行" : "Switch current project Swarm run"}
              />
            </If>

            <If
              when={displayedPlan() !== null}
              else={
                <View testID="research-plan-empty" style={{ flex: 1, minHeight: 0, gap: 10 }}>
                  <If
                    when={displayedLoading()}
                    else={
                      <SwarmQuickLaunchCard
                        testID="research-plan-empty-launcher"
                        compact={props.compact}
                        emptyProjectLabel={directory.preview() ? undefined : activeProjectHint()}
                        onLaunchSwarm={props.onLaunchSwarm}
                      />
                    }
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
                <View style={{ flex: 1, minHeight: 0, gap: props.compact ? SPACE.mdOptical : SPACE.md }}>
                  <View testID="research-plan-summary" style={{ gap: SPACE.smOptical, paddingHorizontal: props.compact ? SPACE.xxs : SPACE.xs }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.md }}>
                      <Text style={{ ...(props.compact ? { fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700" } : editorialTitleStyle("lg")), color: p().ink, flex: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {truncateText(displayedPlan()?.title, props.compact ? 48 : 88)}
                      </Text>
                      <If
                        when={activeSummary()?.state === "running"}
                        else={<StatusChip testID="research-plan-status-chip" tone={swarmChipTone(activeSummary()?.state)}>{activeSummary() ? swarmStateLabel(activeSummary()!.state, isZh()) : ""}</StatusChip>}
                      >
                        <View testID="research-plan-live-badge" style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                          <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: p().ok }} />
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: p().inkMuted }}>{isZh() ? "进行中" : "Live"}</Text>
                        </View>
                      </If>
                    </View>
                    <SlidingTabBar<ResearchPlanTab> testID="research-plan-view-toggle" ariaLabel={isZh() ? "任务面板分页" : "Task panel tabs"} size={props.compact ? "sm" : "md"} value={activeTab()} onChange={(next) => activeTab.set(next)} tabs={tabItems()} />
                  </View>

                  <If when={activeTab() === "overview"}><ResearchPlanOverviewSection plan={reconciled()!.plan} tickets={allTickets()} members={planMembers()} compact={props.compact} headerTitle={displayedPlan()?.title} onOpenChildSession={openChildSession} /></If>
                  <If when={activeTab() === "board"}><SwarmBoardFeed posts={boardPosts()} members={planMembers()} tickets={allTickets()} redactedCount={displayedPlan()?.redactedBoardPostCount} compact={props.compact} /></If>
                  <If when={activeTab() === "members"}><SwarmMembersView active={props.active !== false && activeTab() === "members"} members={planMembers()} tickets={allTickets()} boardPosts={boardPosts()} compact={props.compact} onInspectMemberSession={inspectMemberSession} /></If>
                  <If when={activeTab() === "graph"}><Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 12, paddingBottom: 16 }}><ResearchDependencyGraph tickets={allTickets()} members={planMembers()} boardPosts={boardPosts()} onOpenChildSession={openChildSession} /></Scroll></If>
                </View>
              )}
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}
