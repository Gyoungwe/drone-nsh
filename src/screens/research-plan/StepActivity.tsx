import { View } from "nsh";
import type { ResearchTicketSnapshot } from "../../client";
import { BusySpinner } from "../../motion/BusySpinner";
import { UiIcon } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { DoneRing } from "./ResearchPlanCompletedSection";

export type StepStatus = ResearchTicketSnapshot["status"] | "queued" | "completed";
export type StepActivityKind = "running" | "claimed" | "waiting" | "alert" | "done";

export function isRunningStep(ticket: ResearchTicketSnapshot): boolean {
  return ticket.status === "running";
}

export function isDone(status: StepStatus): boolean {
  return status === "done" || status === "completed";
}

export function stepActivity(status: StepStatus, alert = false): StepActivityKind {
  if (isDone(status)) return "done";
  if (alert || status === "blocked" || status === "failed") return "alert";
  if (status === "running" || status === "claimed") return status;
  return "waiting";
}

export function groupActivity(
  tickets: readonly ResearchTicketSnapshot[],
  isAlert: (ticket: ResearchTicketSnapshot) => boolean = () => false,
): StepActivityKind {
  return tickets.some((t) => isRunningStep(t) && !isAlert(t)) ? "running" : "waiting";
}

export interface StepActivityProps {
  readonly activity: StepActivityKind;
  readonly accessibilityLabel?: string;
}

/**
 * 16x16 step status indicator replacing the static StepArc:
 * - `running`: native Canvas 270° BusySpinner (auto-halts to a static open arc on reduced motion).
 * - `claimed`: static half-accented ring (no rotation).
 * - `waiting`: static neutral dashed ring for pending/queued/ready/parked steps (no rotation).
 * - `alert`: static red ring with X glyph for blocked/failed steps (never spins).
 * - `done`: completed check ring matching the completed section.
 */
export function StepActivity(props: StepActivityProps) {
  const p = () => palette();
  const isRunning = () => props.activity === "running";
  const isDoneState = () => props.activity === "done";
  const isAlert = () => props.activity === "alert";
  const isClaimed = () => props.activity === "claimed";

  return (
    <View
      testID={`step-arc-${props.activity}`}
      accessibilityLabel={props.accessibilityLabel}
      style={{
        width: 16,
        height: 16,
        marginTop: 2,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <If when={isRunning()}>
        <BusySpinner color={p().primary} />
      </If>
      <If when={isDoneState()}>
        <DoneRing size={16} />
      </If>
      <If when={isAlert()}>
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: RADIUS.pill,
            borderWidth: 2,
            borderColor: p().destructive,
            backgroundColor: p().destructiveSurface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <UiIcon name="x" size={9} color={p().destructive} strokeWidth={2.4} />
        </View>
      </If>
      <If when={isClaimed()}>
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: RADIUS.pill,
            borderWidth: 2,
            borderColor: p().borderStrong,
            borderTopColor: p().primary,
            borderRightColor: p().primary,
            backgroundColor: "transparent",
          }}
        />
      </If>
      <If when={props.activity === "waiting"}>
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: RADIUS.pill,
            borderWidth: 1.5,
            borderStyle: "dashed",
            borderColor: p().borderStrong,
            backgroundColor: "transparent",
          }}
        />
      </If>
    </View>
  );
}
