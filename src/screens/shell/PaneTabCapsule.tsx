import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { motionTransition } from "../../motion";
import { UiIcon, type UiIconName } from "../../primitives";
import { capsuleTone, focusRingStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface PaneTabCapsuleProps {
  readonly label: string;
  readonly selected: boolean;
  /** Small leading icon (function-page tabs: settings, literature, knowledge…). */
  readonly icon?: UiIconName;
  /** Show a `×` inside the capsule while the pointer is over it. */
  readonly closable: boolean;
  readonly onClose?: () => void;
  /** Select on press (terminal tabs); dock tabs leave presses to the DockArea. */
  readonly onPress?: () => void;
  readonly closeLabel: string;
  readonly testID?: string;
  readonly closeTestID?: string;
  readonly labelTestID?: string;
  /** 1px vertical divider before the capsule (function-page group | session group). */
  readonly dividerBefore?: boolean;
  readonly maxLabelWidth?: number;
}

/**
 * Shared pane tab capsule (dock pane tabs and terminal tabs): rounded capsule wrapping label and `×`;
 * the same three tones as the top session tabs (`capsuleTone`: warm sand at rest, a step deeper on
 * hover, the accent's soft tint with a 1px accent frame when selected), and the `×` only appears
 * while the pointer is over the capsule.
 * Its width never jumps: the `×` slot is reserved and only fades in.
 */
export function PaneTabCapsule(props: PaneTabCapsuleProps) {
  const hovered = signal(false);
  const showClose = () => props.closable && hovered();
  const label = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0, flexShrink: 1 }}>
      <If when={Boolean(props.icon)}>
        <UiIcon name={props.icon ?? "layers"} size={12} color={props.selected ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
      </If>
      <Text
        testID={props.labelTestID}
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: props.selected ? "600" : "400",
          color: capsuleTone(props.selected, hovered()).ink,
          numberOfLines: 1,
          textOverflow: "ellipsis",
          maxWidth: props.maxLabelWidth ?? 180,
          ...motionTransition("colors", "micro"),
        }}
      >
        {props.label}
      </Text>
    </View>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <If when={Boolean(props.dividerBefore)}>
        <View testID={props.testID ? `${props.testID}-divider` : undefined} style={{ width: 1, height: 14, marginHorizontal: 2, backgroundColor: palette().border }} />
      </If>
      <View
        testID={props.testID}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          height: 24,
          paddingLeft: 10,
          paddingRight: props.closable ? 4 : 10,
          paddingVertical: 4,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: capsuleTone(props.selected, hovered()).border,
          backgroundColor: capsuleTone(props.selected, hovered()).background,
          ...motionTransition("colors", "micro"),
        }}
      >
        <If when={Boolean(props.onPress)} else={label}>
          <Button onPress={() => props.onPress?.()} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={{ flexShrink: 1, minWidth: 0, borderRadius: RADIUS.tag, backgroundColor: "transparent" }}>
            {label}
          </Button>
        </If>
        <If when={props.closable}>
          <Button
            testID={props.closeTestID}
            accessibilityLabel={props.closeLabel}
            onPress={() => props.onClose?.()}
            focusVisibleStyle={focusRingStyle({ offset: 1 })}
            style={{
              width: 16,
              height: 16,
              borderRadius: RADIUS.tag,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "transparent",
              opacity: showClose() ? 1 : 0,
              ...motionTransition("opacity", "micro"),
            }}
            hoverStyle={{ backgroundColor: palette().surfaceHover }}
          >
            <UiIcon name="x" size={11} color={palette().inkSubtle} strokeWidth={1.8} />
          </Button>
        </If>
      </View>
    </View>
  );
}
