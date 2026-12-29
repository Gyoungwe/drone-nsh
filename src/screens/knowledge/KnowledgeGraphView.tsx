import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { createGraphController, GraphView, type HitTarget, type LayoutKind } from "nsh-graph";
import type { DroneClient, KnowledgeDocument, KnowledgeNode, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { GraphFocusCard } from "./GraphFocusCard";
import {
  classifyZoomBucket, computeVisibleGroupLabels, resolveGraphLabelMode,
  type GraphNodeLabelMode, type GraphZoomBucket,
} from "./graphLabels";
import {
  buildKnowledgeGraph, buildKnowledgeGraphModel, healthRoleLabel,
  type KnowledgeGraphBuildResult, type KnowledgeGraphColorMode, type KnowledgeGraphEdgePayload,
  type KnowledgeGraphNodePayload, type KnowledgeGraphScope, type WikiHealthKind,
} from "./knowledge-graph-model";
import {
  KnowledgeGraphEmptyState, KnowledgeGraphLegend, KnowledgeGraphToolbar, KnowledgeGraphZoomBar,
} from "./KnowledgeGraphOverlays";

export { buildKnowledgeGraph, buildKnowledgeGraphModel };
export type {
  KnowledgeGraphBuildResult, KnowledgeGraphColorMode, KnowledgeGraphEdgePayload,
  KnowledgeGraphNodePayload, KnowledgeGraphScope, WikiHealthKind,
};

export interface KnowledgeGraphViewProps {
  readonly client: DroneClient;
  readonly nodes: readonly KnowledgeNode[];
  readonly selectedPath?: string | null;
  readonly initialColorMode?: KnowledgeGraphColorMode;
  readonly initialScope?: KnowledgeGraphScope;
  readonly onOpenNote: (path: string) => void;
  readonly onCiteNote?: (doc: KnowledgeDocument) => void;
  readonly testID?: string;
}

const MAX_HYDRATE_NOTES = 60;
const HYDRATE_BATCH_SIZE = 8;

function collectNotePaths(nodes: readonly KnowledgeNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.kind === "note") out.push(n.path);
    if (n.children?.length) collectNotePaths(n.children, out);
  }
  return out;
}

async function hydrateMissingDocs(
  client: DroneClient,
  treeNodes: readonly KnowledgeNode[],
  initialDocs: readonly KnowledgeDocument[],
  isCancelled: () => boolean,
): Promise<KnowledgeDocument[]> {
  const byPath = new Map<string, KnowledgeDocument>();
  for (const d of initialDocs) byPath.set(d.path, d);
  const missing = collectNotePaths(treeNodes).filter((p) => !byPath.has(p)).slice(0, MAX_HYDRATE_NOTES);
  for (let i = 0; i < missing.length && !isCancelled(); i += HYDRATE_BATCH_SIZE) {
    const batch = missing.slice(i, i + HYDRATE_BATCH_SIZE);
    const loaded = await Promise.all(batch.map((p) => client.knowledge.read(p).catch(() => null)));
    for (const doc of loaded) if (doc) byPath.set(doc.path, doc);
  }
  return [...byPath.values()];
}

/** Zero-WebView native Knowledge Graph view powered by `nsh-graph` with Obsidian clusters & Karpathy Wiki health. */
export function KnowledgeGraphView(props: KnowledgeGraphViewProps) {
  const isZh = () => language() === "zh";
  const controller = createGraphController();
  const docs = signal<KnowledgeDocument[]>([]);
  const litRecords = signal<LiteratureRecord[]>([]);
  const loading = signal(false);

  const query = signal("");
  const colorMode = signal<KnowledgeGraphColorMode>(props.initialColorMode ?? "cluster");
  const scope = signal<KnowledgeGraphScope>(props.initialScope ?? "global");
  const layout = signal<LayoutKind>("force");
  const showHulls = signal(true);
  const showTagLinks = signal(true);
  const activeFilterKey = signal<string | null>(null);
  const selectedId = signal<string | null>(props.selectedPath ?? null);
  const focusCenterId = signal<string | null>(props.selectedPath ?? null);
  const zoomBucket = signal<GraphZoomBucket>("regional");
  const nodeLabelMode = signal<GraphNodeLabelMode>("auto");
  const fitBaselineZoom = signal<number | null>(null);
  let wasSettling = true;

  const selectNodeId = (id: string | null) => {
    selectedId.set(id);
    if (id) focusCenterId.set(id);
  };

  effect(() => {
    const client = props.client;
    const nodes = props.nodes;
    const allowedPaths = new Set(collectNotePaths(nodes));
    let cancelled = false;
    loading.set(true);
    void Promise.all([
      client.knowledge.search("[[").catch(() => [] as KnowledgeDocument[]),
      client.literature?.list ? client.literature.list().catch(() => [] as LiteratureRecord[]) : Promise.resolve([]),
    ])
      .then(async ([foundDocs, foundLit]) => {
        if (cancelled) return;
        const scopedDocs = allowedPaths.size > 0 ? foundDocs.filter((d) => allowedPaths.has(d.path)) : foundDocs;
        docs.set(scopedDocs);
        litRecords.set(foundLit);
        const hydrated = await hydrateMissingDocs(client, nodes, scopedDocs, () => cancelled);
        if (!cancelled && hydrated.length > scopedDocs.length) docs.set(hydrated);
      })
      .finally(() => {
        if (!cancelled) loading.set(false);
      });
    return () => { cancelled = true; };
  });

  const graph = computed(() => {
    const activeScope = scope();
    // In global scope, node clicks must NOT rebuild all 477 nodes and trigger full setData diff.
    const focusNodeId = activeScope !== "global" ? (selectedId() ?? focusCenterId()) : null;
    return buildKnowledgeGraphModel(props.nodes, docs(), litRecords(), {
      searchQuery: query(),
      colorMode: colorMode(),
      scope: activeScope,
      focusNodeId,
      includeTagLinks: showTagLinks(),
      includeDirectoryLinks: showTagLinks(),
      activeFilterKey: activeFilterKey(),
      graphTokens: palette().graph,
      isZh: isZh(),
    });
  });

  // Track zoom bucket with ±10% hysteresis and dense-graph node labelMode (never rebuilds data).
  effect(() => {
    const k = controller.zoom();
    const settling = controller.settling();
    const visibleCount = graph().visibleNodeCount;
    const prevBucket = untracked(zoomBucket);
    const nextBucket = classifyZoomBucket(k, prevBucket);
    if (nextBucket !== prevBucket) zoomBucket.set(nextBucket);

    if (wasSettling && !settling && untracked(fitBaselineZoom) === null && Number.isFinite(k) && k > 0) {
      fitBaselineZoom.set(k);
    }
    wasSettling = settling;

    const base = untracked(fitBaselineZoom) ?? 1;
    const prevMode = untracked(nodeLabelMode);
    const nextMode = resolveGraphLabelMode(k, base, prevMode, visibleCount);
    if (nextMode !== prevMode) nodeLabelMode.set(nextMode);
  });

  // Cull overlapping hull titles only when zoom bucket, settle completion, or clusters change.
  effect(() => {
    const bucket = zoomBucket();
    const settling = controller.settling();
    const clusters = graph().clusters;
    const mountedGroups = controller.groups();
    if (settling && mountedGroups.length === 0) return;

    const desired = computeVisibleGroupLabels({
      bucket,
      zoom: untracked(() => controller.zoom()),
      clusters,
      groups: mountedGroups.map((g) => ({ id: g.id, nodes: g.nodes.map((n) => n.id) })),
      getPosition: (id) => controller.position(id),
    });
    const labelByGroup = new Map(mountedGroups.map((g) => [g.id, g.label]));
    for (const [id, nextLabel] of desired) {
      if (labelByGroup.get(id) !== nextLabel) controller.setGroupLabel(id, nextLabel);
    }
  });

  // Detail card is anchored strictly to sticky selection; hover uses nsh-graph's built-in tooltip.
  const detailNode = computed<KnowledgeGraphNodePayload | null>(() => {
    const sel = selectedId();
    if (!sel) return null;
    return graph().data.nodes.find((n) => n.id === sel && !n.hidden)?.data ?? null;
  });

  const handleColorModeChange = (next: KnowledgeGraphColorMode) => {
    colorMode.set(next);
    activeFilterKey.set(null);
  };

  const handleQuickHealthFilter = (kind: WikiHealthKind) => {
    if (colorMode() === "health" && activeFilterKey() === kind) {
      activeFilterKey.set(null);
      return;
    }
    colorMode.set("health");
    activeFilterKey.set(kind);
    if (scope() !== "global") scope.set("global");
  };

  const handleResetFilters = () => {
    query.set("");
    activeFilterKey.set(null);
    scope.set("global");
  };

  const citeNode = (payload: KnowledgeGraphNodePayload) => {
    if (!props.onCiteNote || payload.kind !== "note") return;
    const existing = docs().find((d) => d.path === payload.path);
    if (existing) { props.onCiteNote(existing); return; }
    void props.client.knowledge
      .read(payload.path)
      .then((doc) => props.onCiteNote?.(doc))
      .catch(() => {
        props.onCiteNote?.({
          path: payload.path, title: payload.title, content: payload.summary,
          updatedAt: payload.updatedAt ?? Date.now(), tags: payload.tags,
        });
      });
  };

  const handleContextMenu = (
    target: HitTarget<KnowledgeGraphNodePayload, KnowledgeGraphEdgePayload>,
    e: { pagePosition: { x: number; y: number } },
  ) => {
    if (target.kind !== "node" || !target.node.data) return;
    const payload = target.node.data;
    const items: (MenuItem | false | null)[] = [
      {
        label: isZh() ? "聚焦 1 跳邻域" : "Focus 1-Hop Neighbourhood",
        onSelect: () => { selectNodeId(payload.path); scope.set("local-1"); },
      },
      payload.kind === "note"
        ? { label: isZh() ? "打开笔记" : "Open Note", onSelect: () => props.onOpenNote(payload.path) }
        : null,
      payload.kind === "note" && props.onCiteNote
        ? { label: isZh() ? "引用到当前对话" : "Reference in Chat", onSelect: () => citeNode(payload) }
        : null,
    ];
    if (typeof Menu?.popup === "function") {
      try { void Menu.popup(items, e.pagePosition)?.catch?.(() => {}); } catch { /* ignore */ }
    }
  };

  return (
    <View
      testID={props.testID ?? "knowledge-graph-view"}
      style={{
        flex: 1, minHeight: 360, borderRadius: RADIUS.panel, borderWidth: 1,
        borderColor: palette().border, backgroundColor: palette().canvas, overflow: "hidden",
      }}
    >
      <KnowledgeGraphToolbar
        isZh={isZh()}
        query={query()}
        onQueryChange={(next) => query.set(next)}
        visibleNodeCount={graph().visibleNodeCount}
        visibleEdgeCount={graph().visibleEdgeCount}
        hubCount={graph().hubCount}
        orphanCount={graph().orphanCount}
        loading={loading()}
        colorMode={colorMode()}
        onColorModeChange={handleColorModeChange}
        scope={scope()}
        onScopeChange={(next) => {
          if (next !== "global" && !selectedId() && !focusCenterId() && graph().topHubId) selectNodeId(graph().topHubId);
          scope.set(next);
        }}
        layout={layout()}
        onLayoutChange={(next) => layout.set(next)}
        showHulls={showHulls()}
        onToggleHulls={() => showHulls.set(!showHulls())}
        showTagLinks={showTagLinks()}
        onToggleTagLinks={() => showTagLinks.set(!showTagLinks())}
        activeFilterKey={activeFilterKey()}
        onQuickHealthFilter={handleQuickHealthFilter}
      />

      <View style={{ flex: 1, minHeight: 320, position: "relative" }}>
        <GraphView<KnowledgeGraphNodePayload, KnowledgeGraphEdgePayload>
          testID="knowledge-graph-canvas"
          data={graph().data}
          controller={controller}
          layout={layout()}
          nodeSizing={{ kind: "degree", min: 5.5, max: 13.5 }}
          force={{ linkDistance: 96, charge: -280, collidePadding: 16, gravity: 0.06, groupStrength: 0.24 }}
          colorBy={colorMode() === "category" ? "category" : "group"}
          groupHulls={showHulls() && colorMode() !== "health"}
          labelMode={nodeLabelMode()}
          arrows={false}
          tooltips={true}
          colors={{
            background: palette().canvas,
            text: palette().ink,
            surface: palette().canvas,
            edgeHighlight: palette().primary,
            edgeText: palette().inkMuted,
            selection: palette().primary,
            palette: palette().graph.clusterPalette,
            other: palette().graph.health.isolated,
          }}
          tooltip={(target) => {
            if (target.kind !== "node" || !target.node.data) return null;
            const d = target.node.data;
            return (
              <View
                testID="knowledge-graph-tooltip"
                style={{
                  ...surfaceProps("floatingSolid"), maxWidth: 256, padding: 10,
                  borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().borderStrong, gap: SPACE.xs,
                }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{d.title}</Text>
                <Text style={{ fontSize: 11, color: palette().graph.health[d.health] }}>
                  {`${healthRoleLabel(d.health, isZh())} · ${d.clusterName} · ${d.linkCount} ${isZh() ? "条关联" : "links"}`}
                </Text>
                <If when={Boolean(d.summary)}>
                  <Text style={{ fontSize: 11, color: palette().inkMuted, lineHeight: 15, numberOfLines: 2 }}>{d.summary}</Text>
                </If>
              </View>
            );
          }}
          onSelectionChange={(sel) => {
            if (sel?.kind === "node" && sel.node.data) selectNodeId(sel.node.data.path);
            else selectedId.set(null);
          }}
          onNodeActivate={(node) => {
            if (node.data?.kind === "note") {
              selectNodeId(node.data.path);
              props.onOpenNote(node.data.path);
            }
          }}
          onContextMenu={handleContextMenu}
          style={{ flex: 1 }}
        />

        <If when={!loading() && graph().visibleNodeCount === 0}>
          <KnowledgeGraphEmptyState
            isZh={isZh()}
            hasAnyNodes={graph().nodeCount > 0}
            onResetFilters={handleResetFilters}
          />
        </If>

        <If when={graph().legend.length > 0}>
          <KnowledgeGraphLegend
            isZh={isZh()}
            colorMode={colorMode()}
            items={graph().legend}
            activeFilterKey={activeFilterKey()}
            onToggleFilter={(id) => activeFilterKey.set(activeFilterKey() === id ? null : id)}
            onClearFilter={() => activeFilterKey.set(null)}
          />
        </If>

        <KnowledgeGraphZoomBar
          isZh={isZh()}
          onZoomOut={() => controller.zoomOut()}
          onFit={() => {
            fitBaselineZoom.set(null);
            controller.fit();
          }}
          onZoomIn={() => controller.zoomIn()}
        />

        <GraphFocusCard
          isZh={isZh()}
          node={detailNode()}
          scope={scope()}
          onToggleLocalScope={() => {
            const cur = detailNode();
            if (scope() === "local-1") {
              scope.set("global");
            } else {
              if (cur) selectNodeId(cur.path);
              scope.set("local-1");
            }
          }}
          onOpenNote={(path) => props.onOpenNote(path)}
          onCiteNote={props.onCiteNote ? citeNode : undefined}
          onDismiss={() => {
            selectedId.set(null);
            controller.clearSelection();
          }}
        />
      </View>
    </View>
  );
}
