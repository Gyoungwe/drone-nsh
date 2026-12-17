import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { UiIcon } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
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
        tooltip={isRail() ? systemSettingsLabel() : undefined}
        onPress={props.onPress}
        style={{
          width: isRail() ? RAIL_BUTTON_SIZE : "100%",
          height: isRail() ? RAIL_BUTTON_SIZE : 32,
          paddingHorizontal: isRail() ? 0 : 10,
          borderRadius: RADIUS.control,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: isRail() ? "center" : "flex-start",
          gap: 8,
          backgroundColor: props.active ? palette().infoSurface : "transparent",
          borderWidth: 1,
          borderColor: props.active ? palette().borderStrong : "transparent",
          ...motionTransition("colors", "micro"),
        }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <UiIcon
          name="settings"
          size={isRail() ? 15 : 14}
          color={props.active ? palette().primary : palette().inkMuted}
          strokeWidth={props.active ? 1.9 : 1.6}
        />
        <If when={!isRail()}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: props.active ? "600" : "400",
              color: props.active ? palette().ink : palette().inkMuted,
            }}
          >
            {systemSettingsLabel()}
          </Text>
        </If>
      </Button>
    </View>
  );
}
