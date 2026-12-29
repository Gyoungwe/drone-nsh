import { signal, Text, View } from "nsh";
import { Tab, Tabs, Toggle, ToggleGroup } from "nsh/base";
import { motionTransition, SlidingIndicator } from "../motion";
import { formatBadgeCount } from "./Indicators";
import { UiIcon, type UiIconName } from "./UiIcon";
import { CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";

/** Container border: `onLayout` frames include it, absolute offsets do not. */
const SEGMENTED_BORDER = 1;

interface SegmentFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  icon?: UiIconName;
  count?: number;
  disabled?: boolean;
  testID?: string;
}

export interface SegmentedProps<T extends string = string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  size?: "sm" | "md";
  /** Visual geometry: `"pill"` (default 999px capsule) or `"control"` (8px outer / 6px active concentric). */
  shape?: "pill" | "control";
  fullWidth?: boolean;
  testID?: string;
}

/**
 * Pill segmented control built on `nsh/base` `<ToggleGroup>` + `<Toggle>`.
 * Strict geometric grammar: 999px pill container & active capsule.
 * Selected text is always `ink` 600 on a solid light capsule with a crisp border,
 * so it never depends on the indicator painting (no white-on-white in any theme).
 * The active capsule is ONE shared solid `SlidingIndicator` that glides
 * between segments (frames come from `onLayout`, once per layout, never per
 * frame); until a segment is measured it paints its own background.
 */
export function Segmented<T extends string = string>(props: SegmentedProps<T>) {
  const height = () => ((props.size ?? "md") === "sm" ? CONTROL_HEIGHT.xs : CONTROL_HEIGHT.sm);
  const iconSize = () => ((props.size ?? "md") === "sm" ? 13 : 14);
  const outerRadius = () => (props.shape === "control" ? RADIUS.control : RADIUS.pill);
  const innerRadius = () => (props.shape === "control" ? RADIUS.tag : RADIUS.pill);
  const denseFullWidth = () => Boolean(props.fullWidth && props.options.length >= 6);
  const frames = signal<Record<string, SegmentFrame>>({});
  const activeFrame = () => frames()[props.value];

  return (
    <ToggleGroup
      axis="horizontal"
      testID={props.testID}
      accessibilityLabel={props.label}
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: props.fullWidth ? "stretch" : "flex-start",
        backgroundColor: palette().surfaceSubtle,
        borderRadius: outerRadius(),
        borderWidth: SEGMENTED_BORDER,
        borderColor: palette().border,
        padding: 2,
        gap: 2,
      }}
    >
      <If when={activeFrame()}>
        {(f) => (
          <SlidingIndicator
            variant="pill"
            radius={props.shape === "control" ? RADIUS.tag : undefined}
            x={f().x - SEGMENTED_BORDER}
            width={f().width}
            height={f().height}
            insetY={f().y - SEGMENTED_BORDER}
            color={palette().popover}
          />
        )}
      </If>
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const isSelected = () => props.value === opt().value;
          return (
            <Toggle
              testID={opt().testID}
              pressed={isSelected()}
              disabled={opt().disabled}
              onChange={() => props.onChange(opt().value)}
              focusVisibleStyle={opt().disabled ? undefined : focusRingStyle({ offset: 1 })}
              hoverStyle={!opt().disabled && !isSelected() ? { backgroundColor: palette().surfaceHover } : undefined}
              activeStyle={opt().disabled ? undefined : { transform: [{ scale: 0.98 }] }}
              onLayout={(e) => {
                const { origin, size } = e.bounds;
                const prev = frames()[opt().value];
                if (prev && prev.x === origin.x && prev.y === origin.y && prev.width === size.width && prev.height === size.height) return;
                frames.set({ ...frames(), [opt().value]: { x: origin.x, y: origin.y, width: size.width, height: size.height } });
              }}
              style={{
                flex: props.fullWidth ? 1 : undefined,
                minWidth: 0,
                minHeight: height() - 4,
                paddingHorizontal: denseFullWidth() ? SPACE.xs : props.fullWidth ? SPACE.smOptical : SPACE.mdOptical,
                borderRadius: innerRadius(),
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: denseFullWidth() ? SPACE.xxs : SPACE.xs,
                borderWidth: 1,
                borderColor: isSelected() ? palette().borderStrong : "transparent",
                backgroundColor: isSelected() && !activeFrame() ? palette().popover : "transparent",
                opacity: opt().disabled ? 0.45 : 1,
                ...motionTransition("colors, transform", "micro"),
              }}
            >
              <If when={Boolean(opt().icon)}>
                <UiIcon
                  name={opt().icon!}
                  size={iconSize()}
                  color={isSelected() ? palette().ink : palette().inkMuted}
                  strokeWidth={1.7}
                />
              </If>
              <Text
                style={{
                  flexShrink: 1,
                  minWidth: 0,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: isSelected() ? "600" : "500",
                  color: isSelected() ? palette().ink : palette().inkMuted,
                  ...motionTransition("colors", "micro"),
                }}
              >
                {opt().label}
              </Text>
              <If when={opt().count !== undefined}>
                <Text
                  style={{
                    flexShrink: 0,
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: isSelected() ? palette().primary : palette().inkSubtle,
                    opacity: 0.85,
                  }}
                >
                  {String(opt().count)}
                </Text>
              </If>
            </Toggle>
          );
        }}
      </Each>
    </ToggleGroup>
  );
}

export interface UnderlineTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  disabled?: boolean;
  testID?: string;
}

export interface UnderlineTabsProps<T extends string = string> {
  tabs: readonly UnderlineTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  testID?: string;
}

/**
 * Page-level subview navigation built on `nsh/base` `<Tabs>` + `<Tab>`.
 * Uses NSH native 120fps spring indicator (`1.5px` underline), never stacked with `Segmented`.
 *
 * @deprecated Prefer icon-capable `SlidingTabBar` or `Segmented` (`DESIGN.md` §6.3).
 */
export function UnderlineTabs<T extends string = string>(props: UnderlineTabsProps<T>) {
  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={props.ariaLabel}
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.lg,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
      }}
      indicatorStyle={{
        bottom: 0,
        height: 1.5,
        backgroundColor: palette().ink,
        borderRadius: RADIUS.none,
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
              onPress={() => props.onChange(tab().id)}
              focusVisibleStyle={tab().disabled ? undefined : focusRingStyle({ offset: 1 })}
              hoverStyle={!tab().disabled && !isSelected() ? { backgroundColor: palette().surfaceHover } : undefined}
              activeStyle={tab().disabled ? undefined : { backgroundColor: palette().surfaceSubtle }}
              style={{
                paddingVertical: SPACE.sm,
                paddingHorizontal: SPACE.xs,
                borderRadius: RADIUS.tag,
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.smOptical,
                opacity: tab().disabled ? 0.45 : 1,
                ...motionTransition("colors", "micro"),
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: "500",
                  color: isSelected() ? palette().ink : palette().inkMuted,
                }}
              >
                {tab().label}
              </Text>
              <If when={tab().count !== undefined}>
                <View
                  style={{
                    borderRadius: RADIUS.pill,
                    backgroundColor: palette().surfaceSubtle,
                    paddingHorizontal: SPACE.smOptical,
                    paddingVertical: SPACE.xxs,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {formatBadgeCount(tab().count ?? 0).display}
                  </Text>
                </View>
              </If>
            </Tab>
          );
        }}
      </Each>
    </Tabs>
  );
}
