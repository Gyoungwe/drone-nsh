import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { LabelTooltip, UiIcon } from "../../primitives";
import { droneThemePreset, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { RAIL_BUTTON_SIZE } from "./ShellMotion";

export interface SidebarSettingsButtonProps {
  /** `rail`: centered gear in the 52px collapsed icon rail; `row`: full-width row in the expanded sidebar. */
  readonly variant: "rail" | "row";
  readonly active: boolean;
  readonly onPress: () => void;
}

export function systemSettingsLabel(): string {
  return language() === "zh" ? "系统设置" : "System Settings";
}

/**
 * System Settings entry pinned to the bottom of the left sidebar card (both the 52px rail and the
 * expanded sidebar), separated from the navigation above by a hairline.
 */
export function SidebarSettingsButton(props: SidebarSettingsButtonProps) {
  const isRail = () => props.variant === "rail";
  return (
    <View
      testID={`sidebar-settings-footer-${props.variant}`}
      style={{
        width: "100%",
        alignItems: isRail() ? "center" : "stretch",
        paddingTop: 8,
        paddingBottom: isRail() ? 0 : 10,
        paddingHorizontal: isRail() ? 0 : 10,
        borderTopWidth: 1,
        borderTopColor: palette().border,
        flexShrink: 0,
      }}
    >
      <Button
        testID="sidebar-system-settings"
        selected={props.active}
        accessibilityLabel={systemSettingsLabel()}
        tooltip={isRail() ? <LabelTooltip label={systemSettingsLabel()} /> : undefined}
        onPress={props.onPress}
        style={{
          width: isRail() ? RAIL_BUTTON_SIZE : "100%",
          height: isRail() ? RAIL_BUTTON_SIZE : 50,
          paddingHorizontal: isRail() ? 0 : 10,
          borderRadius: RADIUS.control,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: isRail() ? "center" : "flex-start",
          gap: 8,
          backgroundColor: props.active ? palette().infoSurface : "transparent",
          borderWidth: 1,
          borderColor: props.active ? palette().borderStrong : "transparent",
          ...motionTransition("colors, transform", "micro"),
        }}
        activeStyle={{ transform: [{ scale: 0.975 }] }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <View style={{ width: 28, height: 28, borderRadius: RADIUS.pill, backgroundColor: palette().paperTint, alignItems: "center", justifyContent: "center" }}>
          <UiIcon name="settings" size={15} color={props.active ? palette().accent : palette().inkMuted} strokeWidth={1.6} />
        </View>
        <If when={!isRail()}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>
              {language() === "zh" ? "设置" : "Settings"}
            </Text>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {(droneThemePreset() === "light-glass" ? (language() === "zh" ? "浅色液态玻璃" : "Light Glass")
                : (language() === "zh" ? "温润亚麻" : "Warm Alabaster")) + "  ·  ⌘,"}
            </Text>
          </View>
          <UiIcon name="chevrons-up-down" size={14} color={palette().inkSubtle} />
        </If>
      </Button>
    </View>
  );
}
