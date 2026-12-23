import type { KnowledgeNode } from "../../client";
import type { KnowledgeGraphEdgeKind, WikiHealthKind } from "./knowledge-graph-model";

export const WIKILINK_RE = /\[\[([^[\]|#]+)(?:#[^[\]|]+)?(?:\|[^[\]]+)?\]\]/g;
export const MD_LINK_RE = /(?<!!)\[[^\]]+\]\(([^)#\s]+\.md)(?:#[^)]+)?\)/gi;
export const CITEKEY_RE = /@([A-Za-z0-9_.:-]{3,48})/g;
export const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/g;
const INLINE_TAG_RE = /(?:^|[\s(（])#([A-Za-z\u4e00-\u9fff][A-Za-z0-9_\-/\u4e00-\u9fff]{1,31})/g;
const GENERIC_TAGS = new Set(["note", "notes", "draft", "todo", "inbox", "memo", "misc", "日常", "笔记", "草稿", "待办"]);
export const EDGE_WIDTH: Record<KnowledgeGraphEdgeKind, number> = { wikilink: 1.5, citation: 1.25, tag: 0.75, directory: 0.65 };
const EDGE_WEIGHT: Record<KnowledgeGraphEdgeKind, number> = { wikilink: 3, citation: 2.5, tag: 1, directory: 0.5 };
export const HEALTH_ORDER: readonly WikiHealthKind[] = ["hub", "healthy", "uncited", "orphan"];
const MAX_TAGS_PER_NOTE = 16;
export const MAX_WEAK_GROUP_SIZE = 24;
export const DEFAULT_MAX_NODES = 1200;

export const normalizeKey = (raw: string) =>
  raw.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+|^\/+/, "").replace(/\.md$/i, "").toLowerCase();
export const bump = (m: Map<string, number>, id: string) => { m.set(id, (m.get(id) ?? 0) + 1); };
export const pushMap = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const list = m.get(k); if (list) list.push(v); else m.set(k, [v]); };

export function scanMatches(text: string, re: RegExp, onMatch: (capture: string) => void) {
  re.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(text)) !== null; ) onMatch(m[1] ?? "");
}

function safeDecodeHref(href: string): string {
  if (!href.includes("%")) return href;
  try { return decodeURIComponent(href); } catch { return href; }
}

function normalizeSegments(baseParts: readonly string[], rawPath: string): string | null {
  const parts = [...baseParts];
  for (const seg of rawPath.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.length > 0 ? parts.join("/") : null;
}

export function resolveMarkdownTarget(
  sourcePath: string,
  rawHref: string,
  resolveTarget: (key: string) => string | undefined,
): string | undefined {
  const cleanHref = safeDecodeHref(rawHref.trim()).replaceAll("\\", "/");
  if (!cleanHref || /^(?:https?:|mailto:|data:|file:)/i.test(cleanHref)) return undefined;
  if (cleanHref.startsWith("/")) {
    const resolved = normalizeSegments([], cleanHref.replace(/^\/+/, ""));
    return resolved ? resolveTarget(resolved) : undefined;
  }
  const dirParts = sourcePath.replaceAll("\\", "/").split("/");
  dirParts.pop();
  const relResolved = normalizeSegments(dirParts, cleanHref);
  if (cleanHref.startsWith(".")) return relResolved ? resolveTarget(relResolved) : undefined;
  if (relResolved) {
    const siblingHit = resolveTarget(relResolved);
    if (siblingHit) return siblingHit;
  }
  const rootResolved = normalizeSegments([], cleanHref);
  return rootResolved ? resolveTarget(rootResolved) : undefined;
}

export function topCategory(path: string): string {
  const clean = path.replaceAll("\\", "/").replace(/^\/+/, "");
  const slash = clean.indexOf("/");
  if (slash <= 0) return "Notes";
  const head = clean.slice(0, slash);
  return /^(?:scripts?|library)$/i.test(head) ? "Scripts" : /^(?:literature|papers?)$/i.test(head) ? "Literature" : head;
}

export function flattenNotes(nodes: readonly KnowledgeNode[], out: KnowledgeNode[] = []): KnowledgeNode[] {
  for (const n of nodes) { if (n.kind === "note") out.push(n); if (n.children?.length) flattenNotes(n.children, out); }
  return out;
}

export function extractNoteTags(tags: readonly string[], content?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string) => {
    if (out.length >= MAX_TAGS_PER_NOTE) return;
    const clean = raw.trim().replace(/^#/, "");
    const lower = clean.toLowerCase();
    if (!clean || lower.startsWith("drone/") || GENERIC_TAGS.has(lower) || seen.has(lower)) return;
    seen.add(lower); out.push(clean);
  };
  for (const t of tags) push(t);
  if (out.length < MAX_TAGS_PER_NOTE && content?.includes("#")) scanMatches(content, INLINE_TAG_RE, (c) => { if (!/^[0-9a-f]{3,8}$/i.test(c)) push(c); });
  return out;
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
