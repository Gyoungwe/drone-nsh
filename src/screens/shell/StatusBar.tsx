import { Text, View, type ViewStyle } from "nsh";
import type { StatusBarItem } from "../../client/types";
import { LabelTooltip, PressableRow, ProviderLogo, UiIcon, type UiIconName } from "../../primitives";
import { language } from "../../i18n";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatShortcut, WORKBENCH_SHORTCUTS } from "./workbench-commands";

export interface StatusBarProps {
  /** Extension- and host-contributed status bar slots (left & right aligned). */
  items: readonly StatusBarItem[];
  /** The bottom terminal is showing (the toggle reads active). */
  terminalOpen?: boolean;
  /** Show / hide the bottom terminal, exactly as `⌘\``. */
  onToggleTerminal?: () => void;
  testID?: string;
}

/** Host-provided slots that join the terminal button in the right-hand group, in display order. */
export const STATUS_ACTION_IDS: readonly string[] = ["compute", "fastbrain", "language"];

/** Size of every small icon button in the status bar's right-hand group. */
export const STATUS_ICON_BUTTON = { width: 24, height: 22 } as const;
/** Kept for callers that only need the height. */
export const STATUS_CHIP_HEIGHT = STATUS_ICON_BUTTON.height;
/** The status micro-dot on 主机 / 任务辅助. */
export const STATUS_DOT_SIZE = 5;

/** Icon of each right-hand action when the slot gives none. */
const STATUS_ACTION_ICONS: Readonly<Record<string, UiIconName>> = { compute: "server", fastbrain: "sparkles", language: "globe" };

/**
 * One look for the right-hand group (终端 · 主机 · 任务辅助 · 中 / EN): 24×22 icon-only buttons with a
 * 6pt radius, transparent and frameless at rest, the icon rail's soft fill on hover, and a subtle
 * selected state (terminal open). The full wording lives in the tooltip and accessibility label.
 */
export function statusIconButtonStyle(active: boolean): ViewStyle {
  return {
    position: "relative",
    width: STATUS_ICON_BUTTON.width,
    height: STATUS_ICON_BUTTON.height,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.tag,
    backgroundColor: active ? palette().surfaceHover : "transparent",
    flexShrink: 0,
  };
}

/** Text capsule for the other right-hand slots (account quota…): 22pt, quiet at rest, soft when active. */
export function statusChipStyle(active: boolean): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.smOptical,
    height: STATUS_ICON_BUTTON.height,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.tag,
    backgroundColor: active ? palette().surfaceHover : "transparent",
    flexShrink: 0,
  };
}

export function statusChipHoverStyle(): ViewStyle {
  return { backgroundColor: palette().surfaceHover };
}

/** `>_` icon button at the right of the status bar, in sync with `⌘\`` (selected while open). */
function TerminalToggle(props: { readonly open: boolean; readonly onPress: () => void }) {
  const label = () => `${language() === "zh" ? "终端" : "Terminal"} (${formatShortcut(WORKBENCH_SHORTCUTS.terminal)})`;
  return (
    <PressableRow
      testID="statusbar-terminal-toggle"
      accessibilityLabel={label()}
      tooltip={<LabelTooltip label={label()} />}
      selected={props.open}
      radius={RADIUS.tag}
      onPress={props.onPress}
      style={statusIconButtonStyle(props.open)}
      activeStyle={{ transform: [{ scale: 0.95 }] }}
      hoverStyle={statusChipHoverStyle()}
    >
      <UiIcon name="terminal" size={13} color={props.open ? palette().primary : palette().inkSubtle} strokeWidth={1.8} />
    </PressableRow>
  );
}

/** 主机 / 任务辅助 / 中 · EN as one icon button: the slot's label becomes its tooltip, its tone a 5pt dot. */
function StatusIconAction(props: { readonly item: StatusBarItem }) {
  const dot = () => (props.item.id === "language" ? null : (toneDotColor(props.item.tone) ?? palette().idle));
  const label = () => (props.item.detail ? `${props.item.label} · ${props.item.detail}` : props.item.label);
  return (
    <PressableRow
      testID={props.item.testID ?? `statusbar-item-${props.item.id}`}
      accessibilityLabel={label()}
      tooltip={<LabelTooltip label={label()} />}
      radius={RADIUS.tag}
      onPress={() => props.item.onPress?.()}
      style={statusIconButtonStyle(Boolean(props.item.active))}
      activeStyle={{ transform: [{ scale: 0.95 }] }}
      hoverStyle={statusChipHoverStyle()}
    >
      <UiIcon
        name={props.item.icon ?? STATUS_ACTION_ICONS[props.item.id] ?? "sliders"}
        size={13}
        color={props.item.active ? palette().primary : palette().inkSubtle}
        strokeWidth={1.7}
      />
      <If when={dot() !== null}>
        <View
          testID={`${props.item.testID ?? `statusbar-item-${props.item.id}`}-dot`}
          style={{
            position: "absolute",
            right: 3,
            bottom: 3,
            width: STATUS_DOT_SIZE,
            height: STATUS_DOT_SIZE,
            borderRadius: RADIUS.pill,
            backgroundColor: dot() ?? palette().idle,
          }}
        />
      </If>
    </PressableRow>
  );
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
  /** Right-hand slots shown before the button group (account quota…). */
  const rightInfoItems = () => rightItems().filter((item) => !STATUS_ACTION_IDS.includes(item.id));
  /** 主机 · 任务辅助 · 中 / EN, in that order: the group after the terminal button, language last. */
  const rightActionItems = () =>
    rightItems()
      .filter((item) => STATUS_ACTION_IDS.includes(item.id))
      .sort((a, b) => STATUS_ACTION_IDS.indexOf(a.id) - STATUS_ACTION_IDS.indexOf(b.id));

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
          gap: SPACE.smOptical,
          paddingHorizontal: isLeft() ? SPACE.smOptical : SPACE.none,
          height: isLeft() ? 22 : undefined,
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
            fontSize: TYPOGRAPHY.fontSize.dense,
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
              fontSize: TYPOGRAPHY.fontSize.dense,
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
          <PressableRow
            testID={item().testID ?? `statusbar-item-${item().id}`}
            accessibilityLabel={item().label}
            radius={RADIUS.tag}
            onPress={() => item().onPress?.()}
            style={
              isLeft()
                ? { backgroundColor: item().active ? palette().infoSurface : "transparent", minWidth: 0, flexShrink: 1 }
                : statusChipStyle(Boolean(item().active))
            }
            hoverStyle={statusChipHoverStyle()}
          >
            {content}
          </PressableRow>
        </If>
        <If when={!item().onPress}>
          <View
            testID={item().testID ?? `statusbar-item-${item().id}`}
            style={isLeft() ? { minWidth: 0, flexShrink: 1 } : { ...statusChipStyle(false), paddingHorizontal: SPACE.smOptical }}
          >
            {content}
          </View>
        </If>
        <If when={Boolean(item().separatorAfter)}>
          <View style={{ width: 1, height: 12, backgroundColor: palette().border, marginLeft: SPACE.xs, flexShrink: 0 }} />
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
        paddingHorizontal: SPACE.mdOptical,
        backgroundColor: palette().surfaceSubtle,
        borderTopWidth: 1,
        borderTopColor: palette().border,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.md,
      }}
    >
      <View
        testID="statusbar-left"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: SPACE.smOptical,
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
          gap: SPACE.xxs,
          flexShrink: 0,
        }}
      >
        <Each of={rightInfoItems()} key={(it) => it.id}>
          {(it) => renderSlot(it)}
        </Each>
        <If when={Boolean(props.onToggleTerminal)}>
          <TerminalToggle open={Boolean(props.terminalOpen)} onPress={() => props.onToggleTerminal?.()} />
        </If>
        <Each of={rightActionItems()} key={(it) => it.id}>
          {(it) => <StatusIconAction item={it()} />}
        </Each>
      </View>
    </View>
  );
}
