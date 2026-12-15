import { computed, effect, signal, Text, View } from "nsh";
import { HoverCard, Input } from "nsh/base";
import { Menu, type MenuItem } from "nsh/desktop";
import {
  createGraphController,
  GraphView,
  type GraphDataInput,
  type GraphEdge,
  type GraphNode,
  type HitTarget,
  type LayoutKind,
} from "nsh-graph";
import type { DroneClient, KnowledgeDocument, KnowledgeNode, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { extractSearchSnippet } from "./notes";

export interface KnowledgeGraphNodePayload {
  readonly path: string;
  readonly title: string;
  readonly category: string;
  readonly kind: "note" | "literature";
  readonly summary: string;
  readonly tags: readonly string[];
  readonly linkCount: number;
  readonly updatedAt?: number;
}

export interface KnowledgeGraphBuildResult {
  readonly data: GraphDataInput<KnowledgeGraphNodePayload, { kind: "wikilink" | "citation" }>;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly buildMs: number;
}

export interface KnowledgeGraphViewProps {
  readonly client: DroneClient;
  readonly nodes: readonly KnowledgeNode[];
  readonly selectedPath?: string | null;
  readonly onOpenNote: (path: string) => void;
  readonly onCiteNote?: (doc: KnowledgeDocument) => void;
  readonly testID?: string;
}

const WIKILINK_RE = /\[\[([^[\]|#]+)(?:#[^[\]|]+)?(?:\|[^[\]]+)?\]\]/g;
const CITEKEY_RE = /@([A-Za-z0-9_.:-]{3,40})/g;

function normalizeKey(raw: string): string {
  return raw.trim().replaceAll("\\", "/").replace(/^\.?\//, "").replace(/\.md$/i, "").toLowerCase();
}

function topCategory(path: string): string {
  const clean = path.replaceAll("\\", "/").replace(/^\/+/, "");
  const slash = clean.indexOf("/");
  if (slash <= 0) return "Notes";
  const head = clean.slice(0, slash);
  if (/^(?:scripts?|library)$/i.test(head)) return "Scripts";
  if (/^(?:literature|papers?)$/i.test(head)) return "Literature";
  return head;
}

function flattenNotes(nodes: readonly KnowledgeNode[], out: KnowledgeNode[] = []): KnowledgeNode[] {
  for (const node of nodes) {
    if (node.kind === "note") out.push(node);
    if (node.children?.length) flattenNotes(node.children, out);
  }
  return out;
}

/**
 * Pure O(N + E) graph builder from knowledge tree, wikilink documents, and optional literature records.
 * Designed for 526+ notes with < 150ms build latency.
 */
export function buildKnowledgeGraph(
  treeNodes: readonly KnowledgeNode[],
  docs: readonly KnowledgeDocument[],
  literature: readonly LiteratureRecord[] = [],
  searchQuery = "",
): KnowledgeGraphBuildResult {
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  const flat = flattenNotes(treeNodes);
  const docByPath = new Map<string, KnowledgeDocument>();
  for (const d of docs) docByPath.set(d.path, d);

  const lookup = new Map<string, string>();
  const register = (key: string, id: string) => {
    const norm = normalizeKey(key);
    if (norm && !lookup.has(norm)) lookup.set(norm, id);
  };

  const nodeMap = new Map<string, GraphNode<KnowledgeGraphNodePayload>>();
  const addNoteNode = (path: string, title: string, tags: readonly string[], doc?: KnowledgeDocument) => {
    if (nodeMap.has(path)) return;
    const category = topCategory(path);
    const caption = title || path;
    nodeMap.set(path, {
      id: path, caption, category, group: category,
      data: {
        path, title: caption, category,
        kind: category === "Literature" ? "literature" : "note",
        summary: doc ? extractSearchSnippet(doc.content, "") : "",
        tags, linkCount: 0, updatedAt: doc?.updatedAt,
      },
    });
    register(path, path);
    register(caption, path);
    register(path.split("/").pop() ?? path, path);
  };

  for (const n of flat) {
    const doc = docByPath.get(n.path);
    addNoteNode(n.path, doc?.title || n.title, doc?.tags ?? n.tags ?? [], doc);
  }
  for (const d of docs) addNoteNode(d.path, d.title, d.tags, d);

  const litByKey = new Map<string, LiteratureRecord>();
  for (const rec of literature) {
    if (rec.doi) litByKey.set(rec.doi.toLowerCase(), rec);
    if (rec.title) litByKey.set(rec.title.toLowerCase(), rec);
  }

  const edges: GraphEdge<{ kind: "wikilink" | "citation" }>[] = [];
  const edgeSeen = new Set<string>();
  const degree = new Map<string, number>();
  const linkEdge = (from: string, to: string, kind: "wikilink" | "citation") => {
    if (from === to) return;
    const key = `${from}->${to}`;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    edges.push({ id: key, from, to, data: { kind } });
    degree.set(from, (degree.get(from) ?? 0) + 1);
    degree.set(to, (degree.get(to) ?? 0) + 1);
  };

  for (const d of docs) {
    if (d.content?.includes("[[")) {
      WIKILINK_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = WIKILINK_RE.exec(d.content)) !== null) {
        const targetId = lookup.get(normalizeKey(m[1] ?? ""));
        if (targetId) linkEdge(d.path, targetId, "wikilink");
      }
    }
    if (litByKey.size > 0 && d.content?.includes("@")) {
      CITEKEY_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = CITEKEY_RE.exec(d.content)) !== null) {
        const rec = litByKey.get((m[1] ?? "").toLowerCase());
        if (!rec) continue;
        const litId = `lit:${rec.id}`;
        if (!nodeMap.has(litId)) {
          nodeMap.set(litId, {
            id: litId, caption: rec.title, category: "Literature", group: "Literature",
            data: {
              path: litId, title: rec.title, category: "Literature", kind: "literature",
              summary: `${rec.authors}${rec.year ? ` (${rec.year})` : ""}`, tags: rec.category ? [rec.category] : [], linkCount: 0,
            },
          });
        }
        linkEdge(d.path, litId, "citation");
      }
    }
  }

  const q = searchQuery.trim().toLowerCase();
  const graphNodes: GraphNode<KnowledgeGraphNodePayload>[] = [];
  for (const [id, node] of nodeMap) {
    const payload = { ...node.data!, linkCount: degree.get(id) ?? 0 };
    const matched =
      !q ||
      payload.title.toLowerCase().includes(q) ||
      payload.path.toLowerCase().includes(q) ||
      payload.tags.some((t) => t.toLowerCase().includes(q));
    graphNodes.push({ ...node, hidden: Boolean(q) && !matched, data: payload });
  }

  const ended = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    data: { nodes: graphNodes, edges },
    nodeCount: graphNodes.length,
    edgeCount: edges.length,
    buildMs: Math.max(0, ended - started),
  };
}

/** Zero-WebView native Knowledge Graph view powered by `nsh-graph`. */
export function KnowledgeGraphView(props: KnowledgeGraphViewProps) {
  const isZh = () => language() === "zh";
  const controller = createGraphController();
  const docs = signal<KnowledgeDocument[]>([]);
  const litRecords = signal<LiteratureRecord[]>([]);
  const loading = signal(false);
  const query = signal("");
  const layout = signal<LayoutKind>("force");
  const hovered = signal<KnowledgeGraphNodePayload | null>(null);
  const focused = signal<KnowledgeGraphNodePayload | null>(null);

  effect(() => {
    const client = props.client;
    void props.nodes;
    let cancelled = false;
    loading.set(true);
    void Promise.all([
      client.knowledge.search("[[").catch(() => [] as KnowledgeDocument[]),
      client.literature?.list ? client.literature.list().catch(() => [] as LiteratureRecord[]) : Promise.resolve([]),
    ])
      .then(([foundDocs, foundLit]) => {
        if (cancelled) return;
        docs.set(foundDocs);
        litRecords.set(foundLit);
      })
      .finally(() => {
        if (!cancelled) loading.set(false);
      });
    return () => {
      cancelled = true;
    };
  });

  const graph = computed(() => buildKnowledgeGraph(props.nodes, docs(), litRecords(), query()));

  const citeNode = (payload: KnowledgeGraphNodePayload) => {
    if (!props.onCiteNote || payload.kind !== "note") return;
    const existing = docs().find((d) => d.path === payload.path);
    if (existing) {
      props.onCiteNote(existing);
      return;
    }
    void props.client.knowledge
      .read(payload.path)
      .then((doc) => props.onCiteNote?.(doc))
      .catch(() => {
        props.onCiteNote?.({
          path: payload.path,
          title: payload.title,
          content: payload.summary,
          updatedAt: payload.updatedAt ?? Date.now(),
          tags: payload.tags,
        });
      });
  };

  const handleContextMenu = (
    target: HitTarget<KnowledgeGraphNodePayload, { kind: "wikilink" | "citation" }>,
    e: { pagePosition: { x: number; y: number } },
  ) => {
    if (target.kind !== "node" || !target.node.data || target.node.data.kind !== "note") return;
    const payload = target.node.data;
    const items: (MenuItem | false | null)[] = [
      { label: isZh() ? "打开笔记" : "Open Note", onSelect: () => props.onOpenNote(payload.path) },
      props.onCiteNote
        ? { label: isZh() ? "引用到当前对话" : "Reference in Chat", onSelect: () => citeNode(payload) }
        : null,
    ];
    if (typeof Menu?.popup === "function") {
      try { void Menu.popup(items, e.pagePosition)?.catch?.(() => {}); } catch { /* ignore */ }
    }
  };

  const peekNode = () => hovered() ?? focused();

  return (
    <View
      testID={props.testID ?? "knowledge-graph-view"}
      style={{ flex: 1, minHeight: 360, borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().stageCard, overflow: "hidden" }}
    >
      <View
        testID="knowledge-graph-toolbar"
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 200 }}>
          <Input
            testID="knowledge-graph-search"
            value={query()}
            placeholder={isZh() ? "搜索高亮节点或标签…" : "Search & highlight nodes…"}
            onChange={(e) => query.set(e.value)}
            style={{ ...fieldStyle({ density: "compact" }), flex: 1, maxWidth: 260 }}
          />
          <MetaTag testID="knowledge-graph-stats">
            {isZh() ? `${graph().nodeCount} 节点 · ${graph().edgeCount} 关联` : `${graph().nodeCount} nodes · ${graph().edgeCount} links`}
          </MetaTag>
          <If when={loading()}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {isZh() ? "索引双链中…" : "Indexing links…"}
            </Text>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Each of={["force", "circular", "hierarchical"] as const} key={(m) => m}>
            {(mode) => (
              <V2Button testID={`knowledge-graph-layout-${mode()}`} variant={layout() === mode() ? "secondary" : "ghost"} size="xs" onPress={() => layout.set(mode())}>
                {isZh()
                  ? { force: "力导引", circular: "环形", hierarchical: "层级" }[mode()]
                  : { force: "Force", circular: "Circular", hierarchical: "Hierarchy" }[mode()]}
              </V2Button>
            )}
          </Each>
          <V2Button testID="knowledge-graph-fit-btn" variant="ghost" size="xs" onPress={() => controller.fit()}>
            {isZh() ? "适应画布" : "Fit"}
          </V2Button>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 280, position: "relative" }}>
        <GraphView<KnowledgeGraphNodePayload, { kind: "wikilink" | "citation" }>
          testID="knowledge-graph-canvas"
          data={graph().data}
          controller={controller}
          layout={layout()}
          colorBy="category"
          labelMode="auto"
          arrows={true}
          tooltips={true}
          colors={{
            background: palette().canvas, text: palette().ink, surface: palette().stageCard,
            edge: palette().borderStrong, edgeHighlight: palette().primary, edgeText: palette().inkMuted,
            selection: palette().primary, palette: palette().chartSeries, other: palette().inkSubtle,
          }}
          tooltip={(target) => {
            if (target.kind !== "node" || !target.node.data) return null;
            const d = target.node.data;
            return (
              <View testID="knowledge-graph-tooltip" style={{ ...surfaceProps("floating"), maxWidth: 260, padding: 10, borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().borderStrong, gap: 4 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: palette().ink }}>{d.title}</Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {isZh() ? `${d.category} · ${d.linkCount} 条关联` : `${d.category} · ${d.linkCount} links`}
                </Text>
                <If when={Boolean(d.summary)}>
                  <Text style={{ fontSize: 11.5, color: palette().inkMuted, lineHeight: 16 }}>{d.summary}</Text>
                </If>
              </View>
            );
          }}
          onHover={(t) => hovered.set(t?.kind === "node" ? (t.node.data ?? null) : null)}
          onSelectionChange={(sel) => {
            if (sel && sel.kind === "node" && sel.node.data) {
              focused.set(sel.node.data);
              if (sel.node.data.kind === "note") props.onOpenNote(sel.node.data.path);
            }
          }}
          onNodeActivate={(node) => {
            if (node.data?.kind === "note") { focused.set(node.data); props.onOpenNote(node.data.path); }
          }}
          onContextMenu={handleContextMenu}
          style={{ flex: 1 }}
        />

        <If when={peekNode() !== null}>
          <View
            testID="knowledge-graph-peek-bar"
            style={{ ...surfaceProps("floating"), position: "absolute", left: 12, bottom: 12, maxWidth: 360, borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().border, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <HoverCard openDelay={180} placement="top">
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {peekNode()?.title ?? ""}
                </Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {isZh() ? `${peekNode()?.category ?? ""} · ${peekNode()?.linkCount ?? 0} 条关联` : `${peekNode()?.category ?? ""} · ${peekNode()?.linkCount ?? 0} links`}
                </Text>
              </View>
              <View style={{ ...surfaceProps("floating"), width: 260, padding: 10, borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().borderStrong, gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{peekNode()?.title ?? ""}</Text>
                <Text style={{ fontSize: 11, color: palette().inkMuted, lineHeight: 16 }}>
                  {peekNode()?.summary || (isZh() ? "暂无摘要" : "No summary")}
                </Text>
              </View>
            </HoverCard>
            <If when={peekNode()?.kind === "note"}>
              <V2Button testID="knowledge-graph-open-btn" variant="secondary" size="xs" onPress={() => { const p = peekNode(); if (p) props.onOpenNote(p.path); }}>
                {isZh() ? "打开" : "Open"}
              </V2Button>
            </If>
            <If when={peekNode()?.kind === "note" && Boolean(props.onCiteNote)}>
              <V2Button testID="knowledge-graph-cite-btn" variant="primary" size="xs" onPress={() => { const p = peekNode(); if (p) citeNode(p); }}>
                {isZh() ? "引用进对话" : "Cite"}
              </V2Button>
            </If>
          </View>
        </If>
      </View>
    </View>
  );
}
