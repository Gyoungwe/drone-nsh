import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { resolveBotMemberInsect } from "../../app/bot-avatar-store";
import type { BotSquadronMember } from "../../client";
import { language } from "../../i18n";
import {
  BloubInsectAvatar,
  NarrowSwitcherBar,
  narrowSwitcherItemStyle,
  StatusChip,
  type StatusTone,
} from "../../primitives";
import { assistantName, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { opsT } from "./strings";

export interface BotSwitcherBarProps {
  bots: readonly BotSquadronMember[];
  selectedBot: BotSquadronMember | undefined;
  hasPendingApprovals?: boolean;
  onSelectBot: (bot: BotSquadronMember) => void;
}

/** Downgrade stale host `blocked` status to `idle` when no approval or blocked run is pending. */
export function resolveBotDisplayStatus(
  bot: Pick<BotSquadronMember, "status" | "recentRuns">,
  opts?: { readonly hasPendingApprovals?: boolean },
): BotSquadronMember["status"] {
  if (bot.status !== "blocked") return bot.status;
  if (opts?.hasPendingApprovals || (bot.recentRuns ?? []).some((r) => r.status === "blocked")) {
    return "blocked";
  }
  return "idle";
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
 */
export function BotSwitcherBar(props: BotSwitcherBarProps) {
  const menuOpen = signal(false);

  const activeStatus = () =>
    props.selectedBot
      ? mapBotStatus(resolveBotDisplayStatus(props.selectedBot, { hasPendingApprovals: props.hasPendingApprovals }))
      : null;

  return (
    <NarrowSwitcherBar
      testID="ops-bot-narrow-switcher"
      triggerTestID="ops-bot-switcher-trigger"
      menuTestID="ops-bot-switcher-menu"
      label={props.selectedBot ? botDisplayName(props.selectedBot) : opsT("tabBots")}
      count={props.bots.length}
      open={menuOpen()}
      onOpenChange={(next) => menuOpen.set(next)}
      selectionKey={props.selectedBot?.id ?? null}
      menuGap={2}
      leading={
        props.selectedBot ? (
          <BloubInsectAvatar
            id={props.selectedBot.id}
            avatar={resolveBotMemberInsect(props.selectedBot.id, (props.selectedBot as { avatar?: string }).avatar)}
            size={24}
            liveEyes={false}
            accessibilityLabel={botDisplayName(props.selectedBot)}
          />
        ) : undefined
      }
      inlineStatus={
        activeStatus() !== null ? (
          <StatusChip tone={activeStatus()?.tone ?? "idle"}>
            {activeStatus()?.label ?? ""}
          </StatusChip>
        ) : undefined
      }
    >
      <Each of={props.bots} key={(b) => b.id}>
        {(bot) => {
          const status = () => mapBotStatus(resolveBotDisplayStatus(bot(), { hasPendingApprovals: props.hasPendingApprovals }));
          const isSelected = () => props.selectedBot?.id === bot().id;

          return (
            <Button
              testID={`ops-bot-row-${bot().id}`}
              accessibilityLabel={botDisplayName(bot())}
              onPress={() => {
                props.onSelectBot(bot());
                menuOpen.set(false);
              }}
              style={narrowSwitcherItemStyle(isSelected())}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                <BloubInsectAvatar
                  id={bot().id}
                  avatar={resolveBotMemberInsect(bot().id, (bot() as { avatar?: string }).avatar)}
                  size={24}
                  liveEyes={false}
                  accessibilityLabel={botDisplayName(bot())}
                />
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.sm,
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
    </NarrowSwitcherBar>
  );
}
