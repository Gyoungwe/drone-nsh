import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ResearchParamCardView, ResearchTicketSnapshot } from "../../client/research-plan-types";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { assistantName, palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  basenamePath,
  buildParamCardRows,
  diffReasonLabel,
  isBlindDraftIsolated,
  shortSha,
  ticketKindLabel,
  ticketStatusLabel,
  ticketStatusTone,
  truncateText,
} from "./research-plan-helpers";

export interface ParameterCardViewProps {
  readonly ticket: ResearchTicketSnapshot;
  readonly card: ResearchParamCardView;
  readonly onOpenChildSession?: (ticket: ResearchTicketSnapshot) => void;
  readonly testID?: string;
}

/**
 * CaMeL parameter comparison card (`param_card`): paper vs. local vs. rationale & excerpt pointer,
 * highlighting the frozen `planId + sha256` guarantee that keeps downstream compute `untainted`.
 */
export function ParameterCardView(props: ParameterCardViewProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const isolated = () => isBlindDraftIsolated(props.ticket);
  const frozenRef = () => (isolated() ? undefined : (props.ticket.frozenPlanRef ?? props.card.frozenPlanRef));
  const frozenId = () => frozenRef()?.planId;
  const frozenSha = () => shortSha(frozenRef()?.planSha256);
  const isFrozen = () => !isolated() && Boolean(frozenId() && frozenSha());
  const rows = () => (isolated() ? [] : buildParamCardRows(props.card));

  return (
    <View
      testID={props.testID ?? `param-card-${props.ticket.id}`}
      style={{
        ...surfaceProps("card"),
        borderRadius: RADIUS.panel,
        borderLeftWidth: 3,
        borderLeftColor: isFrozen() ? p().ok : p().warn,
        padding: 12,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
          <UiIcon name="sliders" size={14} color={isFrozen() ? p().ok : p().warn} strokeWidth={1.8} />
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {truncateText(props.ticket.title, 72)}
          </Text>
          <If when={!isolated() && Boolean(props.card.domain || props.card.studyId)}>
            <MetaTag>{truncateText(props.card.domain ?? props.card.studyId, 28)}</MetaTag>
          </If>
          <If when={!isolated()}>
            <MetaTag>{truncateText(props.card.cardId, 28)}</MetaTag>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <If when={!isolated()}>
            <View
              testID={`param-card-freeze-badge-${props.ticket.id}`}
              style={{
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: RADIUS.tag,
                backgroundColor: isFrozen() ? p().okSurface : p().warnSurface,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: "600", color: isFrozen() ? p().ok : p().warn, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {isFrozen()
                  ? `${isZh() ? "已冻结 untainted" : "Frozen untainted"} · ${truncateText(frozenId(), 24)} #${frozenSha()}`
                  : (isZh() ? "待人确认冻结 · 冻结后下游保持 untainted" : "Pending approval · freeze keeps compute untainted")}
              </Text>
            </View>
          </If>
          <If when={!isolated() && Boolean(props.ticket.childSessionId && props.onOpenChildSession)}>
            <V2Button
              testID={`param-card-open-session-${props.ticket.id}`}
              variant="ghost"
              size="xs"
              onPress={() => props.onOpenChildSession?.(props.ticket)}
            >
              {isZh() ? "查看子会话" : "Child Session"}
            </V2Button>
          </If>
        </View>
      </View>

      <If
        when={!isolated()}
        else={
          <Text testID={`param-card-blind-banner-${props.ticket.id}`} style={{ fontSize: 11.5, color: p().info }}>
            {isZh() ? "盲审隔离中 · 完成后揭盲" : "Blind review isolated · revealed on completion"}
          </Text>
        }
      >
        <View style={{ borderTopWidth: 1, borderTopColor: p().border, paddingTop: 8, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 }}>
            <Text style={{ flex: 1.2, minWidth: 0, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "参数" : "Parameter"}</Text>
            <Text style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "论文参数" : "Paper"}</Text>
            <Text style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "本地惯例" : "Local"}</Text>
            <Text style={{ flex: 1.5, minWidth: 0, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "差异理由与原文指针" : "Rationale & Excerpt"}</Text>
          </View>

          <If when={rows().length === 0}>
            <Text style={{ fontSize: 11.5, color: p().inkSubtle, paddingHorizontal: 4 }}>
              {isZh() ? "暂无参数条目" : "No parameter entries"}
            </Text>
          </If>

          <Each of={rows()} key={(row) => row.key}>
            {(row) => (
              <View
                testID={`param-entry-${props.ticket.id}-${row().key}`}
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 8,
                  paddingHorizontal: 6,
                  paddingVertical: 6,
                  borderRadius: RADIUS.tag,
                  backgroundColor: row().differs ? p().surfaceSubtle : p().surface,
                }}
              >
                <View style={{ flex: 1.2, minWidth: 0, gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {row().key}
                  </Text>
                  <Text style={{ fontSize: 11, color: p().primary, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {`${isZh() ? "采纳" : "Use"}: ${row().selectedText}`}
                  </Text>
                </View>
                <Text style={{ flex: 1, minWidth: 0, fontSize: 12, color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 2, textOverflow: "ellipsis" }}>
                  {row().paperText}
                </Text>
                <Text style={{ flex: 1, minWidth: 0, fontSize: 12, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 2, textOverflow: "ellipsis" }}>
                  {row().localText}
                </Text>
                <View style={{ flex: 1.5, minWidth: 0, gap: 2 }}>
                  <If when={Boolean(row().rationale)}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: row().differs ? p().warn : p().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                      {diffReasonLabel(row().rationale, isZh())}
                    </Text>
                  </If>
                  <If when={Boolean(row().excerptText)}>
                    <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {row().excerptText}
                    </Text>
                  </If>
                </View>
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

export interface BlockerDecisionCardProps {
  readonly ticket: ResearchTicketSnapshot;
  readonly onOpenChildSession?: (ticket: ResearchTicketSnapshot) => void;
  readonly testID?: string;
}

/** Escalated 3rd-round blocker adjudication card pinned above the main ticket ledger. */
export function BlockerDecisionCard(props: BlockerDecisionCardProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const isolated = () => isBlindDraftIsolated(props.ticket);
  const reason = () => {
    if (isolated()) {
      return isZh() ? "盲审隔离中 · 完成后揭盲" : "Blind review isolated · revealed on completion";
    }
    const raw =
      props.ticket.blockerReason || props.ticket.retryReason || props.ticket.summary ||
      (isZh() ? "已达返工上限，等待人工裁决。" : "Rework cap reached; awaiting human adjudication.");
    return truncateText(raw, 220);
  };

  return (
    <View
      testID={props.testID ?? `blocker-card-${props.ticket.id}`}
      style={{
        ...surfaceProps("card"),
        borderRadius: RADIUS.panel,
        borderLeftWidth: 3,
        borderLeftColor: p().destructive,
        backgroundColor: p().destructiveSurface,
        padding: 12,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
          <StatusChip tone="err">{isZh() ? "阻塞升级裁决" : "Escalated Blocker"}</StatusChip>
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {`${props.ticket.id} · ${truncateText(props.ticket.title, 72)}`}
          </Text>
          <MetaTag>{`${isZh() ? "返工" : "Rework"} ${props.ticket.reworkRound}/${props.ticket.maxReworkRounds}`}</MetaTag>
        </View>
        <If when={!isolated() && Boolean(props.ticket.childSessionId && props.onOpenChildSession)}>
          <V2Button
            testID={`blocker-open-session-${props.ticket.id}`}
            variant="secondary"
            size="xs"
            onPress={() => props.onOpenChildSession?.(props.ticket)}
          >
            {isZh() ? "打开子会话" : "Open Session"}
          </V2Button>
        </If>
      </View>
      <Text style={{ fontSize: 12, color: p().ink, numberOfLines: 3, textOverflow: "ellipsis" }}>{reason()}</Text>
    </View>
  );
}

export interface ResearchTicketRowProps {
  readonly ticket: ResearchTicketSnapshot;
  readonly selected?: boolean;
  readonly onOpenChildSession?: (ticket: ResearchTicketSnapshot) => void;
  readonly testID?: string;
}

/** High-signal ledger row with status dot, taint/freeze badge, rework counter, sha256 digest & child-session link. */
export function ResearchTicketRow(props: ResearchTicketRowProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const isolated = () => isBlindDraftIsolated(props.ticket);
  const canOpen = () => !isolated() && Boolean(props.ticket.childSessionId && props.onOpenChildSession);
  const frozenRef = () => (isolated() ? undefined : (props.ticket.frozenPlanRef ?? props.ticket.pendingParamCard?.frozenPlanRef));
  const frozenSha = () => shortSha(frozenRef()?.planSha256);
  const visibleArtifacts = () => (isolated() ? [] : props.ticket.artifactDigests.slice(0, 4));
  const extraArtifacts = () => (isolated() ? 0 : Math.max(0, props.ticket.artifactDigests.length - 4));
  const depsSummary = () => {
    const deps = props.ticket.deps;
    if (deps.length <= 6) return deps.join(", ");
    return `${deps.slice(0, 6).join(", ")} +${deps.length - 6}`;
  };
  const statusNote = () => {
    if (isolated()) return "";
    if (props.ticket.status === "invalidated") {
      return props.ticket.invalidatedBy
        ? (isZh() ? `受上游 ${props.ticket.invalidatedBy} 变更波及，待重跑` : `Invalidated by upstream ${props.ticket.invalidatedBy}; rerun required`)
        : (isZh() ? "上游参数或产物变更，待重跑" : "Upstream changed; rerun required");
    }
    return truncateText(props.ticket.blockerReason || props.ticket.retryReason || "", 180);
  };

  const renderContent = () => (
    <View style={{ gap: 6, flex: 1, minWidth: 0 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 }}>
          <StatusChip tone={ticketStatusTone(props.ticket.status)}>{ticketStatusLabel(props.ticket.status, isZh())}</StatusChip>
          <Text style={{ fontSize: 11, fontWeight: "600", color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {props.ticket.id}
          </Text>
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {truncateText(props.ticket.title, 80)}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
          <MetaTag>{ticketKindLabel(props.ticket.kind, isZh())}</MetaTag>
          <If when={Boolean(props.ticket.assigneeBotId)}>
            <MetaTag>{assistantName(props.ticket.assigneeBotId!, isZh())}</MetaTag>
          </If>
          <View
            testID={`ticket-taint-badge-${props.ticket.id}`}
            style={{
              paddingHorizontal: 6,
              paddingVertical: 1,
              borderRadius: RADIUS.tag,
              backgroundColor: props.ticket.tainted ? p().warnSurface : p().okSurface,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: props.ticket.tainted ? p().warn : p().ok }}>
              {props.ticket.tainted
                ? "tainted"
                : frozenRef()
                  ? (frozenSha() ? `untainted (frozen #${frozenSha()})` : "untainted (frozen)")
                  : "untainted"}
            </Text>
          </View>
          <If when={props.ticket.reworkRound > 0 || props.ticket.kind === "question" || props.ticket.kind === "blocker"}>
            <MetaTag>{`${isZh() ? "返工" : "Rework"} ${props.ticket.reworkRound}/${props.ticket.maxReworkRounds}`}</MetaTag>
          </If>
        </View>
      </View>

      <If when={isolated()}>
        <View
          testID={`ticket-blind-banner-${props.ticket.id}`}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.tag, backgroundColor: p().infoSurface }}
        >
          <UiIcon name="layers" size={12} color={p().info} strokeWidth={1.7} />
          <Text style={{ fontSize: 11, color: p().info, fontWeight: "500" }}>
            {isZh() ? "盲审隔离中 · 完成后揭盲" : "Blind review isolated · revealed on completion"}
          </Text>
        </View>
      </If>

      <If when={!isolated() && Boolean(props.ticket.summary)}>
        <Text style={{ fontSize: 12, color: p().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {truncateText(props.ticket.summary, 180)}
        </Text>
      </If>

      <If when={Boolean(statusNote())}>
        <Text
          testID={`ticket-reason-${props.ticket.id}`}
          style={{ fontSize: 11.5, color: props.ticket.status === "blocked" || props.ticket.status === "failed" ? p().destructive : p().warn, numberOfLines: 2, textOverflow: "ellipsis" }}
        >
          {statusNote()}
        </Text>
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
          <Each of={visibleArtifacts()} key={(d) => `${d.path}:${d.sha256}`}>
            {(digest) => {
              const name = truncateText(basenamePath(digest().path), 28);
              const sha = shortSha(digest().sha256);
              return <MetaTag>{sha ? `${name} · ${sha}` : name}</MetaTag>;
            }}
          </Each>
          <If when={extraArtifacts() > 0}>
            <MetaTag>{`+${extraArtifacts()}`}</MetaTag>
          </If>
          <If when={props.ticket.deps.length > 0}>
            <Text style={{ fontSize: 11, color: p().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {`${isZh() ? "依赖" : "Deps"}: ${depsSummary()}`}
            </Text>
          </If>
        </View>
        <If when={canOpen()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text style={{ fontSize: 11, fontWeight: "500", color: p().primary }}>{isZh() ? "进入子会话" : "Open Session"}</Text>
            <UiIcon name="chevron-right" size={12} color={p().primary} strokeWidth={1.8} />
          </View>
        </If>
      </View>
    </View>
  );

  const cardStyle = {
    ...surfaceProps("card"),
    borderRadius: RADIUS.control,
    borderColor: props.selected ? p().primary : p().border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "stretch" as const,
  };

  return (
    <If
      when={canOpen()}
      else={
        <View testID={props.testID ?? `research-ticket-row-${props.ticket.id}`} style={cardStyle}>
          {renderContent()}
        </View>
      }
    >
      <Button
        testID={props.testID ?? `research-ticket-row-${props.ticket.id}`}
        onPress={() => props.onOpenChildSession?.(props.ticket)}
        style={{ ...cardStyle, ...motionTransition("colors", "micro") }}
        hoverStyle={{ backgroundColor: p().surfaceHover }}
      >
        {renderContent()}
      </Button>
    </If>
  );
}
