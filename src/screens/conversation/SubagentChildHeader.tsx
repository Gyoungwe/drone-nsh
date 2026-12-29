import { Text, View } from "nsh";
import { shouldHideBotTextLabel } from "../../app/bot-avatar-store";
import type { SubagentHandoffSnapshot } from "../../client";
import { BloubInsectAvatar, MetaTag, StatusChip, V2Button } from "../../primitives";
import { formatDurationCompact } from "../../text";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { handoffStatusLabel, handoffStatusTone } from "./handoff";
import { ct } from "./strings";

export interface SubagentChildHeaderProps {
  readonly active?: boolean;
  readonly handoff: SubagentHandoffSnapshot;
  readonly botLabel: string;
  readonly onBack: () => void;
}

/**
 * Coplanar breadcrumb header for `SubagentChildView` with enlarged 28px Bloub avatar,
 * lead-bot redundant text suppression, and compact status/step/duration chips.
 */
export function SubagentChildHeader(props: SubagentChildHeaderProps) {
  const current = () => props.handoff;
  const hideBotLabel = () => shouldHideBotTextLabel("receipt", current().botId);
  const liveActivityKind = () =>
    current().status === "running"
      ? "subagent"
      : current().status === "blocked"
        ? "waiting_user"
        : undefined;

  return (
    <View
      testID="subagent-child-header"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.sm,
        paddingBottom: SPACE.sm,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
      }}
    >
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
        <V2Button
          variant="ghost"
          size="xs"
          testID="subagent-back-btn"
          onPress={props.onBack}
        >
          {ct("conv.subagentBack")}
        </V2Button>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>/</Text>
        <BloubInsectAvatar
          id={current().botId}
          size={28}
          liveEyes={props.active !== false && (current().status === "running" || current().status === "blocked")}
          activityKind={liveActivityKind()}
          accessibilityLabel={props.botLabel}
          tooltipLabel={props.botLabel}
        />
        <If when={!hideBotLabel()}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: palette().ink,
            }}
          >
            {props.botLabel}
          </Text>
        </If>
        <Text
          style={{
            flex: 1,
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {current().title}
        </Text>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
        <StatusChip tone={handoffStatusTone(current().status)} testID="subagent-child-status">
          {handoffStatusLabel(current().status)}
        </StatusChip>
        <MetaTag>
          {ct("conv.subagentSteps", { count: current().stepCount })}
        </MetaTag>
        <If when={formatDurationCompact(current().durationMs) !== null}>
          <MetaTag>{formatDurationCompact(current().durationMs) ?? ""}</MetaTag>
        </If>
      </View>
    </View>
  );
}
