import type { GraphDataInput, GraphEdge, GraphNode } from "nsh-graph";
import type { KnowledgeDocument, KnowledgeNode, LiteratureRecord } from "../../client";
import { WARM_ALABASTER_PALETTE, type GraphThemeTokens } from "../../theme/tokens";
import { extractSearchSnippet, stripDuplicateH1 } from "./notes";

export type KnowledgeGraphEdgeKind = "wikilink" | "citation" | "tag" | "directory";
export type KnowledgeGraphColorMode = "cluster" | "category" | "health";
export type KnowledgeGraphScope = "global" | "local-1" | "local-2";
export type WikiHealthKind = "hub" | "healthy" | "uncited" | "orphan";
export interface KnowledgeGraphEdgePayload { readonly kind: KnowledgeGraphEdgeKind; readonly label?: string; }
export interface KnowledgeGraphLegendItem { readonly id: string; readonly label: string; readonly color: string; readonly count: number; }
export interface KnowledgeGraphClusterSummary { readonly id: string; readonly name: string; readonly rank: number; readonly size: number; readonly hubId: string; readonly color: string; }

export interface KnowledgeGraphNodePayload {
  readonly path: string; readonly title: string; readonly category: string; readonly kind: "note" | "literature";
  readonly summary: string; readonly tags: readonly string[]; readonly linkCount: number; readonly inDegree: number;
  readonly outDegree: number; readonly clusterId: string; readonly clusterName: string; readonly clusterRank: number;
  readonly health: WikiHealthKind; readonly updatedAt?: number;
}

export interface KnowledgeGraphOptions {
  readonly searchQuery?: string; readonly colorMode?: KnowledgeGraphColorMode; readonly scope?: KnowledgeGraphScope;
  readonly focusNodeId?: string | null; readonly includeTagLinks?: boolean; readonly includeDirectoryLinks?: boolean;
  readonly activeFilterKey?: string | null; readonly graphTokens?: GraphThemeTokens; readonly isZh?: boolean;
  readonly maxNodes?: number;
}

export interface KnowledgeGraphBuildResult {
  readonly data: GraphDataInput<KnowledgeGraphNodePayload, KnowledgeGraphEdgePayload>;
  readonly nodeCount: number; readonly totalNodeCount: number; readonly truncated: boolean;
  readonly visibleNodeCount: number; readonly edgeCount: number; readonly visibleEdgeCount: number;
  readonly hubCount: number; readonly healthyCount: number; readonly uncitedCount: number; readonly orphanCount: number;
  readonly clusterCount: number; readonly topHubId: string | null;
  readonly clusters: readonly KnowledgeGraphClusterSummary[]; readonly legend: readonly KnowledgeGraphLegendItem[]; readonly buildMs: number;
}

const WIKILINK_RE = /\[\[([^[\]|#]+)(?:#[^[\]|]+)?(?:\|[^[\]]+)?\]\]/g;
const MD_LINK_RE = /(?<!!)\[[^\]]+\]\(([^)#\s]+\.md)(?:#[^)]+)?\)/gi;
const CITEKEY_RE = /@([A-Za-z0-9_.:-]{3,48})/g;
const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/g;
const INLINE_TAG_RE = /(?:^|[\s(（])#([A-Za-z\u4e00-\u9fff][A-Za-z0-9_\-/\u4e00-\u9fff]{1,31})/g;
const GENERIC_TAGS = new Set(["note", "notes", "draft", "todo", "inbox", "memo", "misc", "日常", "笔记", "草稿", "待办"]);
const EDGE_WIDTH: Record<KnowledgeGraphEdgeKind, number> = { wikilink: 1.5, citation: 1.25, tag: 0.75, directory: 0.65 };
const EDGE_WEIGHT: Record<KnowledgeGraphEdgeKind, number> = { wikilink: 3, citation: 2.5, tag: 1, directory: 0.5 };
const HEALTH_ORDER: readonly WikiHealthKind[] = ["hub", "healthy", "uncited", "orphan"];
const MAX_TAGS_PER_NOTE = 16;
const MAX_WEAK_GROUP_SIZE = 24;
const DEFAULT_MAX_NODES = 1200;

const normalizeKey = (raw: string) =>
  raw.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+|^\/+/, "").replace(/\.md$/i, "").toLowerCase();
const bump = (m: Map<string, number>, id: string) => { m.set(id, (m.get(id) ?? 0) + 1); };
const pushMap = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const list = m.get(k); if (list) list.push(v); else m.set(k, [v]); };
function scanMatches(text: string, re: RegExp, onMatch: (capture: string) => void) {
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

function resolveMarkdownTarget(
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

function topCategory(path: string): string {
  const clean = path.replaceAll("\\", "/").replace(/^\/+/, "");
  const slash = clean.indexOf("/");
  if (slash <= 0) return "Notes";
  const head = clean.slice(0, slash);
  return /^(?:scripts?|library)$/i.test(head) ? "Scripts" : /^(?:literature|papers?)$/i.test(head) ? "Literature" : head;
}

function flattenNotes(nodes: readonly KnowledgeNode[], out: KnowledgeNode[] = []): KnowledgeNode[] {
  for (const n of nodes) { if (n.kind === "note") out.push(n); if (n.children?.length) flattenNotes(n.children, out); }
  return out;
}

function extractNoteTags(tags: readonly string[], content?: string): string[] {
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

function deriveClusterName(hubTitle: string): string {
  const clean = hubTitle.trim();
  if (clean.length <= 16) return clean;
  const split = clean.split(/[：:—·-]/)[0]?.trim();
  return split && split.length >= 3 && split.length <= 16 ? split : `${clean.slice(0, 14)}…`;
}

/** Full O(N + E) Karpathy Wiki & Obsidian cluster graph model builder. */
export function buildKnowledgeGraphModel(
  treeNodes: readonly KnowledgeNode[],
  docs: readonly KnowledgeDocument[],
  literature: readonly LiteratureRecord[] = [],
  options: KnowledgeGraphOptions = {},
): KnowledgeGraphBuildResult {
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  const isZh = options.isZh ?? true;
  const colorMode = options.colorMode ?? "cluster";
  const scope = options.scope ?? "global";
  const tokens = options.graphTokens ?? WARM_ALABASTER_PALETTE.graph;
  const docByPath = new Map(docs.map((d) => [d.path, d]));
  const exactLookup = new Map<string, string>();
  const aliasLookup = new Map<string, string>();
  const registerExact = (key: string, id: string) => { const k = normalizeKey(key); if (k && !exactLookup.has(k)) exactLookup.set(k, id); };
  const registerAlias = (key: string, id: string) => { const k = normalizeKey(key); if (k && !aliasLookup.has(k)) aliasLookup.set(k, id); };
  const resolveTarget = (key: string) => { const k = normalizeKey(key); return k ? (exactLookup.get(k) ?? aliasLookup.get(k)) : undefined; };

  type RawNode = { id: string; title: string; category: string; kind: "note" | "literature"; summary: string; tags: string[]; updatedAt?: number };
  const rawNodes = new Map<string, RawNode>();
  const addNote = (path: string, title: string, tags: readonly string[], doc?: KnowledgeDocument) => {
    if (rawNodes.has(path)) return;
    const category = topCategory(path);
    const caption = title || path;
    rawNodes.set(path, {
      id: path, title: caption, category, kind: category === "Literature" ? "literature" : "note",
      summary: doc ? extractSearchSnippet(stripDuplicateH1(doc.content, caption), "") : "", tags: extractNoteTags(tags, doc?.content), updatedAt: doc?.updatedAt,
    });
    registerExact(path, path);
    registerAlias(caption, path);
    registerAlias(path.replaceAll("\\", "/").split("/").pop() ?? path, path);
  };
  for (const n of flattenNotes(treeNodes)) {
    const d = docByPath.get(n.path);
    const mergedTags = d?.tags?.length && n.tags?.length ? [...n.tags, ...d.tags] : (d?.tags?.length ? d.tags : (n.tags ?? []));
    addNote(n.path, d?.title || n.title, mergedTags, d);
  }
  for (const d of docs) addNote(d.path, d.title, d.tags, d);

  const litByKey = new Map<string, LiteratureRecord>();
  for (const rec of literature) {
    if (rec.id) litByKey.set(rec.id.toLowerCase(), rec);
    if (rec.doi) litByKey.set(rec.doi.toLowerCase(), rec);
    if (rec.title) litByKey.set(rec.title.toLowerCase(), rec);
  }
  const lookupLit = (raw: string) => {
    const lower = raw.toLowerCase();
    return litByKey.get(lower) ?? litByKey.get(lower.replace(/[.:-]+$/, ""));
  };

  const edges: GraphEdge<KnowledgeGraphEdgePayload>[] = [];
  const directedSeen = new Set<string>();
  const pairSeen = new Set<string>();
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  const directDeg = new Map<string, number>();
  const semanticDeg = new Map<string, number>();
  const totalDeg = new Map<string, number>();

  const addEdge = (from: string, to: string, kind: KnowledgeGraphEdgeKind, label?: string) => {
    if (from === to || !rawNodes.has(from) || !rawNodes.has(to)) return;
    const pairKey = from < to ? `${from}\0${to}` : `${to}\0${from}`;
    if (kind === "wikilink" || kind === "citation") {
      const dirKey = `${from}\0${to}`;
      if (directedSeen.has(dirKey)) return;
      directedSeen.add(dirKey); pairSeen.add(pairKey);
      bump(outDeg, from); bump(inDeg, to); bump(directDeg, from); bump(directDeg, to); bump(semanticDeg, from); bump(semanticDeg, to);
    } else {
      if (pairSeen.has(pairKey)) return;
      pairSeen.add(pairKey);
      if (kind === "tag") { bump(semanticDeg, from); bump(semanticDeg, to); }
    }
    bump(totalDeg, from); bump(totalDeg, to);
    edges.push({ id: `${kind}:${from}->${to}`, from, to, width: EDGE_WIDTH[kind], data: { kind, label } });
  };

  const ensureLit = (rec: LiteratureRecord) => {
    const litId = `lit:${rec.id}`;
    if (!rawNodes.has(litId)) {
      rawNodes.set(litId, {
        id: litId, title: rec.title, category: "Literature", kind: "literature",
        summary: `${rec.authors}${rec.year ? ` (${rec.year})` : ""}`, tags: rec.category ? [rec.category] : [],
      });
    }
    return litId;
  };

  for (const d of docs) {
    if (!d.content) continue;
    if (d.content.includes("[[")) scanMatches(d.content, WIKILINK_RE, (t) => { const target = resolveTarget(t); if (target) addEdge(d.path, target, "wikilink"); });
    if (/\.md/i.test(d.content)) scanMatches(d.content, MD_LINK_RE, (href) => {
      const target = resolveMarkdownTarget(d.path, href, resolveTarget);
      if (target) addEdge(d.path, target, "wikilink");
    });
    if (litByKey.size > 0 && d.content.includes("@")) scanMatches(d.content, CITEKEY_RE, (k) => { const rec = lookupLit(k); if (rec) addEdge(d.path, ensureLit(rec), "citation"); });
    if (litByKey.size > 0 && d.content.includes("10.")) scanMatches(d.content, DOI_RE, (k) => { const rec = lookupLit(k); if (rec) addEdge(d.path, ensureLit(rec), "citation"); });
  }

  if (options.includeTagLinks ?? true) {
    const byTag = new Map<string, string[]>();
    for (const n of rawNodes.values()) for (const tag of n.tags) pushMap(byTag, tag.toLowerCase(), n.id);
    for (const [tagKey, members] of byTag) {
      if (members.length < 2 || members.length > MAX_WEAK_GROUP_SIZE) continue;
      members.sort((a, b) => (directDeg.get(b) ?? 0) - (directDeg.get(a) ?? 0) || a.localeCompare(b));
      const hubs = members.slice(0, Math.min(2, members.length));
      for (const m of members) for (const h of hubs) if (m !== h) addEdge(m, h, "tag", `#${tagKey}`);
    }
  }

  if (options.includeDirectoryLinks) {
    const byDir = new Map<string, string[]>();
    for (const n of rawNodes.values()) {
      const norm = n.kind === "note" ? n.id.replaceAll("\\", "/") : "";
      const slash = norm.lastIndexOf("/");
      if (slash > 0) pushMap(byDir, norm.slice(0, slash), n.id);
    }
    for (const members of byDir.values()) {
      if (members.length < 2 || members.length > MAX_WEAK_GROUP_SIZE) continue;
      members.sort((a, b) => (directDeg.get(b) ?? 0) - (directDeg.get(a) ?? 0) || a.localeCompare(b));
      if ((directDeg.get(members[0]!) ?? 0) === 0) continue;
      for (let i = 1; i < members.length; i++) if ((directDeg.get(members[i]!) ?? 0) === 0) addEdge(members[i]!, members[0]!, "directory");
    }
  }

  const q = (options.searchQuery ?? "").trim().toLowerCase();
  const maxNodes = Math.max(1, options.maxNodes ?? DEFAULT_MAX_NODES);
  const totalNodeCount = rawNodes.size;
  const hubScore = (id: string) => (inDeg.get(id) ?? 0) * 3 + (directDeg.get(id) ?? 0) * 1.5 + (semanticDeg.get(id) ?? 0) * 0.25;
  const matchesQuery = (raw: RawNode) => !q || raw.title.toLowerCase().includes(q) || raw.id.toLowerCase().includes(q) || raw.tags.some((t) => t.toLowerCase().includes(q));
  const truncated = totalNodeCount > maxNodes;
  const keptIds = truncated
    ? new Set(
        [...rawNodes.values()]
          .sort((a, b) => {
            const pa = (options.focusNodeId === a.id || (q && matchesQuery(a))) ? 1 : 0;
            const pb = (options.focusNodeId === b.id || (q && matchesQuery(b))) ? 1 : 0;
            return pb - pa || hubScore(b.id) - hubScore(a.id) || a.id.localeCompare(b.id);
          })
          .slice(0, maxNodes)
          .map((n) => n.id),
      )
    : null;
  const nodeIds = keptIds ? [...keptIds] : [...rawNodes.keys()];
  const activeEdges = keptIds ? edges.filter((e) => keptIds.has(e.from) && keptIds.has(e.to)) : edges;
  const edgeSpecs = activeEdges.map((e) => ({ from: e.from, to: e.to, kind: e.data!.kind }));
  const clusterRanks = detectTopicClusters(nodeIds, edgeSpecs);
  const clusterMembers = new Map<number, string[]>();
  for (const [id, rank] of clusterRanks) if (rank >= 0) pushMap(clusterMembers, rank, id);

  const clusterInfo = new Map<number, KnowledgeGraphClusterSummary>();
  for (const [rank, members] of [...clusterMembers.entries()].sort((a, b) => a[0] - b[0])) {
    members.sort((a, b) => (inDeg.get(b) ?? 0) - (inDeg.get(a) ?? 0) || (totalDeg.get(b) ?? 0) - (totalDeg.get(a) ?? 0) || a.localeCompare(b));
    const hubId = members[0]!;
    clusterInfo.set(rank, {
      id: `cluster-${rank}`, name: deriveClusterName(rawNodes.get(hubId)!.title),
      rank, size: members.length, hubId, color: tokens.clusterPalette[rank % tokens.clusterPalette.length]!,
    });
  }

  let topHubId: string | null = null;
  let topHubScore = -1;
  for (const id of nodeIds) {
    const score = hubScore(id);
    if (score > topHubScore || (score === topHubScore && topHubId !== null && id < topHubId)) { topHubScore = score; topHubId = id; }
  }

  const scopeCenter = options.focusNodeId && (!keptIds || keptIds.has(options.focusNodeId)) && rawNodes.has(options.focusNodeId) ? options.focusNodeId : topHubId;
  const scopeVisible = scope === "global" || !scopeCenter ? null : filterLocalNeighbourhood(scopeCenter, nodeIds, edgeSpecs, scope === "local-1" ? 1 : 2);
  const catColors = new Map<string, string>();
  const getCatColor = (cat: string) => catColors.get(cat) ?? (catColors.set(cat, tokens.clusterPalette[catColors.size % tokens.clusterPalette.length]!), catColors.get(cat)!);

  const filterKey = options.activeFilterKey ?? null;
  const counts = { hub: 0, healthy: 0, uncited: 0, orphan: 0 };
  const legendMap = new Map<string, { label: string; color: string; count: number }>();
  const visibleIds = new Set<string>();
  const graphNodes: GraphNode<KnowledgeGraphNodePayload>[] = [];

  for (const id of nodeIds) {
    const raw = rawNodes.get(id)!;
    const ind = inDeg.get(raw.id) ?? 0;
    const outd = outDeg.get(raw.id) ?? 0;
    const tot = totalDeg.get(raw.id) ?? 0;
    const health = classifyWikiHealth(ind, directDeg.get(raw.id) ?? 0, semanticDeg.get(raw.id) ?? 0);
    counts[health] += 1;
    const rank = clusterRanks.get(raw.id) ?? -1;
    const cSum = rank >= 0 ? clusterInfo.get(rank) : undefined;
    const clusterId = cSum ? cSum.id : "isolated";
    const clusterName = cSum ? cSum.name : (isZh ? "孤岛笔记" : "Isolated");
    const color = colorMode === "health" ? tokens.health[health] : colorMode === "category" ? getCatColor(raw.category) : (cSum ? cSum.color : tokens.health.isolated);
    const legendKey = colorMode === "health" ? health : colorMode === "category" ? raw.category : clusterId;
    const legendLabel = colorMode === "health" ? healthRoleLabel(health, isZh) : colorMode === "category" ? raw.category : clusterName;
    const prev = legendMap.get(legendKey);
    if (prev) prev.count += 1; else legendMap.set(legendKey, { label: legendLabel, color, count: 1 });

    const matched = matchesQuery(raw) && (!scopeVisible || scopeVisible.has(raw.id)) && (!filterKey || legendKey === filterKey);
    if (matched) visibleIds.add(raw.id);

    graphNodes.push({
      id: raw.id, caption: raw.title, category: raw.category, group: rank >= 0 ? clusterId : undefined,
      color, size: computeNodeRadius(ind, health === "orphan" ? 0 : tot), hidden: !matched,
      data: {
        path: raw.id, title: raw.title, category: raw.category, kind: raw.kind, summary: raw.summary, tags: raw.tags,
        linkCount: tot, inDegree: ind, outDegree: outd, clusterId, clusterName, clusterRank: rank, health, updatedAt: raw.updatedAt,
      },
    });
  }

  let visibleEdgeCount = 0;
  for (const e of activeEdges) if (visibleIds.has(e.from) && visibleIds.has(e.to)) visibleEdgeCount += 1;
  const legend: KnowledgeGraphLegendItem[] = colorMode === "health"
    ? HEALTH_ORDER.filter((k) => legendMap.has(k)).map((k) => ({ id: k, ...legendMap.get(k)! }))
    : [...legendMap.entries()].sort((a, b) => (a[0] === "isolated" ? 1 : b[0] === "isolated" ? -1 : b[1].count - a[1].count)).map(([id, v]) => ({ id, ...v }));

  return {
    data: { nodes: graphNodes, edges: activeEdges }, nodeCount: graphNodes.length, totalNodeCount, truncated,
    visibleNodeCount: visibleIds.size, edgeCount: activeEdges.length, visibleEdgeCount, hubCount: counts.hub,
    healthyCount: counts.healthy, uncitedCount: counts.uncited, orphanCount: counts.orphan, clusterCount: clusterInfo.size,
    topHubId, clusters: [...clusterInfo.values()], legend,
    buildMs: Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - started),
  };
}

/** Backward-compatible entry point used by existing tests. */
export function buildKnowledgeGraph(
  treeNodes: readonly KnowledgeNode[],
  docs: readonly KnowledgeDocument[],
  literature: readonly LiteratureRecord[] = [],
  searchQuery = "",
): KnowledgeGraphBuildResult {
  return buildKnowledgeGraphModel(treeNodes, docs, literature, { searchQuery });
}
