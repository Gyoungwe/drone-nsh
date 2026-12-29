import { Text, View, type JSX, type ViewStyle } from "nsh";
import {
  InlineCount, MetaTag, PressableRow, SCROLL_FADE_HEIGHT, ScrollArea, UiIcon,
  type ScrollFadeEdge, type ScrollFadeSurfaceTone,
} from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export const INSPECTOR_SECTION_HEADER_HEIGHT = 24;

export interface InspectorSectionShellProps {
  readonly testID?: string;
  readonly headerTestID?: string;
  readonly toggleTestID?: string;
  readonly bodyTestID?: string;
  readonly scrollTestID?: string;
  readonly title: string;
  readonly first?: boolean;
  readonly collapsible?: boolean;
  readonly open?: boolean;
  readonly onToggle?: () => void;
  readonly toggleAccessibilityLabel?: string;
  readonly summary?: string;
  readonly summaryTestID?: string;
  readonly count?: number | string;
  readonly countTestID?: string;
  readonly alertLabel?: string;
  readonly alertTestID?: string;
  readonly trailing?: JSX.Element;
  readonly maxListHeight?: number;
  readonly edgeFade?: ScrollFadeEdge;
  readonly fadeTone?: ScrollFadeSurfaceTone;
  readonly contentStyle?: ViewStyle;
  readonly children?: JSX.Element;
}

/**
 * Unified Right Inspector section shell (Zero Box-in-Box):
 * top 1px hairline (`first` omits border), transparent chrome surface inheritance,
 * 24px header row with `<InlineCount>` + optional warn `<MetaTag>`, and `maxListHeight` auto fade scroll.
 */
export function InspectorSectionShell(props: InspectorSectionShellProps) {
  const isOpen = () => !props.collapsible || (props.open ?? true);
  const headerId = () => props.headerTestID ?? (props.testID ? `${props.testID}-header` : undefined);
  const hasMaxHeight = () => typeof props.maxListHeight === "number" && props.maxListHeight > 0;

  const headerRow = () => (
    <View
      testID={props.collapsible ? undefined : headerId()}
      style={{ minHeight: INSPECTOR_SECTION_HEADER_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
        <If when={Boolean(props.collapsible)}>
          <UiIcon name={isOpen() ? "chevron-down" : "chevron-right"} size={12} color={palette().inkMuted} strokeWidth={1.7} />
        </If>
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.title}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
        {props.trailing}
        <If when={props.count !== undefined}>
          <InlineCount count={props.count!} size="dense" testID={props.countTestID} />
        </If>
        <If when={Boolean(props.alertLabel)}>
          <MetaTag tone="warn" testID={props.alertTestID}>{props.alertLabel ?? ""}</MetaTag>
        </If>
      </View>
    </View>
  );

  return (
    <View
      testID={props.testID}
      style={{
        borderTopWidth: props.first ? 0 : 1,
        borderTopColor: palette().border,
        paddingTop: props.first ? SPACE.xxs : SPACE.md,
        gap: SPACE.smOptical,
        backgroundColor: "transparent",
      }}
    >
      <If when={Boolean(props.collapsible)} else={headerRow()}>
        <PressableRow
          testID={props.toggleTestID ?? headerId()}
          accessibilityLabel={props.toggleAccessibilityLabel ?? props.title}
          accessibilityState={{ expanded: isOpen() }}
          radius={RADIUS.control}
          hoverBackground={palette().surfaceSubtle}
          onPress={() => props.onToggle?.()}
          style={{ minHeight: INSPECTOR_SECTION_HEADER_HEIGHT, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs, gap: SPACE.xxs, backgroundColor: "transparent" }}
        >
          {headerRow()}
          <If when={Boolean(props.summary)}>
            <Text
              testID={props.summaryTestID}
              style={{ paddingLeft: SPACE.lg, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}
            >
              {props.summary ?? ""}
            </Text>
          </If>
        </PressableRow>
      </If>

      <If when={isOpen()}>
        <If
          when={hasMaxHeight()}
          else={<View testID={props.bodyTestID} style={props.contentStyle}>{props.children}</View>}
        >
          <View testID={props.bodyTestID}>
            <ScrollArea
              testID={props.scrollTestID}
              edgeFade={props.edgeFade ?? "bottom"}
              fadeTone={props.fadeTone ?? "chrome"}
              bottomFadeHeight={SCROLL_FADE_HEIGHT.listBottom}
              style={{ maxHeight: props.maxListHeight }}
              contentStyle={props.contentStyle}
            >
              {props.children}
            </ScrollArea>
          </View>
        </If>
      </If>
    </View>
  );
}
