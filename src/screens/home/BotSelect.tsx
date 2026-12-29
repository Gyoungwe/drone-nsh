import { Text, View } from "nsh";
import { Select } from "nsh/base";
import { isBuiltinInsectBot, resolveBotInsect, resolveBotMemberInsect } from "../../app/bot-avatar-store";
import { INSECT_IDS, type CanonicalInsectId } from "../../assets/insects/registry";
import type { BotSquadronMember } from "../../client";
import { language } from "../../i18n";
import { popupEnd, popupStart, popupTransition } from "../../motion/popup";
import { BloubInsectAvatar, LabelTooltip, UiIcon } from "../../primitives";
import {
  accentSoft,
  assistantInsect,
  assistantTheme,
  CONTROL_HEIGHT,
  focusRingStyle,
  palette,
  RADIUS,
  SPACE,
  TYPOGRAPHY,
  type InsectId,
} from "../../theme";
import { popupPaper } from "../../theme/overlay";
import { homeStr } from "./strings";

const BOT_SPECIALTIES: Readonly<Record<CanonicalInsectId, { readonly zh: string; readonly en: string }>> = {
  bee: {
    zh: "统筹派工与最终交付",
    en: "Coordination & final delivery",
  },
  dragonfly: {
    zh: "文献检索、精读与引文核验",
    en: "Literature search, reading & citation checks",
  },
  beetle: {
    zh: "多组学计算与脚本分析",
    en: "Multi-omics compute & script analysis",
  },
  mantis: {
    zh: "独立盲审与统计核验",
    en: "Independent review & statistical audit",
  },
  ant: {
    zh: "知识库检索与记忆沉淀",
    en: "Knowledge retrieval & memory synthesis",
  },
};

interface BotSelectEntry {
  readonly value: string;
  readonly title: string;
  readonly specialty: string;
  readonly avatar?: string;
  readonly isBuiltin: boolean;
}

function defaultTitle(id: InsectId): string {
  return language() === "zh" ? assistantTheme(id).labelZh : assistantTheme(id).labelEn;
}

function defaultSpecialty(id: CanonicalInsectId): string {
  return language() === "zh" ? BOT_SPECIALTIES[id].zh : BOT_SPECIALTIES[id].en;
}

/** Backwards-compatible wrapper forwarding legacy `<BotAvatar>` callers to `<BloubInsectAvatar>`. */
export function BotAvatar(props: { id?: string; size?: number; testID?: string }) {
  return (
    <BloubInsectAvatar
      id={props.id ?? "bee"}
      size={props.size ?? 24}
      liveEyes={false}
      testID={props.testID ?? `avatar-${assistantInsect(props.id ?? "bee")}`}
    />
  );
}

export interface BotSelectProps {
  readonly testID?: string;
  readonly value: InsectId;
  readonly onChange: (id: InsectId) => void;
  readonly bots?: readonly BotSquadronMember[];
  /** Keep-alive/visibility gate; `false` unmounts live-eye `<Canvas>`. */
  readonly active?: boolean;
}

export function BotSelect(props: BotSelectProps) {
  const entries = (): readonly BotSelectEntry[] => {
    const builtinEntries: BotSelectEntry[] = INSECT_IDS.map((id) => ({
      value: id,
      title: defaultTitle(id),
      specialty: defaultSpecialty(id),
      isBuiltin: true,
    }));
    const extraBots = (props.bots ?? []).filter(
      (b) => !isBuiltinInsectBot(b.id, { isBuiltin: b.isBuiltin, displayName: language() === "zh" ? b.nameZh : b.nameEn }),
    );
    for (const bot of extraBots) {
      const displayName = (language() === "zh" ? bot.nameZh : bot.nameEn) || bot.id;
      builtinEntries.push({
        value: bot.id,
        title: displayName,
        specialty: bot.role || defaultSpecialty(resolveBotInsect(bot.id)),
        avatar: bot.avatar,
        isBuiltin: false,
      });
    }
    return builtinEntries;
  };

  const selectedValue = () => {
    const raw = props.value;
    if (entries().some((e) => e.value === raw)) return raw;
    return assistantInsect(raw);
  };

  const selectedEntry = (): BotSelectEntry =>
    entries().find((e) => e.value === selectedValue()) ?? entries()[0]!;

  return (
    <Select
      testID={props.testID ?? "composer-bot-select"}
      accessibilityLabel={homeStr("composer.botLabel")}
      value={selectedValue()}
      items={entries().map((e) => ({ value: e.value, title: e.title }))}
      onChange={(event) => {
        if (event.value) props.onChange(event.value as InsectId);
      }}
      trigger={
        <View
          tooltip={<LabelTooltip label={selectedEntry().title} />}
          accessibilityLabel={selectedEntry().title}
          hoverStyle={{ backgroundColor: palette().surfaceHover }}
          focusVisibleStyle={focusRingStyle()}
          style={{
            height: CONTROL_HEIGHT.sm,
            paddingHorizontal: SPACE.smOptical,
            flexDirection: "row",
            alignItems: "center",
            gap: SPACE.xs,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            borderRadius: RADIUS.control,
            backgroundColor: palette().surface,
          }}
        >
          <BloubInsectAvatar
            id={selectedEntry().value}
            avatar={selectedEntry().avatar ? resolveBotMemberInsect(selectedEntry().value, selectedEntry().avatar) : undefined}
            size={28}
            liveEyes={props.active !== false}
            accessibilityLabel={selectedEntry().title}
          />
          <If when={!selectedEntry().isBuiltin}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
                maxWidth: 64,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {selectedEntry().title}
            </Text>
          </If>
          <UiIcon name="chevron-down" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
        </View>
      }
      popupStartingStyle={popupStart()}
      popupEndingStyle={popupEnd()}
      popupStyle={{
        ...popupPaper(),
        ...popupTransition(),
        padding: SPACE.xs,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        minWidth: 236,
      }}
      itemStyle={{
        paddingHorizontal: SPACE.sm,
        paddingVertical: SPACE.smOptical,
        borderRadius: RADIUS.control,
      }}
      renderItem={(entry) => {
        const meta = entries().find((e) => e.value === entry.value) ?? entries()[0]!;
        const isSelected = selectedValue() === meta.value;
        return (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.sm,
              paddingHorizontal: SPACE.xs,
              paddingVertical: SPACE.xxs,
              borderRadius: RADIUS.control,
              backgroundColor: isSelected ? accentSoft() : "transparent",
            }}
          >
            <BloubInsectAvatar
              id={meta.value}
              avatar={meta.avatar ? resolveBotMemberInsect(meta.value, meta.avatar) : undefined}
              size={28}
              liveEyes={false}
              accessibilityLabel={meta.title}
            />
            <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: "600",
                  color: palette().ink,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {meta.title}
              </Text>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  color: palette().inkSubtle,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {meta.specialty}
              </Text>
            </View>
            <If when={isSelected}>
              <UiIcon name="check" size={14} color={palette().primary} strokeWidth={2} />
            </If>
          </View>
        );
      }}
    />
  );
}
