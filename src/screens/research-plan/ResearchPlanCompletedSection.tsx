import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ResearchTicketSnapshot } from "../../client";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { UiIcon } from "../../primitives";
import { focusRingStyle, palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { MemberCapsule } from "./MemberCapsule";
import { isBlindDraftIsolated } from "./research-plan-helpers";

export interface ResearchPlanCompletedSectionProps {
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly inReviewCount: number;
  readonly workingMembersCount: number;
}

/** Closed ring with a check: the settled counterpart of the overview's open running arc. */
export function DoneRing(props: { readonly size?: number }) {
  const p = () => palette();
  const size = props.size ?? 16;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: RADIUS.pill,
        backgroundColor: p().okSurface,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <UiIcon name="check" size={size - 5} color={p().ok} strokeWidth={2.2} />
    </View>
  );
}

/**
 * Collapsible "N of M done" bar of the overview. Finished and superseded steps sit folded here so
 * the running list above stays short.
 */
export function ResearchPlanCompletedSection(props: ResearchPlanCompletedSectionProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const expanded = signal(false);

  const total = () => props.tickets.length;
  const doneCount = () => props.tickets.filter((t) => t.status === "done").length;
  const settled = () => props.tickets.filter((t) => t.status === "done" || t.status === "invalidated");
  const allDone = () => total() > 0 && doneCount() === total();

  return (
    <View style={{ ...surfaceProps("card"), borderWidth: 1, borderRadius: RADIUS.panel, overflow: "hidden" }}>
      <Button
        testID="research-plan-completed-toggle"
        selected={expanded()}
        disabled={settled().length === 0}
        onPress={() => expanded.update((v) => !v)}
        focusVisibleStyle={focusRingStyle()}
        style={{
          paddingHorizontal: 16,
          paddingVertical: 12,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          ...motionTransition("colors", "micro"),
        }}
        hoverStyle={{ backgroundColor: p().surfaceHover }}
        activeStyle={{ backgroundColor: p().surfaceSubtle }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexShrink: 1, minWidth: 0 }}>
          <If
            when={allDone()}
            else={
              <View
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: RADIUS.pill,
                  borderWidth: 2,
                  borderColor: doneCount() > 0 ? p().ok : p().borderStrong,
                  flexShrink: 0,
                }}
              />
            }
          >
            <DoneRing />
          </If>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: p().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {isZh() ? `${doneCount()} / ${total()} 项步骤已完成` : `${doneCount()} of ${total()} steps done`}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <If when={props.inReviewCount > 0}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
              <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: p().info }} />
              <Text style={{ fontSize: 12, fontWeight: "500", color: p().info, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {isZh() ? `${props.inReviewCount} 项核验中` : `${props.inReviewCount} in review`}
              </Text>
            </View>
          </If>
          <If when={props.workingMembersCount > 0}>
            <Text style={{ fontSize: 12, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {isZh() ? `${props.workingMembersCount} 位成员在工作` : `${props.workingMembersCount} active`}
            </Text>
          </If>
          <If when={settled().length > 0}>
            <UiIcon name={expanded() ? "chevron-down" : "chevron-right"} size={14} color={p().inkSubtle} strokeWidth={1.8} />
          </If>
        </View>
      </Button>

      <If when={expanded() && settled().length > 0}>
        <View testID="research-plan-completed-list">
          <Each of={settled()} key={(t) => t.id}>
            {(ticket) => (
              <View
                testID={`research-ticket-row-${ticket().id}`}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderTopWidth: 1,
                  borderTopColor: p().border,
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <View style={{ marginTop: 2 }}>
                  <If
                    when={ticket().status === "done"}
                    else={
                      <View
                        style={{ width: 16, height: 16, borderRadius: RADIUS.pill, borderWidth: 1.5, borderColor: p().borderStrong }}
                      />
                    }
                  >
                    <DoneRing />
                  </If>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: "600",
                        color: ticket().status === "invalidated" ? p().inkSubtle : p().ink,
                        flex: 1,
                        minWidth: 0,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {ticket().title}
                    </Text>
                    <MemberCapsule memberId={ticket().assigneeBotId} />
                  </View>
                  <If when={!isBlindDraftIsolated(ticket()) && Boolean(ticket().summary)}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {ticket().summary ?? ""}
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
