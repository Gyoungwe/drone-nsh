import type { DockAreaLayout, DockNode } from "nsh/base";

/** A tab group's estimated frame inside the DockArea (points, area coordinates). */
export interface PaneRect {
  /** First panel of the group: the anchor a merge drop inserts beside. */
  readonly anchor: string;
  readonly panels: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function sizesFor(node: Extract<DockNode, { type: "split" }>, total: number, gap: number): number[] {
  const n = node.children.length;
  const usable = Math.max(0, total - gap * Math.max(0, n - 1));
  const fixed = node.children.map((_, i) => {
    const s = node.sizes?.[i];
    return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : null;
  });
  const fixedSum = fixed.reduce<number>((a, b) => a + (b ?? 0), 0);
  const flexCount = fixed.filter((s) => s === null).length;
  if (fixedSum > usable || (flexCount === 0 && Math.abs(fixedSum - usable) > 1)) return node.children.map(() => usable / Math.max(1, n));
  const flex = flexCount > 0 ? (usable - fixedSum) / flexCount : 0;
  return fixed.map((s) => s ?? flex);
}

function walk(node: DockNode, x: number, y: number, w: number, h: number, gap: number, out: PaneRect[]): void {
  if (node.type === "tabs") {
    if (node.panels.length > 0) out.push({ anchor: node.panels[0]!, panels: node.panels, x, y, width: w, height: h });
    return;
  }
  const horizontal = node.axis === "horizontal";
  const sizes = sizesFor(node, horizontal ? w : h, gap);
  let offset = 0;
  node.children.forEach((child, i) => {
    const size = sizes[i] ?? 0;
    if (horizontal) walk(child, x + offset, y, size, h, gap, out);
    else walk(child, x, y + offset, w, size, gap, out);
    offset += size + gap;
  });
}

/**
 * Estimate every center tab group's frame from the layout and the area size (open side and bottom
 * docks take their sizes first). Used by the session drag overlay to offer per-pane merge zones.
 */
export function computeCenterPaneRects(layout: DockAreaLayout, width: number, height: number, gap = 8): PaneRect[] {
  if (!(width > 0 && height > 0)) return [];
  let x = 0;
  let w = width;
  let h = height;
  if (layout.left && layout.left.open !== false) {
    const size = layout.left.size ?? 200;
    x += size + gap;
    w -= size + gap;
  }
  if (layout.right && layout.right.open !== false) w -= (layout.right.size ?? 200) + gap;
  if (layout.bottom && layout.bottom.open !== false) h -= (layout.bottom.size ?? 200) + gap;
  const out: PaneRect[] = [];
  walk(layout.center, x, 0, Math.max(0, w), Math.max(0, h), gap, out);
  return out;
}
