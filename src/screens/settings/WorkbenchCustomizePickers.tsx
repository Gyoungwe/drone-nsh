import { Text, View } from "nsh";
import type {
  UiAccentPalette,
  UiFontSize,
  UiReadingLineHeight,
  UiTableDensity,
} from "../../client";
import { language } from "../../i18n";
import { MetaTag, PressableRow, Segmented, UiIcon } from "../../primitives";
import {
  accentSoft,
  BOTANICAL_ACCENT_PALETTES,
  palette,
  RADIUS,
  SPACE,
  TYPOGRAPHY,
} from "../../theme";
import { RESEARCH_DOCK_PRESETS } from "../shell/dock-layout-presets";
import { settingsDividerStyle } from "./SettingsSectionCard";

export function WorkbenchVisualPickers(props: {
  readonly accentPalette: UiAccentPalette;
  readonly fontSize: UiFontSize;
  readonly readingLineHeight: UiReadingLineHeight;
  readonly tableDensity: UiTableDensity;
  readonly activeDockPreset: string;
  readonly safeMode: boolean;
  readonly disabled: boolean;
  readonly onAccentSelect: (accent: UiAccentPalette) => void;
  readonly onFontSizeChange: (size: UiFontSize) => void;
  readonly onLineHeightChange: (lh: UiReadingLineHeight) => void;
  readonly onTableDensityChange: (density: UiTableDensity) => void;
  readonly onDockPresetSelect: (presetId: string) => void;
}) {
  const zh = () => language() === "zh";

  return (
    <View style={{ gap: SPACE.md }}>
      {/* 1. Botanical-mineral accent palette (4-of-1) */}
      <View testID="customize-accent-section" style={{ gap: SPACE.sm }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "植物矿物强调色板" : "Botanical-Mineral Accent Palette"}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
          <Each of={BOTANICAL_ACCENT_PALETTES} key={(a) => a.id}>
            {(spec) => {
              const selected = () => !props.safeMode && props.accentPalette === spec().id;
              return (
                <PressableRow
                  testID={`customize-accent-${spec().id}`}
                  selected={selected()}
                  disabled={props.safeMode || props.disabled}
                  radius={RADIUS.control}
                  accessibilityLabel={zh() ? spec().labelZh : spec().labelEn}
                  onPress={() => props.onAccentSelect(spec().id)}
                  style={{
                    flexGrow: 1,
                    flexBasis: 132,
                    minWidth: 120,
                    paddingHorizontal: SPACE.mdOptical,
                    paddingVertical: SPACE.sm,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: selected() ? spec().primary : palette().border,
                    backgroundColor: selected() ? accentSoft() : palette().canvas,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: SPACE.sm,
                  }}
                >
                  <View
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: RADIUS.swatch,
                      backgroundColor: spec().primary,
                      flexShrink: 0,
                    }}
                  />
                  <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: selected() ? "600" : "500", color: palette().ink, numberOfLines: 1 }}>
                    {zh() ? spec().labelZh : spec().labelEn}
                  </Text>
                  <If when={selected()}>
                    <UiIcon name="check" size={12} color={spec().primary} strokeWidth={2} />
                  </If>
                </PressableRow>
              );
            }}
          </Each>
        </View>
      </View>

      {/* 2. Font size & reading/table density */}
      <View testID="customize-density-section" style={{ gap: SPACE.sm, ...settingsDividerStyle() }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "字号与界面密度" : "Typography & Density"}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.md, alignItems: "center" }}>
          <Segmented<string>
            testID="customize-font-size-seg"
            shape="control"
            label={zh() ? "字号档位" : "Font size"}
            value={String(props.fontSize)}
            onChange={(v) => { if (!props.safeMode && !props.disabled) props.onFontSizeChange(Number(v) as UiFontSize); }}
            options={[
              { value: "13", label: zh() ? "紧凑 13" : "13px", disabled: props.safeMode || props.disabled },
              { value: "14", label: zh() ? "标准 14" : "14px", disabled: props.safeMode || props.disabled },
              { value: "15", label: zh() ? "舒适 15" : "15px", disabled: props.safeMode || props.disabled },
              { value: "16", label: zh() ? "大号 16" : "16px", disabled: props.safeMode || props.disabled },
            ]}
          />
          <Segmented<UiReadingLineHeight>
            testID="customize-line-height-seg"
            shape="control"
            label={zh() ? "阅读行距" : "Reading line height"}
            value={props.readingLineHeight}
            onChange={(v) => { if (!props.safeMode && !props.disabled) props.onLineHeightChange(v); }}
            options={[
              { value: "compact", label: zh() ? "紧凑行距" : "Compact", disabled: props.safeMode || props.disabled },
              { value: "standard", label: zh() ? "标准行距" : "Standard", disabled: props.safeMode || props.disabled },
              { value: "relaxed", label: zh() ? "舒展行距" : "Relaxed", disabled: props.safeMode || props.disabled },
            ]}
          />
          <Segmented<UiTableDensity>
            testID="customize-table-density-seg"
            shape="control"
            label={zh() ? "数据密度" : "Table density"}
            value={props.tableDensity}
            onChange={(v) => { if (!props.safeMode && !props.disabled) props.onTableDensityChange(v); }}
            options={[
              { value: "compact", label: zh() ? "高密表格" : "Compact", disabled: props.safeMode || props.disabled },
              { value: "normal", label: zh() ? "标准密度" : "Normal", disabled: props.safeMode || props.disabled },
            ]}
          />
        </View>
      </View>

      {/* 3. Research Dock Presets (4-of-1) */}
      <View testID="customize-dock-presets-section" style={{ gap: SPACE.sm, ...settingsDividerStyle() }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "科研工作台布局预设" : "Research Dock Presets"}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
          <Each of={RESEARCH_DOCK_PRESETS} key={(p) => p.id}>
            {(preset) => {
              const selected = () => !props.safeMode && props.activeDockPreset === preset().id;
              return (
                <PressableRow
                  testID={`customize-dock-preset-${preset().id}`}
                  selected={selected()}
                  disabled={props.safeMode || props.disabled}
                  radius={RADIUS.control}
                  accessibilityLabel={zh() ? preset().labelZh : preset().labelEn}
                  onPress={() => props.onDockPresetSelect(preset().id)}
                  style={{
                    flexGrow: 1,
                    flexBasis: 320,
                    minWidth: 260,
                    paddingHorizontal: SPACE.md,
                    paddingVertical: SPACE.mdOptical,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: selected() ? palette().primary : palette().border,
                    backgroundColor: selected() ? accentSoft() : palette().canvas,
                    gap: SPACE.xs,
                    alignItems: "flex-start",
                  }}
                >
                  <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                      <UiIcon name={preset().icon} size={14} color={selected() ? palette().primary : palette().inkMuted} strokeWidth={1.7} />
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                        {zh() ? preset().labelZh : preset().labelEn}
                      </Text>
                    </View>
                    <If when={selected()}>
                      <MetaTag framed={true} tone="accent">{zh() ? "使用中" : "Active"}</MetaTag>
                    </If>
                  </View>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, lineHeight: 16 }}>
                    {zh() ? preset().descZh : preset().descEn}
                  </Text>
                </PressableRow>
              );
            }}
          </Each>
        </View>
      </View>
    </View>
  );
}
