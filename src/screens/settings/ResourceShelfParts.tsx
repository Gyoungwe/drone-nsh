import { Text, View, type JSX } from "nsh";
import { InlineCount } from "../../primitives";
import { palette } from "../../theme";
import { settingsCardStyle } from "./SettingsSectionCard";

/** One single-layer card of a shelf: title + count on the left, optional actions on the right. */
export function ShelfCard(props: {
  readonly testID?: string;
  readonly title: string;
  readonly count?: number;
  readonly hint?: string;
  readonly trailing?: JSX.Element;
  readonly children?: JSX.Element;
}) {
  return (
    <View testID={props.testID} style={settingsCardStyle()}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <View style={{ flexShrink: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>{props.title}</Text>
            <If when={props.count !== undefined}>
              <InlineCount count={props.count ?? 0} />
            </If>
          </View>
          <If when={Boolean(props.hint)}>
            <Text style={{ fontSize: 12, lineHeight: 18, color: palette().inkMuted }}>{props.hint}</Text>
          </If>
        </View>
        <If when={props.trailing !== undefined}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, flexShrink: 1, minWidth: 0 }}>
            {props.trailing}
          </View>
        </If>
      </View>
      {props.children}
    </View>
  );
}

/** Quiet one-line empty state inside a card. */
export function ShelfEmpty(props: { readonly testID?: string; readonly text: string }) {
  return (
    <Text testID={props.testID} style={{ fontSize: 12, color: palette().inkSubtle }}>
      {props.text}
    </Text>
  );
}

/** Hairline row separator inside a card (first row has none). */
export function shelfRowStyle(index: number) {
  return {
    borderTopWidth: index === 0 ? 0 : 1,
    borderTopColor: palette().border,
    paddingTop: index === 0 ? 0 : 10,
  } as const;
}
