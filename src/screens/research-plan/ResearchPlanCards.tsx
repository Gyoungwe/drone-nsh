import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ResearchParamCardView, ResearchTicketSnapshot } from "../../client/research-plan-types";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { assistantName, palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  basenamePath,
  diffReasonLabel,
  formatExcerptPointer,
  formatParamValue,
  shortSha,
  ticketKindLabel,
  ticketStatusLabel,
  ticketStatusTone,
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
  const frozenId = () => props.ticket.frozenPlanRef?.planId ?? props.card.frozenPlanId;
  const frozenSha = () => props.ticket.frozenPlanRef?.planSha256 ?? props.card.frozenPlanSha256;
  const isFrozen = () => Boolean(frozenId() && frozenSha());

  return (
    <View
      testID={props.testID ?? `param-card-${props.ticket.ticketId}`}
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
          <UiIcon name="sliders" size={14} color={isFrozen() ? p().ok : p().warn} strokeWidth={1.8} />
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink }}>{props.ticket.title}</Text>
          <MetaTag>{props.card.domain}</MetaTag>
          <MetaTag>{props.card.cardId}</MetaTag>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            testID={`param-card-freeze-badge-${props.ticket.ticketId}`}
            style={{
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: RADIUS.tag,
              backgroundColor: isFrozen() ? p().okSurface : p().warnSurface,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "600", color: isFrozen() ? p().ok : p().warn, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {isFrozen()
                ? `${isZh() ? "已冻结 untainted" : "Frozen untainted"} · ${frozenId()} #${shortSha(frozenSha())}`
                : (isZh() ? "待人确认冻结 · 冻结后下游保持 untainted" : "Pending approval · freeze keeps compute untainted")}
            </Text>
          </View>
          <If when={Boolean(props.ticket.childSessionId && props.onOpenChildSession)}>
            <V2Button
              testID={`param-card-open-session-${props.ticket.ticketId}`}
              variant="ghost"
              size="xs"
              onPress={() => props.onOpenChildSession?.(props.ticket)}
            >
              {isZh() ? "查看子会话" : "Child Session"}
            </V2Button>
          </If>
        </View>
      </View>

      <View style={{ borderTopWidth: 1, borderTopColor: p().border, paddingTop: 8, gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 }}>
          <Text style={{ flex: 1.2, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "参数" : "Parameter"}</Text>
          <Text style={{ flex: 1, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "论文参数" : "Paper"}</Text>
          <Text style={{ flex: 1, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "本地惯例" : "Local"}</Text>
          <Text style={{ flex: 1.5, fontSize: 11, fontWeight: "600", color: p().inkSubtle }}>{isZh() ? "差异理由与原文指针" : "Rationale & Excerpt"}</Text>
        </View>

        <Each of={props.card.parameters} key={(entry) => entry.name}>
          {(entry) => {
            const differs = () =>
              entry().localConventionValue !== undefined &&
              formatParamValue(entry().paperValue) !== formatParamValue(entry().localConventionValue);
            return (
              <View
                testID={`param-entry-${props.ticket.ticketId}-${entry().name}`}
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 8,
                  paddingHorizontal: 6,
                  paddingVertical: 6,
                  borderRadius: RADIUS.tag,
                  backgroundColor: differs() ? p().surfaceSubtle : p().surface,
                }}
              >
                <View style={{ flex: 1.2, gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink }}>{entry().name}</Text>
                  <Text style={{ fontSize: 11, color: p().primary, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`${isZh() ? "采纳" : "Use"}: ${formatParamValue(entry().selectedValue)}`}
                  </Text>
                </View>
                <Text style={{ flex: 1, fontSize: 12, color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {formatParamValue(entry().paperValue)}
                </Text>
                <Text style={{ flex: 1, fontSize: 12, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {formatParamValue(entry().localConventionValue)}
                </Text>
                <View style={{ flex: 1.5, gap: 2 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: differs() ? p().warn : p().inkMuted }}>
                    {diffReasonLabel(entry().diffReasonCode, isZh())}
                    {entry().diffRationale ? ` · ${entry().diffRationale}` : ""}
                  </Text>
                  <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {formatExcerptPointer(entry().excerpt)}
                  </Text>
                </View>
              </View>
            );
          }}
        </Each>
      </View>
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
  const reason = () =>
    props.ticket.blockerReason || props.ticket.retryReason || props.ticket.summary ||
    (isZh() ? "已达返工上限，等待人工裁决。" : "Rework cap reached; awaiting human adjudication.");

  return (
    <View
      testID={props.testID ?? `blocker-card-${props.ticket.ticketId}`}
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
          <StatusChip tone="err">{isZh() ? "阻塞升级裁决" : "Escalated Blocker"}</StatusChip>
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink }}>
            {`${props.ticket.ticketId} · ${props.ticket.title}`}
          </Text>
          <MetaTag>{`${isZh() ? "返工" : "Rework"} ${props.ticket.reworkRound}/${props.ticket.maxReworkRounds}`}</MetaTag>
        </View>
        <If when={Boolean(props.ticket.childSessionId && props.onOpenChildSession)}>
          <V2Button
            testID={`blocker-open-session-${props.ticket.ticketId}`}
            variant="secondary"
            size="xs"
            onPress={() => props.onOpenChildSession?.(props.ticket)}
          >
            {isZh() ? "打开子会话" : "Open Session"}
          </V2Button>
        </If>
      </View>
      <Text style={{ fontSize: 12, color: p().ink }}>{reason()}</Text>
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
  const isBlindIsolated = () => props.ticket.kind === "blind_review" && props.ticket.blindVisibility === "isolated";
  const canOpen = () => Boolean(props.ticket.childSessionId && props.onOpenChildSession);
  const statusNote = () => {
    if (props.ticket.status === "invalidated") {
      return props.ticket.invalidatedBy
        ? (isZh() ? `受上游 ${props.ticket.invalidatedBy} 变更波及，待重跑` : `Invalidated by upstream ${props.ticket.invalidatedBy}; rerun required`)
        : (isZh() ? "上游参数或产物变更，待重跑" : "Upstream changed; rerun required");
    }
    return props.ticket.blockerReason || props.ticket.retryReason || "";
  };

  return (
    <Button
      testID={props.testID ?? `research-ticket-row-${props.ticket.ticketId}`}
      disabled={!canOpen()}
      onPress={() => { if (canOpen()) props.onOpenChildSession?.(props.ticket); }}
      style={{
        ...surfaceProps("card"),
        borderRadius: RADIUS.control,
        borderColor: props.selected ? p().primary : p().border,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 6,
        alignItems: "stretch",
        ...motionTransition("colors", "micro"),
      }}
      hoverStyle={canOpen() ? { backgroundColor: p().surfaceHover } : undefined}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <StatusChip tone={ticketStatusTone(props.ticket.status)}>{ticketStatusLabel(props.ticket.status, isZh())}</StatusChip>
          <Text style={{ fontSize: 11, fontWeight: "600", color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {props.ticket.ticketId}
          </Text>
          <Text style={{ fontSize: 13, fontWeight: "600", color: p().ink }}>{props.ticket.title}</Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
          <MetaTag>{ticketKindLabel(props.ticket.kind, isZh())}</MetaTag>
          <If when={Boolean(props.ticket.botId)}>
            <MetaTag>{assistantName(props.ticket.botId!, isZh())}</MetaTag>
          </If>
          <View
            testID={`ticket-taint-badge-${props.ticket.ticketId}`}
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
                : props.ticket.frozenPlanRef
                  ? `untainted (frozen #${shortSha(props.ticket.frozenPlanRef.planSha256)})`
                  : "untainted"}
            </Text>
          </View>
          <If when={props.ticket.reworkRound > 0 || props.ticket.kind === "question" || props.ticket.kind === "blocker"}>
            <MetaTag>{`${isZh() ? "返工" : "Rework"} ${props.ticket.reworkRound}/${props.ticket.maxReworkRounds}`}</MetaTag>
          </If>
        </View>
      </View>

      <If when={isBlindIsolated()}>
        <View
          testID={`ticket-blind-banner-${props.ticket.ticketId}`}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.tag, backgroundColor: p().infoSurface }}
        >
          <UiIcon name="layers" size={12} color={p().info} strokeWidth={1.7} />
          <Text style={{ fontSize: 11, color: p().info, fontWeight: "500" }}>
            {isZh() ? "盲审隔离中 · 提交后揭盲" : "Blind review isolated · revealed on submit"}
          </Text>
        </View>
      </If>

      <If when={!isBlindIsolated() && Boolean(props.ticket.summary)}>
        <Text style={{ fontSize: 12, color: p().inkMuted }}>{props.ticket.summary}</Text>
      </If>

      <If when={Boolean(statusNote())}>
        <Text
          testID={`ticket-reason-${props.ticket.ticketId}`}
          style={{ fontSize: 11.5, color: props.ticket.status === "blocked" || props.ticket.status === "failed" ? p().destructive : p().warn }}
        >
          {statusNote()}
        </Text>
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap", flex: 1 }}>
          <Each of={props.ticket.artifactDigests} key={(d) => `${d.path}:${d.sha256}`}>
            {(digest) => <MetaTag>{`${basenamePath(digest().path)} · ${shortSha(digest().sha256)}`}</MetaTag>}
          </Each>
          <If when={props.ticket.deps.length > 0}>
            <Text style={{ fontSize: 11, color: p().inkSubtle }}>
              {`${isZh() ? "依赖" : "Deps"}: ${props.ticket.deps.join(", ")}`}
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
    </Button>
  );
}
