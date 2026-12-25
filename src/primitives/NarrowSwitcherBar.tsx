import { effect, signal, Text, View, type JSX, type ViewStyle } from "nsh";
import { Button } from "nsh/base";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import { CountBadge } from "./Indicators";
import { UiIcon } from "./UiIcon";

export interface NarrowSwitcherBarProps {
  readonly testID?: string;
  readonly triggerTestID?: string;
  readonly menuTestID?: string;
  readonly accessibilityLabel?: string;
  readonly label: string;
  readonly placeholder?: boolean;
  readonly leading?: JSX.Element;
  readonly inlineStatus?: JSX.Element;
  readonly count?: number;
  readonly trailingAction?: JSX.Element;
  /** Controlled open state. If omitted, NarrowSwitcherBar manages its own open state. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Changing this key auto-closes the dropdown when uncontrolled. */
  readonly selectionKey?: string | null;
  readonly menuPadding?: number;
  readonly menuGap?: number;
  readonly children?: JSX.Element;
}

/**
 * Shared row styling for selectable items inside a NarrowSwitcherBar dropdown menu.
 */
export function narrowSwitcherItemStyle(selected: boolean): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: RADIUS.control,
    backgroundColor: selected ? palette().surfaceHover : "transparent",
  };
}

/**
 * Shared compact single-row switcher bar for narrow viewports (< 720px).
 * Replaces a 236px side list with a trigger button (label + optional CountBadge + caret),
 * optional trailing action button, and an inline RADIUS.overlay dropdown panel.
 */
export function NarrowSwitcherBar(props: NarrowSwitcherBarProps) {
  const internalOpen = signal(false);
  const isOpen = () => (props.open !== undefined ? props.open : internalOpen());
  const setOpen = (next: boolean) => {
    if (props.open === undefined) internalOpen.set(next);
    props.onOpenChange?.(next);
  };

  let prevKey = props.selectionKey;
  effect(() => {
    const nextKey = props.selectionKey;
    if (nextKey !== prevKey) {
      prevKey = nextKey;
      setOpen(false);
    }
  });

  return (
    <View
      testID={props.testID}
      style={{
        gap: 8,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
      }}
    >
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
          accessibilityLabel={props.accessibilityLabel ?? props.label}
          onPress={() => setOpen(!isOpen())}
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: isOpen() ? palette().borderStrong : palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
            {props.leading}
            <Text
              style={{
                flexShrink: 1,
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: "600",
                color: props.placeholder ? palette().inkSubtle : palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.label}
            </Text>
            {props.inlineStatus}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <If when={props.count !== undefined}>
              <CountBadge count={props.count!} />
            </If>
            <UiIcon
              name={isOpen() ? "chevron-up" : "chevron-down"}
              size={12}
              color={palette().inkSubtle}
              strokeWidth={1.8}
            />
          </View>
        </Button>

        {props.trailingAction}
      </View>

      <If when={isOpen()}>
        <View
          testID={props.menuTestID}
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
            padding: props.menuPadding ?? 6,
            gap: props.menuGap ?? 4,
          }}
        >
          {props.children}
        </View>
      </If>
    </View>
  );
}
