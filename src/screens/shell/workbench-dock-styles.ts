import type { ViewStyle } from "nsh";
import { motionTransition } from "../../motion";
import { palette, panelCardStyle, RADIUS } from "../../theme";

export const ICON_RAIL_WIDTH = 52;
export const DOCK_GAP = 8;
export const DOCK_TAB_BAR_HEIGHT = 30;

/** Outer desktop workspace container giving every panel identical top/bottom/edge insets. */
export function workbenchBodyStyle(): ViewStyle {
  return {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    paddingHorizontal: DOCK_GAP,
    // The three columns reach the window top (single-layer Orca layout); a slim even inset above them.
    paddingTop: 6,
    paddingBottom: DOCK_GAP,
  };
}

/** Unified floating panel card shell for left sidebar/icon-rail and right inspector. */
export function workbenchPanelCardStyle(): ViewStyle {
  return {
    ...panelCardStyle(),
    flexDirection: "column",
    minWidth: 0,
    minHeight: 0,
  };
}

/**
 * The center column is one full-height card (session strip on top, panes below), so its DockArea
 * groups are flat: they share the card's surface and are told apart by hairlines only.
 */
export function centerColumnCardStyle(): ViewStyle {
  return { ...panelCardStyle(), flex: 1, flexDirection: "column", minWidth: 0, minHeight: 0 };
}

export function centerDockGroupStyle(): ViewStyle {
  return { overflow: "hidden", minWidth: 0, minHeight: 0 };
}

/** Hairline between flat panes inside the center card (the handle's band keeps its own hit area). */
export function centerSplitHairlineStyle(axis: "horizontal" | "vertical"): ViewStyle {
  return axis === "vertical"
    ? { width: "100%", height: 1, backgroundColor: palette().border }
    : { width: 1, height: "100%", backgroundColor: palette().border };
}

/** A dock (the bottom terminal) meets the panes above it at one hairline. */
export function centerDockFrameStyle(): ViewStyle {
  return { borderTopWidth: 1, borderTopColor: palette().border };
}

/** Unified floating card frame applied to every DockArea group (`stage`, `literature`, `knowledge`, `inspector`, `terminal`). */
export function dockGroupCardStyle(): ViewStyle {
  return panelCardStyle();
}

/**
 * Symmetrical 30px tab bar shared by all visible dock groups in multi-panel layouts, or collapsed in
 * minimal single-stage mode. It paints the very same `stageCard` as the group card and its content, so
 * the card reads as one piece from its rounded top to the composer: only a hairline separates the bar.
 */
export function dockTabBarStyle(hidden: boolean): ViewStyle {
  if (hidden) {
    return { height: 0, overflow: "hidden" };
  }
  return {
    height: DOCK_TAB_BAR_HEIGHT,
    backgroundColor: palette().stageCard,
    borderBottomWidth: 1,
    borderBottomColor: palette().border,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
  };
}

/** Transparent 8px breathing gap between top-level ResizablePanelGroup cards. */
export function splitHandleStyle(): ViewStyle {
  return {
    backgroundColor: "transparent",
    width: DOCK_GAP,
  };
}

/** Transparent 8px breathing gap between DockArea split/edge cards. */
export function dockHandleStyle(): ViewStyle {
  return {
    backgroundColor: "transparent",
    width: DOCK_GAP,
    height: DOCK_GAP,
  };
}

/** Centered capsule grip inside resize handles (vertical 3x36 or horizontal 36x3). */
export function resizeHandleGripStyle(axis: "horizontal" | "vertical"): ViewStyle {
  const isHorizontalBar = axis === "vertical";
  return {
    width: isHorizontalBar ? 36 : 3,
    height: isHorizontalBar ? 3 : 36,
    borderRadius: RADIUS.pill,
    backgroundColor: palette().borderStrong,
  };
}

/** Solid translucent drop-zone indicator for DockArea drag targets (zero blur). */
export function dockDropIndicatorStyle(): ViewStyle {
  return {
    flex: 1,
    backgroundColor: palette().terminalTheme.selection,
    borderWidth: 2,
    borderColor: palette().primary,
    borderRadius: RADIUS.panel,
    ...motionTransition("opacity", "micro"),
  };
}
