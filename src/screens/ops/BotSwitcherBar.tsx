import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { BotSquadronMember } from "../../client";
import { language } from "../../i18n";
import { CountBadge, StatusChip, type StatusTone } from "../../primitives";
import { assistantName, assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { opsT } from "./strings";

export interface BotSwitcherBarProps {
  bots: readonly BotSquadronMember[];
  selectedBot: BotSquadronMember | undefined;
  onSelectBot: (bot: BotSquadronMember) => void;
}

export function mapBotStatus(status: BotSquadronMember["status"]): {
  tone: StatusTone;
  label: string;
  dotColor: string;
} {
  switch (status) {
    case "running":
      return { tone: "working", label: opsT("botStatusRunning"), dotColor: palette().info };
    case "completed":
      return { tone: "ok", label: opsT("botStatusCompleted"), dotColor: palette().ok };
    case "blocked":
      return { tone: "warn", label: opsT("botStatusBlocked"), dotColor: palette().warn };
    default:
      return { tone: "idle", label: opsT("botStatusIdle"), dotColor: palette().idle };
  }
}

export function botDisplayName(bot: BotSquadronMember): string {
  const isZh = language() === "zh";
  return assistantName(isZh ? bot.nameZh : bot.nameEn, isZh);
}

/**
 * Compact single-row bot switcher shown when center stage width < 720px.
 * Replaces the 236px left bot list so the detail view gets 100% of the stage width
 * with zero wrapping or squishing.
 */
export function BotSwitcherBar(props: BotSwitcherBarProps) {
  const menuOpen = signal(false);

  effect(() => {
    void props.selectedBot?.id;
    menuOpen.set(false);
  });

  const activeAccent = () =>
    props.selectedBot ? assistantTheme(props.selectedBot.id as InsectId) : null;
  const activeStatus = () =>
    props.selectedBot ? mapBotStatus(props.selectedBot.status) : null;

  return (
    <View
      testID="ops-bot-narrow-switcher"
      style={{
        gap: 8,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
      }}
    >
      <Button
        testID="ops-bot-switcher-trigger"
        accessibilityLabel={props.selectedBot ? botDisplayName(props.selectedBot) : opsT("tabBots")}
        onPress={() => menuOpen.set(!menuOpen())}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: 11,
          paddingVertical: 8,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: menuOpen() ? palette().borderStrong : palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
          <If when={activeAccent() !== null}>
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: RADIUS.pill,
                backgroundColor: activeAccent()?.fill ?? palette().surfaceSubtle,
                borderWidth: 1.5,
                borderColor: activeAccent()?.stroke ?? palette().borderStrong,
                flexShrink: 0,
              }}
            />
          </If>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.selectedBot ? botDisplayName(props.selectedBot) : opsT("tabBots")}
          </Text>
          <If when={activeStatus() !== null}>
            <StatusChip tone={activeStatus()?.tone ?? "idle"}>
              {activeStatus()?.label ?? ""}
            </StatusChip>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <CountBadge count={props.bots.length} />
          <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
            {menuOpen() ? "▴" : "▾"}
          </Text>
        </View>
      </Button>

      <If when={menuOpen()}>
        <View
          testID="ops-bot-switcher-menu"
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
            padding: 6,
            gap: 2,
          }}
        >
          <Each of={props.bots} key={(b) => b.id}>
            {(bot) => {
              const colors = () => assistantTheme(bot().id);
              const status = () => mapBotStatus(bot().status);
              const isSelected = () => props.selectedBot?.id === bot().id;

              return (
                <Button
                  testID={`ops-bot-row-${bot().id}`}
                  accessibilityLabel={botDisplayName(bot())}
                  onPress={() => {
                    props.onSelectBot(bot());
                    menuOpen.set(false);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: RADIUS.control,
                    backgroundColor: isSelected() ? palette().surfaceSubtle : "transparent",
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                    <View
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: RADIUS.pill,
                        backgroundColor: colors().fill,
                        borderWidth: 1.5,
                        borderColor: colors().stroke,
                        flexShrink: 0,
                      }}
                    />
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: isSelected() ? "600" : "500",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                        flex: 1,
                      }}
                    >
                      {botDisplayName(bot())}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                      {status().label}
                    </Text>
                    <View
                      testID={`ops-bot-dot-${bot().id}`}
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: RADIUS.pill,
                        backgroundColor: status().dotColor,
                      }}
                    />
                  </View>
                </Button>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}
