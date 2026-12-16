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
import { matchesProjectDir, mergePlanUpdate, truncateText } from "../research-plan/research-plan-helpers";
import { isActiveSwarmPlan, summarizeSwarmPlan } from "../research-plan/swarm-strings";

export interface ActiveSwarmPillProps {
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly active?: boolean;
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
    if (props.active === false) return;
    const client = props.client;
    const activeProjectDir = props.projectDir;
    const epoch = ++loadEpoch;
    let alive = true;
    let needsReconnectRefresh = false;

    const refresh = async () => {
      const fetchEpoch = epoch;
      try {
        const trimmedDir = activeProjectDir?.trim();
        const listed = await listResearchPlans(
          client,
          trimmedDir ? { projectDir: trimmedDir } : undefined,
        );
        if (!alive || fetchEpoch !== loadEpoch) return;
        plans.set(listed);
      } catch {
        if (alive && fetchEpoch === loadEpoch) {
          plans.set([]);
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
      unsubscribe();
    };
  });

  const activePlans = () => plans().filter(isActiveSwarmPlan);
  const primaryPlan = (): ResearchPlanSnapshot | null => {
    const list = activePlans();
    if (list.length === 0) return null;
    // Prioritize plans with blocked or awaiting-confirmation attention items
    const attention = list.find((plan) => {
      const s = summarizeSwarmPlan(plan, true);
      return s.blocked > 0 || s.awaitingConfirmation > 0;
    });
    return attention ?? list[0] ?? null;
  };

  const summary = () => {
    const plan = primaryPlan();
    return plan ? summarizeSwarmPlan(plan, isZh()) : null;
  };

  const needsAttention = () => {
    const s = summary();
    return Boolean(s && (s.blocked > 0 || s.awaitingConfirmation > 0));
  };

  const statusText = () => {
    const s = summary();
    if (!s) return "";
    if (isZh()) {
      if (s.blocked > 0) return `${s.blocked} 项阻塞 · ${s.done}/${s.total} 工单`;
      if (s.awaitingConfirmation > 0) return `${s.awaitingConfirmation} 项待确认 · ${s.done}/${s.total} 工单`;
      return `${s.inProgress}/${s.total} 工单进行中`;
    }
    if (s.blocked > 0) return `${s.blocked} blocked · ${s.done}/${s.total} tickets`;
    if (s.awaitingConfirmation > 0) return `${s.awaitingConfirmation} awaiting confirm · ${s.done}/${s.total} tickets`;
    return `${s.inProgress}/${s.total} tickets running`;
  };

  return (
    <If when={primaryPlan() !== null}>
      {() => (
        <View
          testID={props.testID ?? "active-swarm-pill-bar"}
          style={{
            paddingHorizontal: 14,
            paddingTop: 8,
            paddingBottom: 2,
          }}
        >
          <Button
            testID="active-swarm-pill"
            onPress={() => props.onOpenResearchPlan?.()}
            style={{
              ...surfaceProps("card"),
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
              borderColor: needsAttention() ? p().warn : p().border,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1, minWidth: 0 }}>
              <View
                testID="active-swarm-pill-dot"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: RADIUS.pill,
                  backgroundColor: needsAttention() ? p().warn : p().primary,
                }}
              />
              <Text style={{ fontSize: 12, fontWeight: "600", color: p().ink }}>
                Swarm
              </Text>
              <Text style={{ fontSize: 12, color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`· ${statusText()}`}
              </Text>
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
                  {`· ${truncateText(primaryPlan()?.title, 36)}`}
                </Text>
              </If>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={{ fontSize: 11, fontWeight: "500", color: p().primary }}>
                {isZh() ? "查看研究工单" : "View Research Plan"}
              </Text>
              <UiIcon name="chevron-right" size={12} color={p().primary} strokeWidth={1.8} />
            </View>
          </Button>
        </View>
      )}
    </If>
  );
}
