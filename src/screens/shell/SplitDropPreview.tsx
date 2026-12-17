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
      return mergePreviewLabel(isZh);
  }
}

/** Badge of the merge preview: the drop joins the pane as a tab instead of splitting it. */
export function mergePreviewLabel(isZh: boolean): string {
  return isZh ? "合并到此窗格" : "Merge into pane";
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

/**
 * Merge preview, unmistakably different from the half-pane split preview: the whole pane gets a 2px
 * `primary` frame and a faint wash, its tab bar band lights up with a vertical insertion bar where the
 * tab will land, and a centered badge says "合并到此窗格". Zero blur, theme tokens only.
 */
export function MergeDropPreview(props: {
  readonly isZh: boolean;
  /** Insertion bar x inside the tab bar band (points); defaults to just after the first tab. */
  readonly insertX?: number;
  readonly testID?: string;
}) {
  const id = () => props.testID ?? "dock-merge-preview";
  return (
    <View
      testID={id()}
      style={{ flex: 1, width: "100%", height: "100%", position: "relative", borderRadius: RADIUS.panel, borderWidth: 2, borderColor: palette().primary, overflow: "hidden", pointerEvents: "none" }}
    >
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: palette().primary, opacity: 0.06 }} />
      <View testID={`${id()}-tabbar`} style={{ position: "absolute", top: 0, left: 0, right: 0, height: 30, borderBottomWidth: 1, borderBottomColor: palette().primary }}>
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: palette().primary, opacity: 0.14 }} />
        <View
          testID={`${id()}-insertion`}
          style={{ position: "absolute", top: 5, bottom: 5, left: props.insertX ?? 120, width: 3, borderRadius: RADIUS.pill, backgroundColor: palette().primary }}
        />
      </View>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
        <View
          testID={`${id()}-badge`}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 26, borderRadius: RADIUS.pill, backgroundColor: palette().primary }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "700", color: palette().primaryForeground }}>{"⇥"}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().primaryForeground }}>
            {mergePreviewLabel(props.isZh)}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** `DockArea.renderDropIndicator` adapter: split edges preview a new split, the group body a merge. */
export function renderDockDropPreview(indicator: DockDropIndicator, isZh: boolean) {
  return indicator.side
    ? <SplitDropPreview side={indicator.side} isZh={isZh} testID="dock-drop-preview" />
    : <MergeDropPreview isZh={isZh} testID="dock-drop-merge-preview" />;
}
