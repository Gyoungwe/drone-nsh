import { Text, View, type JSX, type ViewStyle } from "nsh";
import { Button, Toggle, ToggleGroup } from "nsh/base";
import { motionTransition } from "../motion";
import { accentSoft, CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { UiIcon } from "./UiIcon";

export type StatusTone = "ok" | "idle" | "err" | "working" | "warn";

export interface StatusChipProps {
  tone: StatusTone;
  children: string;
  testID?: string;
}

/**
 * Zero-Box real-time status indicator: 6px semantic dot + 11pt text.
 * Strict rule: NEVER wrap in a filled capsule or border box.
 */
export function StatusChip(props: StatusChipProps) {
  const dotColor = (): string => {
    const p = palette();
    switch (props.tone) {
      case "ok":
        return p.ok;
      case "working":
        return p.stream.mid;
      case "warn":
        return p.warn;
      case "err":
        return p.destructive;
      default:
        return p.idle;
    }
  };

  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
      }}
    >
      <View
        style={{
          width: 6,
          height: 6,
          borderRadius: RADIUS.pill,
          backgroundColor: dotColor(),
        }}
      />
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.xs,
          color: props.tone === "err" ? palette().destructive : palette().inkMuted,
        }}
      >
        {props.children}
      </Text>
    </View>
  );
}

export interface FilterPillItem {
  id: string;
  label: string;
  count?: number;
  active: boolean;
  disabled?: boolean;
  testID?: string;
}

export interface FilterPillGroupProps {
  items: readonly FilterPillItem[];
  onToggle: (id: string) => void;
  ariaLabel: string;
  singleRow?: boolean;
  testID?: string;
}

/**
 * Pill filter group built on `nsh/base` `<ToggleGroup>` + `<Toggle>` (999px pill exclusive).
 */
export function FilterPillGroup(props: FilterPillGroupProps) {
  return (
    <ToggleGroup
      axis="horizontal"
      accessibilityLabel={props.ariaLabel}
      testID={props.testID}
      style={{
        flexDirection: "row",
        flexWrap: props.singleRow ? "nowrap" : "wrap",
        alignItems: "center",
        gap: 6,
      }}
    >
      <Each of={props.items} key={(item) => item.id}>
        {(item) => (
          <Toggle
            testID={item().testID}
            pressed={item().active}
            disabled={item().disabled}
            onChange={() => props.onToggle(item().id)}
            style={{
              height: CONTROL_HEIGHT.xs,
              paddingHorizontal: SPACE.mdOptical,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
              borderColor: item().active ? palette().primary : palette().border,
              backgroundColor: item().active ? palette().primary : palette().surface,
              flexDirection: "row",
              alignItems: "center",
              flexShrink: props.singleRow ? 0 : undefined,
              gap: SPACE.xs,
              opacity: item().disabled ? 0.45 : 1,
              ...motionTransition("colors, transform", "micro"),
            }}
            activeStyle={item().disabled ? undefined : { transform: [{ scale: 0.97 }] }}
            focusVisibleStyle={item().disabled ? undefined : focusRingStyle()}
            hoverStyle={item().disabled ? undefined : item().active ? { opacity: 0.92 } : { backgroundColor: palette().surfaceHover }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "500",
                color: item().active ? palette().primaryForeground : palette().inkMuted,
              }}
            >
              {item().label}
            </Text>
            <If when={item().count !== undefined}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  color: item().active ? palette().primaryForeground : palette().inkSubtle,
                }}
              >
                {String(item().count)}
              </Text>
            </If>
          </Toggle>
        )}
      </Each>
    </ToggleGroup>
  );
}

export interface ActionChipProps {
  label: string;
  icon?: JSX.Element;
  trailing?: JSX.Element;
  caret?: boolean;
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

/**
 * Compact 26pt pill tool/composer chip (999px pill exclusive).
 */
export function ActionChip(props: ActionChipProps) {
  return (
    <Button
      disabled={props.disabled}
      selected={props.active}
      testID={props.testID}
      onPress={props.onPress}
      style={{
        height: CONTROL_HEIGHT.xs,
        paddingHorizontal: SPACE.mdOptical,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: props.active ? palette().borderStrong : palette().border,
        backgroundColor: props.active ? palette().surfaceHover : palette().surface,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.xs,
        opacity: props.disabled ? 0.45 : 1,
        ...motionTransition("colors, transform", "micro"),
      }}
      activeStyle={props.disabled ? undefined : { transform: [{ scale: 0.97 }] }}
      focusVisibleStyle={props.disabled ? undefined : focusRingStyle()}
      hoverStyle={props.disabled ? undefined : props.active ? { opacity: 0.92 } : { backgroundColor: palette().surfaceHover }}
    >
      {props.icon}
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink }}>{props.label}</Text>
      {props.trailing}
      <If when={Boolean(props.caret)}>
        <UiIcon name="chevron-down" size={11} color={palette().inkSubtle} strokeWidth={1.8} />
      </If>
    </Button>
  );
}

export interface MetaTagProps {
  framed?: boolean;
  tone?: "default" | "accent" | "ok" | "primary" | "warn" | "info" | "destructive";
  truncate?: boolean;
  onPress?: () => void;
  testID?: string;
  style?: ViewStyle;
  children: string;
}

/**
 * Read-only monospace metadata / wiki-link tag (`RADIUS.tag` = 6px).
 */
export function MetaTag(props: MetaTagProps) {
  const tone = () => props.tone ?? "default";
  const borderColor = () => {
    const p = palette();
    if (tone() === "primary") return p.primary;
    if (tone() === "accent" || tone() === "ok") return p.ok;
    if (tone() === "warn") return p.warn;
    if (tone() === "info") return p.info;
    if (tone() === "destructive") return p.destructive;
    return p.border;
  };
  const textColor = () => {
    const p = palette();
    if (tone() === "primary") return p.primary;
    if (tone() === "accent" || tone() === "ok") return p.ok;
    if (tone() === "warn") return p.warn;
    if (tone() === "info") return p.info;
    if (tone() === "destructive") return p.destructive;
    return p.inkMuted;
  };
  const backgroundColor = () => {
    const p = palette();
    if (tone() === "default") return "transparent";
    if (tone() === "primary") return accentSoft();
    if (tone() === "accent" || tone() === "ok") return p.okSurface;
    if (tone() === "info") return p.infoSurface;
    if (tone() === "destructive") return p.destructiveSurface;
    if (tone() === "warn") return p.warnSurface;
    return p.surfaceSubtle;
  };

  const inner = (
    <View
      testID={props.onPress ? undefined : props.testID}
      style={{
        borderRadius: RADIUS.tag,
        borderWidth: tone() === "default" && !props.framed ? 0 : 1,
        borderColor: borderColor(),
        backgroundColor: backgroundColor(),
        paddingHorizontal: 6,
        paddingVertical: 2,
        alignSelf: "flex-start",
        flexShrink: props.truncate ? 1 : 0,
        ...(props.truncate ? { minWidth: 0, maxWidth: "100%" as const } : {}),
        ...props.style,
      }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.xs,
          fontVariant: [...TYPOGRAPHY.tabularNums],
          color: textColor(),
          ...(props.truncate ? { flexShrink: 1, maxWidth: "100%" as const, numberOfLines: 1, textOverflow: "ellipsis" as const } : {}),
        }}
      >
        {props.children}
      </Text>
    </View>
  );

  if (props.onPress) {
    return (
      <Button
        testID={props.testID}
        onPress={props.onPress}
        focusVisibleStyle={focusRingStyle()}
        style={{
          flexShrink: props.truncate ? 1 : 0,
          ...(props.truncate ? { minWidth: 0, maxWidth: "100%" as const } : {}),
          borderRadius: RADIUS.tag,
          ...motionTransition("transform", "micro"),
        }}
        activeStyle={{ transform: [{ scale: 0.96 }] }}
      >
        {inner}
      </Button>
    );
  }
  return inner;
}

export interface CountBadgeProps {
  count: number;
  tone?: "default" | "warn";
  testID?: string;
}

/**
 * Pill numeric alert badge (`999px` radius + `tabular-nums`).
 *
 * Tightened Anti-Slop scope (`DESIGN.md` §6.4, enforced by `countBadgeRatchet`):
 * strictly reserved for actionable alerts, pending reviews, and unread counts.
 * For static list totals or passive counts, use `<InlineCount>` instead.
 */
export function formatBadgeCount(count: number): { display: string; full: string } {
  const safe = typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  const full = safe.toLocaleString("en-US");
  const display = safe > 999 ? "999+" : String(safe);
  return { display, full };
}

export function CountBadge(props: CountBadgeProps) {
  const isWarn = () => props.tone === "warn";
  const formatted = () => formatBadgeCount(props.count);
  return (
    <View
      testID={props.testID}
      accessibilityLabel={formatted().full}
      style={{
        minWidth: 20,
        height: 20,
        paddingHorizontal: SPACE.smOptical,
        borderRadius: RADIUS.pill,
        backgroundColor: isWarn() ? palette().warnSurface : palette().surfaceSubtle,
        borderWidth: 1,
        borderColor: isWarn() ? palette().warn : palette().border,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: "600",
          fontVariant: [...TYPOGRAPHY.tabularNums],
          color: isWarn() ? palette().warn : palette().inkMuted,
        }}
      >
        {formatted().display}
      </Text>
    </View>
  );
}
