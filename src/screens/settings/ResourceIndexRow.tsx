import { Text, View } from "nsh";
import { Toggle } from "nsh/base";
import { motionTransition } from "../../motion";
import { Switch } from "../../primitives";
import { accentSoft, focusRingStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";

/** Height of every compact Master-Detail index row (aligned with `TreeConnector` pitch). */
export const RESOURCE_ROW_HEIGHT = 36;

export type ResourceDotTone = "ok" | "warn" | "err" | "off";

export interface ResourceIndexRowProps {
  readonly testID?: string;
  readonly selectTestID?: string;
  readonly name: string;
  readonly brief?: string;
  readonly dotTone: ResourceDotTone;
  readonly selected?: boolean;
  readonly meta?: string;
  readonly metaTone?: "default" | "accent" | "ok" | "warn" | "err";
  readonly switchChecked?: boolean;
  readonly switchDisabled?: boolean;
  readonly switchTestID?: string;
  readonly switchLabel?: string;
  readonly onToggleSwitch?: (checked: boolean) => void;
  readonly onSelect: () => void;
  readonly onHoverChange?: (hovering: boolean) => void;
}

function dotColor(tone: ResourceDotTone): string {
  const p = palette();
  switch (tone) {
    case "ok":
      return p.ok;
    case "warn":
      return p.warn;
    case "err":
      return p.destructive;
    default:
      return p.idle;
  }
}

function metaTextColor(tone: ResourceIndexRowProps["metaTone"]): string {
  const p = palette();
  switch (tone) {
    case "accent":
      return p.accent;
    case "ok":
      return p.ok;
    case "warn":
      return p.warn;
    case "err":
      return p.destructive;
    default:
      return p.inkSubtle;
  }
}

/**
 * Compact 36px Master-Detail index row (Plan A): zero resting boxed buttons, zero hard borders.
 * Only 4 elements: 6px status dot + single-line name + truncated brief + minimal meta / Switch.
 */
export function ResourceIndexRow(props: ResourceIndexRowProps) {
  const selected = () => Boolean(props.selected);
  const hasSwitch = () => props.onToggleSwitch !== undefined && props.switchChecked !== undefined;

  return (
    <View
      testID={props.testID}
      style={{
        position: "relative",
        height: RESOURCE_ROW_HEIGHT,
        borderRadius: RADIUS.control,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        backgroundColor: selected() ? accentSoft() : "transparent",
        ...motionTransition("colors", "micro"),
      }}
      hoverStyle={selected() ? undefined : { backgroundColor: palette().paperTint }}
      onMouseEnter={() => props.onHoverChange?.(true)}
      onMouseLeave={() => props.onHoverChange?.(false)}
    >
      <If when={selected()}>
        <View
          style={{
            position: "absolute",
            left: 0,
            top: 8,
            bottom: 8,
            width: 2.5,
            borderRadius: 2,
            backgroundColor: palette().accent,
          }}
        />
      </If>

      <Toggle
        testID={props.selectTestID}
        pressed={selected()}
        onChange={() => props.onSelect()}
        focusVisibleStyle={focusRingStyle({ offset: -1 })}
        style={{
          flex: 1,
          minWidth: 0,
          height: RESOURCE_ROW_HEIGHT,
          paddingLeft: 10,
          paddingRight: hasSwitch() ? 4 : 10,
          borderRadius: RADIUS.control,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          backgroundColor: "transparent",
        }}
      >
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: RADIUS.pill,
            flexShrink: 0,
            backgroundColor: dotColor(props.dotTone),
          }}
        />
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: selected() ? "600" : "500",
            color: palette().ink,
            flexShrink: 0,
            numberOfLines: 1,
            maxWidth: 210,
            textOverflow: "ellipsis",
          }}
        >
          {props.name}
        </Text>
        <If when={Boolean(props.brief)}>
          <Text
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.brief}
          </Text>
        </If>
        <If when={Boolean(props.meta)}>
          <Text
            style={{
              flexShrink: 0,
              fontSize: TYPOGRAPHY.fontSize.dense,
              fontWeight: props.metaTone === "accent" ? "500" : "400",
              fontVariant: [...TYPOGRAPHY.tabularNums],
              color: metaTextColor(props.metaTone),
              numberOfLines: 1,
            }}
          >
            {props.meta}
          </Text>
        </If>
      </Toggle>

      <If when={hasSwitch()}>
        <View style={{ paddingRight: 8, flexShrink: 0, justifyContent: "center" }}>
          <Switch
            testID={props.switchTestID}
            checked={props.switchChecked!}
            disabled={props.switchDisabled}
            accessibilityLabel={props.switchLabel ?? props.name}
            onCheckedChange={(checked) => props.onToggleSwitch?.(checked)}
          />
        </View>
      </If>
    </View>
  );
}

/** Quiet single-line section divider label inside the left index pane (never a heavy card header). */
export function ResourceSectionLabel(props: {
  readonly label: string;
  readonly count?: number;
  readonly trailing?: import("nsh").JSX.Element;
  readonly topGap?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        paddingHorizontal: 10,
        paddingTop: props.topGap ? 14 : 4,
        paddingBottom: 4,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            fontWeight: "600",
            letterSpacing: 0.4,
            color: palette().inkSubtle,
          }}
        >
          {props.label}
        </Text>
        <If when={props.count !== undefined}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              fontVariant: [...TYPOGRAPHY.tabularNums],
              color: palette().inkSubtle,
            }}
          >
            {String(props.count)}
          </Text>
        </If>
      </View>
      {props.trailing}
    </View>
  );
}

/** Quiet centered empty state inside the left index list. */
export function ResourceEmptyList(props: { readonly testID?: string; readonly text: string }) {
  return (
    <View style={{ paddingVertical: 36, paddingHorizontal: 14, alignItems: "center" }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, textAlign: "center" }}>
        {props.text}
      </Text>
    </View>
  );
}
