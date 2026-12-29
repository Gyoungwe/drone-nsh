import { cleanup, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SessionActivityKind } from "../../client";
import { ActivityRing, motionTransition } from "../../motion";
import { LabelTooltip, UiIcon, type UiIconName } from "../../primitives";
import { capsuleTone, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  DOCK_TAB_CLOSE_SLOT_WIDTH,
  resolveDockTabVisual,
  splitDefaultProjectPrefix,
  type PaneTabVariant,
} from "./dock-tab-appearance";
import { suppressSessionDrag } from "./session-split-drag";

export const PANE_TAB_CLOSE_HIT_SLOP = { top: 5, bottom: 5, left: 4, right: 4 } as const;
export const PANE_TAB_SELECTED_CLOSE_OPACITY = 0.55;

export interface PaneTabCapsuleProps {
  readonly label: string;
  readonly selected: boolean;
  /** Visual variant: `"capsule"` preserves shared terminal tabs; Dock tabs opt into Scheme A. */
  readonly variant?: PaneTabVariant;
  /** Whether the hosting split group holds focus (used by Dock variants only). */
  readonly groupFocused?: boolean;
  /** Use soft theme-accent fill when active in focused multi-tab mode (function pages). */
  readonly accent?: boolean;
  /** Full hover tooltip text (defaults to `label` on Dock variants). */
  readonly tooltipText?: string;
  /** Small leading icon (function-page tabs: settings, literature, knowledge…). */
  readonly icon?: UiIconName;
  /** Optional live session activity ring shown on the leading edge of active/waiting session tabs. */
  readonly activityKind?: SessionActivityKind;
  readonly activityLabel?: string;
  /** Show a `×` inside the tab while the pointer is over it. */
  readonly closable: boolean;
  readonly onClose?: () => void;
  /** Select on press (terminal tabs); dock tabs leave presses to the DockArea. */
  readonly onPress?: () => void;
  readonly closeLabel: string;
  readonly testID?: string;
  readonly closeTestID?: string;
  readonly labelTestID?: string;
  /** 1px vertical divider before the tab (function-page group | session group). */
  readonly dividerBefore?: boolean;
  readonly maxLabelWidth?: number;
}

/**
 * Shared pane tab item:
 * - Default `"capsule"` keeps the original 3-state bordered capsule intact for terminal tabs.
 * - Dock variants (`"dock-single"` / `"dock-multi"`) implement Item #571-D Scheme A:
 *   borderless centered single title with muted auto-generated project prefix & symmetric close slot,
 *   and soft warm multi-tab pills with keyboard-only focus rings.
 * Its width never jumps: the `×` slot is reserved and only fades in.
 */
export function PaneTabCapsule(props: PaneTabCapsuleProps) {
  const hovered = signal(false);
  const closeFocused = signal(false);
  let localDragSuppressed = false;
  const setLocalDragSuppressed = (active: boolean) => {
    localDragSuppressed = active;
    suppressSessionDrag(active);
  };
  cleanup(() => {
    if (localDragSuppressed) {
      localDragSuppressed = false;
      suppressSessionDrag(false);
    }
  });
  const variant = (): PaneTabVariant => props.variant ?? "capsule";
  const isDock = () => variant() !== "capsule";
  const showClose = () => props.closable && (hovered() || closeFocused());

  const dockSpec = () => {
    const v = variant();
    if (v === "capsule") return null;
    return resolveDockTabVisual({
      variant: v,
      selected: props.selected,
      hovered: hovered(),
      groupFocused: props.groupFocused ?? true,
      accent: Boolean(props.accent),
      closable: props.closable,
      hasIcon: Boolean(props.icon || props.activityKind),
    });
  };

  const titleParts = () =>
    variant() === "dock-single"
      ? splitDefaultProjectPrefix(props.label)
      : { full: props.label, mutedPrefix: null, body: props.label };

  const tooltipLabel = () => {
    if (props.tooltipText) return props.tooltipText;
    return isDock() ? props.label : undefined;
  };

  const label = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0, flexShrink: 1 }}>
      <If when={Boolean(props.activityKind)}>
        <ActivityRing
          testID={props.testID ? `${props.testID}-activity` : undefined}
          kind={props.activityKind!}
          size={18}
          accessibilityLabel={props.activityLabel}
        />
      </If>
      <If when={!props.activityKind && Boolean(props.icon)}>
        <UiIcon
          name={props.icon ?? "layers"}
          size={dockSpec()?.iconSize ?? 12}
          color={dockSpec()?.iconColor ?? (props.selected ? palette().ink : palette().inkSubtle)}
          strokeWidth={dockSpec() ? 1.7 : 1.6}
        />
      </If>
      <Text
        testID={props.labelTestID}
        style={{
          fontSize: dockSpec()?.fontSize ?? TYPOGRAPHY.fontSize.dense,
          fontWeight: dockSpec()?.fontWeight ?? (props.selected ? "600" : "400"),
          color: dockSpec()?.inkColor ?? capsuleTone(props.selected, hovered()).ink,
          numberOfLines: 1,
          textOverflow: "ellipsis",
          maxWidth: props.maxLabelWidth ?? dockSpec()?.maxLabelWidth ?? 180,
          ...motionTransition("colors", "micro"),
        }}
      >
        <If when={titleParts().mutedPrefix !== null} else={titleParts().body}>
          <Text
            testID={props.testID ? `${props.testID}-prefix` : undefined}
            style={{
              color: dockSpec()?.mutedPrefixColor ?? palette().inkMuted,
              fontWeight: dockSpec()?.prefixFontWeight ?? "400",
            }}
          >
            {titleParts().mutedPrefix ?? ""}
          </Text>
          {titleParts().body}
        </If>
      </Text>
    </View>
  );

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
      <If when={Boolean(props.dividerBefore)}>
        <View testID={props.testID ? `${props.testID}-divider` : undefined} style={{ width: 1, height: 14, marginHorizontal: SPACE.xxs, backgroundColor: palette().border }} />
      </If>
      <View
        testID={props.testID}
        tooltip={tooltipLabel() ? <LabelTooltip label={tooltipLabel() ?? ""} /> : undefined}
        focusVisibleStyle={isDock() ? focusRingStyle({ offset: 1 }) : undefined}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: SPACE.xs,
          height: dockSpec()?.height ?? 24,
          paddingLeft: dockSpec()?.paddingLeft ?? SPACE.mdOptical,
          paddingRight: dockSpec()?.paddingRight ?? (props.closable ? SPACE.xs : SPACE.mdOptical),
          paddingVertical: dockSpec() ? SPACE.none : SPACE.xs,
          borderRadius: dockSpec()?.borderRadius ?? RADIUS.control,
          borderWidth: dockSpec()?.borderWidth ?? 1,
          borderColor: dockSpec()?.borderColor ?? capsuleTone(props.selected, hovered()).border,
          backgroundColor: dockSpec()?.backgroundColor ?? capsuleTone(props.selected, hovered()).background,
          ...motionTransition("colors", "micro"),
        }}
      >
        <If when={Boolean(dockSpec()?.symmetricLeadingSpacer)}>
          <View testID={props.testID ? `${props.testID}-leading-spacer` : undefined} style={{ width: DOCK_TAB_CLOSE_SLOT_WIDTH, height: 1, flexShrink: 0 }} />
        </If>
        <If when={Boolean(props.onPress)} else={label}>
          <Button onPress={() => props.onPress?.()} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={{ flexShrink: 1, minWidth: 0, borderRadius: RADIUS.tag, backgroundColor: "transparent" }}>
            {label}
          </Button>
        </If>
        <If when={props.closable}>
          <View
            desktop={{ windowDrag: false }}
            onPanStart={() => setLocalDragSuppressed(true)}
            onPanEnd={() => setLocalDragSuppressed(false)}
            style={{ flexShrink: 0 }}
          >
            <Button
              testID={props.closeTestID}
              accessibilityLabel={props.closeLabel}
              desktop={{ windowDrag: false }}
              hitSlop={PANE_TAB_CLOSE_HIT_SLOP}
              onPressDown={() => setLocalDragSuppressed(true)}
              onPressUp={() => setLocalDragSuppressed(false)}
              onPress={() => {
                setLocalDragSuppressed(false);
                props.onClose?.();
              }}
              onFocusIn={() => closeFocused.set(true)}
              onFocusOut={() => closeFocused.set(false)}
              focusVisibleStyle={focusRingStyle({ offset: 1 })}
              style={{
                width: DOCK_TAB_CLOSE_SLOT_WIDTH,
                height: DOCK_TAB_CLOSE_SLOT_WIDTH,
                borderRadius: RADIUS.tag,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "transparent",
                opacity: showClose() ? 1 : props.selected ? PANE_TAB_SELECTED_CLOSE_OPACITY : 0,
                ...motionTransition("opacity", "micro"),
              }}
              hoverStyle={{ backgroundColor: isDock() ? palette().paperTint : palette().surfaceHover }}
            >
              <UiIcon name="x" size={11} color={dockSpec()?.closeInkColor ?? palette().inkSubtle} strokeWidth={1.8} />
            </Button>
          </View>
        </If>
      </View>
    </View>
  );
}
