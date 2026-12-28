import { Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client/research-plan-ui-types";
import { shouldHideBotTextLabel } from "../../app/bot-avatar-store";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { BloubInsectAvatar, CardFrame, UiIcon, V2Button } from "../../primitives";
import { focusRingStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  computeDagLayers,
  isBlindDraftIsolated,
  ticketStatusLabel,
  truncateText,
} from "./research-plan-helpers";
import { displayMemberId, normalizeMemberId, stepSubtitle } from "./research-plan-receipts";

export interface ResearchDependencyGraphProps {
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly members?: readonly ResearchSwarmMemberSnapshot[];
  readonly boardPosts?: readonly ResearchSwarmBoardPostSnapshot[];
  readonly onOpenChildSession?: (ticket: ResearchTicketSnapshot) => void;
  readonly testID?: string;
}

/**
 * Streamlined Page 4 Swarm Status View:
 * Clean 3-metric top strip + left-to-right stage flow topology + selected step spotlight,
 * with zero internal jargon or redundant bottom progress/checklist clutter.
 */
export function ResearchDependencyGraph(props: ResearchDependencyGraphProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const selectedId = signal<string | null>(props.tickets[0]?.id ?? null);

  const layers = () => computeDagLayers(props.tickets);
  const doneCount = () => props.tickets.filter((t) => t.status === "done").length;
  const activeMemberCount = () => (props.members ?? []).filter((m) => m.status === "working").length;

  const dependentsMap = () => {
    const out = new Map<string, ResearchTicketSnapshot[]>();
    for (const t of props.tickets) {
      for (const dep of t.deps) {
        if (dep === t.id) continue;
        const list = out.get(dep);
        if (list) list.push(t);
        else out.set(dep, [t]);
      }
    }
    return out;
  };

  const selectedTicket = () =>
    props.tickets.find((t) => t.id === selectedId()) ?? props.tickets[0] ?? null;

  const selectedIsolated = () => {
    const cur = selectedTicket();
    return cur ? isBlindDraftIsolated(cur) : false;
  };

  /** Spotlight line of the selected step: why it is stuck, else its newest receipt, else its summary. */
  const spotlightText = (): string => {
    const cur = selectedTicket();
    if (!cur) return "";
    if (isBlindDraftIsolated(cur)) {
      return isZh() ? "独立核验进行中，完成后公开详情。" : "Independent verification in progress.";
    }
    return truncateText(
      stepSubtitle(cur, props.boardPosts ?? [], props.members ?? []) ?? (isZh() ? "按阶段顺序等待执行。" : "Queued in stage order."),
      160,
    );
  };

  const nodeDotColor = (ticket: ResearchTicketSnapshot): string => {
    const pal = p();
    if (ticket.status === "blocked" || ticket.status === "failed") return pal.destructive;
    if (ticket.status === "done") return pal.ok;
    if (ticket.status === "running" || ticket.status === "claimed") return pal.primary;
    if (ticket.status === "invalidated" || ticket.status === "parked") return pal.warn;
    return pal.idle;
  };

  const nodeSurfaceBg = (ticket: ResearchTicketSnapshot): string => {
    const pal = p();
    if (ticket.status === "blocked" || ticket.status === "failed") return pal.destructiveSurface;
    if (ticket.status === "done") return pal.okSurface;
    return pal.canvas;
  };

  const formatIdList = (ids: readonly string[]) =>
    ids.length <= 3 ? ids.join(", ") : `${ids.slice(0, 3).join(", ")} +${ids.length - 3}`;

  return (
    <View testID={props.testID ?? "research-dependency-graph"} style={{ gap: 12, flex: 1, minHeight: 0 }}>
      {/* Minimal 3-stat summary strip */}
      <CardFrame density="compact">
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>{isZh() ? "步骤完成" : "Completed"}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700", color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${doneCount()} / ${props.tickets.length}`}
              </Text>
            </View>

            <If when={(props.members?.length ?? 0) > 0}>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>{isZh() ? "活跃成员" : "Active Members"}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700", color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${activeMemberCount()} / ${props.members?.length ?? 0}`}
                </Text>
              </View>
            </If>

            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>{isZh() ? "阶段" : "Stages"}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "700", color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {String(layers().length)}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: p().ok }} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>{isZh() ? "已完成" : "Done"}</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: p().primary }} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle }}>{isZh() ? "运行中" : "Running"}</Text>
            </View>
          </View>
        </View>
      </CardFrame>

      {/* Left-to-right Swarm Stage Flow (single outer CardFrame, zero nested bordered cards — T08) */}
      <CardFrame density="compact">
        <Scroll horizontal={true} style={{ flexGrow: 0 }} contentStyle={{ gap: 12, paddingBottom: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <Each of={layers()} key={(col) => String(col.depth)}>
              {(col) => (
                <View
                  testID={`dag-layer-${col().depth}`}
                  style={{
                    width: 244,
                    gap: 8,
                    padding: 10,
                    borderRadius: RADIUS.control,
                    backgroundColor: p().paperTint,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: p().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {isZh() ? `阶段 ${col().depth + 1}` : `Stage ${col().depth + 1}`}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {String(col().tickets.length)}
                    </Text>
                  </View>

                  <Each of={col().tickets} key={(t) => t.id}>
                    {(ticket) => {
                      const isSelected = () => selectedTicket()?.id === ticket().id;
                      const outgoing = () => dependentsMap().get(ticket().id) ?? [];
                      const assignee = () => displayMemberId(ticket().assigneeBotId);

                      return (
                        <Button
                          testID={`dag-node-${ticket().id}`}
                          selected={isSelected()}
                          onPress={() => selectedId.set(ticket().id)}
                          focusVisibleStyle={focusRingStyle()}
                          style={{
                            borderRadius: RADIUS.control,
                            borderWidth: 1.5,
                            borderColor: isSelected() ? p().accent : "transparent",
                            backgroundColor: nodeSurfaceBg(ticket()),
                            padding: 10,
                            gap: 6,
                            alignItems: "stretch",
                            ...motionTransition("colors", "micro"),
                          }}
                          hoverStyle={{ backgroundColor: p().surfaceHover }}
                          activeStyle={{ backgroundColor: p().surfaceSubtle }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                              <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: nodeDotColor(ticket()) }} />
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: p().inkMuted }}>
                                {ticketStatusLabel(ticket().status, isZh())}
                              </Text>
                            </View>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}>
                              {(() => {
                                const member = (props.members ?? []).find(
                                  (m) => normalizeMemberId(m.memberId) === normalizeMemberId(ticket().assigneeBotId ?? assignee()),
                                );
                                const hideLead = shouldHideBotTextLabel("swarm", ticket().assigneeBotId ?? assignee(), {
                                  ephemeral: member?.ephemeral || assignee().startsWith("@"),
                                });
                                return (
                                  <>
                                    <BloubInsectAvatar
                                      id={member?.presetBotId ?? ticket().assigneeBotId ?? assignee()}
                                      size={22}
                                      liveEyes={false}
                                      accessibilityLabel={assignee()}
                                      tooltipLabel={assignee()}
                                    />
                                    <If when={!hideLead}>
                                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: p().inkSubtle, textAlign: "left", fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                                        {assignee()}
                                      </Text>
                                    </If>
                                  </>
                                );
                              })()}
                            </View>
                          </View>

                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: p().ink, textAlign: "left", numberOfLines: 2, textOverflow: "ellipsis", lineHeight: 18 }}>
                            {truncateText(ticket().title, 54)}
                          </Text>

                          <If when={outgoing().length > 0}>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: p().inkSubtle, textAlign: "left", fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                              {`→ ${formatIdList(outgoing().map((d) => d.id))}`}
                            </Text>
                          </If>
                        </Button>
                      );
                    }}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        </Scroll>

        {/* Clean Selected Step Spotlight Strip (borderless tint inside outer CardFrame — T08) */}
        <If when={selectedTicket() !== null}>
          <View
            testID="dag-selected-detail"
            style={{
              borderRadius: RADIUS.control,
              backgroundColor: p().paperTint,
              paddingHorizontal: 14,
              paddingVertical: 11,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <View style={{ gap: 3, flex: 1, minWidth: 180 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: p().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {truncateText(selectedTicket()?.title, 76)}
              </Text>
              <Text testID="dag-selected-subtitle" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                {spotlightText()}
              </Text>
            </View>

            <If when={!selectedIsolated() && Boolean(selectedTicket()?.childSessionId && props.onOpenChildSession)}>
              <V2Button
                testID={`dag-open-session-${selectedTicket()?.id ?? ""}`}
                variant="ghost"
                size="xs"
                onPress={() => {
                  const cur = selectedTicket();
                  if (cur && !isBlindDraftIsolated(cur)) props.onOpenChildSession?.(cur);
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: p().ink }}>
                    {isZh() ? "查看对话" : "Open Session"}
                  </Text>
                  <UiIcon name="chevron-right" size={12} color={p().inkMuted} strokeWidth={1.8} />
                </View>
              </V2Button>
            </If>
          </View>
        </If>
      </CardFrame>
    </View>
  );
}
