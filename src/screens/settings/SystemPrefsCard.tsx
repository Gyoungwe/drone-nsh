import { Text, View } from "nsh";
import {
  closeToTrayEnabled,
  formatShortcutLabel,
  quickCaptureEnabled,
  setCloseToTrayEnabled,
  setQuickCaptureEnabled,
} from "../../app/desktop-integration";
import type { DroneClient } from "../../client";
import { language, type Language } from "../../i18n";
import { Segmented, Switch } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import {
  droneFontSize,
  droneThemePreset,
  palette,
  RADIUS,
  scaledFontSize,
  setDroneFontSize,
  setDroneThemePreset,
  surfaceProps,
  type DroneFontSize,
  type DroneThemePreset,
} from "../../theme";
import { AppUpdatesCard } from "./AppUpdatesCard";
import { settingsT } from "./strings";

export interface SystemPrefsCardProps {
  readonly client: DroneClient;
  readonly connected: boolean;
  readonly onLanguageChange: (next: Language) => void;
}

/**
 * Top-level System Preferences card anchored to the bottom status bar "System Settings" entry:
 * 1. Appearance theme (Soft Light Glass / Warm Alabaster, 0-restart)
 * 2. Global font size (13 / 14 / 15 / 16 px + Cmd+/Cmd-/Cmd+0 live scaling)
 * 3. Interface language (Chinese / English)
 * 4. Version & updates (`AppUpdatesCard`)
 */
export function SystemPrefsCard(props: SystemPrefsCardProps) {
  const isZh = () => language() === "zh";

  const handleThemeChange = (next: DroneThemePreset) => {
    setDroneThemePreset(next);
    droneToast.push({
      title: isZh()
        ? next === "light-glass" ? "已切换至浅色液态玻璃主题" : "已切换至温润亚麻主题"
        : next === "light-glass" ? "Switched to Soft Light Glass" : "Switched to Warm Alabaster",
      tone: "success",
      durationMs: 2400,
    });
  };

  const handleFontSizeChange = (next: DroneFontSize) => {
    setDroneFontSize(next);
    droneToast.push({
      title: isZh() ? `全局字号已调整为 ${next}px` : `Global font size set to ${next}px`,
      description: isZh() ? "可使用 ⌘+ / ⌘- / ⌘0 随时实时缩放。" : "Use ⌘+ / ⌘- / ⌘0 anytime to scale live.",
      tone: "info",
      durationMs: 2400,
    });
  };

  return (
    <View testID="settings-system-prefs" style={{ gap: 14 }}>
      <View
        testID="settings-section-appearance"
        style={{
          ...surfaceProps("card"),
          borderWidth: 1,
          borderRadius: RADIUS.panel,
          padding: 14,
          gap: 14,
        }}
      >
        <View style={{ gap: 2 }}>
          <Text style={{ fontSize: scaledFontSize(13.5), fontWeight: "600", color: palette().ink }}>
            {isZh() ? "系统偏好设置" : "System Preferences"}
          </Text>
          <Text style={{ fontSize: scaledFontSize(11.5), color: palette().inkSubtle }}>
            {isZh()
              ? "外观材质、全局字号与语言均支持零重启实时生效，主阅读区始终保持低眩光。"
              : "Theme, global font size, and language apply instantly without restart."}
          </Text>
        </View>

        {/* 1. Appearance Theme */}
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: scaledFontSize(12), fontWeight: "500", color: palette().ink }}>
            {isZh() ? "外观主题" : "Appearance Theme"}
          </Text>
          <Segmented<DroneThemePreset>
            testID="settings-theme-preset-seg"
            label={isZh() ? "外观主题" : "Appearance Theme"}
            value={droneThemePreset()}
            onChange={handleThemeChange}
            options={[
              {
                value: "light-glass",
                label: isZh() ? "浅色液态玻璃 · 暖玉陶土" : "Soft Light Glass · Terracotta",
              },
              {
                value: "warm-alabaster",
                label: isZh() ? "温润亚麻 · 植物松绿" : "Warm Alabaster · Botanical Pine",
              },
            ]}
          />
        </View>

        {/* 2. Global Font Size */}
        <View
          style={{
            gap: 6,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: 12,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontSize: scaledFontSize(12), fontWeight: "500", color: palette().ink }}>
              {isZh() ? "全局字体大小" : "Global Font Size"}
            </Text>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>⌘+ / ⌘- / ⌘0</Text>
          </View>
          <Segmented<string>
            testID="settings-font-size-seg"
            label={isZh() ? "全局字体大小" : "Global Font Size"}
            value={String(droneFontSize())}
            onChange={(next) => handleFontSizeChange(Number(next) as DroneFontSize)}
            options={[
              { value: "13", label: isZh() ? "紧凑 13px" : "Compact 13px" },
              { value: "14", label: isZh() ? "标准 14px" : "Standard 14px" },
              { value: "15", label: isZh() ? "舒适 15px" : "Comfy 15px" },
              { value: "16", label: isZh() ? "大号 16px" : "Large 16px" },
            ]}
          />
        </View>

        {/* 3. Interface Language */}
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
          <Text style={{ fontSize: scaledFontSize(12), fontWeight: "500", color: palette().ink }}>
            {settingsT("languageLabel")}
          </Text>
          <Segmented<Language>
            testID="settings-language-seg"
            label={settingsT("languageLabel")}
            value={language()}
            onChange={props.onLanguageChange}
            options={[
              { value: "zh", label: settingsT("languageZh") },
              { value: "en", label: settingsT("languageEn") },
            ]}
          />
        </View>

        {/* 4. Desktop Integration (Tray keep-alive + Global Quick Capture shortcut) */}
        <View
          testID="settings-section-desktop-integration"
          style={{
            gap: 10,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: 12,
          }}
        >
          <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: palette().ink }}>
            {isZh() ? "桌面集成" : "Desktop Integration"}
          </Text>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: scaledFontSize(12), fontWeight: "500", color: palette().ink }}>
                {isZh() ? "关窗退居菜单栏托盘" : "Keep running in menu bar tray on close"}
              </Text>
              <Text style={{ fontSize: scaledFontSize(11), color: palette().inkSubtle }}>
                {isZh()
                  ? "菜单栏实时显示运行中作业与会话数，支持一键唤回与新建研究。"
                  : "Shows live running jobs and sessions in the menu bar tray."}
              </Text>
            </View>
            <Switch
              testID="settings-close-to-tray-switch"
              checked={closeToTrayEnabled()}
              accessibilityLabel={isZh() ? "关窗退居菜单栏托盘" : "Keep running in menu bar tray on close"}
              onCheckedChange={(next) => {
                setCloseToTrayEnabled(next);
                droneToast.push({
                  title: next
                    ? (isZh() ? "已开启菜单栏托盘保活" : "Menu bar tray keep-alive enabled")
                    : (isZh() ? "已关闭菜单栏托盘保活" : "Menu bar tray keep-alive disabled"),
                  tone: "info",
                  durationMs: 2200,
                });
              }}
            />
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: scaledFontSize(12), fontWeight: "500", color: palette().ink }}>
                {isZh()
                  ? `全局快捕快捷键（${formatShortcutLabel()}）`
                  : `Global Quick Capture (${formatShortcutLabel()})`}
              </Text>
              <Text style={{ fontSize: scaledFontSize(11), color: palette().inkSubtle }}>
                {isZh()
                  ? "在 Zotero、浏览器或终端任意处一键呼出快捕条，写入知识库或后台发问。"
                  : "Summon Quick Capture from Zotero, browser, or terminal to save or ask Drone."}
              </Text>
            </View>
            <Switch
              testID="settings-quick-capture-switch"
              checked={quickCaptureEnabled()}
              accessibilityLabel={isZh() ? "全局快捕快捷键" : "Global Quick Capture shortcut"}
              onCheckedChange={(next) => {
                setQuickCaptureEnabled(next);
                droneToast.push({
                  title: next
                    ? (isZh() ? `已开启全局快捕（${formatShortcutLabel()}）` : `Quick Capture enabled (${formatShortcutLabel()})`)
                    : (isZh() ? "已关闭全局快捕快捷键" : "Global Quick Capture disabled"),
                  tone: "info",
                  durationMs: 2200,
                });
              }}
            />
          </View>
        </View>
      </View>

      {/* 4. Version & Signed Hot-Update / Homebrew Upgrade Panel */}
      <AppUpdatesCard client={props.client} connected={props.connected} />
    </View>
  );
}
