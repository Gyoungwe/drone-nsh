import { Text, View } from "nsh";
import type { DroneClient, ResearchPlanSnapshot } from "../../client";
import { reconcilePlanDisplayStatus } from "../../client/research-swarm-normalize";
import { language } from "../../i18n";
import { BloubInsectAvatar, InsetScrollArea, StatusChip, UiIcon, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ResearchPlanPanel } from "../research-plan/ResearchPlanPanel";
import { SwarmQuickLaunchCard } from "../research-plan/SwarmQuickLaunchCard";
import {
  isActiveSwarmPlan,
  isPlanAwaitingConfirmation,
  summarizeSwarmPlan,
  swarmStateLabel,
} from "../research-plan/swarm-strings";
import { pickPreferredPlanForScope } from "../research-plan/swarm-project-scope";
import { createResearchPlanSync } from "../research-plan/use-research-plan-sync";
import { shellStr } from "./strings";

export interface InspectorSwarmBadgeSummary {
  readonly hasPlan: boolean;
  readonly activePlan: ResearchPlanSnapshot | null;
  readonly isLive: boolean;
  readonly badgeCount: number | undefined;
  readonly tone: StatusTone;
  readonly statusText: string;
  readonly progressText: string;
}

/**
 * Computes the right-inspector "蜂群 / Swarm" tab live badge & compact status header.
 * Defensively avoids reporting "running" when all ephemeral members are already terminal
 * and zero tickets are actively running/claimed/blocked.
 */
export function summarizeInspectorSwarmBadge(
  plans: readonly ResearchPlanSnapshot[],
  isZh: boolean,
  opts?: {
    readonly selectedPlanId?: string | null;
    readonly activeSessionId?: string | null;
    readonly strictSessionScope?: boolean;
    readonly sessionLinkedPlanIds?: readonly string[];
    readonly sessionHasSwarmActivity?: boolean;
  },
): InspectorSwarmBadgeSummary {
  const activePlan =
    opts?.selectedPlanId || opts?.activeSessionId || opts?.strictSessionScope
      ? pickPreferredPlanForScope(plans, {
          selectedPlanId: opts.selectedPlanId,
          activeSessionId: opts.activeSessionId,
          strictSessionScope: opts.strictSessionScope,
          sessionLinkedPlanIds: opts.sessionLinkedPlanIds,
          sessionHasSwarmActivity: opts.sessionHasSwarmActivity,
        })
      : (plans.find(isActiveSwarmPlan) ?? plans[0] ?? null);
  if (!activePlan) {
    return {
      hasPlan: false,
      activePlan: null,
      isLive: false,
      badgeCount: undefined,
      tone: "idle",
      statusText: isZh ? "待命" : "Idle",
      progressText: "",
    };
  }

  const reconciled = reconcilePlanDisplayStatus(activePlan);
  const viewPlan = reconciled.plan;
  const summary = summarizeSwarmPlan(viewPlan, isZh);
  const members = viewPlan.members ?? [];
  const workingMembers = members.filter((m) => m.status === "working").length;
  const activeTickets = viewPlan.tickets.filter(
    (t) =>
      t.status === "running" ||
      t.status === "claimed" ||
      isPlanAwaitingConfirmation(t),
  ).length;

  const live =
    isActiveSwarmPlan(viewPlan) &&
    (summary.state === "running" || summary.state === "awaiting_confirmation") &&
    (workingMembers > 0 || activeTickets > 0 || summary.inProgress > 0 || summary.awaitingConfirmation > 0);
  const remaining = Math.max(0, summary.total - summary.done - summary.invalidated);
  const badgeCount = live
    ? workingMembers > 0
      ? workingMembers
      : activeTickets > 0
        ? activeTickets
        : Math.max(1, remaining)
    : undefined;

  const tone: StatusTone =
    summary.state === "blocked"
      ? "err"
      : summary.state === "awaiting_confirmation"
        ? "warn"
        : summary.state === "completed"
          ? "ok"
          : summary.state === "settled"
            ? "idle"
            : live
              ? "working"
              : "idle";

  const progressText =
    live && workingMembers > 0 && summary.total > 0
      ? `${workingMembers} ${isZh ? "运行" : "active"} · ${summary.done}/${summary.total}`
      : live && workingMembers > 0
        ? `${workingMembers} ${isZh ? "成员运行中" : "active"}`
        : summary.total > 0
          ? `${summary.done}/${summary.total}`
          : "";

  return {
    hasPlan: true,
    activePlan: viewPlan,
    isLive: live,
    badgeCount,
    tone,
    statusText: swarmStateLabel(summary.state, isZh),
    progressText,
  };
}

export function createInspectorSwarmTracker(opts: {
  readonly getClient: () => DroneClient | undefined;
  readonly getProjectDir: () => string | undefined;
  readonly getSessionId?: () => string | undefined;
  readonly getActive: () => boolean;
}) {
  const sync = createResearchPlanSync({
    getClient: () => opts.getClient()!,
    getProjectDir: opts.getProjectDir,
    getSessionId: opts.getSessionId,
    getStrictSessionScope: () => Boolean(opts.getSessionId?.()),
    getActive: () => Boolean(opts.getClient()) && opts.getActive(),
  });

  return {
    plans: sync.plans,
    selectedPlanId: sync.selectedPlanId,
    badge: () => {
      const sid = opts.getSessionId?.();
      const resolved = sync.activePlan();
      return summarizeInspectorSwarmBadge(resolved ? [resolved] : [], language() === "zh", {
        selectedPlanId: resolved?.planId ?? null,
        activeSessionId: sid,
        strictSessionScope: Boolean(sid),
      });
    },
  };
}

export interface InspectorSwarmTabProps {
  readonly client?: DroneClient;
  readonly projectDir?: string;
  readonly sessionId?: string;
  readonly badge?: InspectorSwarmBadgeSummary;
  readonly selectedPlanId?: string | null;
  readonly onSelectPlanId?: (planId: string | null) => void;
  readonly onExpandSwarmSplit?: () => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
  readonly testID?: string;
}

/**
 * Right Inspector "蜂群 / Swarm" tab:
 * Compact live status bar with one-click "分屏展开" split-board action above a
 * zero-duplication compact `<ResearchPlanPanel compact={true} />`.
 */
export function InspectorSwarmTab(props: InspectorSwarmTabProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const badge = (): InspectorSwarmBadgeSummary =>
    props.badge ?? summarizeInspectorSwarmBadge([], isZh());
  const activeMembers = () => {
    const members = badge().activePlan?.members ?? [];
    const working = members.filter((m) => m.status === "working" || m.status === "waiting");
    return (working.length > 0 ? working : members).slice(0, 3);
  };

  return (
    <View testID={props.testID ?? "inspector-swarm-tab"} style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <View
        testID="inspector-swarm-header"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingBottom: 8,
          borderBottomWidth: 1,
          borderBottomColor: p().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
          <If when={badge().isLive}>
            <View
              testID="inspector-swarm-live-dot"
              style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: p().ok, flexShrink: 0 }}
            />
          </If>
          <StatusChip testID="inspector-swarm-status-chip" tone={badge().tone}>
            {badge().statusText}
          </StatusChip>
          <If when={activeMembers().length > 0}>
            <View
              testID="inspector-swarm-member-avatars"
              style={{ flexDirection: "row", alignItems: "center", flexShrink: 0 }}
            >
              <Each of={activeMembers()} key={(m) => m.memberId}>
                {(member, idx) => (
                  <View
                    style={{
                      marginLeft: idx() === 0 ? 0 : -6,
                      borderWidth: 1.5,
                      borderColor: p().canvas,
                      borderRadius: RADIUS.pill,
                      backgroundColor: p().canvas,
                    }}
                  >
                    <BloubInsectAvatar
                      id={member().presetBotId ?? member().memberId}
                      size={22}
                      liveEyes={false}
                      accessibilityLabel={member().displayName ?? member().memberId}
                      tooltipLabel={member().displayName ?? member().memberId}
                    />
                  </View>
                )}
              </Each>
            </View>
          </If>
          <If when={Boolean(badge().progressText)}>
            <Text
              testID="inspector-swarm-progress"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: p().inkMuted,
                fontVariant: [...TYPOGRAPHY.tabularNums],
                numberOfLines: 1,
                textOverflow: "ellipsis",
                flexShrink: 1,
              }}
            >
              {badge().progressText}
            </Text>
          </If>
          <If when={!badge().hasPlan}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: p().inkSubtle,
                numberOfLines: 1,
                textOverflow: "ellipsis",
                flexShrink: 1,
              }}
            >
              {shellStr("inspector.swarmTitle")}
            </Text>
          </If>
        </View>

        <V2Button
          testID="inspector-swarm-expand-split"
          variant="ghost"
          size="xs"
          disabled={!props.onExpandSwarmSplit}
          accessibilityLabel={shellStr("inspector.swarmExpandSplitA11y")}
          onPress={() => props.onExpandSwarmSplit?.()}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <UiIcon name="external-link" size={12} color={p().inkMuted} strokeWidth={1.7} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: p().inkMuted }}>
              {shellStr("inspector.swarmExpandSplit")}
            </Text>
          </View>
        </V2Button>
      </View>

      <If
        when={Boolean(props.client)}
        else={
          <InsetScrollArea contentStyle={{ paddingBottom: 12 }}>
            <SwarmQuickLaunchCard
              testID="inspector-swarm-fallback-launcher"
              compact={true}
              onLaunchSwarm={props.onLaunchSwarm}
            />
          </InsetScrollArea>
        }
      >
        <ResearchPlanPanel
          testID="inspector-swarm-plan-panel"
          client={props.client!}
          projectDir={props.projectDir}
          sessionId={props.sessionId}
          compact={true}
          selectedPlanId={props.selectedPlanId}
          onSelectPlanId={props.onSelectPlanId}
          onLaunchSwarm={props.onLaunchSwarm}
        />
      </If>
    </View>
  );
}
