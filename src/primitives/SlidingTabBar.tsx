import { cleanup, effect, Text, untracked, View, type JSX, type ViewStyle } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { createCadenceGate, createSpringMotion, DURATION, motionFadeAllowed, motionTransition } from "../motion";
import { CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { formatBadgeCount } from "./Indicators";
import { UiIcon, type UiIconName } from "./UiIcon";

export interface SlidingTabItem<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: UiIconName;
  readonly count?: number;
  readonly disabled?: boolean;
  readonly testID?: string;
}

export interface SlidingTabBarProps<T extends string = string> {
  readonly tabs: readonly SlidingTabItem<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly ariaLabel: string;
  readonly size?: "sm" | "md";
  readonly fullWidth?: boolean;
  readonly testID?: string;
}

/**
 * Native GPU-composited sliding capsule tab bar built on `nsh/base` `<Tabs>` + `<Tab>`.
 *
 * The active white capsule rides NSH 0.11's native `indicatorStyle` spring
 * (zero JS per frame, automatic width adaptation, instant snap under reduced motion)
 * while preserving full WAI-ARIA tablist keyboard navigation and accessibility labels.
 */
export function SlidingTabBar<T extends string = string>(props: SlidingTabBarProps<T>) {
  const height = () => ((props.size ?? "sm") === "sm" ? CONTROL_HEIGHT.xs : CONTROL_HEIGHT.sm);
  const iconSize = () => ((props.size ?? "sm") === "sm" ? 13 : 14);
  const denseFullWidth = () => Boolean(props.fullWidth && props.tabs.length >= 6);

  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={props.ariaLabel}
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: props.fullWidth ? "stretch" : "flex-start",
        backgroundColor: palette().surfaceSubtle,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 2,
        gap: 2,
      }}
      indicatorStyle={{
        top: 2,
        bottom: 2,
        borderRadius: RADIUS.pill,
        backgroundColor: palette().popover,
        borderWidth: 1,
        borderColor: palette().borderStrong,
      }}
    >
      <Each of={props.tabs} key={(tab) => tab.id}>
        {(tab) => {
          const isSelected = () => props.value === tab().id;
          return (
            <Tab
              testID={tab().testID}
              selected={isSelected()}
              disabled={tab().disabled}
              onPress={() => {
                if (!tab().disabled) props.onChange(tab().id);
              }}
              focusVisibleStyle={tab().disabled ? undefined : focusRingStyle({ offset: 1 })}
              hoverStyle={!tab().disabled && !isSelected() ? { backgroundColor: palette().surfaceHover } : undefined}
              activeStyle={tab().disabled ? undefined : { transform: [{ scale: 0.98 }] }}
              style={{
                flex: props.fullWidth ? 1 : undefined,
                minWidth: 0,
                minHeight: height() - 4,
                paddingHorizontal: denseFullWidth() ? SPACE.xs : props.fullWidth ? SPACE.smOptical : SPACE.mdOptical,
                borderRadius: RADIUS.pill,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: denseFullWidth() ? SPACE.xxs : SPACE.xs,
                opacity: tab().disabled ? 0.45 : 1,
                ...motionTransition("colors, transform", "micro"),
              }}
            >
              <If when={Boolean(tab().icon)}>
                <UiIcon
                  name={tab().icon!}
                  size={iconSize()}
                  color={isSelected() ? palette().ink : palette().inkMuted}
                  strokeWidth={1.7}
                />
              </If>
              <Text
                style={{
                  flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis",
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: isSelected() ? "600" : "500",
                  color: isSelected() ? palette().ink : palette().inkMuted,
                  ...motionTransition("colors", "micro"),
                }}
              >
                {tab().label}
              </Text>
              <If when={tab().count !== undefined}>
                <Text
                  style={{
                    flexShrink: 0,
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: isSelected() ? palette().primary : palette().inkSubtle,
                    opacity: 0.85,
                  }}
                >
                  {formatBadgeCount(tab().count ?? 0).display}
                </Text>
              </If>
            </Tab>
          );
        }}
      </Each>
    </Tabs>
  );
}

export interface SlidingTabPanelProps {
  readonly tabKey: string;
  readonly style?: ViewStyle;
  readonly testID?: string;
  readonly children?: JSX.Element;
}

/**
 * Calm 120ms opacity-only panel fade when switching tabs (zero spatial shift;
 * instant under reduced/instant motion preference; cleans up motion on unmount).
 */
export function SlidingTabPanel(props: SlidingTabPanelProps) {
  const m = createSpringMotion({ opacity: 1 });
  let lastKey = untracked(() => props.tabKey);
  const rapid = createCadenceGate();

  effect(() => {
    const nextKey = props.tabKey;
    if (!motionFadeAllowed()) {
      lastKey = nextKey;
      void m.play({ keyframes: { opacity: [1] }, duration: 0 });
      return;
    }
    if (nextKey === lastKey) return;
    lastKey = nextKey;
    if (rapid()) { void m.play({ keyframes: { opacity: [1] }, duration: 0 }); return; }
    void m.play({ keyframes: { opacity: [0.45, 1] }, duration: DURATION.micro, easing: "easeOut" });
  });
  cleanup(() => m.stop());

  return (
    <View testID={props.testID} style={{ ...props.style, opacity: m.opacity }}>
      {props.children}
    </View>
  );
}
