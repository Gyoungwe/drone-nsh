import { Text, View } from "nsh";
import type { DockDropIndicator } from "nsh/base";
import { motionTransition } from "../../motion";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import type { SplitEdgeZone } from "./session-split-drag";

export type SplitPreviewSide = "left" | "right" | "top" | "bottom" | null;

/** Localized hint shown in the preview's bottom pill (`null` side: merge into that tab group). */
export function splitPreviewLabel(side: SplitPreviewSide, isZh: boolean): string {
  switch (side) {
    case "right":
      return isZh ? "向右新建拆分" : "Split Right";
    case "left":
      return isZh ? "向左新建拆分" : "Split Left";
    case "bottom":
      return isZh ? "向下新建拆分" : "Split Down";
    case "top":
      return isZh ? "向上新建拆分" : "Split Up";
    default:
      return isZh ? "合并到此页签栏" : "Merge into this tab group";
  }
}

/** Map a session edge hot zone to the preview side it previews. */
export function splitPreviewSideForEdge(edge: SplitEdgeZone): SplitPreviewSide {
  return edge;
}

/**
 * Orca-style half-pane landing preview (zero blur): a `primary` outline over a very faint primary
 * wash (a `primary` fill at low opacity, no hard-coded tint) with a small hint pill at the bottom.
 * `emphasized` false renders the quieter idle state used by not-yet-hovered session hot zones.
 */
export function SplitDropPreview(props: {
  readonly side: SplitPreviewSide;
  readonly isZh: boolean;
  readonly emphasized?: boolean;
  readonly testID?: string;
}) {
  const strong = () => props.emphasized !== false;
  return (
    <View
      testID={props.testID ?? "dock-split-preview"}
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        position: "relative",
        borderRadius: RADIUS.panel,
        borderWidth: strong() ? 2 : 1,
        borderColor: strong() ? palette().primary : palette().borderStrong,
        overflow: "hidden",
        pointerEvents: "none",
        ...motionTransition("colors", "micro"),
      }}
    >
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: palette().primary,
          opacity: strong() ? 0.1 : 0.04,
          ...motionTransition("opacity", "micro"),
        }}
      />
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 12, alignItems: "center" }}>
        <View
          testID={`${props.testID ?? "dock-split-preview"}-pill`}
          style={{
            paddingHorizontal: 10,
            height: 22,
            borderRadius: RADIUS.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: strong() ? palette().primary : palette().surface,
            borderWidth: 1,
            borderColor: strong() ? palette().primary : palette().border,
            ...motionTransition("colors", "micro"),
          }}
        >
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: strong() ? palette().primaryForeground : palette().inkMuted,
            }}
          >
            {splitPreviewLabel(props.side, props.isZh)}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** `DockArea.renderDropIndicator` adapter: split edges preview a new split, the group body a merge. */
export function renderDockDropPreview(indicator: DockDropIndicator, isZh: boolean) {
  return <SplitDropPreview side={indicator.side ?? null} isZh={isZh} testID="dock-drop-preview" />;
}
