import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { StatusBarItem } from "../../client/types";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface StatusBarProps {
  /** Extension- and host-contributed status bar slots (left & right aligned). */
  items: readonly StatusBarItem[];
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
        <If when={dotColor() !== null}>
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
            fontWeight: "500",
            color: palette().inkMuted,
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
              backgroundColor: "transparent",
              minWidth: 0,
              flexShrink: isLeft() ? 1 : 0,
            }}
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
