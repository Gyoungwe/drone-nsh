import type { DockAreaLayout, DockNode } from "nsh/base";
import { isExtraPanelKey } from "./panel-registry";

/**
 * Split-pane helpers for first-class workspace panels (`session:<id>`, `swarm`, `settings`…) living in
 * the main DockArea center (Item #544 round 2):
 * - registry panels always split the center (never the inspector-only `right` dock), including "bottom";
 * - stale point `sizes` are relaxed so a new split is always visible inside the current center width
 *   (e.g. after the right inspector opened and the center shrank);
 * - a merged-back panel stays merged when the standard layout re-syncs (structure-preserving merge).
 */

/** Smallest comfortable width (pt) of a flexible pane before fixed sibling sizes are dropped. */
export const MIN_FLEX_PANE_WIDTH = 320;

/** Remove every `sizes` entry of a subtree so the DockArea splits it evenly again. */
export function relaxNodeSizes(node: DockNode): DockNode {
  if (node.type === "tabs") return node;
  const { sizes: _sizes, ...rest } = node;
  return { ...rest, children: node.children.map(relaxNodeSizes) };
}

function fitNode(node: DockNode, width: number, gap: number): DockNode {
  if (node.type === "tabs") return node;
  if (node.axis === "vertical") return { ...node, children: node.children.map((c) => fitNode(c, width, gap)) };
  const n = node.children.length;
  const usable = Math.max(0, width - gap * Math.max(0, n - 1));
  const sizes = node.sizes ?? [];
  let fixed = 0;
  let flex = 0;
  for (let i = 0; i < n; i++) {
    const s = sizes[i];
    if (typeof s === "number" && Number.isFinite(s) && s > 0) fixed += s;
    else flex += 1;
  }
  const overflows = fixed + flex * MIN_FLEX_PANE_WIDTH > usable || (flex === 0 && fixed > usable + 1);
  if (overflows && node.sizes) {
    const { sizes: _drop, ...rest } = node;
    return { ...rest, children: node.children.map((c) => fitNode(c, n > 0 ? usable / n : usable, gap)) };
  }
  const flexWidth = flex > 0 ? Math.max(0, usable - fixed) / flex : 0;
  return {
    ...node,
    children: node.children.map((c, i) => {
      const s = sizes[i];
      return fitNode(c, typeof s === "number" && s > 0 ? s : flexWidth, gap);
    }),
  };
}

/**
 * Drop fixed split sizes that no longer fit `centerWidth` so every pane stays on screen
 * (`[sidebar | left session | right session | inspector]` instead of a pane pushed under the inspector).
 */
export function fitCenterSizesToWidth(layout: DockAreaLayout, centerWidth: number, gap = 8): DockAreaLayout {
  if (!Number.isFinite(centerWidth) || centerWidth <= 0) return layout;
  const center = fitNode(layout.center, centerWidth, gap);
  return center === layout.center ? layout : { ...layout, center };
}

/** Structural shape of a node (panel order + split axes), ignoring ids, sizes, selection and 1-child splits. */
export function nodeShape(node: DockNode | null | undefined): unknown {
  if (!node) return null;
  if (node.type === "tabs") return node.panels;
  const children = node.children.map(nodeShape).filter((c) => c !== null && !(Array.isArray(c) && c.length === 0));
  if (children.length === 0) return null;
  if (children.length === 1) return children[0];
  return { axis: node.axis, children };
}

/** Same panels in the same structure (center and edge docks), ignoring ids, sizes and selection. */
export function layoutsShareShape(a: DockAreaLayout, b: DockAreaLayout): boolean {
  const edge = (l: DockAreaLayout, k: "left" | "right" | "bottom") => ({ open: l[k]?.open !== false && Boolean(l[k]), shape: nodeShape(l[k]?.layout) });
  const shape = (l: DockAreaLayout) => JSON.stringify([nodeShape(l.center), edge(l, "left"), edge(l, "right"), edge(l, "bottom")]);
  return shape(a) === shape(b);
}

/** The panels sharing `key`'s tab group (its tab-mates), or `[]`. */
export function tabMatesOf(layout: DockAreaLayout, key: string): string[] {
  const walk = (node: DockNode | null | undefined): string[] | null => {
    if (!node) return null;
    if (node.type === "tabs") return node.panels.includes(key) ? node.panels.filter((p) => p !== key) : null;
    for (const c of node.children) {
      const found = walk(c);
      if (found) return found;
    }
    return null;
  };
  return walk(layout.center) ?? walk(layout.left?.layout) ?? walk(layout.right?.layout) ?? walk(layout.bottom?.layout) ?? [];
}

/** Insert `key` as a tab right after `anchor` in whichever group holds `anchor`; `null` when absent. */
export function insertAsTabBeside(layout: DockAreaLayout, anchor: string, key: string): DockAreaLayout | null {
  let done = false;
  const walk = (node: DockNode): DockNode => {
    if (done) return node;
    if (node.type === "tabs") {
      const idx = node.panels.indexOf(anchor);
      if (idx < 0) return node;
      done = true;
      const panels = [...node.panels.slice(0, idx + 1), key, ...node.panels.slice(idx + 1)];
      return { ...node, panels, activeIndex: node.activeIndex ?? 0 };
    }
    return { ...node, children: node.children.map(walk) };
  };
  const center = walk(layout.center);
  if (done) return { ...layout, center };
  for (const edge of ["left", "right", "bottom"] as const) {
    const region = layout[edge];
    if (!region) continue;
    const next = walk(region.layout);
    if (done) return { ...layout, [edge]: { ...region, layout: next } };
  }
  return null;
}

/** Whether `key` sits below another pane in a vertical split of the center (a "split down" pane). */
export function isBelowInCenter(layout: DockAreaLayout, key: string): boolean {
  const walk = (node: DockNode): boolean => {
    if (node.type === "tabs") return false;
    if (node.axis === "vertical") {
      for (let i = 1; i < node.children.length; i++) if (collectKeys(node.children[i]!).includes(key)) return true;
    }
    return node.children.some(walk);
  };
  return walk(layout.center);
}

function collectKeys(node: DockNode): string[] {
  return node.type === "tabs" ? [...node.panels] : node.children.flatMap(collectKeys);
}

/** Registry panels split the center for every quadrant; only standard panels may use the bottom dock. */
export function usesCenterSplitForBottom(key: string): boolean {
  return isExtraPanelKey(key);
}

function activePanels(node: DockNode | null | undefined, out: string[] = []): string[] {
  if (!node) return out;
  if (node.type === "tabs") {
    const p = node.panels[Math.min(Math.max(0, node.activeIndex ?? 0), node.panels.length - 1)];
    if (p) out.push(p);
    return out;
  }
  for (const c of node.children) activePanels(c, out);
  return out;
}

/**
 * Carry the standard layout's tab selection (e.g. "focus terminal") onto the kept full layout, without
 * overriding a group whose displayed tab is a registry panel the user picked.
 */
export function syncStandardSelection(full: DockAreaLayout, standard: DockAreaLayout): DockAreaLayout {
  const wanted = new Set([
    ...activePanels(standard.center),
    ...activePanels(standard.left?.layout),
    ...activePanels(standard.right?.layout),
    ...activePanels(standard.bottom?.layout),
  ]);
  let changed = false;
  const walk = (node: DockNode): DockNode => {
    if (node.type === "split") {
      const children = node.children.map(walk);
      return children.every((c, i) => c === node.children[i]) ? node : { ...node, children };
    }
    const active = node.panels[Math.min(Math.max(0, node.activeIndex ?? 0), node.panels.length - 1)];
    if (!active || isExtraPanelKey(active) || wanted.has(active)) return node;
    const idx = node.panels.findIndex((p) => wanted.has(p));
    if (idx < 0) return node;
    changed = true;
    return { ...node, activeIndex: idx };
  };
  const next: DockAreaLayout = { ...full, center: walk(full.center) };
  for (const edge of ["left", "right", "bottom"] as const) {
    const region = full[edge];
    if (region) next[edge] = { ...region, layout: walk(region.layout) };
  }
  return changed ? next : full;
}
