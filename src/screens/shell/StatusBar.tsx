import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { StatusBarItem } from "../../client/types";
import { language } from "../../i18n";
import { ProviderLogo, UiIcon } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface StatusBarProps {
  /** Extension- and host-contributed status bar slots (left & right aligned). */
  items: readonly StatusBarItem[];
  /** Whether the System Settings route is currently active. */
  settingsActive?: boolean;
  /** Open System Settings from the bottom status bar. */
  onOpenSettings?: () => void;
  testID?: string;
}

function toneDotColor(tone?: StatusBarItem["tone"]): string | null {
  switch (tone) {
    case "ok":
      return palette().ok;
    case "working":
      return palette().stream.mid;
    case "warn":
      return palette().warn;
    case "err":
      return palette().destructive;
    default:
      return null;
  }
}

/**
 * Global 27px Paper & Ink bottom plugin status bar spanning the full window width.
 * Driven strictly by generic `StatusBarItem` slots from host and extensions.
 */
export function StatusBar(props: StatusBarProps) {
  const leftItems = () => props.items.filter((item) => item.align === "left");
  const rightItems = () => props.items.filter((item) => item.align === "right");

  const renderSlot = (item: () => StatusBarItem) => {
    const dotColor = () => toneDotColor(item().tone);
    const isLeft = () => item().align === "left";
    const labelColor = () => {
      if (item().active) return palette().primary;
      if (item().providerId && item().tone === "err") return palette().destructive;
      if (item().providerId && item().tone === "warn") return palette().warn;
      return palette().inkMuted;
    };
    const content = (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 6,
          height: 22,
          borderRadius: RADIUS.tag,
          minWidth: 0,
          flexShrink: isLeft() ? 1 : 0,
          maxWidth: item().maxWidth,
          overflow: isLeft() ? "hidden" : undefined,
        }}
      >
        <If when={Boolean(item().providerId)}>
          <ProviderLogo
            providerId={item().providerId}
            name={item().providerName ?? item().providerId}
            size={13}
            testID={`statusbar-logo-${item().id}`}
          />
        </If>
        <If when={!item().providerId && Boolean(item().icon)}>
          <UiIcon
            name={item().icon!}
            size={12}
            color={item().active ? palette().primary : palette().inkSubtle}
            strokeWidth={1.7}
          />
        </If>
        <If when={!item().providerId && !item().icon && dotColor() !== null}>
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: RADIUS.pill,
              backgroundColor: dotColor() ?? palette().idle,
              flexShrink: 0,
            }}
          />
        </If>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: item().active ? "600" : "500",
            color: labelColor(),
            fontVariant: [...TYPOGRAPHY.tabularNums],
            numberOfLines: 1,
            flexShrink: isLeft() ? 1 : 0,
          }}
        >
          {item().label}
        </Text>
        <If when={Boolean(item().detail)}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
              numberOfLines: 1,
              flexShrink: isLeft() ? 1 : 0,
            }}
          >
            {item().detail ?? ""}
          </Text>
        </If>
      </View>
    );

    return (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          minWidth: 0,
          flexShrink: isLeft() ? 1 : 0,
        }}
      >
        <If when={Boolean(item().onPress)}>
          <Button
            testID={item().testID ?? `statusbar-item-${item().id}`}
            accessibilityLabel={item().label}
            onPress={() => item().onPress?.()}
            style={{
              borderRadius: RADIUS.tag,
              backgroundColor: item().active ? palette().infoSurface : "transparent",
              minWidth: 0,
              flexShrink: isLeft() ? 1 : 0,
            }}
            hoverStyle={{ backgroundColor: palette().surfaceHover }}
          >
            {content}
          </Button>
        </If>
        <If when={!item().onPress}>
          <View
            testID={item().testID ?? `statusbar-item-${item().id}`}
            style={{ minWidth: 0, flexShrink: isLeft() ? 1 : 0 }}
          >
            {content}
          </View>
        </If>
        <If when={Boolean(item().separatorAfter)}>
          <View style={{ width: 1, height: 12, backgroundColor: palette().border, marginLeft: 4, flexShrink: 0 }} />
        </If>
      </View>
    );
  };

  return (
    <View
      testID={props.testID ?? "workbench-status-bar"}
      style={{
        height: 27,
        width: "100%",
        paddingHorizontal: 10,
        backgroundColor: palette().surfaceSubtle,
        borderTopWidth: 1,
        borderTopColor: palette().border,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      <View
        testID="statusbar-left"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          flexShrink: 1,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <If when={Boolean(props.onOpenSettings)}>
          <Button
            testID="statusbar-system-settings"
            selected={Boolean(props.settingsActive)}
            accessibilityLabel={language() === "zh" ? "系统设置" : "System Settings"}
            onPress={() => props.onOpenSettings?.()}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 7,
              height: 21,
              borderRadius: RADIUS.tag,
              backgroundColor: props.settingsActive ? palette().infoSurface : "transparent",
              borderWidth: props.settingsActive ? 1 : 0,
              borderColor: props.settingsActive ? palette().borderStrong : "transparent",
              flexShrink: 0,
            }}
            hoverStyle={{ backgroundColor: palette().surfaceHover }}
          >
            <UiIcon
              name="settings"
              size={12}
              color={props.settingsActive ? palette().primary : palette().inkSubtle}
              strokeWidth={1.7}
            />
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: props.settingsActive ? "600" : "500",
                color: props.settingsActive ? palette().primary : palette().inkMuted,
              }}
            >
              {language() === "zh" ? "系统设置" : "System Settings"}
            </Text>
          </Button>
          <If when={leftItems().length > 0}>
            <View style={{ width: 1, height: 12, backgroundColor: palette().border, flexShrink: 0 }} />
          </If>
        </If>
        <Each of={leftItems()} key={(it) => it.id}>
          {(it) => renderSlot(it)}
        </Each>
      </View>

      <View
        testID="statusbar-right"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          flexShrink: 0,
        }}
      >
        <Each of={rightItems()} key={(it) => it.id}>
          {(it) => renderSlot(it)}
        </Each>
      </View>
    </View>
  );
}
