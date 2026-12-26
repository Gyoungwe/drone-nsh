import { popupStart, popupEnd, popupTransition } from "../motion/popup";
import { popupPaper } from "../theme/overlay";
import type { ViewRef, ViewStyle } from "nsh";
import { effect, signal, Text, View, type JSX } from "nsh";
import {
  Button,
  Collapsible,
  ContextMenu as BaseContextMenu,
  MenuItem,
  MenuSeparator,
  Popover,
  Tooltip,
} from "nsh/base";
import { createSpringMotion, MOTION_TOKENS, motionAllowed, SHAKE_KEYFRAMES, SPRING } from "../motion";
import { focusRingStyle, palette, RADIUS, SPACE } from "../theme";
import { ExpandToggleBadge } from "./ExpandToggleBadge";
import { UiIcon } from "./UiIcon";
import {
  menuHintStyle,
  menuItemHoverStyle,
  menuItemStyle,
  menuLabelStyle,
  menuPopupStyle,
  menuSeparatorStyle,
} from "./menu-style";

export interface PopoverCardProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: "top" | "bottom" | "left" | "right";
  trigger: JSX.Element;
  testID?: string;
  children?: JSX.Element;
}

/**
 * Floating popover card built on `nsh/base` `<Popover>` (`RADIUS.overlay` = 10px).
 */
export function PopoverCard(props: PopoverCardProps) {
  return (
    <Popover
      open={props.open}
      defaultOpen={props.defaultOpen}
      placement={props.placement ?? "bottom"}
      offset={6}
      trigger={props.trigger}
      onOpenChange={(e) => props.onOpenChange?.(e.open)}
      popupStartingStyle={popupStart((props.placement ?? "bottom") === "top" ? 4 : -4)}
      popupEndingStyle={popupEnd()}
      popupStyle={{
        ...popupPaper(), ...popupTransition(),
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 12,
        minWidth: 180,
      }}
    >
      <View testID={props.testID}>{props.children}</View>
    </Popover>
  );
}

/**
 * Hover hint bubble for icon buttons: `tooltip={<LabelTooltip label="…" />}`. NSH renders a
 * `tooltip` only when it is an element (plain text shows nothing; 0.10 also warns).
 */
export function LabelTooltip(props: { readonly label: string }) {
  return (
    <Tooltip style={{ backgroundColor: palette().ink, borderRadius: RADIUS.tag, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs }}>
      <Text style={{ fontSize: 12, color: palette().surface }}>{props.label}</Text>
    </Tooltip>
  );
}

export interface ContextMenuItemSpec {
  id: string;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

export interface ContextMenuProps {
  groups: readonly (readonly ContextMenuItemSpec[])[];
  trigger: JSX.Element;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
}

/**
 * Context menu built on `nsh/base` `<ContextMenu>` + `<MenuItem>`, styled by `menu-style.ts`:
 * content-hugging width (160–260), hover capsules, and a hint column only on items that have one.
 */
export function ContextMenu(props: ContextMenuProps) {
  return (
    <BaseContextMenu
      open={props.open}
      trigger={props.trigger}
      testID={props.testID}
      onOpenChange={(e) => props.onOpenChange?.(e.open)}
      popupStartingStyle={popupStart()}
      popupEndingStyle={popupEnd()}
      popupStyle={menuPopupStyle()}
    >
      <Each of={props.groups} key="index">
        {(group, groupIdx) => (
          <View>
            <If when={groupIdx() > 0}>
              <MenuSeparator style={menuSeparatorStyle()} />
            </If>
            <Each of={group()} key={(item) => item.id}>
              {(item) => (
                <MenuItem
                  testID={props.testID ? `${props.testID}-item-${item().id}` : undefined}
                  disabled={item().disabled}
                  destructive={item().danger}
                  checked={item().checked}
                  onSelect={item().onSelect}
                  style={menuItemStyle(item().disabled)}
                  hoverStyle={menuItemHoverStyle()}
                  focusStyle={menuItemHoverStyle()}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                    <If when={Boolean(item().checked)}>
                      <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                    </If>
                    <Text style={menuLabelStyle(item().danger)}>
                      {item().label}
                    </Text>
                  </View>
                  <If when={Boolean(item().hint)}>
                    <Text style={menuHintStyle()}>{item().hint}</Text>
                  </If>
                </MenuItem>
              )}
            </Each>
          </View>
        )}
      </Each>
    </BaseContextMenu>
  );
}

export interface FoldProps {
  leading?: JSX.Element;
  summary?: string;
  /** Optional custom header content rendered inside the toggleable header row instead of summary text. */
  header?: JSX.Element;
  trailing?: JSX.Element;
  /** Optional testID applied to the clickable toggle trigger. */
  triggerTestID?: string;
  /** Optional accessibilityLabel for the clickable toggle trigger. */
  triggerLabel?: string;
  /** Omit top border and default vertical padding when embedded inside a card/row. */
  borderless?: boolean;
  /** Hide default caret (e.g. for headless collapsible trays). */
  hideCaret?: boolean;
  /** Use compact 20×20 toggle badge instead of default 22×22. */
  compactCaret?: boolean;
  /** Custom style for the revealed content wrapper. */
  contentStyle?: ViewStyle;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  testID?: string;
  children?: JSX.Element;
}

/**
 * Native animated disclosure built on `nsh/base` `<Collapsible reveal>` with editorial spring.
 */
export function Fold(props: FoldProps) {
  const internalOpen = signal(props.defaultOpen ?? false);
  const isOpen = () => (props.open !== undefined ? props.open : internalOpen());

  const toggle = () => {
    const next = !isOpen();
    if (props.open === undefined) internalOpen.set(next);
    props.onToggle?.(next);
  };

  const hasHeader = () => Boolean(props.header || props.summary || props.leading || props.trailing);

  return (
    <Collapsible
      open={isOpen()}
      reveal={motionAllowed()}
      revealSpring={SPRING.glide}
      testID={props.testID}
      style={
        props.borderless
          ? { width: "100%" }
          : {
              borderTopWidth: 1,
              borderTopColor: palette().border,
              paddingVertical: 8,
              gap: 8,
            }
      }
      content={<View style={props.contentStyle ?? { paddingTop: 4 }}>{props.children}</View>}
    >
      {hasHeader() ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Button
            testID={props.triggerTestID}
            accessibilityLabel={props.triggerLabel ?? props.summary}
            onPress={toggle}
            accessibilityState={{ expanded: isOpen() }}
            focusVisibleStyle={focusRingStyle()}
            style={{
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.sm,
              paddingVertical: SPACE.xxs,
              borderRadius: RADIUS.tag,
            }}
          >
            <If when={!props.hideCaret}>
              <ExpandToggleBadge
                expanded={isOpen()}
                size={props.compactCaret ? "sm" : "md"}
                testID={props.triggerTestID ? `${props.triggerTestID}-caret` : undefined}
              />
            </If>
            {props.header ?? (
              <View style={{ flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                {props.leading}
                <If when={Boolean(props.summary)}>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
                    {props.summary}
                  </Text>
                </If>
              </View>
            )}
          </Button>
          <If when={Boolean(props.trailing)}>
            <View style={{ flexShrink: 0 }}>{props.trailing}</View>
          </If>
        </View>
      ) : (
        <View />
      )}
    </Collapsible>
  );
}

export type InlineBannerTone = "info" | "warn" | "err" | "ok";

export interface InlineBannerProps {
  bannerRef?: (node: ViewRef) => void;
  tone?: InlineBannerTone;
  title?: string;
  actions?: JSX.Element;
  testID?: string;
  children?: JSX.Element | string;
}

/**
 * Quiet inline notification banner (`RADIUS.overlay` = 10px, 1px semantic border, zero shadow).
 * Motion: appears in place (no entrance choreography: a guard or error must be
 * readable the frame it exists); turning into `err` plays one damped shake.
 * Reduced motion: the shake lands at once.
 */
export function InlineBanner(props: InlineBannerProps) {
  const tone = () => props.tone ?? "info";
  const shake = createSpringMotion({ translateX: 0 });
  let lastTone: InlineBannerTone | undefined;
  effect(() => {
    const next = tone();
    if (next === "err" && lastTone !== "err" && motionAllowed()) {
      void shake.play({ keyframes: { translateX: SHAKE_KEYFRAMES }, duration: MOTION_TOKENS.shake.duration });
    }
    lastTone = next;
  });

  const colors = () => {
    const p = palette();
    switch (tone()) {
      case "ok":
        return { bg: p.okSurface, border: p.ok, accent: p.ok };
      case "warn":
        return { bg: p.warnSurface, border: p.warn, accent: p.warn };
      case "err":
        return { bg: p.destructiveSurface, border: p.destructive, accent: p.destructive };
      default:
        return { bg: p.infoSurface, border: p.borderStrong, accent: p.info };
    }
  };

  return (
    <View
      testID={props.testID}
      ref={(node) => props.bannerRef?.(node)}
      accessibilityLiveRegion={tone() === "err" || tone() === "warn" ? "assertive" : undefined}
      role={tone() === "err" || tone() === "warn" ? "alert" : undefined}
      style={{
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: colors().border,
        backgroundColor: colors().bg,
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: "row",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 10,
        transform: [{ translateX: shake.translateX }],
      }}
    >
      <View style={{ flex: 1, gap: SPACE.xs }}>
        <If when={Boolean(props.title)}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: colors().accent }}>
            {props.title}
          </Text>
        </If>
        {typeof props.children === "string" ? (
          <Text style={{ fontSize: 12, color: palette().ink }}>{props.children}</Text>
        ) : (
          props.children
        )}
      </View>
      <If when={Boolean(props.actions)}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>{props.actions}</View>
      </If>
    </View>
  );
}
