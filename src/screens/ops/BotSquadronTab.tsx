import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { BotSquadronMember } from "../../client";
import { language } from "../../i18n";
import { StatusChip, type StatusTone } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, type InsectId } from "../../theme";
import { opsT } from "./strings";

export interface BotSquadronTabProps {
  bots: readonly BotSquadronMember[];
  onSelectBot?: (botId: InsectId) => void;
}

function mapBotStatus(status: BotSquadronMember["status"]): { tone: StatusTone; label: string } {
  switch (status) {
    case "running":
      return { tone: "working", label: opsT("botStatusRunning") };
    case "completed":
      return { tone: "ok", label: opsT("botStatusCompleted") };
    case "blocked":
      return { tone: "warn", label: opsT("botStatusBlocked") };
    default:
      return { tone: "idle", label: opsT("botStatusIdle") };
  }
}

export function BotSquadronTab(props: BotSquadronTabProps) {
  return (
    <View testID="ops-bots-tab" style={{ gap: 8 }}>
      <If when={props.bots.length === 0}>
        <Text style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 12 }}>
          {opsT("botEmpty")}
        </Text>
      </If>
      <Each of={props.bots} key={(b) => b.id}>
        {(bot) => {
          const colors = () => INSECT_COLORS[bot().id];
          const status = () => mapBotStatus(bot().status);
          const primaryName = () => (language() === "zh" ? bot().nameZh : bot().nameEn);
          const secondaryName = () => (language() === "zh" ? bot().nameEn : bot().nameZh);

          return (
            <Button
              testID={`ops-bot-row-${bot().id}`}
              accessibilityLabel={primaryName()}
              onPress={() => props.onSelectBot?.(bot().id)}
              style={{
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                paddingHorizontal: 12,
                paddingVertical: 10,
                gap: 6,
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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: RADIUS.pill,
                      backgroundColor: colors().fill,
                      borderWidth: 1.5,
                      borderColor: colors().stroke,
                    }}
                  />
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                      {primaryName()}
                    </Text>
                    <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                      {secondaryName()} · {bot().role}
                    </Text>
                  </View>
                </View>
                <StatusChip tone={status().tone}>{status().label}</StatusChip>
              </View>

              <Text style={{ fontSize: 12, color: palette().inkMuted }}>{bot().progressText}</Text>

              <If when={Boolean(bot().handoffSummary)}>
                <View
                  style={{
                    borderLeftWidth: 2,
                    borderLeftColor: palette().borderStrong,
                    paddingLeft: 8,
                    paddingVertical: 2,
                  }}
                >
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {bot().handoffSummary ?? ""}
                  </Text>
                </View>
              </If>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}
