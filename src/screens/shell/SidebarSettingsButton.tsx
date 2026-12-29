import { Text, View } from "nsh";
import { language } from "../../i18n";
import { LabelTooltip, PressableRow, UiIcon } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { RAIL_BUTTON_SIZE } from "./ShellMotion";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import { formatShortcut, WORKBENCH_SHORTCUTS } from "./workbench-commands";

export interface SidebarSettingsButtonProps {
  /** `rail`: centered gear in the 52px collapsed icon rail; `row`: full-width row in the expanded sidebar. */
  readonly variant: "rail" | "row";
  readonly active: boolean;
  readonly onPress: () => void;
}

const SETTINGS_ICON_BOX_SIZE = 28;
const SETTINGS_ROW_HEIGHT = 40;

export function settingsLabel(): string {
  return language() === "zh" ? "设置" : "Settings";
}

export function systemSettingsLabel(): string {
  return `${settingsLabel()} (${formatShortcut(WORKBENCH_SHORTCUTS.settings)})`;
}

/**
 * System Settings entry pinned to the bottom of the left sidebar card (both the 52px rail and the
 * expanded sidebar), separated from the navigation above by a hairline.
 */
export function SidebarSettingsButton(props: SidebarSettingsButtonProps) {
  const isRail = () => props.variant === "rail";
  const a11yLabel = () => systemSettingsLabel();
  const labelLineHeight = () => TYPOGRAPHY.fontSize.sm + 5;
  return (
    <View
      testID={`sidebar-settings-footer-${props.variant}`}
      style={{
        width: "100%",
        alignItems: isRail() ? "center" : "stretch",
        paddingTop: SPACE.sm,
        paddingBottom: isRail() ? SPACE.none : SPACE.sm,
        paddingHorizontal: isRail() ? SPACE.none : SPACE.sm,
        borderTopWidth: 1,
        borderTopColor: palette().border,
        gap: SPACE.smOptical,
        flexShrink: 0,
      }}
    >
      <SidebarUpdatePill variant={props.variant} />
      <PressableRow
        testID="sidebar-system-settings"
        selected={props.active}
        accessibilityLabel={a11yLabel()}
        tooltip={<LabelTooltip label={a11yLabel()} />}
        onPress={props.onPress}
        style={{
          width: isRail() ? RAIL_BUTTON_SIZE : "100%",
          height: isRail() ? RAIL_BUTTON_SIZE : SETTINGS_ROW_HEIGHT,
          paddingHorizontal: isRail() ? SPACE.none : SPACE.xs,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: isRail() ? "center" : "flex-start",
          gap: isRail() ? SPACE.none : SPACE.sm,
          backgroundColor: props.active ? palette().infoSurface : "transparent",
          borderWidth: 1,
          borderColor: props.active ? palette().borderStrong : "transparent",
        }}
        activeStyle={{ transform: [{ scale: 0.975 }] }}
      >
        <View
          testID="sidebar-settings-icon-box"
          style={{
            width: SETTINGS_ICON_BOX_SIZE,
            height: SETTINGS_ICON_BOX_SIZE,
            flexShrink: 0,
            borderRadius: RADIUS.pill,
            backgroundColor: palette().paperTint,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <UiIcon testID="sidebar-settings-gear-icon" name="settings" size={15} color={props.active ? palette().accent : palette().inkMuted} strokeWidth={1.6} />
        </View>
        <If when={!isRail()}>
          <Text
            testID="sidebar-settings-label"
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: TYPOGRAPHY.fontSize.sm,
              lineHeight: labelLineHeight(),
              fontWeight: props.active ? "600" : "500",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {settingsLabel()}
          </Text>
          <UiIcon name="chevrons-up-down" size={14} color={palette().inkSubtle} />
        </If>
      </PressableRow>
    </View>
  );
}
