import type { DockAreaLayout, DockNode, DockRegion } from "nsh/base";

export type DockPanelId = "stage" | "inspector" | "literature" | "knowledge" | "terminal";

export const VALID_DOCK_PANEL_IDS: ReadonlySet<string> = new Set<DockPanelId>([
  "stage",
  "inspector",
  "literature",
  "knowledge",
  "terminal",
]);

/**
 * Minimum comfortable readable width (in logical px) for each workbench panel.
 * The adaptive layout layer guarantees no visible split panel is crushed below these widths.
 */
export const PANEL_MIN_WIDTHS: Readonly<Record<DockPanelId, number>> = {
  stage: 420,
  literature: 520,
  knowledge: 420,
  terminal: 360,
  inspector: 280,
};

export const DEFAULT_BOTTOM_DOCK_HEIGHT = 220;

export function isDockPanelId(value: unknown): value is DockPanelId {
  return typeof value === "string" && VALID_DOCK_PANEL_IDS.has(value);
}

export function getPanelMinWidth(panelId: string): number {
  return isDockPanelId(panelId) ? PANEL_MIN_WIDTHS[panelId] : 320;
}

export function makeTabsNode(panels: readonly DockPanelId[], activeIndex = 0): DockNode {
  const safePanels = panels.length > 0 ? [...panels] : ["stage"];
  const clampedIndex = Math.min(Math.max(0, Math.floor(activeIndex)), safePanels.length - 1);
  return { type: "tabs", panels: safePanels, activeIndex: clampedIndex };
}

/** Collect all panel IDs inside a DockNode subtree in tree order. */
export function collectDockNodePanels(node: DockNode | undefined | null): DockPanelId[] {
  if (!node) return [];
  if (node.type === "tabs") return node.panels.filter(isDockPanelId);
  return node.children.flatMap((child) => collectDockNodePanels(child));
}

/** Collect only the active/displayed panel IDs from a DockNode subtree. */
export function collectActiveDockPanels(node: DockNode | undefined | null): DockPanelId[] {
  if (!node) return [];
  if (node.type === "tabs") {
    const idx = Math.min(Math.max(0, node.activeIndex ?? 0), Math.max(0, node.panels.length - 1));
    const active = node.panels[idx];
    return isDockPanelId(active) ? [active] : [];
  }
  return node.children.flatMap((child) => collectActiveDockPanels(child));
}

/**
 * Normalize an array of sibling flex weights so they are all strictly positive and sum to 1.
 * Used whenever siblings are added, removed, or rebalanced.
 */
export function normalizePanelWeights(weights: readonly number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (n === 1) return [1];
  const validPositive = weights.map((w) => (typeof w === "number" && Number.isFinite(w) && w > 0 ? w : 0));
  const positiveSum = validPositive.reduce((acc, w) => acc + w, 0);
  if (positiveSum <= 0) {
    const equal = 1 / n;
    const out = Array.from({ length: n }, () => equal);
    out[n - 1] = 1 - equal * (n - 1);
    return out;
  }
  const positiveCount = validPositive.filter((w) => w > 0).length;
  const fallback = positiveSum / positiveCount;
  const filled = validPositive.map((w) => (w > 0 ? w : fallback));
  const total = filled.reduce((acc, w) => acc + w, 0);
  const normalized = filled.map((w) => w / total);
  const prefixSum = normalized.slice(0, n - 1).reduce((acc, w) => acc + w, 0);
  normalized[n - 1] = Math.max(0, 1 - prefixSum);
  return normalized;
}

function pruneNode(node: DockNode | undefined | null, seen: Set<string>, allowStage = true): DockNode | null {
  if (!node) return null;
  if (node.type === "tabs") {
    const remaining: DockPanelId[] = [];
    for (const p of node.panels) {
      if (isDockPanelId(p) && (allowStage || p !== "stage") && !seen.has(p)) {
        seen.add(p);
        remaining.push(p);
      }
    }
    if (remaining.length === 0) return null;
    const rawIdx = typeof node.activeIndex === "number" && Number.isInteger(node.activeIndex) ? node.activeIndex : 0;
    const activeIndex = Math.min(Math.max(0, rawIdx), remaining.length - 1);
    return {
      ...(node.id !== undefined ? { id: node.id } : {}),
      type: "tabs",
      panels: remaining,
      activeIndex,
    };
  }

  const keptChildren: DockNode[] = [];
  const keptSizes: (number | null)[] = [];
  let hadAnyExplicitSize = false;

  for (let i = 0; i < node.children.length; i++) {
    const pruned = pruneNode(node.children[i], seen, allowStage);
    if (!pruned) continue;
    const rawSize = node.sizes?.[i] ?? null;
    const validSize = typeof rawSize === "number" && Number.isFinite(rawSize) && rawSize > 0 ? rawSize : null;

    if (pruned.type === "split" && pruned.axis === node.axis) {
      for (let j = 0; j < pruned.children.length; j++) {
        keptChildren.push(pruned.children[j]!);
        const nestedSize = pruned.sizes?.[j] ?? null;
        const validNested =
          typeof nestedSize === "number" && Number.isFinite(nestedSize) && nestedSize > 0 ? nestedSize : null;
        if (validNested !== null) hadAnyExplicitSize = true;
        keptSizes.push(validNested);
      }
      continue;
    }

    if (validSize !== null) hadAnyExplicitSize = true;
    keptChildren.push(pruned);
    keptSizes.push(validSize);
  }

  if (keptChildren.length === 0) return null;
  if (keptChildren.length === 1) return keptChildren[0]!;

  let normalizedSizes: (number | null)[] | undefined;
  if (hadAnyExplicitSize) {
    normalizedSizes = [...keptSizes];
    if (!normalizedSizes.some((s) => s === null)) {
      const stageIdx = keptChildren.findIndex((c) => collectDockNodePanels(c).includes("stage"));
      const flexIdx = stageIdx >= 0 ? stageIdx : normalizedSizes.length - 1;
      normalizedSizes[flexIdx] = null;
    }
  }

  return {
    ...(node.id !== undefined ? { id: node.id } : {}),
    type: "split",
    axis: node.axis,
    children: keptChildren,
    ...(normalizedSizes ? { sizes: normalizedSizes } : {}),
  };
}

function pruneEdgeDock(
  region: DockRegion | null | undefined,
  seen: Set<string>,
  options: { dropWhenClosed: boolean; minSize: number; defaultSize: number },
): DockRegion | undefined {
  if (!region) return undefined;
  const open = Boolean(region.open);
  if (options.dropWhenClosed && !open) return undefined;
  const prunedLayout = pruneNode(region.layout, seen, false);
  if (!prunedLayout) return undefined;
  const rawSize = typeof region.size === "number" && Number.isFinite(region.size) ? region.size : options.defaultSize;
  return {
    layout: prunedLayout,
    size: Math.max(options.minSize, Math.round(rawSize)),
    open,
    collapsible: region.collapsible ?? true,
  };
}

/**
 * Recursively prune empty tab groups, empty splits, duplicate panels, stale fixed sizes on
 * single-child splits, and closed/empty left/right ghost docks.
 * Guarantees:
 * - `center` is always a `split` root containing `"stage"`.
 * - Single remaining panel always fills 100% (`sizes` omitted).
 * - Multi-panel splits always have at least one flex-fill (`null`) slot so zero blank column can appear.
 */
export function pruneAndNormalizeDockLayout(layout: DockAreaLayout): DockAreaLayout {
  const seen = new Set<string>();
  let centerNode = pruneNode(layout.center, seen);
  const left = pruneEdgeDock(layout.left, seen, { dropWhenClosed: true, minSize: 200, defaultSize: 280 });
  const right = pruneEdgeDock(layout.right, seen, { dropWhenClosed: true, minSize: 240, defaultSize: 296 });
  const bottom = pruneEdgeDock(layout.bottom, seen, {
    dropWhenClosed: false,
    minSize: 120,
    defaultSize: DEFAULT_BOTTOM_DOCK_HEIGHT,
  });

  if (!seen.has("stage")) {
    const stageTab = makeTabsNode(["stage"], 0);
    if (!centerNode) {
      centerNode = stageTab;
    } else if (centerNode.type === "split" && centerNode.axis === "horizontal") {
      centerNode = { ...centerNode, children: [...centerNode.children, stageTab], sizes: undefined };
    } else {
      centerNode = { type: "split", axis: "horizontal", children: [centerNode, stageTab] };
    }
  }

  const rootCenter: DockNode =
    centerNode && centerNode.type === "split"
      ? centerNode.children.length <= 1
        ? { type: "split", axis: centerNode.axis, children: centerNode.children }
        : centerNode
      : { type: "split", axis: "horizontal", children: [centerNode ?? makeTabsNode(["stage"], 0)] };

  return {
    center: rootCenter,
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
    ...(bottom ? { bottom } : {}),
  };
}
