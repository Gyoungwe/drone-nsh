import { Text, View, type JSX } from "nsh";
import { CONTROL_HEIGHT, editorialTitleStyle, palette, TYPOGRAPHY } from "../../theme";

/** Shared scroll-area geometry for every Resource shelf left index list (Skill, MCP, Extensions, ACP). */
export const SHELF_LIST_PADDING = {
  paddingHorizontal: 14,
  paddingTop: 8,
  paddingBottom: 18,
  gap: 4,
} as const;

/** Shared row geometry for Resource shelf index section headers (fixed 32px single-line baseline). */
export const SHELF_LIST_HEADER_METRICS = {
  minHeight: CONTROL_HEIGHT.sm,
  paddingHorizontal: 10,
  paddingVertical: 2,
  topGap: 12,
  gap: 8,
  titleLineHeight: 16,
} as const;

/** Shared geometry for Resource library top bar and Settings / Ops sub-page headers. */
export const PAGE_HEADER_METRICS = {
  minHeight: 40,
  paddingBottom: 4,
  columnGap: 12,
  rowGap: 6,
  titleLineHeight: 22,
  subtitleLineHeight: 18,
  resourceBarMinHeight: 48,
  resourceBarPadY: 8,
  resourceBarPadXWide: 18,
  resourceBarPadXNarrow: 14,
} as const;

export interface ShelfListHeaderProps {
  readonly testID?: string;
  readonly titleTestID?: string;
  readonly label?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly count?: number;
  readonly trailing?: JSX.Element;
  readonly topGap?: boolean;
  readonly wrap?: boolean;
  /** `"shelf"` = 30px dense index-list header (default); `"page"` = 40px editorial page header. */
  readonly variant?: "shelf" | "page";
}

/**
 * Unified header primitive shared across 资源库 shelves, 设置 domains, and 运维 sub-pages.
 * - `variant="shelf"`: 30px single-line group header aligned to `ResourceIndexRow` (10px inset).
 * - `variant="page"`: 40px top-anchored `16px` serif title (`lineHeight: 22`) for zero-jitter tab switching.
 */
export function ShelfListHeader(props: ShelfListHeaderProps) {
  if (props.variant === "page") {
    return (
      <View
        testID={props.testID}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          columnGap: PAGE_HEADER_METRICS.columnGap,
          rowGap: PAGE_HEADER_METRICS.rowGap,
          minHeight: PAGE_HEADER_METRICS.minHeight,
          paddingBottom: PAGE_HEADER_METRICS.paddingBottom,
        }}
      >
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 220, gap: 2 }}>
          <Text
            testID={props.titleTestID}
            style={{
              ...editorialTitleStyle("lg"),
              lineHeight: PAGE_HEADER_METRICS.titleLineHeight,
              color: palette().ink,
            }}
          >
            {props.title ?? props.label ?? ""}
          </Text>
          <If when={Boolean(props.subtitle)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: PAGE_HEADER_METRICS.subtitleLineHeight, color: palette().inkMuted }}>
              {props.subtitle}
            </Text>
          </If>
        </View>
        <If when={props.trailing !== undefined}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, minHeight: 30, flexShrink: 0 }}>
            {props.trailing}
          </View>
        </If>
      </View>
    );
  }

  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        flexWrap: props.wrap ? "wrap" : "nowrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SHELF_LIST_HEADER_METRICS.gap,
        minHeight: SHELF_LIST_HEADER_METRICS.minHeight,
        marginTop: props.topGap ? SHELF_LIST_HEADER_METRICS.topGap : 0,
        paddingHorizontal: SHELF_LIST_HEADER_METRICS.paddingHorizontal,
        paddingVertical: SHELF_LIST_HEADER_METRICS.paddingVertical,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0, flexShrink: 1 }}>
        <Text
          testID={props.titleTestID}
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            lineHeight: SHELF_LIST_HEADER_METRICS.titleLineHeight,
            fontWeight: "600",
            letterSpacing: 0.4,
            color: palette().inkSubtle,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.label ?? props.title ?? ""}
        </Text>
        <If when={props.count !== undefined}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              lineHeight: SHELF_LIST_HEADER_METRICS.titleLineHeight,
              fontVariant: [...TYPOGRAPHY.tabularNums],
              color: palette().inkSubtle,
            }}
          >
            {String(props.count)}
          </Text>
        </If>
      </View>
      <If when={props.trailing !== undefined}>
        <View style={{ flexDirection: "row", flexWrap: props.wrap ? "wrap" : "nowrap", alignItems: "center", gap: 4, flexShrink: props.wrap ? 1 : 0 }}>
          {props.trailing}
        </View>
      </If>
    </View>
  );
}
