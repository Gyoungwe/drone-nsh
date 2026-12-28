import { Text, View } from "nsh";
import { useSessionActivity } from "../../app/session-activity-store";
import type { SessionActivityKind } from "../../client";
import { language } from "../../i18n";
import { ActivityRing } from "../../motion";
import { StatusChip } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { ct } from "./strings";

export interface ProcessStatusIndicatorProps {
  readonly messageId: string;
  readonly sessionId?: string;
  readonly running: boolean;
  readonly error: boolean;
  /** Optional direct activity override for tests or callers without a session store entry. */
  readonly activityKind?: SessionActivityKind;
  readonly activityLabel?: string;
}

/**
 * Lightweight right-hand status indicator for `ProcessHeader`:
 * shows an 18x18 `<ActivityRing />` + concise status phrase during active/waiting/error turns
 * so the conversation process bar echoes the sidebar and tab bar, and falls back to `StatusChip`
 * when completed.
 */
export function ProcessStatusIndicator(props: ProcessStatusIndicatorProps) {
  const liveActivity = useSessionActivity(() => props.sessionId);

  const effectiveKind = (): SessionActivityKind | null => {
    if (props.activityKind) return props.activityKind;
    const live = liveActivity();
    if (props.running) return live?.kind ?? "thinking";
    if (live?.kind === "waiting_user") return "waiting_user";
    if (props.error) return "error";
    return null;
  };

  const label = () => {
    const kind = effectiveKind();
    if (kind === "waiting_user") return language() === "zh" ? "待确认" : "Needs input";
    if (props.running) return ct("conv.procRunning");
    if (props.error) return ct("conv.procError");
    return ct("conv.procDone");
  };

  const ringAccessibilityLabel = () => props.activityLabel ?? liveActivity()?.label ?? label();

  const textColor = () => {
    const kind = effectiveKind();
    if (kind === "waiting_user") return palette().warn;
    if (kind === "error") return palette().destructive;
    return palette().inkMuted;
  };

  return (
    <If
      when={effectiveKind() !== null}
      else={
        <StatusChip tone="ok" testID={`process-status-chip-${props.messageId}`}>
          {ct("conv.procDone")}
        </StatusChip>
      }
    >
      <View
        testID={`process-status-chip-${props.messageId}`}
        style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}
      >
        <ActivityRing
          testID={`process-status-ring-${props.messageId}`}
          kind={effectiveKind()!}
          size={18}
          accessibilityLabel={ringAccessibilityLabel()}
        />
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            fontWeight: "500",
            color: textColor(),
            numberOfLines: 1,
          }}
        >
          {label()}
        </Text>
      </View>
    </If>
  );
}
