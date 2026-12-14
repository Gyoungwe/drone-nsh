import { Text, View } from "nsh";
import { Tab, Tabs, Toggle, ToggleGroup } from "nsh/base";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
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
  fullWidth?: boolean;
  testID?: string;
}

/**
 * Pill segmented control built on `nsh/base` `<ToggleGroup>` + `<Toggle>`.
 * Strict geometric grammar: 999px pill container & active capsule.
 */
export function Segmented<T extends string = string>(props: SegmentedProps<T>) {
  const height = (props.size ?? "md") === "sm" ? 28 : 32;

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
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 2,
        gap: 2,
      }}
    >
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const isSelected = () => props.value === opt().value;
          return (
            <Toggle
              testID={opt().testID}
              pressed={isSelected()}
              disabled={opt().disabled}
              onChange={() => props.onChange(opt().value)}
              style={{
                flex: props.fullWidth ? 1 : undefined,
                minHeight: height - 4,
                paddingHorizontal: 10,
                borderRadius: RADIUS.pill,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 5,
                backgroundColor: isSelected() ? palette().primary : "transparent",
                opacity: opt().disabled ? 0.45 : 1,
              }}
            >
              <Text
                style={{
                  fontSize: (props.size ?? "md") === "sm" ? 11 : 12,
                  fontWeight: isSelected() ? "600" : "500",
                  color: isSelected() ? palette().primaryForeground : palette().inkMuted,
                }}
              >
                {opt().label}
              </Text>
              <If when={opt().count !== undefined}>
                <Text
                  style={{
                    fontSize: 10,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: isSelected() ? palette().primaryForeground : palette().inkSubtle,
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
        gap: 18,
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
              style={{
                paddingVertical: 8,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                opacity: tab().disabled ? 0.45 : 1,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: isSelected() ? "600" : "400",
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
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {String(tab().count)}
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
