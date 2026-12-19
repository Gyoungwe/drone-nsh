import { Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  ResearchPlanSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { StatusChip } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { MemberCapsule } from "./MemberCapsule";
import { BlockerDecisionCard, ParameterCardView } from "./ResearchPlanCards";
import { ResearchPlanCompletedSection } from "./ResearchPlanCompletedSection";
import { isBlindDraftIsolated, truncateText } from "./research-plan-helpers";
import { goalHeadline, normalizeMemberId, stepSubtitle } from "./research-plan-receipts";

/** Below this measured width (pt) a running step stacks its title above its chips. */
export const OVERVIEW_NARROW_WIDTH = 800;

export interface ResearchPlanOverviewSectionProps {
  readonly plan: ResearchPlanSnapshot;
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly members: readonly ResearchSwarmMemberSnapshot[];
  readonly compact?: boolean;
  readonly onOpenChildSession: (ticket: ResearchTicketSnapshot) => void;
}

/** Unfinished steps: everything except done and superseded ones. */
export function isRunningStep(ticket: ResearchTicketSnapshot): boolean {
  return ticket.status !== "done" && ticket.status !== "invalidated";
}

export function isInReviewStep(ticket: ResearchTicketSnapshot): boolean {
  return ticket.kind === "blind_review" || ticket.reworkRound > 0 || ticket.kind === "question";
}

/**
 * Open 270° arc for a step in motion (one quarter left clear), filled red ring when it needs a
 * human; the completed section below uses a closed ring with a check.
 */
function StepArc(props: { readonly alert: boolean }) {
  const p = () => palette();
  return (
    <View
      testID={props.alert ? "step-arc-alert" : "step-arc-running"}
      style={{
        width: 16,
        height: 16,
        marginTop: 2,
        borderRadius: RADIUS.pill,
        borderWidth: 2,
        borderColor: props.alert ? p().destructive : p().primary,
        borderTopColor: props.alert ? p().destructive : "transparent",
        backgroundColor: props.alert ? p().destructiveSurface : "transparent",
        flexShrink: 0,
      }}
    />
  );
}

export function ResearchPlanOverviewSection(props: ResearchPlanOverviewSectionProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const measuredNarrow = signal<boolean | null>(null);
  const narrow = () => props.compact === true || measuredNarrow() === true;

  const posts = () => props.plan.boardPosts ?? [];
  const runningTickets = () => props.tickets.filter(isRunningStep);
  const doneCount = () => props.tickets.filter((t) => t.status === "done").length;
  const inReviewCount = () => runningTickets().filter(isInReviewStep).length;
  const workingMembersCount = () => props.members.filter((m) => m.status === "working").length;

  const pinnedParamCards = () =>
    props.tickets.filter((t) => !isBlindDraftIsolated(t) && Boolean(t.pendingParamCard) && t.status !== "done");
  const pinnedBlockers = () =>
    props.tickets.filter((t) => !isBlindDraftIsolated(t) && (t.kind === "blocker" || t.status === "blocked"));

  const isAlert = (ticket: ResearchTicketSnapshot): boolean => {
    if (ticket.status === "blocked" || ticket.status === "failed") return true;
    const owner = normalizeMemberId(ticket.assigneeBotId);
    return Boolean(owner) && props.members.some((m) => normalizeMemberId(m.memberId) === owner && m.status === "failed");
  };

  const goalSubtitle = () => {
    const total = props.tickets.length;
    const active = runningTickets().length;
    if (isZh()) return `共 ${total} 项步骤 · ${doneCount()} 项已完成${active > 0 ? ` · ${active} 项正在推进` : ""}`;
    return `${doneCount()} of ${total} steps completed${active > 0 ? ` · ${active} active` : ""}`;
  };

  const subtitleFor = (ticket: ResearchTicketSnapshot): string => {
    if (isBlindDraftIsolated(ticket)) {
      return isZh() ? "独立核验进行中，全部完成后自动公开结果。" : "Independent verification in progress; revealed upon completion.";
    }
    return truncateText(stepSubtitle(ticket, posts(), props.members) ?? (isZh() ? "正在执行当前步骤…" : "Working on this step…"), 180);
  };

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
      <View
        testID="swarm-overview-banner"
        style={{ ...surfaceProps("card"), borderRadius: RADIUS.panel, paddingHorizontal: 16, paddingVertical: 14, gap: 4 }}
      >
        <Text style={{ fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "任务目标" : "GOAL"}</Text>
        <Text testID="swarm-overview-goal" style={{ fontSize: 14.5, fontWeight: "700", color: p().ink, lineHeight: 21 }}>
          {goalHeadline(props.plan.title, posts(), props.members)}
        </Text>
        <Text style={{ fontSize: 12, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{goalSubtitle()}</Text>
      </View>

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

      <View testID="research-plan-ticket-list" style={{ ...surfaceProps("card"), borderRadius: RADIUS.panel, overflow: "hidden" }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 16,
            paddingVertical: 11,
          }}
        >
          <StepArc alert={false} />
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: p().ink }}>{isZh() ? "进行中" : "In progress"}</Text>
          <Text style={{ fontSize: 12, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {String(runningTickets().length)}
          </Text>
        </View>

        <If
          when={runningTickets().length > 0}
          else={
            <View style={{ paddingHorizontal: 16, paddingVertical: 18, alignItems: "center" }}>
              <Text style={{ fontSize: 12, color: p().inkSubtle }}>
                {isZh() ? "当前所有步骤均已执行完毕" : "All steps have completed"}
              </Text>
            </View>
          }
        >
          <Each of={runningTickets()} key={(t) => t.id}>
            {(ticket) => {
              const isolated = () => isBlindDraftIsolated(ticket());
              const canOpen = () => !isolated() && Boolean(ticket().childSessionId);
              const alert = () => isAlert(ticket());

              const rowBody = () => (
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 11, flex: 1, minWidth: 0 }}>
                  <StepArc alert={alert()} />
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View
                      testID={`research-ticket-head-${ticket().id}`}
                      style={{
                        flexDirection: narrow() ? "column" : "row",
                        alignItems: narrow() ? "flex-start" : "center",
                        justifyContent: "space-between",
                        gap: narrow() ? 6 : 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13.5,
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
                            <Text style={{ fontSize: 11, fontWeight: "500", color: p().info }}>{isZh() ? "核验中" : "In review"}</Text>
                          </View>
                        </If>
                        <MemberCapsule memberId={ticket().assigneeBotId} />
                      </View>
                    </View>
                    <Text
                      testID={`research-ticket-subtitle-${ticket().id}`}
                      style={{ fontSize: 12, color: p().inkMuted, lineHeight: 18, numberOfLines: 2, textOverflow: "ellipsis", textAlign: "left" }}
                    >
                      {subtitleFor(ticket())}
                    </Text>
                  </View>
                </View>
              );

              const rowStyle = {
                paddingHorizontal: 16,
                paddingVertical: 12,
                borderTopWidth: 1,
                borderTopColor: p().border,
                alignItems: "stretch" as const,
              };

              return (
                <If
                  when={canOpen()}
                  else={
                    <View testID={`research-ticket-row-${ticket().id}`} style={rowStyle}>
                      {rowBody()}
                    </View>
                  }
                >
                  <Button
                    testID={`research-ticket-row-${ticket().id}`}
                    accessibilityLabel={isZh() ? `打开「${ticket().title}」的对话` : `Open conversation for ${ticket().title}`}
                    onPress={() => props.onOpenChildSession(ticket())}
                    style={{ ...rowStyle, ...motionTransition("colors", "micro") }}
                    hoverStyle={{ backgroundColor: p().surfaceHover }}
                    activeStyle={{ backgroundColor: p().surfaceSubtle }}
                  >
                    {rowBody()}
                  </Button>
                </If>
              );
            }}
          </Each>
        </If>
      </View>

      <ResearchPlanCompletedSection
        tickets={props.tickets}
        inReviewCount={inReviewCount()}
        workingMembersCount={workingMembersCount()}
      />
    </Scroll>
  );
}
