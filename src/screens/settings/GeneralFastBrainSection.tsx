import { signal, Text, View } from "nsh";
import type { ConnectionState, DroneClient, DroneSettingsSnapshot, FastBrainStatus } from "../../client";
import { language, setLanguage, type Language } from "../../i18n";
import { InlineBanner, Segmented, Switch } from "../../primitives";
import {
  droneThemePreset,
  palette,
  RADIUS,
  setDroneThemePreset,
  surfaceProps,
  type DroneThemePreset,
} from "../../theme";
import { AppUpdatesCard } from "./AppUpdatesCard";
import { extractErrorMessage } from "./helpers";
import { settingsT } from "./strings";
import { TaskAssistance } from "./TaskAssistance";

export interface GeneralFastBrainSectionProps {
  readonly client: DroneClient;
  readonly connectionState: ConnectionState;
  readonly autoCompact: boolean;
  readonly permissionMode: DroneSettingsSnapshot["permissionMode"];
  readonly onFastBrainChange?: (status: FastBrainStatus) => void;
  readonly onAutoCompactChange: (next: boolean) => void;
  readonly onPermissionModeChange: (next: DroneSettingsSnapshot["permissionMode"]) => void;
}

export function GeneralFastBrainSection(props: GeneralFastBrainSectionProps) {
  const prefError = signal<string | null>(null);

  const handleAutoCompact = (next: boolean) => {
    prefError.set(null);
    const prev = props.autoCompact;
    props.onAutoCompactChange(next);
    void props.client.settings.patch({ autoCompact: next }).catch((err) => {
      props.onAutoCompactChange(prev);
      prefError.set(extractErrorMessage(err, "保存自动上下文压缩设置失败", "Failed to save auto-compact setting"));
    });
  };

  const handleLanguage = (next: Language) => {
    prefError.set(null);
    const prev = language();
    setLanguage(next);
    void props.client.settings.patch({ language: next }).catch((err) => {
      setLanguage(prev);
      prefError.set(extractErrorMessage(err, "保存界面语言失败", "Failed to save language preference"));
    });
  };

  const handlePermissionMode = (next: DroneSettingsSnapshot["permissionMode"]) => {
    prefError.set(null);
    const prev = props.permissionMode;
    props.onPermissionModeChange(next);
    void props.client.settings.patch({ permissionMode: next }).catch((err) => {
      props.onPermissionModeChange(prev);
      prefError.set(extractErrorMessage(err, "保存权限档位失败", "Failed to save permission tier"));
    });
  };

  const isZh = () => language() === "zh";

  return (
    <View testID="settings-tab-fastbrain" style={{ gap: 20 }}>
      {/* 0. Appearance & Interface (0-restart Soft Light Glass / Warm Alabaster switcher) */}
      <View
        testID="settings-section-appearance"
        style={{
          ...surfaceProps("card"),
          borderWidth: 1,
          borderRadius: RADIUS.panel,
          padding: 14,
          gap: 10,
        }}
      >
        <View style={{ gap: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "外观与界面" : "Appearance & Interface"}
          </Text>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {isZh()
              ? "实时零重启切换工作台视觉材质，主阅读区始终保持低眩光柔纸底色。"
              : "Switch workbench material instantly without restart; reading stage stays low-glare."}
          </Text>
        </View>
        <Segmented<DroneThemePreset>
          testID="settings-theme-preset-seg"
          label={isZh() ? "外观与界面" : "Appearance & Interface"}
          value={droneThemePreset()}
          onChange={(next) => setDroneThemePreset(next)}
          options={[
            {
              value: "light-glass",
              label: isZh() ? "浅色液态玻璃（推荐）" : "Soft Light Glass (Recommended)",
            },
            {
              value: "warm-alabaster",
              label: isZh() ? "温润亚麻（纯净护眼）" : "Warm Alabaster (Matte)",
            },
          ]}
        />
      </View>

      {/* 1. Version & Signed Hot-Update / Homebrew Upgrade Panel */}
      <AppUpdatesCard
        client={props.client}
        connected={props.connectionState === "connected"}
      />

      {/* 2. Task Assistance (Local Laya HuggingFace + Jev Model Switcher) */}
      <TaskAssistance
        client={props.client}
        connected={props.connectionState === "connected"}
        onStatusChange={props.onFastBrainChange}
      />

      {/* 2. General Session Preferences (Lightweight Paper Light hairline rows) */}
      <View
        testID="settings-section-session"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 16,
          gap: 14,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
          {settingsT("sectionSession")}
        </Text>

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

        {/* Interface Language (compact inline Segmented, NOT fullWidth) */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: 12,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
            {settingsT("languageLabel")}
          </Text>
          <Segmented<Language>
            testID="settings-language-seg"
            label={settingsT("languageLabel")}
            value={language()}
            onChange={handleLanguage}
            options={[
              { value: "zh", label: settingsT("languageZh") },
              { value: "en", label: settingsT("languageEn") },
            ]}
          />
        </View>

        {/* Permission Tier (compact inline Segmented, NOT fullWidth) */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: 12,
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
      </View>
    </View>
  );
}
