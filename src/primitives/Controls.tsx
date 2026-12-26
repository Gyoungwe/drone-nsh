import { popupStart, popupEnd, popupTransition } from "../motion/popup";
import { popupPaper } from "../theme/overlay";
import { Text, View } from "nsh";
import { Button, Select as BaseSelect, Switch as BaseSwitch } from "nsh/base";
import { motionTransition } from "../motion";
import { CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { UiIcon } from "./UiIcon";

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
      focusVisibleStyle={props.disabled ? undefined : focusRingStyle()}
      hoverStyle={props.disabled ? undefined : { opacity: 0.92 }}
      activeStyle={props.disabled ? undefined : { transform: [{ scale: 0.97 }] }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        opacity: props.disabled ? 0.45 : 1,
        ...motionTransition("transform", "micro"),
      }}
      trackStyle={{
        width: 36,
        height: 20,
        borderRadius: RADIUS.pill,
        padding: 2,
        justifyContent: "center",
        backgroundColor: props.checked ? palette().primary : palette().borderStrong,
        ...motionTransition("colors", "micro"),
      }}
      thumbStyle={{
        width: 16,
        height: 16,
        borderRadius: RADIUS.pill,
        backgroundColor: props.checked ? palette().primaryForeground : palette().surface,
        transform: [{ translateX: props.checked ? 16 : 0 }],
        ...motionTransition("transform", "micro"),
      }}
    >
      <If when={Boolean(props.label)}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink }}>{props.label}</Text>
      </If>
    </BaseSwitch>
  );
}

export interface CheckboxProps {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  decorative?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Square selection checkbox (`RADIUS.tag` = 6px).
 * Supports standalone toggle mode (with optional label) or decorative mode inside a selectable row.
 */
export function Checkbox(props: CheckboxProps) {
  const dim = props.size === "md" ? 18 : 16;
  const checkFontSize = props.size === "md" ? 11 : 10;

  const box = (
    <View
      testID={props.decorative ? props.testID : undefined}
      style={{
        width: dim,
        height: dim,
        flexShrink: 0,
        borderRadius: RADIUS.tag,
        borderWidth: 1,
        borderColor: props.checked ? palette().primary : palette().borderStrong,
        backgroundColor: props.checked ? palette().primary : palette().surface,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <If when={props.checked}>
        <UiIcon name="check" size={checkFontSize} color={palette().primaryForeground} strokeWidth={2.4} />
      </If>
    </View>
  );

  if (props.decorative || !props.onCheckedChange) {
    return box;
  }

  return (
    <Button
      testID={props.testID}
      disabled={props.disabled}
      selected={props.checked}
      accessibilityLabel={props.accessibilityLabel}
      onPress={() => props.onCheckedChange?.(!props.checked)}
      focusVisibleStyle={props.disabled ? undefined : focusRingStyle()}
      hoverStyle={props.disabled ? undefined : { backgroundColor: palette().surfaceHover }}
      activeStyle={props.disabled ? undefined : { transform: [{ scale: 0.98 }] }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        flexShrink: 1,
        borderRadius: RADIUS.tag,
        opacity: props.disabled ? 0.45 : 1,
        ...motionTransition("colors, transform", "micro"),
      }}
    >
      {box}
      <If when={Boolean(props.label)}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "500",
            color: props.checked ? palette().ink : palette().inkMuted,
          }}
        >
          {props.label}
        </Text>
      </If>
    </Button>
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
  renderLeading?: (option: SelectOption | undefined) => import("nsh").JSX.Element | null;
  renderItem?: (option: SelectOption) => import("nsh").JSX.Element;
  testID?: string;
}

/**
 * Form select control built on `nsh/base` `<Select>`.
 * Strict geometric grammar: `RADIUS.control` (8px) trigger, `RADIUS.overlay` (10px) popup.
 */
export function Select(props: SelectProps) {
  const defaultHeight = (props.size ?? "md") === "sm" ? CONTROL_HEIGHT.sm : CONTROL_HEIGHT.md;
  const height = props.triggerHeight ?? defaultHeight;
  const fitContent = Boolean(props.fitContent);
  const selectedOption = () => props.options.find((o) => o.value === props.value);
  const selectedLabel = () => selectedOption()?.label ?? props.placeholder ?? "";

  return (
    <BaseSelect
      value={props.value}
      placeholder={props.placeholder}
      disabled={props.disabled}
      searchable={props.searchable}
      accessibilityLabel={props.label}
      testID={props.testID}
      focusVisibleStyle={props.disabled ? undefined : focusRingStyle()}
      hoverStyle={props.disabled ? undefined : { backgroundColor: palette().surfaceHover }}
      activeStyle={props.disabled ? undefined : { transform: [{ scale: 0.99 }] }}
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
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              flexShrink: 1,
              flex: fitContent ? undefined : 1,
              minWidth: 0,
            }}
          >
            {props.renderLeading?.(selectedOption())}
            <Text
              style={{
                fontSize: (props.size ?? "md") === "sm" ? TYPOGRAPHY.fontSize.xs : TYPOGRAPHY.fontSize.sm,
                flexShrink: 1,
                minWidth: 0,
                numberOfLines: 1,
                textOverflow: "ellipsis",
                color: props.value ? palette().ink : palette().inkSubtle,
              }}
            >
              {selectedLabel()}
            </Text>
          </View>
          <UiIcon name="chevron-down" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
        </View>
      }
      popupStartingStyle={popupStart()}
      popupEndingStyle={popupEnd()}
      popupStyle={{
        ...popupPaper(), ...popupTransition(),
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 4,
      }}
      itemStyle={{
        paddingHorizontal: SPACE.mdOptical,
        paddingVertical: SPACE.smOptical,
        borderRadius: RADIUS.tag,
        fontSize: TYPOGRAPHY.fontSize.sm,
        color: palette().ink,
      }}
      renderItem={
        props.renderItem
          ? (entry) => {
              const matched = props.options.find((o) => o.value === entry.value);
              return props.renderItem!(
                matched ?? {
                  value: entry.value,
                  label: entry.title,
                  disabled: entry.disabled,
                  group: entry.group ?? undefined,
                },
              );
            }
          : undefined
      }
    />
  );
}
