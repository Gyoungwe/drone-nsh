/**
 * Pure zoom-bucket hysteresis and greedy hull-label collision culling for KnowledgeGraphView.
 *
 * nsh-graph 0.6.0 already runs spatial collision culling on node and hub labels, but group hull
 * titles bypass that grid. This module classifies `controller.zoom()` into hysteresis-guarded
 * buckets and suppresses colliding or overly dense hull labels via `controller.setGroupLabel`.
 */

export type GraphZoomBucket = "overview" | "regional" | "detail";
export type GraphNodeLabelMode = "auto" | "never";

export interface GraphClusterLike {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly hubId: string;
}

export interface GraphGroupMembersLike {
  readonly id: string;
  readonly nodes: readonly string[];
}

export interface GraphPoint {
  readonly x: number;
  readonly y: number;
}

interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export const OVERVIEW_TO_REGIONAL_UP = 0.605; // 0.55 * 1.10
export const REGIONAL_TO_OVERVIEW_DOWN = 0.495; // 0.55 * 0.90
export const REGIONAL_TO_DETAIL_UP = 1.32; // 1.20 * 1.10
export const DETAIL_TO_REGIONAL_DOWN = 1.08; // 1.20 * 0.90

export const DENSE_NODE_THRESHOLD = 80;
export const LABEL_HIDE_RATIO = 0.9;
export const LABEL_SHOW_RATIO = 1.05;

const OVERVIEW_MAX_HULL_LABELS = 6;
const REGIONAL_MAX_HULL_LABELS = 3;
const HULL_LABEL_HEIGHT = 16;
const HULL_TOP_PAD = 18;
const COLLISION_MARGIN = 4;

/** Classify a zoom factor into overview / regional / detail with ±10% hysteresis. */
export function classifyZoomBucket(
  zoom: number,
  prev: GraphZoomBucket | null = null,
): GraphZoomBucket {
  const k = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  if (prev === null) {
    if (k < 0.55) return "overview";
    if (k < 1.2) return "regional";
    return "detail";
  }
  if (prev === "overview") {
    if (k >= REGIONAL_TO_DETAIL_UP) return "detail";
    if (k >= OVERVIEW_TO_REGIONAL_UP) return "regional";
    return "overview";
  }
  if (prev === "regional") {
    if (k < REGIONAL_TO_OVERVIEW_DOWN) return "overview";
    if (k >= REGIONAL_TO_DETAIL_UP) return "detail";
    return "regional";
  }
  // prev === "detail"
  if (k < REGIONAL_TO_OVERVIEW_DOWN) return "overview";
  if (k < DETAIL_TO_REGIONAL_DOWN) return "regional";
  return "detail";
}

/**
 * Hysteresis-guarded node `labelMode` for dense graphs (≥80 nodes).
 * Suppresses crowded regular labels when zoomed out below 0.90× fit baseline and restores at ≥1.05×.
 */
export function resolveGraphLabelMode(
  zoom: number,
  baselineZoom: number,
  prev: GraphNodeLabelMode,
  visibleNodeCount: number,
): GraphNodeLabelMode {
  if (visibleNodeCount < DENSE_NODE_THRESHOLD) return "auto";
  const k = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const base = Number.isFinite(baselineZoom) && baselineZoom > 0 ? baselineZoom : 1;
  const ratio = k / base;
  if (prev === "auto") {
    return ratio < LABEL_HIDE_RATIO ? "never" : "auto";
  }
  return ratio >= LABEL_SHOW_RATIO ? "auto" : "never";
}

/** Estimate rendered label width in screen points (distinguishing CJK wide glyphs vs ASCII). */
export function estimateLabelWidth(text: string): number {
  let width = 12;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isWide =
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff01 && code <= 0xff60);
    width += isWide ? 11 : 6.6;
  }
  return width;
}

/** Shorten overly long cluster captions by code points without splitting surrogate pairs. */
export function truncateGraphCaption(text: string, maxChars = 18): string {
  const trimmed = text.trim();
  const chars = [...trimmed];
  if (chars.length <= maxChars) return trimmed;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join("")}…`;
}

function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return !(
    a.right + COLLISION_MARGIN <= b.left ||
    b.right + COLLISION_MARGIN <= a.left ||
    a.bottom + COLLISION_MARGIN <= b.top ||
    b.bottom + COLLISION_MARGIN <= a.top
  );
}

function resolveClusterAnchor(
  cluster: GraphClusterLike,
  memberIds: readonly string[] | undefined,
  getPosition: (nodeId: string) => GraphPoint | null | undefined,
): GraphPoint | null {
  let sumX = 0;
  let minY = Number.POSITIVE_INFINITY;
  let count = 0;
  if (memberIds && memberIds.length > 0) {
    for (const id of memberIds) {
      const pos = getPosition(id);
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) continue;
      sumX += pos.x;
      if (pos.y < minY) minY = pos.y;
      count++;
    }
  }
  if (count > 0) {
    return { x: sumX / count, y: minY - HULL_TOP_PAD };
  }
  const hubPos = getPosition(cluster.hubId);
  if (hubPos && Number.isFinite(hubPos.x) && Number.isFinite(hubPos.y)) {
    return { x: hubPos.x, y: hubPos.y - HULL_TOP_PAD };
  }
  return null;
}

/**
 * Compute the desired hull group label map (`groupId -> visibleLabel | ""`) for the active zoom
 * bucket. Greedy screen-space AABB collision ensures no two visible hull headers overlap.
 */
export function computeVisibleGroupLabels(params: {
  readonly bucket: GraphZoomBucket;
  readonly zoom: number;
  readonly clusters: readonly GraphClusterLike[];
  readonly groups: readonly GraphGroupMembersLike[];
  readonly getPosition: (nodeId: string) => GraphPoint | null | undefined;
}): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  const { bucket, clusters, groups, getPosition } = params;
  const k = Number.isFinite(params.zoom) && params.zoom > 0 ? params.zoom : 1;

  if (clusters.length === 0) return result;
  if (bucket === "detail") {
    for (const c of clusters) result.set(c.id, "");
    return result;
  }

  const maxVisible = bucket === "overview" ? OVERVIEW_MAX_HULL_LABELS : REGIONAL_MAX_HULL_LABELS;
  const membersByGroup = new Map<string, readonly string[]>();
  for (const g of groups) membersByGroup.set(g.id, g.nodes);

  const sorted = [...clusters].sort(
    (a, b) => b.size - a.size || a.id.localeCompare(b.id),
  );

  const placed: ScreenRect[] = [];
  let shownCount = 0;
  let anyAnchored = false;

  for (const cluster of sorted) {
    const anchor = resolveClusterAnchor(cluster, membersByGroup.get(cluster.id), getPosition);
    if (anchor) anyAnchored = true;
    const label = truncateGraphCaption(cluster.name);
    if (!label || shownCount >= maxVisible) {
      result.set(cluster.id, "");
      continue;
    }
    if (!anchor) {
      // Positions not settled yet: keep top clusters conservatively if no anchors exist yet.
      if (!anyAnchored && shownCount < Math.min(maxVisible, 3)) {
        result.set(cluster.id, label);
        shownCount++;
      } else {
        result.set(cluster.id, "");
      }
      continue;
    }
    const sx = anchor.x * k;
    const sy = anchor.y * k;
    const halfW = estimateLabelWidth(label) / 2;
    const rect: ScreenRect = {
      left: sx - halfW,
      right: sx + halfW,
      top: sy - HULL_LABEL_HEIGHT,
      bottom: sy,
    };
    if (placed.some((existing) => rectsOverlap(existing, rect))) {
      result.set(cluster.id, "");
    } else {
      placed.push(rect);
      result.set(cluster.id, label);
      shownCount++;
    }
  }

  return result;
}
