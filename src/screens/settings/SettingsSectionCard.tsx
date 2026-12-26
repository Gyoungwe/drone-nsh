import { Text, View, type JSX } from "nsh";
import { palette, RADIUS, SPACE } from "../../theme";

/**
 * The one card surface used by every settings section: one border, one radius,
 * one padding. Content inside a card never gets its own bordered box; use
 * `settingsInsetStyle()` (borderless soft fill) or `settingsDividerStyle()`.
 */
export const SETTINGS_CARD = { padding: SPACE.xl, gap: SPACE.md, stackGap: SPACE.lg } as const;

export function settingsCardStyle() {
  return {
    backgroundColor: palette().surface,
    borderWidth: 1,
    borderColor: palette().border,
    borderRadius: RADIUS.panel,
    padding: SETTINGS_CARD.padding,
    gap: SETTINGS_CARD.gap,
  } as const;
}

/** Borderless soft-fill block nested inside a card (never a card in a card). */
export function settingsInsetStyle() {
  return {
    backgroundColor: palette().surfaceSubtle,
    borderRadius: RADIUS.control,
    padding: 12,
    gap: 8,
  } as const;
}

/** Hairline separator between rows of one card. */
export function settingsDividerStyle() {
  return { borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 12 } as const;
}

export interface SettingsSectionCardProps {
  readonly testID?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly trailing?: JSX.Element;
  readonly children?: JSX.Element;
}

export function SettingsSectionCard(props: SettingsSectionCardProps) {
  return (
    <View testID={props.testID} style={settingsCardStyle()}>
      <If when={Boolean(props.title || props.subtitle || props.trailing)}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.md }}>
          <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
            <If when={Boolean(props.title)}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>{props.title}</Text>
            </If>
            <If when={Boolean(props.subtitle)}>
              <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>{props.subtitle}</Text>
            </If>
          </View>
          {props.trailing}
        </View>
      </If>
      {props.children}
    </View>
  );
}

/** One muted line of secondary facts, joined by middots (replaces stacks of tag pills). */
export function SettingsMetaLine(props: {
  readonly testID?: string;
  readonly items: readonly { readonly id?: string; readonly text: string }[];
}) {
  return (
    <View testID={props.testID} style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4 }}>
      <Each of={props.items} key={(_, i) => i}>
        {(item, index) => (
          <Text
            testID={item().id}
            style={{ fontSize: 11, color: palette().inkSubtle }}
          >
            {index() > 0 ? `· ${item().text}` : item().text}
          </Text>
        )}
      </Each>
    </View>
  );
}
