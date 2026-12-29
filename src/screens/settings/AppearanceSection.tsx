import { signal, Text, View } from "nsh";
import type { DroneClient, DroneSettingsSnapshot } from "../../client";
import { language, setLanguage, type Language } from "../../i18n";
import { InlineBanner, Segmented, Switch } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { palette } from "../../theme";
import { BotAvatarStyleCard } from "./BotAvatarStyleCard";
import { CompactionThresholdRow } from "./CompactionThresholdRow";
import { ComputerUseSettingsCard } from "./ComputerUseSettingsCard";
import { extractErrorMessage } from "./helpers";
import { SETTINGS_CARD, SettingsSectionCard, settingsDividerStyle } from "./SettingsSectionCard";
import { ShelfListHeader } from "./ShelfListHeader";
import { settingsT } from "./strings";
import { iaT } from "./strings-ia";
import { SystemPrefsCard } from "./SystemPrefsCard";
import { WorkbenchCustomizeCard } from "./WorkbenchCustomizeCard";
import { CustomPanelsSection } from "./CustomPanelsSection";

export interface AppearanceSectionProps {
  readonly client: DroneClient;
  readonly active?: boolean;
  readonly activeProjectCwd?: string;
  readonly autoCompact: boolean;
  readonly compactionMaxTriggerTokens?: number | null;
  readonly permissionMode: DroneSettingsSnapshot["permissionMode"];
  readonly onAutoCompactChange: (next: boolean) => void;
  readonly onCompactionMaxTriggerTokensChange?: (next: number | null) => void;
  readonly onPermissionModeChange: (next: DroneSettingsSnapshot["permissionMode"]) => void;
}

/** 外观: theme, font size, language and desktop integration, plus session preferences. */
export function AppearanceSection(props: AppearanceSectionProps) {
  const prefError = signal<string | null>(null);
  const isZh = () => language() === "zh";

  const handleAutoCompact = (next: boolean) => {
    prefError.set(null);
    const prev = props.autoCompact;
    props.onAutoCompactChange(next);
    void props.client.settings.patch({ autoCompact: next }).then(() => {
      droneToast.push({
        title: isZh() ? "设置已保存" : "Settings saved",
        tone: "success",
      });
    }).catch((err) => {
      props.onAutoCompactChange(prev);
      prefError.set(extractErrorMessage(err, "保存自动上下文压缩设置失败", "Failed to save auto-compact setting"));
    });
  };

  const handleLanguage = (next: Language) => {
    prefError.set(null);
    const prev = language();
    setLanguage(next);
    void props.client.settings.patch({ language: next }).then(() => {
      droneToast.push({
        title: next === "zh" ? "界面语言已切换为简体中文" : "Language switched to English",
        tone: "success",
      });
    }).catch((err) => {
      setLanguage(prev);
      prefError.set(extractErrorMessage(err, "保存界面语言失败", "Failed to save language preference"));
    });
  };

  const handlePermissionMode = (next: DroneSettingsSnapshot["permissionMode"]) => {
    prefError.set(null);
    const prev = props.permissionMode;
    props.onPermissionModeChange(next);
    void props.client.settings.patch({ permissionMode: next }).then(() => {
      droneToast.push({
        title: isZh() ? "权限档位已保存" : "Permission tier saved",
        tone: "success",
      });
    }).catch((err) => {
      props.onPermissionModeChange(prev);
      prefError.set(extractErrorMessage(err, "保存权限档位失败", "Failed to save permission tier"));
    });
  };

  return (
    <View testID="settings-tab-appearance" style={{ gap: SETTINGS_CARD.stackGap }}>
      <ShelfListHeader
        variant="page"
        testID="appearance-page-header"
        titleTestID="appearance-page-title"
        title={iaT("appearanceTitle")}
        subtitle={iaT("appearanceSubtitle")}
      />
      <SystemPrefsCard hideHeader onLanguageChange={handleLanguage} />
      <WorkbenchCustomizeCard client={props.client} activeProjectCwd={props.activeProjectCwd} />
      <CustomPanelsSection client={props.client} activeProjectCwd={props.activeProjectCwd} />
      <BotAvatarStyleCard client={props.client} active={props.active} />
      <ComputerUseSettingsCard client={props.client} />

      <SettingsSectionCard testID="settings-section-session" title={iaT("sessionTitle")}>
        <If when={prefError() !== null}>
          <InlineBanner
            testID="settings-general-error"
            tone="err"
            title={prefError()!}
          />
        </If>

        {/* Auto Context Compact */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
              {settingsT("autoCompactLabel")}
            </Text>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("autoCompactDesc")}
            </Text>
          </View>
          <Switch
            testID="settings-autocompact-switch"
            checked={props.autoCompact}
            onCheckedChange={handleAutoCompact}
            accessibilityLabel={settingsT("autoCompactLabel")}
          />
        </View>

        <CompactionThresholdRow
          client={props.client}
          autoCompact={props.autoCompact}
          value={props.compactionMaxTriggerTokens ?? null}
          onChange={(next) => props.onCompactionMaxTriggerTokensChange?.(next)}
        />

        {/* Permission Tier */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            ...settingsDividerStyle(),
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
            {settingsT("permissionLabel")}
          </Text>
          <Segmented<DroneSettingsSnapshot["permissionMode"]>
            testID="settings-permission-seg"
            label={settingsT("permissionLabel")}
            value={props.permissionMode}
            onChange={handlePermissionMode}
            options={[
              { value: "default", label: settingsT("permissionDefault") },
              { value: "full", label: settingsT("permissionFull") },
            ]}
          />
        </View>
      </SettingsSectionCard>
    </View>
  );
}
