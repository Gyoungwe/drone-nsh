import { Text, View, type ViewStyle } from "nsh";
import { Button } from "nsh/base";
import type { StatusBarItem } from "../../client/types";
import { ProviderLogo, UiIcon } from "../../primitives";
import { language } from "../../i18n";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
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

/** Height of every small button in the status bar's right-hand group. */
export const STATUS_CHIP_HEIGHT = 22;

/**
 * One look for the right-hand group (终端 · HPC · 任务辅助 · 中 / EN): compact 22pt capsules, quiet
 * at rest (a transparent hairline keeps their size steady), the icon rail's soft fill on hover and
 * a subtle selected state (terminal open) — same capsule language as the tab strip.
 */
export function statusChipStyle(active: boolean): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: STATUS_CHIP_HEIGHT,
    paddingHorizontal: 8,
    borderRadius: RADIUS.tag,
    borderWidth: 1,
    borderColor: active ? palette().border : "transparent",
    backgroundColor: active ? palette().surfaceHover : "transparent",
    flexShrink: 0,
  };
}

export function statusChipHoverStyle(): ViewStyle {
  return { backgroundColor: palette().surfaceHover };
}

/** `>_ 终端` small button at the right of the status bar, in sync with `⌘\`` (selected while open). */
function TerminalToggle(props: { readonly open: boolean; readonly onPress: () => void }) {
  const zh = () => language() === "zh";
  return (
    <Button
      testID="statusbar-terminal-toggle"
      accessibilityLabel={`${zh() ? "终端" : "Terminal"} (${formatShortcut(WORKBENCH_SHORTCUTS.terminal)})`}
      selected={props.open}
      onPress={props.onPress}
      style={statusChipStyle(props.open)}
      hoverStyle={statusChipHoverStyle()}
    >
      <UiIcon name="terminal" size={12} color={props.open ? palette().ink : palette().inkSubtle} strokeWidth={1.7} />
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: props.open ? "600" : "500", color: props.open ? palette().ink : palette().inkMuted }}>{zh() ? "终端" : "Terminal"}</Text>
    </Button>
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
          gap: 5,
          paddingHorizontal: isLeft() ? 6 : 0,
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
            style={
              isLeft()
                ? { borderRadius: RADIUS.tag, backgroundColor: item().active ? palette().infoSurface : "transparent", minWidth: 0, flexShrink: 1 }
                : statusChipStyle(Boolean(item().active))
            }
            hoverStyle={statusChipHoverStyle()}
          >
            {content}
          </Button>
        </If>
        <If when={!item().onPress}>
          <View
            testID={item().testID ?? `statusbar-item-${item().id}`}
            style={isLeft() ? { minWidth: 0, flexShrink: 1 } : { ...statusChipStyle(false), paddingHorizontal: 6 }}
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
        <Each of={leftItems()} key={(it) => it.id}>
          {(it) => renderSlot(it)}
        </Each>
      </View>

      <View
        testID="statusbar-right"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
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
          {(it) => renderSlot(it)}
        </Each>
      </View>
    </View>
  );
}
