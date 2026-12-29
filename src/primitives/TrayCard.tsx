import { Text, View, type JSX, type ViewStyle } from "nsh";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { InlineCount } from "./InlineCount";

/**
 * Exact concentric geometry locked to the existing 8-tier `RADIUS.*` table (`DESIGN.md` §6.2):
 * Outer `RADIUS.panel` (14) = Inner `RADIUS.control` (8) + Tray padding `SPACE.smOptical` (6).
 */
export const TRAY_CARD_GEOMETRY = {
  outerRadius: RADIUS.panel,
  padding: SPACE.smOptical,
  innerRadius: RADIUS.control,
} as const;

export interface TrayCardProps {
  /** Optional sentence-case section title rendered in the outer tray header strip. */
  readonly title?: string;
  /** Optional static item count rendered beside the title via `<InlineCount>` (zero pill). */
  readonly count?: number | string;
  /** Optional trailing element aligned to the right edge of the outer tray header strip. */
  readonly trailing?: JSX.Element;
  /** Optional custom outer tray header slot replacing the default title/count/trailing bar. */
  readonly header?: JSX.Element;
  /** Render the subtle 1px hairline border around the outer tray (defaults to `true`). */
  readonly bordered?: boolean;
  /** Inner paper card spacing density (`"normal"` = 16/12, `"compact"` = 12/8). */
  readonly density?: "compact" | "normal";
  /** Expand to fill available flex space. */
  readonly fill?: boolean;
  readonly style?: ViewStyle;
  readonly contentStyle?: ViewStyle;
  readonly testID?: string;
  readonly contentTestID?: string;
  readonly children?: JSX.Element;
}

export function trayCardOuterStyle(options?: { readonly bordered?: boolean; readonly fill?: boolean }): ViewStyle {
  const p = palette();
  return {
    ...(options?.fill ? { flex: 1 } : {}),
    backgroundColor: p.surfaceSubtle,
    borderRadius: TRAY_CARD_GEOMETRY.outerRadius,
    padding: TRAY_CARD_GEOMETRY.padding,
    gap: TRAY_CARD_GEOMETRY.padding,
    borderWidth: options?.bordered === false ? 0 : 1,
    borderColor: p.border,
  };
}

export function trayCardInnerStyle(options?: { readonly density?: "compact" | "normal"; readonly fill?: boolean }): ViewStyle {
  const p = palette();
  const compact = options?.density === "compact";
  return {
    ...(options?.fill ? { flex: 1 } : {}),
    backgroundColor: p.canvas,
    borderRadius: TRAY_CARD_GEOMETRY.innerRadius,
    borderWidth: 1,
    borderColor: p.border,
    padding: compact ? SPACE.md : SPACE.lg,
    gap: compact ? SPACE.sm : SPACE.md,
  };
}

/**
 * Concentric zero-shadow tray container (`DESIGN.md` §6.2):
 * subtle `surfaceSubtle` outer tray (`RADIUS.panel = 14`, padding `SPACE.smOptical = 6`)
 * housing a high-contrast opaque warm-paper `canvas` inner card (`RADIUS.control = 8`).
 *
 * Replaces ad-hoc box-in-box nesting with exact `14 = 8 + 6` concentricity and zero inline shadows.
 */
export function TrayCard(props: TrayCardProps) {
  const hasHeader = () =>
    Boolean(props.header || props.title || props.trailing || props.count !== undefined);

  return (
    <View
      testID={props.testID}
      style={{
        ...trayCardOuterStyle({ bordered: props.bordered, fill: props.fill }),
        ...props.style,
      }}
    >
      <If when={hasHeader()}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: SPACE.smOptical,
            paddingTop: SPACE.xxs,
            gap: SPACE.sm,
          }}
        >
          <If when={Boolean(props.header)}>
            {props.header}
          </If>
          <If when={!props.header}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
              <If when={Boolean(props.title)}>
                <Text
                  style={{
                    flexShrink: 1,
                    minWidth: 0,
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "600",
                    color: palette().inkMuted,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {props.title}
                </Text>
              </If>
              <If when={props.count !== undefined && !props.trailing}>
                <InlineCount count={props.count!} />
              </If>
            </View>
            <If when={Boolean(props.trailing)}>
              <View style={{ flexShrink: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                <If when={props.count !== undefined}>
                  <InlineCount count={props.count!} />
                </If>
                {props.trailing}
              </View>
            </If>
          </If>
        </View>
      </If>

      <View
        testID={props.contentTestID}
        style={{
          ...trayCardInnerStyle({ density: props.density, fill: props.fill }),
          ...props.contentStyle,
        }}
      >
        {props.children}
      </View>
    </View>
  );
}
