import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { BotSquadronMember } from "../../client";
import { language } from "../../i18n";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { botDisplayName, mapBotStatus, resolveBotDisplayStatus } from "./BotSwitcherBar";

export function BotListRail(props: {
  readonly bots: readonly BotSquadronMember[];
  readonly selectedBotId?: string;
  readonly hasPendingApprovals?: boolean;
  readonly compact?: boolean;
  readonly onSelectBot: (bot: BotSquadronMember) => void;
}) {
  const zh = () => language() === "zh";

  return (
    <View
      testID="ops-bot-list"
      style={{
        width: props.compact ? "100%" : 236,
        flexShrink: 0,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        paddingVertical: 4,
      }}
    >
      <Each of={props.bots} key={(b) => b.id}>
        {(bot, idx) => {
          const colors = () => assistantTheme(bot().id);
          const status = () => mapBotStatus(resolveBotDisplayStatus(bot(), { hasPendingApprovals: props.hasPendingApprovals }));
          const isSelected = () => props.selectedBotId === bot().id;

          return (
            <Button
              testID={`ops-bot-row-${bot().id}`}
              accessibilityLabel={botDisplayName(bot())}
              onPress={() => props.onSelectBot(bot())}
              style={{
                borderTopWidth: idx() === 0 ? 0 : 1,
                borderTopColor: palette().border,
                backgroundColor: isSelected() ? palette().surfaceSubtle : "transparent",
                paddingHorizontal: 12,
                paddingVertical: 10,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 9, flex: 1, minWidth: 0 }}>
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
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: isSelected() ? "600" : "500",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {botDisplayName(bot())}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      color: palette().inkSubtle,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {bot().role.replaceAll(/\bbots?\b/gi, zh() ? "助手" : "assistant")}
                  </Text>
                </View>
              </View>
              <View
                testID={`ops-bot-dot-${bot().id}`}
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: RADIUS.pill,
                  backgroundColor: status().dotColor,
                  flexShrink: 0,
                }}
              />
            </Button>
          );
        }}
      </Each>
    </View>
  );
}
