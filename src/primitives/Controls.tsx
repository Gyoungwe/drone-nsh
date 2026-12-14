import { Text, View } from "nsh";
import { Select as BaseSelect, Switch as BaseSwitch } from "nsh/base";
import { palette, RADIUS } from "../theme";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Pill toggle switch built on `nsh/base` `<Switch>` (999px track & thumb).
 */
export function Switch(props: SwitchProps) {
  return (
    <BaseSwitch
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      onChange={(e) => props.onCheckedChange(e.checked)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        opacity: props.disabled ? 0.45 : 1,
      }}
      trackStyle={{
        width: 36,
        height: 20,
        borderRadius: RADIUS.pill,
        padding: 2,
        justifyContent: "center",
        backgroundColor: props.checked ? palette().primary : palette().borderStrong,
      }}
      thumbStyle={{
        width: 16,
        height: 16,
        borderRadius: RADIUS.pill,
        backgroundColor: props.checked ? palette().primaryForeground : palette().surface,
        transform: [{ translateX: props.checked ? 16 : 0 }],
      }}
    >
      <If when={Boolean(props.label)}>
        <Text style={{ fontSize: 13, color: palette().ink }}>{props.label}</Text>
      </If>
    </BaseSwitch>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectProps {
  triggerWidth?: number;
  fitContent?: boolean;
  maxTriggerWidth?: number;
  triggerHeight?: number;
  value: string | null;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  searchable?: boolean;
  testID?: string;
}

/**
 * Form select control built on `nsh/base` `<Select>`.
 * Strict geometric grammar: `RADIUS.control` (8px) trigger, `RADIUS.overlay` (10px) popup.
 */
export function Select(props: SelectProps) {
  const defaultHeight = (props.size ?? "md") === "sm" ? 30 : 36;
  const height = props.triggerHeight ?? defaultHeight;
  const fitContent = Boolean(props.fitContent);
  const selectedLabel = () =>
    props.options.find((o) => o.value === props.value)?.label ?? props.placeholder ?? "";

  return (
    <BaseSelect
      value={props.value}
      placeholder={props.placeholder}
      disabled={props.disabled}
      searchable={props.searchable}
      accessibilityLabel={props.label}
      testID={props.testID}
      items={props.options.map((o) => ({
        value: o.value,
        title: o.label,
        disabled: o.disabled,
        group: o.group ?? null,
      }))}
      onChange={(e) => {
        if (e.value !== null) props.onChange(e.value);
      }}
      trigger={
        <View
          style={
            fitContent
              ? {
                  height,
                  minWidth: 0,
                  maxWidth: props.maxTriggerWidth,
                  flexShrink: 1,
                  paddingHorizontal: 10,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().borderStrong,
                  backgroundColor: palette().surface,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  gap: 6,
                  opacity: props.disabled ? 0.45 : 1,
                }
              : {
                  minHeight: height,
                  minWidth: props.triggerWidth ?? 140,
                  width: props.triggerWidth,
                  paddingHorizontal: 10,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().borderStrong,
                  backgroundColor: palette().surface,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  opacity: props.disabled ? 0.45 : 1,
                }
          }
        >
          <Text
            style={{
              fontSize: (props.size ?? "md") === "sm" ? 12 : 13,
              flexShrink: 1,
              minWidth: 0,
              numberOfLines: 1,
              textOverflow: "ellipsis",
              color: props.value ? palette().ink : palette().inkSubtle,
            }}
          >
            {selectedLabel()}
          </Text>
          <Text style={{ fontSize: 10, color: palette().inkSubtle, flexShrink: 0 }}>▾</Text>
        </View>
      }
      popupStyle={{
        backgroundColor: palette().popover,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 4,
      }}
      itemStyle={{
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: RADIUS.tag,
        fontSize: 13,
        color: palette().ink,
      }}
    />
  );
}
