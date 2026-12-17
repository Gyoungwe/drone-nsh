import type { ViewStyle } from "nsh";
import type { ResizeHandleState } from "nsh/base";
import { motionTransition } from "../../motion";
import { palette, panelCardStyle, RADIUS } from "../../theme";

export const ICON_RAIL_WIDTH = 52;
export const DOCK_GAP = 8;
export const DOCK_TAB_BAR_HEIGHT = 30;
/** Length of the hover-only accent line drawn in a resize seam. */
const GRIP_LENGTH = 48;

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

/**
 * Resize-handle indicator. Idle it draws nothing (the transparent gap and its hit band stay, like
 * Orca / macOS native split views); only while the user hovers, presses or drags the seam does a
 * slim 2px accent line appear in it. No grey capsule grip ever renders at rest.
 */
export function resizeHandleGripStyle(axis: "horizontal" | "vertical", state: ResizeHandleState = "idle"): ViewStyle {
  const isHorizontalBar = axis === "vertical";
  const active = state !== "idle";
  return {
    width: isHorizontalBar ? GRIP_LENGTH : 2,
    height: isHorizontalBar ? 2 : GRIP_LENGTH,
    backgroundColor: active ? palette().primary : "transparent",
    ...motionTransition("colors", "micro"),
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
