import { Scroll, signal, Text, View } from "nsh";
import type {
  ResearchPlanSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client";
import { reconcilePlanDisplayStatus } from "../../client/research-swarm-normalize";
import { language } from "../../i18n";
import { CardFrame, PressableRow, StatusChip, TreeConnector } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { MemberCapsule } from "./MemberCapsule";
import { BlockerDecisionCard, ParameterCardView } from "./ResearchPlanCards";
import { ResearchPlanCompletedSection } from "./ResearchPlanCompletedSection";
import { isBlindDraftIsolated, ticketStatusLabel, truncateText } from "./research-plan-helpers";
import { groupActivity, isDone, isRunningStep, StepActivity, stepActivity } from "./StepActivity";
import { goalHeadline, normalizeMemberId, stepSubtitle } from "./research-plan-receipts";

/** Below this measured width (pt) a running step stacks its title above its chips. */
export const OVERVIEW_NARROW_WIDTH = 800;

export interface ResearchPlanOverviewSectionProps {
  readonly plan: ResearchPlanSnapshot;
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly members: readonly ResearchSwarmMemberSnapshot[];
  readonly compact?: boolean;
  /** Title already displayed in the parent summary bar; suppresses duplicate headline text. */
  readonly headerTitle?: string;
  readonly onOpenChildSession: (ticket: ResearchTicketSnapshot) => void;
}

function isOpenStep(ticket: ResearchTicketSnapshot): boolean {
  return !isDone(ticket.status) && ticket.status !== "invalidated";
}

// Legacy list-membership API kept for research-plan-receipts.test.ts.
// Animation strictly uses `isRunningStep` from ./StepActivity.
export { isOpenStep as isRunningStep };

export function isInReviewStep(ticket: ResearchTicketSnapshot): boolean {
  return ticket.kind === "blind_review" || ticket.reworkRound > 0 || ticket.kind === "question";
}

/** Suppress duplicate goal headline in the overview banner when the parent header already displays it. */
export function shouldShowOverviewGoalHeadline(headline: string, headerTitle?: string): boolean {
  const h = headline.replace(/\s+/g, " ").trim();
  if (!h) return false;
  const top = (headerTitle ?? "").replace(/\s+/g, " ").trim();
  return !(top && h.toLowerCase() === top.toLowerCase());
}

export function ResearchPlanOverviewSection(props: ResearchPlanOverviewSectionProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const measuredNarrow = signal<boolean | null>(null);
  const hoveredStepIdx = signal<number>(-1);
  const narrow = () => props.compact === true || measuredNarrow() === true;
  const stepPitch = () => (narrow() ? 82 : 66);

  const reconciled = () => reconcilePlanDisplayStatus({ ...props.plan, tickets: props.tickets, members: props.members });
  const viewTickets = () => reconciled().plan.tickets;
  const viewMembers = () => reconciled().plan.members ?? props.members;
  const isSettled = () => reconciled().displayStatus === "settled";
  const isTerminalOrBlocked = () => {
    const s = reconciled().displayStatus;
    return s === "failed" || s === "blocked" || s === "completed";
  };
  const posts = () => props.plan.boardPosts ?? [];
  const openTickets = () => viewTickets().filter(isOpenStep);
  const isAlert = (ticket: ResearchTicketSnapshot): boolean => {
    if (ticket.status === "blocked" || ticket.status === "failed") return true;
    const owner = normalizeMemberId(ticket.assigneeBotId);
    return Boolean(owner) && viewMembers().some((m) => normalizeMemberId(m.memberId) === owner && m.status === "failed");
  };

  const activeStepIndex = () => {
    const list = openTickets();
    const runningIdx = list.findIndex((t) => isRunningStep(t) && !isAlert(t));
    if (runningIdx < 0) return list.findIndex((t) => t.status === "claimed" && !isAlert(t));
    return runningIdx;
  };
  const doneCount = () => viewTickets().filter((t) => isDone(t.status)).length;
  const inReviewCount = () => openTickets().filter(isInReviewStep).length;
  const workingMembersCount = () => viewMembers().filter((m) => m.status === "working").length;

  const pinnedParamCards = () =>
    viewTickets().filter((t) => !isBlindDraftIsolated(t) && Boolean(t.pendingParamCard) && !isDone(t.status));
  const pinnedBlockers = () =>
    viewTickets().filter((t) => !isBlindDraftIsolated(t) && (t.kind === "blocker" || t.status === "blocked"));

  const statusLabelFor = (ticket: ResearchTicketSnapshot): string =>
    ticketStatusLabel(ticket.status, isZh()) ?? (isZh() ? "排队中" : "Queued");

  const headerActivity = () => groupActivity(openTickets(), isAlert);
  const headerStatusLabel = () =>
    headerActivity() === "running"
      ? (isZh() ? "存在运行中的步骤" : "Steps running")
      : (isZh() ? "当前无实时运行中的步骤" : "No steps actively running");
  const listHeaderTitle = () => {
    if (headerActivity() === "running") return isZh() ? "进行中" : "In progress";
    if (isSettled()) return isZh() ? "待收口" : "Pending closure";
    return isZh() ? "待处理" : "Open";
  };

  const goalSubtitle = () => {
    const total = viewTickets().length;
    const active = openTickets().length;
    const done = doneCount();
    if (isSettled()) {
      return isZh()
        ? `共 ${total} 项步骤 · ${done} 项已完成 · 成员已结束，待收口`
        : `${done} of ${total} steps completed · members ended, awaiting closure`;
    }
    const openSuffix =
      active > 0
        ? isTerminalOrBlocked()
          ? isZh() ? ` · ${active} 项待处理` : ` · ${active} open`
          : isZh() ? ` · ${active} 项正在推进` : ` · ${active} active`
        : "";
    if (isZh()) return `共 ${total} 项步骤 · ${done} 项已完成${openSuffix}`;
    return `${done} of ${total} steps completed${openSuffix}`;
  };

  const subtitleFor = (ticket: ResearchTicketSnapshot): string => {
    const status = statusLabelFor(ticket);
    if (isBlindDraftIsolated(ticket)) {
      if (!isRunningStep(ticket) || isAlert(ticket)) return status;
      return isZh() ? "独立核验进行中，全部完成后自动公开结果。" : "Independent verification in progress; revealed upon completion.";
    }
    const detail = stepSubtitle(ticket, posts(), viewMembers());
    return detail ? truncateText(`${status} · ${detail}`, 180) : status;
  };

  const headline = () => goalHeadline(props.plan.title, posts(), props.members);
  const showHeadline = () => shouldShowOverviewGoalHeadline(headline(), props.headerTitle);

  return (
    <Scroll
      testID="research-plan-overview"
      style={{ flex: 1, minHeight: 0 }}
      contentStyle={{ gap: 12, paddingBottom: 16 }}
      onLayout={(e) => {
        const next = e.bounds.size.width < OVERVIEW_NARROW_WIDTH;
        if (measuredNarrow() !== next) measuredNarrow.set(next);
      }}
    >
      <CardFrame testID="swarm-overview-banner" density="compact">
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "任务目标" : "GOAL"}</Text>
          <If when={showHeadline()}>
            <Text testID="swarm-overview-goal" style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700", color: p().ink, lineHeight: 21 }}>
              {headline()}
            </Text>
          </If>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{goalSubtitle()}</Text>
        </View>
      </CardFrame>

      <If when={pinnedParamCards().length > 0 || pinnedBlockers().length > 0}>
        <View testID="research-plan-pinned-zone" style={{ gap: 8 }}>
          <Each of={pinnedBlockers()} key={(t) => `blk:${t.id}`}>
            {(ticket) => <BlockerDecisionCard ticket={ticket()} onOpenChildSession={props.onOpenChildSession} />}
          </Each>
          <Each of={pinnedParamCards()} key={(t) => `pc:${t.id}`}>
            {(ticket) => (
              <ParameterCardView ticket={ticket()} card={ticket().pendingParamCard!} onOpenChildSession={props.onOpenChildSession} />
            )}
          </Each>
        </View>
      </If>

      <If when={openTickets().length > 0 || viewTickets().length === 0}>
        <CardFrame testID="research-plan-ticket-list" density="compact">
          <If when={openTickets().length > 0}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <StepActivity activity={headerActivity()} accessibilityLabel={headerStatusLabel()} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "700", color: p().ink }}>{listHeaderTitle()}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {String(openTickets().length)}
              </Text>
            </View>
          </If>

          <If
            when={openTickets().length > 0}
            else={
              <View style={{ paddingVertical: 14, alignItems: "center" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>
                  {isZh() ? "当前暂无待执行步骤" : "No steps queued yet"}
                </Text>
              </View>
            }
          >
          <View style={{ position: "relative" }}>
            <TreeConnector
              testID="swarm-step-branches"
              depths={openTickets().map(() => 0)}
              active={activeStepIndex()}
              hover={hoveredStepIdx()}
              pitch={stepPitch()}
            />
            <View style={{ paddingLeft: 26 }}>
              <Each of={openTickets()} key={(t) => t.id}>
                {(ticket, idx) => {
                  const isolated = () => isBlindDraftIsolated(ticket());
                  const canOpen = () => !isolated() && Boolean(ticket().childSessionId);
                  const alert = () => isAlert(ticket());
                  const isActive = () => idx() === activeStepIndex();

                  const rowBody = () => (
                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, flex: 1, minWidth: 0 }}>
                      <StepActivity
                        activity={stepActivity(ticket().status, alert())}
                        accessibilityLabel={statusLabelFor(ticket())}
                      />
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <View
                          testID={`research-ticket-head-${ticket().id}`}
                          style={{
                            flexDirection: narrow() ? "column" : "row",
                            alignItems: narrow() ? "flex-start" : "center",
                            justifyContent: "space-between",
                            gap: narrow() ? 4 : 8,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: "600",
                              color: p().ink,
                              textAlign: "left",
                              lineHeight: 19,
                              textOverflow: "ellipsis",
                              ...(narrow() ? { numberOfLines: 2, alignSelf: "stretch" as const } : { flex: 1, minWidth: 0, numberOfLines: 1 }),
                            }}
                          >
                            {ticket().title}
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
                            <If when={alert()}>
                              <StatusChip tone="err">{isZh() ? "需处理" : "Needs you"}</StatusChip>
                            </If>
                            <If when={!alert() && isInReviewStep(ticket())}>
                              <View
                                testID={isolated() ? `ticket-blind-banner-${ticket().id}` : undefined}
                                style={{ paddingHorizontal: 8, height: 20, justifyContent: "center", borderRadius: RADIUS.pill, backgroundColor: p().infoSurface }}
                              >
                                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: p().info }}>{isZh() ? "核验中" : "In review"}</Text>
                              </View>
                            </If>
                            <MemberCapsule
                              memberId={ticket().assigneeBotId}
                              presetBotId={props.members.find((m) => normalizeMemberId(m.memberId) === normalizeMemberId(ticket().assigneeBotId ?? ""))?.presetBotId}
                              ephemeral={props.members.find((m) => normalizeMemberId(m.memberId) === normalizeMemberId(ticket().assigneeBotId ?? ""))?.ephemeral}
                            />
                          </View>
                        </View>
                        <Text
                          testID={`research-ticket-subtitle-${ticket().id}`}
                          style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkMuted, lineHeight: 17, numberOfLines: 1, textOverflow: "ellipsis", textAlign: "left" }}
                        >
                          {subtitleFor(ticket())}
                        </Text>
                      </View>
                    </View>
                  );

                  const rowStyle = () => ({
                    height: stepPitch(),
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: RADIUS.control,
                    backgroundColor: isActive() ? p().paperTint : "transparent",
                    justifyContent: "center" as const,
                    alignItems: "stretch" as const,
                  });

                  return (
                    <If
                      when={canOpen()}
                      else={
                        <View
                          testID={`research-ticket-row-${ticket().id}`}
                          onMouseEnter={() => hoveredStepIdx.set(idx())}
                          onMouseLeave={() => { if (hoveredStepIdx() === idx()) hoveredStepIdx.set(-1); }}
                          style={rowStyle()}
                        >
                          {rowBody()}
                        </View>
                      }
                    >
                      <PressableRow
                        testID={`research-ticket-row-${ticket().id}`}
                        accessibilityLabel={isZh() ? `打开「${ticket().title}」的对话` : `Open conversation for ${ticket().title}`}
                        onPress={() => props.onOpenChildSession(ticket())}
                        onMouseEnter={() => hoveredStepIdx.set(idx())}
                        onMouseLeave={() => { if (hoveredStepIdx() === idx()) hoveredStepIdx.set(-1); }}
                        style={rowStyle()}
                        hoverBackground={p().paperTint}
                      >
                        {rowBody()}
                      </PressableRow>
                    </If>
                  );
                }}
              </Each>
            </View>
          </View>
        </If>
        </CardFrame>
      </If>

      <ResearchPlanCompletedSection
        tickets={viewTickets().map((t) => isDone(t.status) && t.status !== "done" ? { ...t, status: "done" as const } : t)}
        inReviewCount={inReviewCount()}
        workingMembersCount={workingMembersCount()}
      />
    </Scroll>
  );
}
