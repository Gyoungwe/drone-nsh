import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import {
  listResearchPlans,
  parseResearchPlanUpdatedEvent,
  type DroneClient,
  type ResearchPlanSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { UiIcon } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  matchesProjectDir,
  mergePlanUpdate,
  reconcilePlanRefresh,
  truncateText,
} from "../research-plan/research-plan-helpers";
import { isActiveSwarmPlan, summarizeSwarmPlan } from "../research-plan/swarm-strings";

export interface ActiveSwarmPillProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly active?: boolean;
  readonly dockOpen?: boolean;
  readonly onToggleSideDock?: () => void;
  readonly onOpenResearchPlan?: () => void;
  readonly testID?: string;
}

/**
 * Compact single-line Swarm jump pill rendered above the conversation workspace
 * only when at least one active/blocked/awaiting-confirmation research plan
 * exists for the current project. Zero DOM / zero height when no plan is active.
 */
export function ActiveSwarmPill(props: ActiveSwarmPillProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const plans = signal<ResearchPlanSnapshot[]>([]);
  let loadEpoch = 0;

  effect(() => {
    if (props.active === false) {
      loadEpoch += 1;
      plans.set([]);
      return;
    }
    const client = props.client;
    const activeProjectDir = props.projectDir;
    let alive = true;
    let needsReconnectRefresh = false;
    let inFlightLivePlanIds = new Set<string>();

    const refresh = async () => {
      const fetchEpoch = ++loadEpoch;
      const liveDuringFetch = new Set<string>();
      inFlightLivePlanIds = liveDuringFetch;
      try {
        const trimmedDir = activeProjectDir?.trim();
        const listed = await listResearchPlans(
          client,
          trimmedDir ? { projectDir: trimmedDir } : undefined,
        );
        if (!alive || fetchEpoch !== loadEpoch) return;
        const scoped = listed.filter((item) => matchesProjectDir(item.projectDir, activeProjectDir));
        plans.set(reconcilePlanRefresh(plans(), scoped, liveDuringFetch));
      } catch {
        if (alive && fetchEpoch === loadEpoch) {
          needsReconnectRefresh = true;
        }
      }
    };

    plans.set([]);
    void refresh();

    const unsubscribe = client.events.subscribe((event) => {
      if (!alive) return;
      const parsed = parseResearchPlanUpdatedEvent(event);
      if (parsed) {
        const incoming = parsed.plan;
        const tracked = plans().some((item) => item.planId === incoming.planId);
        if (!tracked && !matchesProjectDir(incoming.projectDir, activeProjectDir)) {
          return;
        }
        inFlightLivePlanIds.add(incoming.planId);
        plans.update((prev) => mergePlanUpdate(prev, incoming));
        return;
      }
      if (event.type === "connection_state") {
        if (event.state === "disconnected" || event.state === "connecting") {
          needsReconnectRefresh = true;
        } else if (event.state === "connected" && needsReconnectRefresh) {
          needsReconnectRefresh = false;
          void refresh();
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

  const activePlans = () => plans().filter(isActiveSwarmPlan);
  const primaryPlan = (): ResearchPlanSnapshot | null => {
    const list = activePlans();
    if (list.length === 0) return null;
    // Prioritize plans with blocked or awaiting-confirmation attention states
    const attention = list.find((plan) => {
      const s = summarizeSwarmPlan(plan, true);
      return s.state === "blocked" || s.state === "awaiting_confirmation";
    });
    return attention ?? list[0] ?? null;
  };

  const summary = () => {
    const plan = primaryPlan();
    return plan ? summarizeSwarmPlan(plan, isZh()) : null;
  };

  const accentColor = () => {
    const s = summary();
    if (s?.state === "blocked") return p().destructive;
    if (s?.state === "awaiting_confirmation") return p().warn;
    return p().primary;
  };

  const pillBorderColor = () => {
    const s = summary();
    if (s?.state === "blocked") return p().destructive;
    if (s?.state === "awaiting_confirmation") return p().warn;
    return p().border;
  };

  const statusText = () => {
    const s = summary();
    if (!s) return "";
    if (isZh()) {
      if (s.blocked > 0) return `${s.blocked} 项阻塞 · ${s.done}/${s.total} 工单`;
      if (s.state === "blocked") return `存在阻塞 · ${s.done}/${s.total} 工单`;
      if (s.awaitingConfirmation > 0) return `${s.awaitingConfirmation} 项待确认 · ${s.done}/${s.total} 工单`;
      if (s.total === 0) return "正在拆解工单";
      if (s.inProgress === 0) return `${s.done}/${s.total} 工单`;
      return `${s.inProgress}/${s.total} 工单进行中`;
    }
    if (s.blocked > 0) return `${s.blocked} blocked · ${s.done}/${s.total} tickets`;
    if (s.state === "blocked") return `Blocked · ${s.done}/${s.total} tickets`;
    if (s.awaitingConfirmation > 0) return `${s.awaitingConfirmation} awaiting confirm · ${s.done}/${s.total} tickets`;
    if (s.total === 0) return "Decomposing tickets";
    if (s.inProgress === 0) return `${s.done}/${s.total} tickets`;
    return `${s.inProgress}/${s.total} tickets running`;
  };

  const liveMetricsText = () => {
    const s = summary();
    if (!s) return "";
    const parts: string[] = [];
    if (s.ephemeralCount > 0) {
      parts.push(isZh() ? `${s.ephemeralCount} 临时蜂` : `${s.ephemeralCount} temp`);
    } else if (s.members.length > 0 && s.boardPostCount > 0) {
      parts.push(isZh() ? `${s.members.length} 成员` : `${s.members.length} roles`);
    }
    if (s.boardPostCount > 0) {
      parts.push(isZh() ? `${s.boardPostCount} 条动态` : `${s.boardPostCount} updates`);
    }
    return parts.join(" · ");
  };

  const handlePrimaryPress = () => {
    if (props.onToggleSideDock) {
      props.onToggleSideDock();
      return;
    }
    props.onOpenResearchPlan?.();
  };

  const actionLabel = () => {
    if (props.onToggleSideDock) {
      if (props.dockOpen) return isZh() ? "收起侧栏看板" : "Hide Board";
      return isZh() ? "打开侧栏看板" : "Live Board";
    }
    return isZh() ? "查看研究工单" : "View Research Plan";
  };

  return (
    <If when={props.active !== false && primaryPlan() !== null}>
      {() => (
        <View
          testID={props.testID ?? "active-swarm-pill-bar"}
          style={{
            paddingHorizontal: 14,
            paddingTop: 8,
            paddingBottom: 2,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Button
            testID="active-swarm-pill"
            onPress={handlePrimaryPress}
            style={{
              ...surfaceProps("card"),
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
              borderColor: props.dockOpen ? p().primary : pillBorderColor(),
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1, minWidth: 0 }}>
              <View
                testID="active-swarm-pill-dot"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: RADIUS.pill,
                  backgroundColor: accentColor(),
                }}
              />
              <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink }}>
                Swarm
              </Text>
              <Text style={{ fontSize: 12, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`· ${statusText()}`}
              </Text>
              <If when={Boolean(liveMetricsText())}>
                <Text
                  testID="active-swarm-pill-metrics"
                  style={{ fontSize: 11, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}
                >
                  {`· ${liveMetricsText()}`}
                </Text>
              </If>
              <If when={Boolean(primaryPlan()?.title)}>
                <Text
                  style={{
                    fontSize: 11,
                    color: p().inkSubtle,
                    flexShrink: 1,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {`· ${truncateText(primaryPlan()?.title, 32)}`}
                </Text>
              </If>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={{ fontSize: 11, fontWeight: "500", color: p().primary }}>
                {actionLabel()}
              </Text>
              <UiIcon name={props.onToggleSideDock ? "panel-right" : "chevron-right"} size={12} color={p().primary} strokeWidth={1.8} />
            </View>
          </Button>

          <If when={Boolean(props.onToggleSideDock) && Boolean(props.onOpenResearchPlan)}>
            <Button
              testID="active-swarm-pill-fullscreen"
              onPress={() => props.onOpenResearchPlan?.()}
              style={{
                ...surfaceProps("card"),
                paddingHorizontal: 8,
                paddingVertical: 6,
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: p().border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <UiIcon name="external-link" size={12} color={p().inkMuted} strokeWidth={1.7} />
            </Button>
          </If>
        </View>
      )}
    </If>
  );
}
