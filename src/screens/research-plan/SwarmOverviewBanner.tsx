import { Text, View } from "nsh";
import type { ResearchPlanSnapshot } from "../../client";
import { language } from "../../i18n";
import { StatusChip, UiIcon, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { truncateText } from "./research-plan-helpers";
import {
  summarizeSwarmPlan,
  swarmStateLabel,
  type SwarmMemberStatus,
  type SwarmOverallState,
} from "./swarm-strings";

export interface SwarmOverviewBannerProps {
  readonly plan: ResearchPlanSnapshot;
  readonly launcherOpen?: boolean;
  readonly onLaunchSwarm?: () => void;
  readonly testID?: string;
}

function overallTone(state: SwarmOverallState): StatusTone {
  if (state === "completed") return "ok";
  if (state === "blocked") return "err";
  if (state === "awaiting_confirmation") return "warn";
  return "working";
}

function memberDotColor(status: SwarmMemberStatus): string {
  const p = palette();
  if (status === "running") return p.primary;
  if (status === "attention") return p.warn;
  if (status === "done") return p.ok;
  return p.idle;
}

/**
 * Orca-style high-signal Swarm overview strip for `ResearchPlanPanel`:
 * goal title + overall status badge, segmented progress bar (done / in-progress /
 * awaiting confirmation / blocked), deduplicated bot roster capsules, and a
 * quick "Launch New Swarm" action.
 */
const EMPTY_SUMMARY = {
  state: "running" as const,
  total: 0,
  done: 0,
  inProgress: 0,
  awaitingConfirmation: 0,
  blocked: 0,
  invalidated: 0,
  ephemeralCount: 0,
  boardPostCount: 0,
  members: [],
};

export function SwarmOverviewBanner(props: SwarmOverviewBannerProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const summary = () => (props.plan ? summarizeSwarmPlan(props.plan, isZh()) : EMPTY_SUMMARY);

  return (
    <View
      testID={props.testID ?? "swarm-overview-banner"}
      style={{
        ...surfaceProps("card"),
        borderRadius: RADIUS.panel,
        paddingHorizontal: 14,
        paddingVertical: 11,
        gap: 9,
      }}
    >
      {/* Top row: Swarm goal + status badge + Launch button */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0, flexWrap: "wrap" }}>
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: RADIUS.tag,
              backgroundColor: p().surfaceSubtle,
              borderWidth: 1,
              borderColor: p().border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <UiIcon name="sparkles" size={13} color={p().primary} strokeWidth={1.8} />
          </View>
          <View style={{ gap: 1, flexShrink: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 11, color: p().inkSubtle }}>
              {isZh() ? "Swarm 协同目标" : "Swarm Goal"}
            </Text>
            <Text
              testID="swarm-overview-title"
              style={{
                fontSize: 14,
                fontWeight: "600",
                color: p().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {truncateText(props.plan?.title, 76)}
            </Text>
          </View>
          <StatusChip testID="swarm-overview-status" tone={overallTone(summary().state)}>
            {swarmStateLabel(summary().state, isZh())}
          </StatusChip>
        </View>

        <If when={Boolean(props.onLaunchSwarm)}>
          <V2Button
            testID="swarm-overview-launch-btn"
            variant={props.launcherOpen ? "primary" : "secondary"}
            size="xs"
            onPress={() => props.onLaunchSwarm?.()}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <UiIcon
                name={props.launcherOpen ? "x" : "plus"}
                size={12}
                color={props.launcherOpen ? p().primaryForeground : p().ink}
                strokeWidth={1.8}
              />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "500",
                  color: props.launcherOpen ? p().primaryForeground : p().ink,
                }}
              >
                {props.launcherOpen
                  ? (isZh() ? "收起发起面板" : "Close Launcher")
                  : (isZh() ? "发起新 Swarm" : "Launch New Swarm")}
              </Text>
            </View>
          </V2Button>
        </If>
      </View>

      {/* Segmented progress bar + tabular counts */}
      <View style={{ gap: 5 }}>
        <View
          testID="swarm-overview-progress-bar"
          style={{
            flexDirection: "row",
            height: 6,
            borderRadius: RADIUS.pill,
            backgroundColor: p().surfaceSubtle,
            overflow: "hidden",
            gap: 1,
          }}
        >
          <If when={summary().done > 0}>
            <View
              testID="swarm-progress-seg-done"
              style={{
                height: 6,
                flexGrow: summary().done,
                flexShrink: 1,
                flexBasis: 0,
                minWidth: 4,
                backgroundColor: p().ok,
              }}
            />
          </If>
          <If when={summary().inProgress > 0}>
            <View
              testID="swarm-progress-seg-in-progress"
              style={{
                height: 6,
                flexGrow: summary().inProgress,
                flexShrink: 1,
                flexBasis: 0,
                minWidth: 4,
                backgroundColor: p().primary,
              }}
            />
          </If>
          <If when={summary().awaitingConfirmation > 0}>
            <View
              testID="swarm-progress-seg-awaiting"
              style={{
                height: 6,
                flexGrow: summary().awaitingConfirmation,
                flexShrink: 1,
                flexBasis: 0,
                minWidth: 4,
                backgroundColor: p().warn,
              }}
            />
          </If>
          <If when={summary().blocked > 0}>
            <View
              testID="swarm-progress-seg-blocked"
              style={{
                height: 6,
                flexGrow: summary().blocked,
                flexShrink: 1,
                flexBasis: 0,
                minWidth: 4,
                backgroundColor: p().destructive,
              }}
            />
          </If>
          <If when={summary().invalidated > 0}>
            <View
              testID="swarm-progress-seg-invalidated"
              style={{
                height: 6,
                flexGrow: summary().invalidated,
                flexShrink: 1,
                flexBasis: 0,
                minWidth: 4,
                backgroundColor: p().idle,
              }}
            />
          </If>
        </View>

        <View
          testID="swarm-overview-counts"
          style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <Text style={{ fontSize: 11, color: p().ok, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {`${isZh() ? "已完成" : "Done"} ${summary().done}`}
            </Text>
            <Text style={{ fontSize: 11, color: p().primary, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {`${isZh() ? "进行中" : "In Progress"} ${summary().inProgress}`}
            </Text>
            <Text style={{ fontSize: 11, color: p().warn, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {`${isZh() ? "待确认" : "Awaiting"} ${summary().awaitingConfirmation}`}
            </Text>
            <Text style={{ fontSize: 11, color: summary().blocked > 0 ? p().destructive : p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {`${isZh() ? "阻塞" : "Blocked"} ${summary().blocked}`}
            </Text>
            <If when={summary().invalidated > 0}>
              <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${isZh() ? "已失效" : "Invalidated"} ${summary().invalidated}`}
              </Text>
            </If>
          </View>

          <Text style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {`${summary().done}/${summary().total} ${isZh() ? "工单" : "tickets"}`}
          </Text>
        </View>
      </View>

      {/* Deduplicated collaborating bot capsules */}
      <If when={summary().members.length > 0}>
        <View
          testID="swarm-overview-members"
          style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}
        >
          <Text style={{ fontSize: 11, color: p().inkSubtle }}>
            {isZh() ? "协同成员" : "Members"}
          </Text>
          <Each of={summary().members} key={(m) => m.id}>
            {(member) => (
              <View
                testID={`swarm-member-${member().id}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: RADIUS.pill,
                  backgroundColor: p().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: p().border,
                }}
              >
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: RADIUS.pill,
                    backgroundColor: memberDotColor(member().status),
                  }}
                />
                <Text style={{ fontSize: 11, fontWeight: "500", color: p().ink }}>
                  {member().label}
                </Text>
                <If when={member().ephemeral}>
                  <Text style={{ fontSize: 10, fontWeight: "600", color: p().info }}>
                    {isZh() ? "临时蜂" : "Temp"}
                  </Text>
                </If>
                <If when={member().totalCount > 0}>
                  <Text style={{ fontSize: 10, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {String(member().totalCount)}
                  </Text>
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
