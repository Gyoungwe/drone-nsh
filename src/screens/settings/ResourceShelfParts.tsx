import { Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import { CountBadge, fieldStyle, InlineBanner } from "../../primitives";
import { palette } from "../../theme";
import type { ShelfNotice } from "./skill-shelf-actions";
import { settingsCardStyle } from "./SettingsSectionCard";

/** Gap between the stacked cards of one 资源库 shelf (matches settings cards). */
export const SHELF_GAP = 14;

/**
 * The toolbar row that opens every 资源库 shelf: search / filters on the left, the shelf's
 * main actions on the right; both halves wrap instead of clipping on narrow stages.
 */
export function ShelfToolbar(props: {
  readonly testID?: string;
  readonly leading?: JSX.Element;
  readonly trailing?: JSX.Element;
}) {
  return (
    <View
      testID={props.testID}
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, flexGrow: 1, flexShrink: 1, minWidth: 200 }}>
        {props.leading}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, flexShrink: 1, minWidth: 0 }}>
        {props.trailing}
      </View>
    </View>
  );
}

/** Compact search field used on the left of a shelf toolbar. */
export function ShelfSearch(props: {
  readonly testID: string;
  readonly value: string;
  readonly placeholder: string;
  readonly onChange: (next: string) => void;
}) {
  return (
    <Input
      testID={props.testID}
      value={props.value}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange(e.value)}
      style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flexGrow: 1, flexShrink: 1, minWidth: 160, maxWidth: 320 }}
    />
  );
}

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
              <CountBadge count={props.count ?? 0} />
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

/** Shelf-level notice (actions that are not about one row). */
export function ShelfNoticeBanner(props: { readonly testID: string; readonly notice: ShelfNotice | null }) {
  return (
    <If when={props.notice !== null}>
      <InlineBanner testID={props.testID} tone={props.notice!.tone} title={props.notice!.text} />
    </If>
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
