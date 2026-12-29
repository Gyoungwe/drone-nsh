import { cleanup, effect, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type {
  DroneClient,
  HomeShortcutCard,
  UiAccentPalette,
  UiFontSize,
  UiHideableInspectorTab,
  UiHideableSidebarRoute,
  UiOverridesHistoryEntry,
  UiOverridesV1,
  UiReadingLineHeight,
  UiSidebarRoute,
  UiTableDensity,
} from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { droneThemePreset, getBotanicalAccentSpec, SPACE } from "../../theme";
import { getResearchDockPresetSpec } from "../shell/dock-layout-presets";
import { SettingsSectionCard, settingsDividerStyle } from "./SettingsSectionCard";
import {
  WorkbenchHistoryPart,
  WorkbenchHomeCardsPart,
  WorkbenchNavOverridesPart,
} from "./WorkbenchCustomizeParts";
import { WorkbenchVisualPickers } from "./WorkbenchCustomizePickers";

export interface WorkbenchCustomizeCardProps {
  readonly client: DroneClient;
  readonly activeProjectCwd?: string;
  readonly testID?: string;
}

/**
 * L1 Safe Workbench Customization panel in Settings -> Appearance:
 * - 4 curated low-glare botanical-mineral accent palettes
 * - Font size, reading line height, and scientific table density
 * - 4 one-click research Dock layout presets
 * - Sidebar visibility & order (`home` / `settings` locked) + Inspector tabs (`overview` locked)
 * - Home shortcut cards (0–6)
 * - 20-version rollback history, one-click reset, and Safe Mode restart
 */
export function WorkbenchCustomizeCard(props: WorkbenchCustomizeCardProps) {
  const zh = () => language() === "zh";

  let mounted = true;
  effect(() => {
    mounted = true;
    const client = props.client;
    const cwd = props.activeProjectCwd;
    let cancelled = false;
    cleanup(() => { cancelled = true; mounted = false; });
    queueMicrotask(() => {
      if (!cancelled) void uiOverridesStore.load(client, cwd);
    });
  });

  const eff = () => uiOverridesStore.effective();
  const isSafeMode = () => uiOverridesStore.safeMode();
  const isBusy = () => uiOverridesStore.saving();
  const history = () => uiOverridesStore.snapshot()?.history ?? [];

  const buildNextPayload = (patch: Partial<UiOverridesV1>): UiOverridesV1 => {
    const cur = uiOverridesStore.snapshot()?.global;
    return {
      schemaVersion: 1,
      themePreset: patch.themePreset ?? droneThemePreset(),
      accentPalette: patch.accentPalette ?? cur?.accentPalette ?? eff().accentPalette,
      fontSize: patch.fontSize ?? cur?.fontSize ?? eff().fontSize,
      readingLineHeight: patch.readingLineHeight ?? cur?.readingLineHeight ?? eff().readingLineHeight,
      tableDensity: patch.tableDensity ?? cur?.tableDensity ?? eff().tableDensity,
      sidebar: patch.sidebar ?? cur?.sidebar ?? {
        hiddenRoutes: [...eff().sidebar.hiddenRoutes],
        routeOrder: [...eff().sidebar.routeOrder],
      },
      inspector: patch.inspector ?? cur?.inspector ?? {
        hiddenTabs: [...eff().inspector.hiddenTabs],
        overviewSectionOrder: [...eff().inspector.overviewSectionOrder],
        defaultCollapsedSections: [...eff().inspector.defaultCollapsedSections],
      },
      dock: patch.dock ?? cur?.dock ?? {
        activePreset: eff().dock.activePreset,
        customPresets: [...eff().dock.customPresets],
      },
      homeCards: patch.homeCards ?? cur?.homeCards ?? [...eff().homeCards],
    };
  };

  const commitPatch = async (patch: Partial<UiOverridesV1>, summary: string, toastTitle: string): Promise<boolean> => {
    if (isBusy() || isSafeMode()) return false;
    const data = buildNextPayload(patch);
    uiOverridesStore.preview(data);
    const saved = await uiOverridesStore.apply(props.client, {
      scope: "global",
      cwd: props.activeProjectCwd,
      data,
      summary,
    });
    if (saved && mounted) droneToast.push({ title: toastTitle, tone: "success" });
    return Boolean(saved);
  };

  const handleAccentSelect = (accent: UiAccentPalette) => {
    const spec = getBotanicalAccentSpec(accent);
    const label = zh() ? spec.labelZh : spec.labelEn;
    void commitPatch({ accentPalette: accent }, zh() ? `切换强调色板：${label}` : `Accent palette: ${label}`, zh() ? "强调色板已即时生效" : "Accent palette applied");
  };

  const handleFontSizeChange = (size: UiFontSize) =>
    void commitPatch({ fontSize: size }, zh() ? `字号调整为 ${size}px` : `Font size: ${size}px`, zh() ? `全局字号已设为 ${size}px` : `Font size set to ${size}px`);

  const handleLineHeightChange = (readingLineHeight: UiReadingLineHeight) => {
    const label = readingLineHeight === "compact" ? (zh() ? "紧凑行距" : "Compact") : readingLineHeight === "relaxed" ? (zh() ? "舒展行距" : "Relaxed") : (zh() ? "标准行距" : "Standard");
    void commitPatch({ readingLineHeight }, zh() ? `阅读行距：${label}` : `Line height: ${label}`, zh() ? "阅读行距已更新" : "Reading line height updated");
  };

  const handleTableDensityChange = (tableDensity: UiTableDensity) => {
    const label = tableDensity === "compact" ? (zh() ? "高密表格" : "Compact") : (zh() ? "标准密度" : "Normal");
    void commitPatch({ tableDensity }, zh() ? `表格密度：${label}` : `Table density: ${label}`, zh() ? "界面密度已更新" : "Table density updated");
  };

  const handleDockPresetSelect = (presetId: string) => {
    if (isBusy() || isSafeMode()) return;
    const prevPreset = eff().dock.activePreset;
    const spec = getResearchDockPresetSpec(presetId);
    const label = zh() ? spec.labelZh : spec.labelEn;
    uiOverridesStore.requestDockPreset(presetId);
    void commitPatch(
      { dock: { activePreset: presetId, customPresets: [...eff().dock.customPresets] } },
      zh() ? `切换科研布局预设：${label}` : `Dock preset: ${label}`,
      zh() ? "科研工作台布局已切换" : "Workbench dock preset applied",
    ).then((ok) => {
      if (!ok && prevPreset && prevPreset !== presetId) uiOverridesStore.requestDockPreset(prevPreset);
    });
  };

  const handleSidebarUpdate = (sidebar: { readonly routeOrder: readonly UiSidebarRoute[]; readonly hiddenRoutes: readonly UiHideableSidebarRoute[] }) =>
    void commitPatch({ sidebar }, "更新侧栏导航显隐与排序", zh() ? "侧栏导航配置已保存" : "Sidebar navigation saved");

  const handleInspectorUpdate = (hiddenTabs: readonly UiHideableInspectorTab[]) =>
    void commitPatch({ inspector: { ...eff().inspector, hiddenTabs } }, "更新右栏页签显隐", zh() ? "右栏页签配置已保存" : "Inspector tabs saved");

  const handleHomeCardsChange = (homeCards: readonly HomeShortcutCard[]) =>
    void commitPatch({ homeCards: homeCards.slice(0, 6) }, `更新首页快捷卡（${homeCards.length} 张）`, zh() ? "首页快捷卡已保存" : "Home shortcut cards saved");

  const handleRollback = (entry: UiOverridesHistoryEntry) => {
    if (isBusy()) return;
    void uiOverridesStore.rollback(props.client, entry.scope, entry.id, props.activeProjectCwd).then((snap) => {
      if (snap && mounted) droneToast.push({ title: zh() ? "已回滚至所选历史版本" : "Restored selected snapshot", tone: "success" });
    });
  };

  const handleResetDefault = () => {
    if (isBusy()) return;
    void uiOverridesStore.reset(props.client, "global", props.activeProjectCwd).then((snap) => {
      if (snap && mounted) droneToast.push({ title: zh() ? "已一键恢复官方默认工作台" : "Restored default workbench", tone: "success" });
    });
  };

  const handleRestartSafeMode = () => {
    uiOverridesStore.enterSafeMode("cli_flag");
    droneToast.push({
      title: zh() ? "已进入安全模式" : "Entered Safe Mode",
      description: zh() ? "所有自定义外观、布局与快捷卡已临时屏蔽，可随时在顶部横幅恢复。" : "Customizations are paused; resume anytime from the top banner.",
      tone: "info",
    });
  };

  return (
    <SettingsSectionCard
      testID={props.testID ?? "workbench-customize-card"}
      title={zh() ? "工作台定制" : "Workbench Customization"}
      subtitle={zh()
        ? "安全调整植物矿物强调色、排版密度、科研分屏预设、侧栏顺序与首页快捷入口，随时可回滚。"
        : "Safely tailor botanical accents, reading density, research dock presets, navigation, and shortcuts with full rollback."}
      trailing={
        <If when={isSafeMode()}>
          <MetaTag testID="customize-safemode-tag" tone="warn">
            {zh() ? "安全模式" : "Safe Mode"}
          </MetaTag>
        </If>
      }
    >
      <If when={Boolean(uiOverridesStore.error())}>
        <InlineBanner
          testID="customize-error-banner"
          tone="err"
          title={uiOverridesStore.error()!}
          actions={
            <V2Button testID="customize-error-dismiss-btn" variant="ghost" size="xs" onPress={() => uiOverridesStore.clearError()}>
              {zh() ? "关闭" : "Dismiss"}
            </V2Button>
          }
        />
      </If>

      <WorkbenchVisualPickers
        accentPalette={eff().accentPalette}
        fontSize={eff().fontSize}
        readingLineHeight={eff().readingLineHeight}
        tableDensity={eff().tableDensity}
        activeDockPreset={eff().dock.activePreset}
        safeMode={isSafeMode()}
        disabled={isBusy()}
        onAccentSelect={handleAccentSelect}
        onFontSizeChange={handleFontSizeChange}
        onLineHeightChange={handleLineHeightChange}
        onTableDensityChange={handleTableDensityChange}
        onDockPresetSelect={handleDockPresetSelect}
      />

      <View style={settingsDividerStyle()}>
        <WorkbenchNavOverridesPart
          routeOrder={eff().sidebar.routeOrder}
          hiddenRoutes={eff().sidebar.hiddenRoutes}
          hiddenInspectorTabs={eff().inspector.hiddenTabs}
          disabled={isSafeMode() || isBusy()}
          onUpdateSidebar={handleSidebarUpdate}
          onUpdateInspectorTabs={handleInspectorUpdate}
        />
      </View>

      <View style={settingsDividerStyle()}>
        <WorkbenchHomeCardsPart
          cards={eff().homeCards}
          disabled={isSafeMode() || isBusy()}
          onChangeCards={handleHomeCardsChange}
        />
      </View>

      <View style={{ gap: SPACE.sm, ...settingsDividerStyle() }}>
        <WorkbenchHistoryPart history={history()} disabled={isBusy()} onRollback={handleRollback} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: SPACE.sm, paddingTop: SPACE.xs }}>
          <V2Button testID="customize-reset-default-btn" variant="secondary" size="sm" disabled={isBusy()} onPress={handleResetDefault}>
            {zh() ? "一键恢复默认" : "Reset to Defaults"}
          </V2Button>
          <V2Button testID="customize-safe-mode-restart-btn" variant="ghost" size="sm" disabled={isBusy() || isSafeMode()} onPress={handleRestartSafeMode}>
            {zh() ? "以安全模式重启" : "Restart in Safe Mode"}
          </V2Button>
        </View>
      </View>
    </SettingsSectionCard>
  );
}
