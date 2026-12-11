import { Text, View } from "nsh";
import type { ScheduleEntry } from "../../client";
import { language } from "../../i18n";
import { MetaTag, Switch } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { opsT } from "./strings";

export interface SchedulesTabProps {
  schedules: readonly ScheduleEntry[];
  onToggleSchedule: (scheduleId: string, enabled: boolean) => void;
}

function outcomeBadge(outcome: ScheduleEntry["lastOutcome"]): {
  label: string;
  tone: "accent" | "warn" | "default";
} | null {
  if (!outcome) return null;
  if (outcome === "pass") return { label: opsT("scheduleOutcomePass"), tone: "accent" };
  if (outcome === "issue") return { label: opsT("scheduleOutcomeIssue"), tone: "warn" };
  return { label: opsT("scheduleOutcomeBlocked"), tone: "warn" };
}

export function SchedulesTab(props: SchedulesTabProps) {
  return (
    <View testID="ops-schedules-tab" style={{ gap: 8 }}>
      <If when={props.schedules.length === 0}>
        <Text style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 12 }}>
          {opsT("scheduleEmpty")}
        </Text>
      </If>
      <Each of={props.schedules} key={(s) => s.id}>
        {(entry) => {
          const insect = () => INSECT_COLORS[entry().botId];
          const insectName = () =>
            language() === "zh" ? insect().labelZh : insect().labelEn;
          const badge = () => outcomeBadge(entry().lastOutcome);

          return (
            <View
              testID={`ops-schedule-row-${entry().id}`}
              style={{
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                paddingHorizontal: 12,
                paddingVertical: 10,
                gap: 6,
                opacity: entry().enabled ? 1 : 0.72,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: RADIUS.pill,
                      backgroundColor: insect().fill,
                      borderWidth: 1,
                      borderColor: insect().stroke,
                    }}
                  />
                  <Text style={{ fontSize: 11, color: palette().inkMuted }}>{insectName()}</Text>
                  <If when={badge() !== null}>
                    <MetaTag tone={badge()?.tone ?? "default"}>{badge()?.label ?? ""}</MetaTag>
                  </If>
                </View>
                <Switch
                  testID={`ops-schedule-switch-${entry().id}`}
                  checked={entry().enabled}
                  accessibilityLabel={entry().title}
                  onCheckedChange={(checked) => props.onToggleSchedule(entry().id, checked)}
                />
              </View>

              <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink }}>
                {entry().title}
              </Text>

              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    color: palette().inkSubtle,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {entry().rhythm}
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    color: palette().inkMuted,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {opsT("scheduleNextRun", { time: entry().nextRunAt })}
                </Text>
              </View>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
