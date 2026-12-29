import type { DockAreaLayout, DockNode, DockPanelOptions } from "nsh/base";
import {
  collectDockNodePanels,
  DEFAULT_BOTTOM_DOCK_HEIGHT,
  isDockPanelId,
  makeTabsNode,
  PANEL_MIN_WIDTHS,
  pruneAndNormalizeDockLayout,
  type DockPanelId,
} from "./adaptive-dock-layout";
import {
  deserializeDockState,
  DOCK_LAYOUT_STORAGE_KEY,
  loadPersistedDockState,
  savePersistedDockState,
  serializeDockState,
  type PersistedDockState,
} from "./dock-layout-storage";

export {
  deserializeDockState,
  DOCK_LAYOUT_STORAGE_KEY,
  loadPersistedDockState,
  PANEL_MIN_WIDTHS,
  pruneAndNormalizeDockLayout,
  savePersistedDockState,
  serializeDockState,
  type DockPanelId,
  type PersistedDockState,
};
export * from "./dock-layout-presets";

export interface FreeWorkbenchPanelMeta {
  readonly id: DockPanelId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly shortcut?: string;
  readonly closable: boolean;
}

export const FREE_WORKBENCH_PANELS: readonly FreeWorkbenchPanelMeta[] = [
  {
    id: "literature",
    labelZh: "文献对照",
    labelEn: "Literature",
    descZh: "自由停靠论文 PDF 与批注对照",
    descEn: "Dockable paper reader & annotations",
    closable: true,
  },
  {
    id: "knowledge",
    labelZh: "知识库",
    labelEn: "Knowledge",
    descZh: "自由停靠知识笔记与研究手册",
    descEn: "Dockable knowledge notes & manuals",
    closable: true,
  },
  {
    id: "terminal",
    labelZh: "终端",
    labelEn: "Terminal",
    descZh: "可停靠底部或任意分屏的科研终端",
    descEn: "Dockable research PTY terminal",
    shortcut: "⌘`",
    closable: true,
  },
  {
    id: "inspector",
    labelZh: "检查器",
    labelEn: "Inspector",
    descZh: "任务、文件树、关联与算力面板",
    descEn: "Tasks, workspace files, links & compute",
    shortcut: "⌘⇧B",
    closable: true,
  },
];

export const DOCK_PANEL_LABELS: Record<DockPanelId, { zh: string; en: string }> = {
  stage: { zh: "对话", en: "Chat" },
  inspector: { zh: "检查器", en: "Inspector" },
  literature: { zh: "文献对照", en: "Literature" },
  knowledge: { zh: "知识库", en: "Knowledge" },
  terminal: { zh: "终端", en: "Terminal" },
};

export const DOCK_PANEL_OPTIONS: DockPanelOptions[] = [
  { id: "stage", closable: false, zoomable: true, visible: true },
  { id: "inspector", closable: true, zoomable: true, visible: true },
  { id: "literature", closable: true, zoomable: true, visible: true },
  { id: "knowledge", closable: true, zoomable: true, visible: true },
  { id: "terminal", closable: true, zoomable: true, visible: true },
];

export const DEFAULT_TERMINAL_DOCK_HEIGHT = DEFAULT_BOTTOM_DOCK_HEIGHT;

/** Build the clean default single-stage free layout (no ghost right dock, no fixed split ratios). */
export function buildDefaultFreeLayout(options?: { terminalOpen?: boolean }): DockAreaLayout {
  const terminalOpen = options?.terminalOpen ?? false;
  return pruneAndNormalizeDockLayout({
    center: { type: "split", axis: "horizontal", children: [makeTabsNode(["stage"], 0)] },
    ...(terminalOpen
      ? {
          bottom: {
            layout: makeTabsNode(["terminal"], 0),
            size: DEFAULT_TERMINAL_DOCK_HEIGHT,
            open: true,
            collapsible: true,
          },
        }
      : {}),
  });
}

/** Collect all panel IDs inside a DockNode subtree. */
export function collectNodePanels(node: DockNode | undefined | null): string[] {
  return collectDockNodePanels(node);
}

/** True when the center area only holds the single primary `stage` panel (hide redundant tab bar). */
export function isSinglePanelMinimalLayout(layout: DockAreaLayout): boolean {
  const centerPanels = collectDockNodePanels(layout.center);
  return centerPanels.length === 1 && centerPanels[0] === "stage" && !layout.left?.open && !layout.right?.open;
}

/** Whether a panel currently exists anywhere in the layout (center or open edge docks). */
export function layoutContainsPanel(layout: DockAreaLayout, panelId: DockPanelId): boolean {
  return (
    collectDockNodePanels(layout.center).includes(panelId) ||
    Boolean(layout.left?.open && collectDockNodePanels(layout.left.layout).includes(panelId)) ||
    Boolean(layout.right?.open && collectDockNodePanels(layout.right.layout).includes(panelId)) ||
    Boolean(layout.bottom?.open && collectDockNodePanels(layout.bottom.layout).includes(panelId))
  );
}

/** Whether a panel is docked inside the DockArea center or edge docks (excluding closed bottom). */
export function isPanelOpenInDock(layout: DockAreaLayout, panelId: DockPanelId): boolean {
  return layoutContainsPanel(layout, panelId);
}

/** Focus `panelId` as the active tab inside whichever tab group currently holds it. */
export function focusPanelInLayout(layout: DockAreaLayout, panelId: DockPanelId): DockAreaLayout {
  const focusNode = (node: DockNode): DockNode => {
    if (node.type === "tabs") {
      const idx = node.panels.indexOf(panelId);
      return idx >= 0 ? { ...node, activeIndex: idx } : node;
    }
    return { ...node, children: node.children.map(focusNode) };
  };
  return pruneAndNormalizeDockLayout({
    center: focusNode(layout.center),
    ...(layout.left ? { left: { ...layout.left, layout: focusNode(layout.left.layout) } } : {}),
    ...(layout.right ? { right: { ...layout.right, layout: focusNode(layout.right.layout) } } : {}),
    ...(layout.bottom ? { bottom: { ...layout.bottom, layout: focusNode(layout.bottom.layout) } } : {}),
  });
}

function removePanelFromNode(node: DockNode, panelId: string): DockNode | null {
  if (node.type === "tabs") {
    const remaining = node.panels.filter((p) => p !== panelId);
    if (remaining.length === 0) return null;
    return {
      ...(node.id !== undefined ? { id: node.id } : {}),
      type: "tabs",
      panels: remaining,
      activeIndex: Math.min(node.activeIndex ?? 0, remaining.length - 1),
    };
  }
  const nextChildren: DockNode[] = [];
  const nextSizes: (number | null)[] = [];
  for (let i = 0; i < node.children.length; i++) {
    const pruned = removePanelFromNode(node.children[i]!, panelId);
    if (!pruned) continue;
    nextChildren.push(pruned);
    nextSizes.push(node.sizes?.[i] ?? null);
  }
  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0]!;
  return {
    ...(node.id !== undefined ? { id: node.id } : {}),
    type: "split",
    axis: node.axis,
    children: nextChildren,
    ...(node.sizes ? { sizes: nextSizes } : {}),
  };
}

/** Toggle or set the bottom Terminal dock open state without disturbing center splits. */
export function toggleBottomTerminalLayout(layout: DockAreaLayout, forceOpen?: boolean): DockAreaLayout {
  const normalized = pruneAndNormalizeDockLayout(layout);
  // If terminal is docked in center, closing removes it from center; opening focuses it
  if (collectDockNodePanels(normalized.center).includes("terminal")) {
    const nextOpen = forceOpen !== undefined ? forceOpen : false;
    return nextOpen ? focusPanelInLayout(normalized, "terminal") : removePanelFromLayout(normalized, "terminal");
  }
  const nextOpen = forceOpen !== undefined ? forceOpen : !normalized.bottom?.open;
  if (!nextOpen) {
    return pruneAndNormalizeDockLayout({
      ...normalized,
      bottom: normalized.bottom
        ? { ...normalized.bottom, open: false }
        : undefined,
    });
  }
  // A bottom dock left holding other panels (or none) still gets the terminal back when it opens.
  const kept = collectDockNodePanels(normalized.bottom?.layout);
  const withTerminal = kept.includes("terminal") ? focusTerminalIn(normalized.bottom!.layout) : makeTabsNode([...kept, "terminal"], kept.length);
  return pruneAndNormalizeDockLayout({
    ...normalized,
    bottom: {
      layout: withTerminal,
      size: normalized.bottom?.size ?? DEFAULT_TERMINAL_DOCK_HEIGHT,
      open: true,
      collapsible: true,
    },
  });
}

function focusTerminalIn(node: DockNode): DockNode {
  if (node.type === "tabs") {
    const idx = node.panels.indexOf("terminal");
    return idx >= 0 ? { ...node, activeIndex: idx } : node;
  }
  return { ...node, children: node.children.map(focusTerminalIn) };
}

function appendPanelAsTab(node: DockNode, panelId: DockPanelId): DockNode {
  if (node.type === "tabs") {
    const panels = [...node.panels.filter(isDockPanelId), panelId];
    return {
      ...(node.id !== undefined ? { id: node.id } : {}),
      type: "tabs",
      panels,
      activeIndex: panels.length - 1,
    };
  }
  if (node.children.length === 0) return makeTabsNode([panelId], 0);
  const nextChildren = [...node.children];
  nextChildren[0] = appendPanelAsTab(nextChildren[0]!, panelId);
  return { ...node, children: nextChildren };
}

/**
 * Add a panel freely into the workspace layout:
 * - Never imposes rigid preset proportions (`sizes` is omitted so siblings share space flexibly).
 * - When `preferTab` is true (narrow viewport), opens in the active tab group instead of squeezing.
 */
export function addPanelToFreeLayout(
  layout: DockAreaLayout,
  panelId: DockPanelId,
  options?: { preferTab?: boolean; side?: "left" | "right" },
): DockAreaLayout {
  const normalized = pruneAndNormalizeDockLayout(layout);
  if (layoutContainsPanel(normalized, panelId)) {
    return focusPanelInLayout(normalized, panelId);
  }
  if (panelId === "terminal" && !options?.preferTab) {
    return toggleBottomTerminalLayout(normalized, true);
  }
  if (options?.preferTab) {
    return pruneAndNormalizeDockLayout({
      ...normalized,
      center: appendPanelAsTab(normalized.center, panelId),
    });
  }
  const side = options?.side ?? (panelId === "inspector" ? "right" : "left");
  const newTab = makeTabsNode([panelId], 0);
  const center = normalized.center;
  const existingChildren =
    center.type === "split" && center.axis === "horizontal" ? center.children : [center];
  const nextChildren =
    side === "left" ? [newTab, ...existingChildren] : [...existingChildren, newTab];
  return pruneAndNormalizeDockLayout({
    ...normalized,
    center: { type: "split", axis: "horizontal", children: nextChildren },
  });
}

function splitNodeAtTarget(
  node: DockNode,
  targetPanel: DockPanelId,
  newPanel: DockPanelId,
  axis: "horizontal" | "vertical",
): { node: DockNode; inserted: boolean } {
  if (node.type === "tabs") {
    if (!node.panels.includes(targetPanel)) return { node, inserted: false };
    return {
      node: {
        type: "split",
        axis,
        children: [node, makeTabsNode([newPanel], 0)],
      },
      inserted: true,
    };
  }
  let inserted = false;
  const nextChildren = node.children.map((child) => {
    if (inserted) return child;
    const res = splitNodeAtTarget(child, targetPanel, newPanel, axis);
    if (res.inserted) inserted = true;
    return res.node;
  });
  return { node: inserted ? { ...node, children: nextChildren, sizes: undefined } : node, inserted };
}

/**
 * IDE-style split right (`horizontal`) or split down (`vertical`) relative to `targetPanel`.
 * Respects `preferTab` on narrow viewports to prevent squeezing.
 */
export function splitPanelInLayout(
  layout: DockAreaLayout,
  targetPanel: DockPanelId,
  newPanel: DockPanelId,
  axis: "horizontal" | "vertical",
  options?: { preferTab?: boolean },
): DockAreaLayout {
  if (newPanel === "stage") return focusPanelInLayout(layout, "stage");
  const base = layoutContainsPanel(layout, newPanel) ? removePanelFromLayout(layout, newPanel) : pruneAndNormalizeDockLayout(layout);
  if (axis === "horizontal" && options?.preferTab) {
    return addPanelToFreeLayout(base, newPanel, { preferTab: true });
  }
  const res = splitNodeAtTarget(base.center, targetPanel, newPanel, axis);
  const nextCenter = res.inserted
    ? res.node
    : { type: "split" as const, axis, children: [base.center, makeTabsNode([newPanel], 0)] };
  return pruneAndNormalizeDockLayout({
    ...base,
    center: nextCenter.type === "split" ? nextCenter : { type: "split", axis, children: [nextCenter] },
  });
}

/** Remove any non-stage panel from the layout and recursively prune empty groups/splits. */
export function removePanelFromLayout(layout: DockAreaLayout, panelId: DockPanelId): DockAreaLayout {
  if (panelId === "stage") return pruneAndNormalizeDockLayout(layout);
  const nextCenter = removePanelFromNode(layout.center, panelId) ?? {
    type: "split",
    axis: "horizontal",
    children: [makeTabsNode(["stage"], 0)],
  };
  const pruneDock = (dock: DockAreaLayout["right"]) => {
    if (!dock) return undefined;
    const pruned = removePanelFromNode(dock.layout, panelId);
    return pruned ? { ...dock, layout: pruned } : undefined;
  };
  return pruneAndNormalizeDockLayout({
    center: nextCenter,
    left: pruneDock(layout.left),
    right: pruneDock(layout.right),
    bottom: pruneDock(layout.bottom),
  });
}

/** Toggle a panel in/out of the free workspace layout. */
export function togglePanelInFreeLayout(
  layout: DockAreaLayout,
  panelId: DockPanelId,
  options?: { preferTab?: boolean },
): { layout: DockAreaLayout; added: boolean } {
  const normalized = pruneAndNormalizeDockLayout(layout);
  if (panelId === "stage") {
    return { layout: focusPanelInLayout(normalized, "stage"), added: false };
  }
  if (panelId === "terminal") {
    const currentlyOpen = layoutContainsPanel(normalized, "terminal");
    return {
      layout: toggleBottomTerminalLayout(normalized, !currentlyOpen),
      added: !currentlyOpen,
    };
  }
  if (layoutContainsPanel(normalized, panelId)) {
    return { layout: removePanelFromLayout(normalized, panelId), added: false };
  }
  return { layout: addPanelToFreeLayout(normalized, panelId, options), added: true };
}

/** Remove a torn-out panel (never `stage`) from the main window's DockArea layout. */
export function tearOutPanelFromLayout(layout: DockAreaLayout, panelId: DockPanelId): DockAreaLayout {
  return removePanelFromLayout(layout, panelId);
}

/** Re-dock a previously torn-out panel safely back into the main window's layout. */
export function dockPanelBackIntoLayout(
  layout: DockAreaLayout,
  panelId: DockPanelId,
  options?: { preferTab?: boolean },
): DockAreaLayout {
  return addPanelToFreeLayout(layout, panelId, options);
}

/** Reset to the clean default layout (unlocked). */
export function restoreDefaultDockState(): PersistedDockState {
  return {
    version: 1,
    locked: false,
    layout: buildDefaultFreeLayout({ terminalOpen: false }),
  };
}
