export type KnowledgeGraphEdgeKind = "wikilink" | "citation" | "tag" | "directory";
export type WikiHealthKind = "hub" | "healthy" | "uncited" | "orphan";

export const EDGE_WEIGHT: Record<KnowledgeGraphEdgeKind, number> = {
  wikilink: 3,
  citation: 2.5,
  tag: 1,
  directory: 0.5,
};

function pushMap<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/** Karpathy Hub Signal radius: orphan 5pt, normal 6–8.5pt, hub 10.5–13.5pt. */
export function computeNodeRadius(inDegree: number, totalDegree: number): number {
  if (totalDegree <= 0) return 5.5;
  if (inDegree >= 2 || totalDegree >= 5) return Math.min(13.5, Math.max(10.5, 9.6 + Math.sqrt(inDegree * 1.6 + totalDegree * 0.35)));
  return Math.min(8.5, Math.max(6.2, 5.6 + Math.sqrt(inDegree * 1.4 + totalDegree * 0.4) * 1.3));
}

/** Karpathy Wiki lint classification for each knowledge node. */
export function classifyWikiHealth(inDegree: number, directDegree: number, semanticDegree: number): WikiHealthKind {
  if (inDegree >= 2 || directDegree >= 4) return "hub";
  if (semanticDegree === 0) return "orphan";
  return inDegree === 0 ? "uncited" : "healthy";
}

/** Deterministic 12-round weighted label propagation; ranks multi-node clusters by size descending (0 = largest). */
export function detectTopicClusters(
  nodeIds: readonly string[],
  edges: readonly { from: string; to: string; kind: KnowledgeGraphEdgeKind }[],
): Map<string, number> {
  const adj = new Map<string, Map<string, number>>(nodeIds.map((id) => [id, new Map()]));
  for (const e of edges) {
    if (e.from === e.to || !adj.has(e.from) || !adj.has(e.to)) continue;
    const w = EDGE_WEIGHT[e.kind] ?? 1;
    adj.get(e.from)!.set(e.to, Math.max(adj.get(e.from)!.get(e.to) ?? 0, w));
    adj.get(e.to)!.set(e.from, Math.max(adj.get(e.to)!.get(e.from) ?? 0, w));
  }
  const order = [...nodeIds].sort();
  const label = new Map<string, number>(order.map((id, idx) => [id, idx]));
  for (let round = 0; round < 12; round++) {
    let changed = false;
    for (const id of order) {
      const neighbors = adj.get(id);
      if (!neighbors || neighbors.size === 0) continue;
      const weights = new Map<number, number>();
      for (const [nb, w] of neighbors) weights.set(label.get(nb)!, (weights.get(label.get(nb)!) ?? 0) + w);
      let best = label.get(id)!;
      let bestW = weights.get(best) ?? 0;
      for (const [lbl, w] of weights) if (w > bestW || (w === bestW && lbl < best)) { best = lbl; bestW = w; }
      if (best !== label.get(id)) { label.set(id, best); changed = true; }
    }
    if (!changed) break;
  }
  const sizes = new Map<number, number>();
  for (const lbl of label.values()) sizes.set(lbl, (sizes.get(lbl) ?? 0) + 1);
  const rankMap = new Map(
    [...sizes.entries()].filter(([, sz]) => sz >= 2).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([lbl], idx) => [lbl, idx]),
  );
  return new Map([...label].map(([id, lbl]) => [id, rankMap.get(lbl) ?? -1]));
}

/** BFS local neighbourhood within `hops` edges from `centerId` (inclusive). */
export function filterLocalNeighbourhood(
  centerId: string,
  nodeIds: readonly string[],
  edges: readonly { from: string; to: string }[],
  hops: 1 | 2 = 1,
): Set<string> {
  const valid = new Set(nodeIds);
  if (!valid.has(centerId)) return new Set();
  const adj = new Map<string, string[]>();
  for (const e of edges) if (e.from !== e.to && valid.has(e.from) && valid.has(e.to)) { pushMap(adj, e.from, e.to); pushMap(adj, e.to, e.from); }
  const seen = new Set<string>([centerId]);
  let frontier = [centerId];
  for (let step = 0; step < hops && frontier.length > 0; step++) {
    const next: string[] = [];
    for (const id of frontier) for (const nb of adj.get(id) ?? []) if (!seen.has(nb)) { seen.add(nb); next.push(nb); }
    frontier = next;
  }
  return seen;
}

export function healthRoleLabel(kind: WikiHealthKind, isZh: boolean): string {
  return isZh
    ? { hub: "核心枢纽", healthy: "已互联", uncited: "未被引", orphan: "孤岛笔记" }[kind]
    : { hub: "Core Hub", healthy: "Connected", uncited: "Uncited", orphan: "Orphan" }[kind];
}

export function deriveClusterName(hubTitle: string): string {
  const clean = hubTitle.trim();
  if (clean.length <= 16) return clean;
  const split = clean.split(/[：:—·-]/)[0]?.trim();
  return split && split.length >= 3 && split.length <= 16 ? split : `${clean.slice(0, 14)}…`;
}
