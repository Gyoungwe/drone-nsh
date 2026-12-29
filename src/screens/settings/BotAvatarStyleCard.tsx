import { Text, View, windowSize } from "nsh";
import type { DroneClient, DroneSettingsSnapshot } from "../../client";
import { motionReduced } from "../../motion";
import { BloubInsectAvatar, PressableRow, Switch } from "../../primitives";
import {
  accentSoft,
  BOT_AVATAR_STYLES,
  botAvatarLiveEyes,
  botAvatarStyle,
  focusRingStyle,
  palette,
  RADIUS,
  resolveWindowSizeClass,
  setBotAvatarLiveEyes,
  setBotAvatarStyle,
  SPACE,
  TYPOGRAPHY,
  type BotAvatarStyle,
} from "../../theme";
import { SettingsSectionCard, settingsDividerStyle } from "./SettingsSectionCard";
import { botAvatarStyleDesc, botAvatarStyleTitle, botAvatarT } from "./strings-bot-avatar";

export interface BotAvatarStyleCardProps {
  readonly client?: DroneClient;
  /** Keep-alive/visibility gate; `false` unmounts plush preview live-eye `<Canvas>`. */
  readonly active?: boolean;
  readonly testID?: string;
}

/**
 * Settings -> Appearance card for global Bloub insect avatar material (`plush | flat | sticker | led`)
 * and zero-WebGL live-eyes toggle. 0-restart reactive locally + silent Host `settings.patch` sync.
 */
export function BotAvatarStyleCard(props: BotAvatarStyleCardProps) {
  const sizeClass = () => resolveWindowSizeClass(windowSize().width);
  const twoCol = () => sizeClass() === "compact" || sizeClass() === "medium";
  const tileBasis = () => (twoCol() ? "48%" : "23%");

  const patchHostSettings = (patch: Partial<DroneSettingsSnapshot>) => {
    if (!props.client?.settings?.patch) return;
    void props.client.settings.patch(patch).catch(() => {
      // Backwards-compatible with older hosts that do not yet recognize botAvatarStyle/botAvatarLiveEyes
    });
  };

  const handleSelectStyle = (style: BotAvatarStyle) => {
    setBotAvatarStyle(style);
    patchHostSettings({ botAvatarStyle: style });
  };

  const handleToggleLiveEyes = (enabled: boolean) => {
    setBotAvatarLiveEyes(enabled);
    patchHostSettings({ botAvatarLiveEyes: enabled });
  };

  const liveEyesDesc = () => {
    if (motionReduced()) return botAvatarT("liveEyesDescReduced");
    if (botAvatarStyle() !== "plush") return botAvatarT("liveEyesDescStatic");
    return botAvatarT("liveEyesDescActive");
  };

  return (
    <SettingsSectionCard
      testID={props.testID ?? "settings-bot-avatar-style-card"}
      title={botAvatarT("cardTitle")}
      subtitle={botAvatarT("cardSubtitle")}
    >
      <View
        testID="settings-bot-avatar-style-grid"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: SPACE.sm,
        }}
      >
        <Each of={BOT_AVATAR_STYLES} key={(s) => s}>
          {(style) => {
            const selected = () => botAvatarStyle() === style();
            const title = () => botAvatarStyleTitle(style());
            const desc = () => botAvatarStyleDesc(style());
            return (
              <PressableRow
                testID={`settings-bot-style-tile-${style()}`}
                accessibilityLabel={title()}
                selected={selected()}
                onPress={() => handleSelectStyle(style())}
                hoverStyle={{ backgroundColor: selected() ? accentSoft() : palette().surfaceHover }}
                focusVisibleStyle={focusRingStyle()}
                style={{
                  flexGrow: 1,
                  flexBasis: tileBasis(),
                  minWidth: twoCol() ? 132 : 120,
                  padding: SPACE.md,
                  borderRadius: RADIUS.overlay,
                  borderWidth: selected() ? 1.5 : 1,
                  borderColor: selected() ? palette().primary : palette().border,
                  backgroundColor: selected() ? accentSoft() : palette().surface,
                  alignItems: "center",
                  gap: SPACE.smOptical,
                  position: "relative",
                }}
              >
                <If when={selected()}>
                  <View
                    testID={`settings-bot-style-selected-${style()}`}
                    style={{
                      position: "absolute",
                      top: SPACE.sm,
                      right: SPACE.sm,
                      width: SPACE.sm,
                      height: SPACE.sm,
                      borderRadius: RADIUS.pill,
                      backgroundColor: palette().primary,
                    }}
                  />
                </If>
                <BloubInsectAvatar
                  id="bee"
                  styleOverride={style()}
                  size={48}
                  liveEyes={props.active !== false && style() === "plush"}
                  accessibilityLabel={title()}
                />
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "600",
                    color: palette().ink,
                    textAlign: "center",
                  }}
                >
                  {title()}
                </Text>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    color: palette().inkSubtle,
                    textAlign: "center",
                    numberOfLines: 2,
                  }}
                >
                  {desc()}
                </Text>
              </PressableRow>
            );
          }}
        </Each>
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.md,
          ...settingsDividerStyle(),
        }}
      >
        <View style={{ flex: 1, gap: SPACE.xxs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink }}>
            {botAvatarT("liveEyesTitle")}
          </Text>
          <Text
            testID="settings-bot-live-eyes-desc"
            style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}
          >
            {liveEyesDesc()}
          </Text>
        </View>
        <Switch
          testID="settings-bot-live-eyes-switch"
          checked={botAvatarLiveEyes()}
          disabled={botAvatarStyle() !== "plush"}
          onCheckedChange={handleToggleLiveEyes}
          accessibilityLabel={botAvatarT("liveEyesTitle")}
        />
      </View>
    </SettingsSectionCard>
  );
}
