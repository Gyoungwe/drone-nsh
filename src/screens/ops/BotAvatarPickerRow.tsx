import { Text, View } from "nsh";
import {
  isBuiltinInsectBot,
  resolveBotMemberInsect,
  setLocalBotAvatarOverride,
} from "../../app/bot-avatar-store";
import {
  INSECT_IDS,
  normalizeInsectId,
  type CanonicalInsectId,
} from "../../assets/insects/registry";
import type { BotSquadronMember } from "../../client";
import { language } from "../../i18n";
import { BloubInsectAvatar, LabelTooltip, PressableRow, UiIcon, V2Button } from "../../primitives";
import {
  accentSoft,
  assistantTheme,
  botAvatarStyle,
  CONTROL_HEIGHT,
  focusRingStyle,
  palette,
  RADIUS,
  SPACE,
  TYPOGRAPHY,
  type InsectId,
} from "../../theme";
import { botAvatarStyleTitle, botAvatarT } from "../settings/strings-bot-avatar";

export interface BotAvatarPickerRowProps {
  readonly bot: BotSquadronMember;
  readonly onSaveAvatar?: (botId: InsectId, avatar: CanonicalInsectId | null) => Promise<void> | void;
  readonly onOpenAppearanceSettings?: () => void;
  readonly testID?: string;
}

/**
 * Compact 5-insect avatar picker row inside `BotSquadronTab` with reset-to-default
 * and a shortcut link to `Settings -> Appearance` for global material switching.
 */
export function BotAvatarPickerRow(props: BotAvatarPickerRowProps) {
  const defaultInsect = () => normalizeInsectId(props.bot.id);
  const explicitAvatar = () => (props.bot as { avatar?: string }).avatar;
  const currentInsect = () => resolveBotMemberInsect(props.bot.id, explicitAvatar());
  const isOverridden = () => currentInsect() !== defaultInsect();
  const isBuiltin = () =>
    isBuiltinInsectBot(props.bot.id, {
      isBuiltin: (props.bot as { isBuiltin?: boolean }).isBuiltin,
      displayName: language() === "zh" ? props.bot.nameZh : props.bot.nameEn,
    });

  const insectLabel = (id: CanonicalInsectId) => {
    const theme = assistantTheme(id);
    return language() === "zh" ? theme.labelZh : theme.labelEn;
  };

  const applyAvatar = (next: CanonicalInsectId | null) => {
    setLocalBotAvatarOverride(props.bot.id, next);
    void Promise.resolve(props.onSaveAvatar?.(props.bot.id, next)).catch(() => {
      // Keep optimistic local override if host does not yet expose ops.setBotAvatar
    });
  };

  return (
    <View
      testID={props.testID ?? `ops-bot-avatar-picker-${props.bot.id}`}
      style={{
        borderTopWidth: 1,
        borderTopColor: palette().border,
        paddingTop: SPACE.md,
        gap: SPACE.sm,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          flexWrap: "wrap",
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: palette().ink,
          }}
        >
          {botAvatarT("pickerTitle")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <If when={isOverridden()}>
            <V2Button
              testID={`ops-bot-avatar-reset-${props.bot.id}`}
              variant="ghost"
              size="xs"
              onPress={() => applyAvatar(null)}
            >
              {botAvatarT("pickerReset")}
            </V2Button>
          </If>
          <If when={Boolean(props.onOpenAppearanceSettings)}>
            <V2Button
              testID="ops-bot-avatar-style-link"
              variant="ghost"
              size="xs"
              onPress={() => props.onOpenAppearanceSettings?.()}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>
                  {`${botAvatarT("pickerMaterialPrefix")}${botAvatarStyleTitle(botAvatarStyle())}`}
                </Text>
                <UiIcon name="chevron-right" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
              </View>
            </V2Button>
          </If>
        </View>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
        <Each of={INSECT_IDS} key={(id) => id}>
          {(insect) => {
            const selected = () => currentInsect() === insect();
            const label = () => insectLabel(insect());
            return (
              <PressableRow
                testID={`ops-bot-avatar-opt-${insect()}`}
                accessibilityLabel={label()}
                tooltip={<LabelTooltip label={label()} />}
                selected={selected()}
                onPress={() => applyAvatar(insect())}
                hoverStyle={{ backgroundColor: selected() ? accentSoft() : palette().surfaceHover }}
                focusVisibleStyle={focusRingStyle()}
                style={{
                  width: CONTROL_HEIGHT.touch,
                  height: CONTROL_HEIGHT.touch,
                  borderRadius: RADIUS.control,
                  borderWidth: selected() ? 1.5 : 1,
                  borderColor: selected() ? palette().primary : palette().border,
                  backgroundColor: selected() ? accentSoft() : palette().surface,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <BloubInsectAvatar
                  id={insect()}
                  size={32}
                  liveEyes={false}
                  accessibilityLabel={label()}
                />
              </PressableRow>
            );
          }}
        </Each>
      </View>

      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
        {isBuiltin() ? botAvatarT("pickerHintBuiltin") : botAvatarT("pickerHintCustom")}
      </Text>
    </View>
  );
}
