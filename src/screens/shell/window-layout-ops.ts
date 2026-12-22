import type { DockAreaLayout, DockNode, DockRegion } from "nsh/base";
import { DEFAULT_BOTTOM_DOCK_HEIGHT } from "./adaptive-dock-layout";
import { isExtraPanelKey } from "./panel-registry";
import {
  insertAsTabBeside,
  isBelowInCenter,
  layoutsShareShape,
  relaxNodeSizes,
  syncStandardSelection,
  tabMatesOf,
  usesCenterSplitForBottom,
} from "./session-split-layout";
import type { DropQuadrant } from "./window-drop-geometry";

/**
 * Generic (string-keyed) DockArea layout tree operations for the multi-window registry (Item #519).
 * Unlike `pruneAndNormalizeDockLayout`, these keep arbitrary keys such as `session:<id>` and never
 * inject `stage`, so they serve both the main window and secondary windows.
 */

type EdgeKey = "left" | "right" | "bottom";
const EDGES: readonly EdgeKey[] = ["left", "right", "bottom"];

function tabs(panels: readonly string[], activeIndex = 0): DockNode {
  return { type: "tabs", panels: [...panels], activeIndex: Math.max(0, Math.min(activeIndex, panels.length - 1)) };
}

function asCenterRoot(node: DockNode): DockNode {
  return node.type === "split" ? node : { type: "split", axis: "horizontal", children: [node] };
}

export function makeSinglePanelLayout(key: string): DockAreaLayout {
  return { center: { type: "split", axis: "horizontal", children: [tabs([key])] } };
}

export function collectNodePanelKeys(node: DockNode | null | undefined): string[] {
  if (!node) return [];
  if (node.type === "tabs") return [...node.panels];
  return node.children.flatMap((c) => collectNodePanelKeys(c));
}

/** Every panel key in the layout, including panels parked in closed edge docks (they keep their place). */
export function collectLayoutPanelKeys(layout: DockAreaLayout | null | undefined): string[] {
  if (!layout) return [];
  const keys = collectNodePanelKeys(layout.center);
  for (const edge of EDGES) keys.push(...collectNodePanelKeys(layout[edge]?.layout));
  return keys;
}

function collectActiveNodePanelKeys(node: DockNode | null | undefined): string[] {
  if (!node) return [];
  if (node.type === "tabs") {
    if (node.panels.length === 0) return [];
    const idx = Math.min(Math.max(0, node.activeIndex ?? 0), node.panels.length - 1);
    const active = node.panels[idx];
    return active ? [active] : [];
  }
  return node.children.flatMap((c) => collectActiveNodePanelKeys(c));
}

/** Active (currently displayed) panel keys across center and open edge docks. */
export function collectActiveLayoutPanelKeys(layout: DockAreaLayout | null | undefined): string[] {
  if (!layout) return [];
  const keys = collectActiveNodePanelKeys(layout.center);
  for (const edge of EDGES) {
    if (layout[edge]?.open) keys.push(...collectActiveNodePanelKeys(layout[edge]?.layout));
  }
  return keys;
}

export function layoutHasPanelKey(layout: DockAreaLayout | null | undefined, key: string): boolean {
  return collectLayoutPanelKeys(layout).includes(key);
}

export function removeFromNode(node: DockNode, key: string): DockNode | null {
  if (node.type === "tabs") {
    const idx = node.panels.indexOf(key);
    if (idx < 0) return node;
    const remaining = node.panels.filter((p) => p !== key);
    if (remaining.length === 0) return null;
    const active = node.activeIndex ?? 0;
    const nextActive = active > idx ? active - 1 : Math.min(active, remaining.length - 1);
    return { ...(node.id !== undefined ? { id: node.id } : {}), type: "tabs", panels: remaining, activeIndex: nextActive };
  }
  const children: DockNode[] = [];
  const sizes: (number | null)[] = [];
  let changed = false;
  node.children.forEach((child, i) => {
    const next = removeFromNode(child, key);
    if (next !== child) changed = true;
    if (!next) return;
    children.push(next);
    sizes.push(node.sizes?.[i] ?? null);
  });
  if (!changed) return node;
  if (children.length === 0) return null;
  if (children.length === 1) return children[0]!;
  return {
    ...(node.id !== undefined ? { id: node.id } : {}),
    type: "split",
    axis: node.axis,
    children,
    ...(node.sizes ? { sizes } : {}),
  };
}

/**
 * Remove `key` everywhere; empty groups/splits/docks are pruned (no ghost columns).
 * Returns `null` when the layout holds no panel at all afterwards.
 * When the center empties but a dock still holds panels, the dock is promoted into the center.
 */
export function removePanelKey(layout: DockAreaLayout, key: string): DockAreaLayout | null {
  const center = removeFromNode(layout.center, key);
  const next: { center: DockNode | null } & Partial<Record<EdgeKey, DockRegion | null>> = { center };
  for (const edge of EDGES) {
    const region = layout[edge];
    if (!region) continue;
    const pruned = removeFromNode(region.layout, key);
    if (pruned) next[edge] = pruned === region.layout ? region : { ...region, layout: pruned };
  }
  if (!next.center || collectNodePanelKeys(next.center).length === 0) {
    const promoteEdge = EDGES.find((edge) => next[edge]);
    if (!promoteEdge) return null;
    next.center = next[promoteEdge]!.layout;
    delete next[promoteEdge];
  }
  const result: DockAreaLayout = { center: asCenterRoot(next.center) };
  for (const edge of EDGES) if (next[edge]) result[edge] = next[edge];
  return result;
}

function appendToFirstTabs(node: DockNode, key: string): { node: DockNode; done: boolean } {
  if (node.type === "tabs") {
    const panels = [...node.panels, key];
    return { node: { ...node, panels, activeIndex: panels.length - 1 }, done: true };
  }
  let done = false;
  const children = node.children.map((child) => {
    if (done) return child;
    const res = appendToFirstTabs(child, key);
    done = res.done;
    return res.node;
  });
  return { node: done ? { ...node, children } : { ...node, children: [...children, tabs([key])] }, done: true };
}

/**
 * Insert `key` according to the drop quadrant:
 * - `center` → tab in the first tab group of the center area;
 * - `left` / `right` → new column at that side of the center area (never the inspector `right` dock);
 * - `bottom` → registry panels (`session:<id>`, `swarm`…) split the center downwards; standard panels
 *   (terminal / inspector) go into the bottom dock (created/opened as needed).
 * Existing split sizes are relaxed so the new pane always gets a visible even share.
 */
export function insertPanelKey(layout: DockAreaLayout | null, key: string, quadrant: DropQuadrant): DockAreaLayout {
  const base = layout ? removePanelKey(layout, key) : null;
  if (!base) return makeSinglePanelLayout(key);
  if (quadrant === "center") {
    return { ...base, center: asCenterRoot(appendToFirstTabs(base.center, key).node) };
  }
  if (quadrant === "bottom" && usesCenterSplitForBottom(key)) {
    return { ...base, center: { type: "split", axis: "vertical", children: [relaxNodeSizes(base.center), tabs([key])] } };
  }
  if (quadrant === "bottom") {
    const bottom = base.bottom;
    return {
      ...base,
      bottom: bottom
        ? { ...bottom, layout: appendToFirstTabs(bottom.layout, key).node, open: true }
        : { layout: tabs([key]), size: DEFAULT_BOTTOM_DOCK_HEIGHT, open: true, collapsible: true },
    };
  }
  const root = relaxNodeSizes(base.center);
  const existing = root.type === "split" && root.axis === "horizontal" ? root.children : [root];
  const children = quadrant === "left" ? [tabs([key]), ...existing] : [...existing, tabs([key])];
  return { ...base, center: { type: "split", axis: "horizontal", children } };
}

function focusInNode(node: DockNode, key: string): { node: DockNode; found: boolean } {
  if (node.type === "tabs") {
    const idx = node.panels.indexOf(key);
    return idx >= 0 ? { node: { ...node, activeIndex: idx }, found: true } : { node, found: false };
  }
  let found = false;
  const children = node.children.map((child) => {
    if (found) return child;
    const res = focusInNode(child, key);
    found = res.found;
    return res.node;
  });
  return { node: found ? { ...node, children } : node, found };
}

/** Activate `key`'s tab wherever it lives; reopens a closed edge dock that parks it. */
export function focusPanelKey(layout: DockAreaLayout, key: string): DockAreaLayout {
  const center = focusInNode(layout.center, key);
  if (center.found) return { ...layout, center: center.node };
  for (const edge of EDGES) {
    const region = layout[edge];
    if (!region) continue;
    const res = focusInNode(region.layout, key);
    if (res.found) return { ...layout, [edge]: { ...region, layout: res.node, open: true } };
  }
  return layout;
}

/**
 * True when `layout` contains at least one first-class registry panel the standard dock manager
 * does not own (`session:<id>`, `swarm`, `home`, `settings`, `artifact:<path>`…).
 */
export function hasSessionPanelKeys(layout: DockAreaLayout | null | undefined): boolean {
  return collectLayoutPanelKeys(layout).some(isExtraPanelKey);
}

/** Return a copy of `layout` with all registry panel keys stripped (for standard `DockLayoutManager` sync). */
export function stripSessionPanelKeys(layout: DockAreaLayout): DockAreaLayout | null {
  let next: DockAreaLayout | null = layout;
  for (const key of collectLayoutPanelKeys(layout)) {
    if (isExtraPanelKey(key) && next) next = removePanelKey(next, key);
  }
  return next;
}

/**
 * Re-apply any registry panels (`session:*`, `swarm`, `settings`…) present in `prevFullLayout` onto an updated `standardLayout`
 * (e.g. after TopBar panel toggle or Cmd+` terminal toggle).
 * - When the standard part did not change shape, `prevFullLayout` is kept as is: a session tab the user
 *   merged into another group (or split anywhere) stays exactly where it was dropped.
 * - Otherwise each registry panel goes back beside a surviving tab-mate, else to its previous side.
 */
export function mergeStandardAndSessionLayout(
  standardLayout: DockAreaLayout,
  prevFullLayout: DockAreaLayout | null | undefined,
): DockAreaLayout {
  if (!prevFullLayout) return standardLayout;
  const sessionKeys = collectLayoutPanelKeys(prevFullLayout).filter(isExtraPanelKey);
  if (sessionKeys.length === 0) return standardLayout;
  const prevStandard = stripSessionPanelKeys(prevFullLayout);
  if (prevStandard && layoutsShareShape(prevStandard, standardLayout)) return syncStandardSelection(prevFullLayout, standardLayout);
  const bottomKeys = new Set(collectNodePanelKeys(prevFullLayout.bottom?.layout));
  const leftKeys = new Set(collectNodePanelKeys(prevFullLayout.left?.layout));
  const firstCenterKeys =
    prevFullLayout.center.type === "split" && prevFullLayout.center.children.length > 1
      ? new Set(collectNodePanelKeys(prevFullLayout.center.children[0]))
      : new Set<string>();
  let merged = standardLayout;
  for (const key of sessionKeys) {
    const mates = tabMatesOf(prevFullLayout, key).filter((m) => layoutHasPanelKey(merged, m));
    const beside = mates.length > 0 ? insertAsTabBeside(merged, mates[mates.length - 1]!, key) : null;
    if (beside) {
      merged = beside;
      continue;
    }
    const quadrant: DropQuadrant = bottomKeys.has(key) || isBelowInCenter(prevFullLayout, key)
      ? "bottom"
      : leftKeys.has(key) || firstCenterKeys.has(key)
        ? "left"
        : "right";
    merged = insertPanelKey(merged, key, quadrant);
  }
  return merged;
}

/**
 * Merge `key` as a tab into the pane that holds `anchor` and display it; a pane already holding `key`
 * just displays it (no duplicate). The pane `key` left is pruned when it empties. `null` without anchor.
 */
export function mergePanelKeyIntoPane(layout: DockAreaLayout, anchor: string, key: string): DockAreaLayout | null {
  if (!layoutHasPanelKey(layout, anchor)) return null;
  if (anchor === key || tabMatesOf(layout, anchor).includes(key)) return focusPanelKey(layout, key);
  const base = layoutHasPanelKey(layout, key) ? removePanelKey(layout, key) : layout;
  const merged = base ? insertAsTabBeside(base, anchor, key) : null;
  return merged ? focusPanelKey(merged, key) : null;
}
