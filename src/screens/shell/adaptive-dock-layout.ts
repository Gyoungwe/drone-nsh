import type { DockAreaLayout, DockNode } from "nsh/base";
import {
  collectActiveDockPanels,
  collectDockNodePanels,
  DEFAULT_BOTTOM_DOCK_HEIGHT,
  getPanelMinWidth,
  isDockPanelId,
  makeTabsNode,
  normalizePanelWeights,
  PANEL_MIN_WIDTHS,
  pruneAndNormalizeDockLayout,
  VALID_DOCK_PANEL_IDS,
  type DockPanelId,
} from "./dock-layout-prune";

export {
  collectActiveDockPanels,
  collectDockNodePanels,
  DEFAULT_BOTTOM_DOCK_HEIGHT,
  getPanelMinWidth,
  isDockPanelId,
  makeTabsNode,
  normalizePanelWeights,
  PANEL_MIN_WIDTHS,
  pruneAndNormalizeDockLayout,
  VALID_DOCK_PANEL_IDS,
  type DockPanelId,
};

export const DEFAULT_ICON_RAIL_WIDTH = 52;
export const DEFAULT_DOCK_GAP = 8;
export const DEFAULT_OUTER_HORIZONTAL_PADDING = 16;

export type AdaptiveAdjustment =
  | "collapsed-inspector"
  | "collapsed-sidebar-to-rail"
  | "folded-edge-dock"
  | "folded-split-to-tabs"
  | "rebalanced-sizes";

export interface AdaptiveLayoutInput {
  readonly windowWidth: number;
  readonly layout: DockAreaLayout;
  readonly sidebarOpen: boolean;
  readonly sidebarWidth: number;
  readonly inspectorOpen: boolean;
  readonly inspectorWidth: number;
  readonly preferredActivePanel?: DockPanelId | null;
  readonly iconRailWidth?: number;
  readonly dockGap?: number;
  readonly outerPadding?: number;
}

export interface AdaptiveLayoutResult {
  readonly layout: DockAreaLayout;
  readonly effectiveSidebarOpen: boolean;
  readonly effectiveInspectorOpen: boolean;
  readonly dockAvailableWidth: number;
  readonly panelWidths: Readonly<Partial<Record<DockPanelId, number>>>;
  readonly splitPanels: ReadonlySet<DockPanelId>;
  readonly adjustments: readonly AdaptiveAdjustment[];
}

/** Compute the minimum comfortable horizontal width (px) required by a DockNode subtree. */
export function computeNodeMinWidth(node: DockNode, dockGap = DEFAULT_DOCK_GAP): number {
  if (node.type === "tabs") {
    if (node.panels.length === 0) return 0;
    const active = node.panels[Math.min(Math.max(0, node.activeIndex ?? 0), node.panels.length - 1)];
    const activeMin = active ? getPanelMinWidth(active) : 0;
    const maxTabMin = node.panels.reduce((max, p) => Math.max(max, getPanelMinWidth(p)), 0);
    return Math.max(activeMin, maxTabMin);
  }
  if (node.children.length === 0) return 0;
  if (node.axis === "vertical") {
    return node.children.reduce((max, child) => Math.max(max, computeNodeMinWidth(child, dockGap)), 0);
  }
  const childrenSum = node.children.reduce((sum, child) => sum + computeNodeMinWidth(child, dockGap), 0);
  return childrenSum + dockGap * Math.max(0, node.children.length - 1);
}

/** Compute total minimum horizontal width required by center + any open left/right edge docks. */
export function computeDockRequiredWidth(layout: DockAreaLayout, dockGap = DEFAULT_DOCK_GAP): number {
  let total = computeNodeMinWidth(layout.center, dockGap);
  if (layout.left?.open) {
    total += Math.max(layout.left.size ?? 240, computeNodeMinWidth(layout.left.layout, dockGap)) + dockGap;
  }
  if (layout.right?.open) {
    total += Math.max(layout.right.size ?? 280, computeNodeMinWidth(layout.right.layout, dockGap)) + dockGap;
  }
  return total;
}

function mergePanelsIntoNode(target: DockNode, incoming: readonly DockPanelId[], preferredActive?: DockPanelId | null): DockNode {
  if (target.type === "tabs") {
    const panels = [...target.panels.filter(isDockPanelId)];
    for (const p of incoming) {
      if (!panels.includes(p)) panels.push(p);
    }
    const prefIdx = preferredActive ? panels.indexOf(preferredActive) : -1;
    const activeIndex = prefIdx >= 0 ? prefIdx : Math.min(Math.max(0, target.activeIndex ?? 0), panels.length - 1);
    return { ...(target.id !== undefined ? { id: target.id } : {}), type: "tabs", panels, activeIndex };
  }
  if (target.children.length === 0) return makeTabsNode(incoming);
  const nextChildren = [...target.children];
  nextChildren[0] = mergePanelsIntoNode(nextChildren[0]!, incoming, preferredActive);
  return { ...target, children: nextChildren };
}

/**
 * Water-fill width distribution across horizontal split siblings:
 * guarantees every child receives >= its minWidth whenever `usableWidth >= sum(minWidths)`
 * and total allocated widths sum exactly to `usableWidth`.
 */
export function allocateHorizontalSiblingWidths(
  children: readonly DockNode[],
  sizes: readonly (number | null)[] | undefined,
  availableWidth: number,
  dockGap = DEFAULT_DOCK_GAP,
): number[] {
  const n = children.length;
  if (n === 0) return [];
  const usable = Math.max(0, availableWidth - dockGap * Math.max(0, n - 1));
  if (n === 1) return [usable];

  const mins = children.map((c) => computeNodeMinWidth(c, dockGap));
  const minSum = mins.reduce((a, b) => a + b, 0);
  if (usable <= minSum) {
    const weights = normalizePanelWeights(mins);
    return weights.map((w) => Math.round(usable * w));
  }

  const desired = new Array<number>(n);
  let fixedSum = 0;
  let flexCount = 0;
  for (let i = 0; i < n; i++) {
    const s = sizes?.[i];
    if (typeof s === "number" && Number.isFinite(s) && s > 0) {
      desired[i] = Math.max(mins[i]!, s);
      fixedSum += desired[i]!;
    } else {
      desired[i] = -1;
      flexCount += 1;
    }
  }

  const remainingForFlex = Math.max(0, usable - fixedSum);
  for (let i = 0; i < n; i++) {
    if (desired[i] === -1) {
      desired[i] = Math.max(mins[i]!, flexCount > 0 ? remainingForFlex / flexCount : 0);
    }
  }

  const desiredSum = desired.reduce((a, b) => a + b, 0);
  if (Math.abs(desiredSum - usable) <= 1) return desired.map((w) => Math.round(w));

  const surpluses = desired.map((w, i) => Math.max(0, w - mins[i]!));
  const surplusSum = surpluses.reduce((a, b) => a + b, 0);
  const availableSurplus = Math.max(0, usable - minSum);

  if (surplusSum <= 0) {
    const extraWeights = normalizePanelWeights(mins);
    return mins.map((m, i) => Math.round(m + availableSurplus * extraWeights[i]!));
  }

  const scale = availableSurplus / surplusSum;
  const allocated = mins.map((m, i) => Math.round(m + surpluses[i]! * scale));
  const drift = Math.round(usable) - allocated.reduce((a, b) => a + b, 0);
  allocated[n - 1] = Math.max(mins[n - 1]!, allocated[n - 1]! + drift);
  return allocated;
}

function foldAndRebalanceNode(
  node: DockNode,
  availableWidth: number,
  dockGap: number,
  preferredActive: DockPanelId | null,
  adjustments: Set<AdaptiveAdjustment>,
): DockNode {
  if (node.type === "tabs") return node;
  if (node.axis === "vertical") {
    return {
      ...node,
      children: node.children.map((child) =>
        foldAndRebalanceNode(child, availableWidth, dockGap, preferredActive, adjustments),
      ),
    };
  }

  const children = [...node.children];
  const sizes = node.sizes ? [...node.sizes] : undefined;

  while (children.length > 1) {
    const required =
      children.reduce((sum, child) => sum + computeNodeMinWidth(child, dockGap), 0) +
      dockGap * (children.length - 1);
    if (required <= availableWidth) break;

    let foldIdx = children.length - 1;
    if (collectDockNodePanels(children[foldIdx]!).includes("stage") && children.length > 1) {
      foldIdx = children.length - 2;
    }
    const targetIdx = foldIdx > 0 ? foldIdx - 1 : 1;
    children[targetIdx] = mergePanelsIntoNode(children[targetIdx]!, collectDockNodePanels(children[foldIdx]!), preferredActive);
    children.splice(foldIdx, 1);
    if (sizes) sizes.splice(foldIdx, 1);
    adjustments.add("folded-split-to-tabs");
  }

  if (children.length === 1) {
    return foldAndRebalanceNode(children[0]!, availableWidth, dockGap, preferredActive, adjustments);
  }

  const allocated = allocateHorizontalSiblingWidths(children, sizes, availableWidth, dockGap);
  const rebalancedChildren = children.map((child, i) =>
    foldAndRebalanceNode(child, allocated[i]!, dockGap, preferredActive, adjustments),
  );

  let nextSizes: (number | null)[] | undefined;
  if (sizes && sizes.some((s) => s !== null)) {
    const stageIdx = rebalancedChildren.findIndex((c) => collectDockNodePanels(c).includes("stage"));
    const flexIdx = stageIdx >= 0 ? stageIdx : rebalancedChildren.length - 1;
    nextSizes = allocated.map((w, i) => (i === flexIdx ? null : w));
    if (sizes.some((orig, i) => orig !== null && nextSizes![i] !== null && Math.abs(orig - nextSizes![i]!) > 1)) {
      adjustments.add("rebalanced-sizes");
    }
  }

  return {
    ...(node.id !== undefined ? { id: node.id } : {}),
    type: "split",
    axis: "horizontal",
    children: rebalancedChildren,
    ...(nextSizes ? { sizes: nextSizes } : {}),
  };
}

/** Estimate the rendered pixel width of every panel in the normalized layout. */
export function estimatePanelWidths(
  layout: DockAreaLayout,
  dockAvailableWidth: number,
  dockGap = DEFAULT_DOCK_GAP,
): { panelWidths: Partial<Record<DockPanelId, number>>; splitPanels: Set<DockPanelId> } {
  const panelWidths: Partial<Record<DockPanelId, number>> = {};
  const splitPanels = new Set<DockPanelId>();

  let centerWidth = dockAvailableWidth;
  if (layout.left?.open) {
    const lw = Math.min(centerWidth, Math.max(200, layout.left.size ?? 240));
    for (const p of collectDockNodePanels(layout.left.layout)) {
      panelWidths[p] = lw;
      splitPanels.add(p);
    }
    centerWidth = Math.max(0, centerWidth - lw - dockGap);
  }
  if (layout.right?.open) {
    const rw = Math.min(centerWidth, Math.max(240, layout.right.size ?? 280));
    for (const p of collectDockNodePanels(layout.right.layout)) {
      panelWidths[p] = rw;
      splitPanels.add(p);
    }
    centerWidth = Math.max(0, centerWidth - rw - dockGap);
  }
  if (layout.bottom?.open) {
    for (const p of collectDockNodePanels(layout.bottom.layout)) panelWidths[p] = dockAvailableWidth;
  }

  const walk = (node: DockNode, width: number, inHorizontalSplit: boolean) => {
    if (node.type === "tabs") {
      for (const p of node.panels) {
        if (!isDockPanelId(p)) continue;
        panelWidths[p] = Math.round(width);
        if (inHorizontalSplit) splitPanels.add(p);
      }
      return;
    }
    if (node.axis === "vertical") {
      for (const child of node.children) walk(child, width, inHorizontalSplit);
      return;
    }
    const isSplit = inHorizontalSplit || node.children.length > 1;
    const widths = allocateHorizontalSiblingWidths(node.children, node.sizes, width, dockGap);
    for (let i = 0; i < node.children.length; i++) walk(node.children[i]!, widths[i]!, isSplit);
  };

  walk(layout.center, centerWidth, false);
  return { panelWidths, splitPanels };
}

/**
 * Pure responsive anti-squeeze adapter for the Drone WorkbenchShell.
 * Convergence priority:
 *   1. Auto-collapse outer right inspector rail.
 *   2. Auto-collapse outer left sidebar to 52px icon rail.
 *   3. Fold open left/right DockArea edge docks into center tabs.
 *   4. Fold colliding horizontal split panels into a single switchable Tab group.
 *   5. Rebalance remaining split sizes so no panel is ever squeezed below its minWidth.
 */
export function computeAdaptiveLayout(input: AdaptiveLayoutInput): AdaptiveLayoutResult {
  const windowWidth = Number.isFinite(input.windowWidth) && input.windowWidth > 0 ? input.windowWidth : 1280;
  const iconRailWidth = input.iconRailWidth ?? DEFAULT_ICON_RAIL_WIDTH;
  const dockGap = input.dockGap ?? DEFAULT_DOCK_GAP;
  const outerPadding = input.outerPadding ?? DEFAULT_OUTER_HORIZONTAL_PADDING;
  const adjustments = new Set<AdaptiveAdjustment>();

  let layout = pruneAndNormalizeDockLayout(input.layout);
  let effectiveSidebarOpen = input.sidebarOpen;
  let effectiveInspectorOpen = input.inspectorOpen;

  const calcDockWidth = (sidebarExpanded: boolean, inspectorVisible: boolean) => {
    const leftUsed = sidebarExpanded ? input.sidebarWidth : iconRailWidth;
    const rightUsed = inspectorVisible ? input.inspectorWidth : 0;
    const handles = dockGap * (inspectorVisible ? 2 : 1);
    return Math.max(0, windowWidth - outerPadding - leftUsed - rightUsed - handles);
  };

  const requiredWidth = computeDockRequiredWidth(layout, dockGap);
  if (effectiveInspectorOpen && calcDockWidth(effectiveSidebarOpen, true) < requiredWidth) {
    effectiveInspectorOpen = false;
    adjustments.add("collapsed-inspector");
  }
  if (effectiveSidebarOpen && calcDockWidth(true, effectiveInspectorOpen) < requiredWidth) {
    effectiveSidebarOpen = false;
    adjustments.add("collapsed-sidebar-to-rail");
  }

  const dockAvailableWidth = calcDockWidth(effectiveSidebarOpen, effectiveInspectorOpen);

  if (computeDockRequiredWidth(layout, dockGap) > dockAvailableWidth && (layout.left?.open || layout.right?.open)) {
    const foldedEdgePanels: DockPanelId[] = [
      ...(layout.left?.open ? collectDockNodePanels(layout.left.layout) : []),
      ...(layout.right?.open ? collectDockNodePanels(layout.right.layout) : []),
    ];
    const nextCenter = mergePanelsIntoNode(layout.center, foldedEdgePanels, input.preferredActivePanel ?? null);
    layout = pruneAndNormalizeDockLayout({
      center: nextCenter,
      ...(layout.bottom ? { bottom: layout.bottom } : {}),
    });
    adjustments.add("folded-edge-dock");
  }

  let edgeWidthUsed = 0;
  if (layout.left?.open) edgeWidthUsed += Math.max(200, layout.left.size ?? 240) + dockGap;
  if (layout.right?.open) edgeWidthUsed += Math.max(240, layout.right.size ?? 280) + dockGap;
  const centerAvailable = Math.max(0, dockAvailableWidth - edgeWidthUsed);

  const foldedCenter = foldAndRebalanceNode(
    layout.center,
    centerAvailable,
    dockGap,
    input.preferredActivePanel ?? null,
    adjustments,
  );

  const finalLayout = pruneAndNormalizeDockLayout({
    ...layout,
    center: foldedCenter.type === "split" ? foldedCenter : { type: "split", axis: "horizontal", children: [foldedCenter] },
  });

  const { panelWidths, splitPanels } = estimatePanelWidths(finalLayout, dockAvailableWidth, dockGap);
  return {
    layout: finalLayout,
    effectiveSidebarOpen,
    effectiveInspectorOpen,
    dockAvailableWidth: Math.round(dockAvailableWidth),
    panelWidths,
    splitPanels,
    adjustments: Array.from(adjustments),
  };
}
