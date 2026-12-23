import { describe, expect, open, test } from "nsh/test";
import type { KnowledgeDocument, KnowledgeNode, LiteratureRecord } from "../../client";
import { droneThemePreset, setDroneThemePreset } from "../../theme/presets";
import { LIGHT_GLASS_PALETTE, WARM_ALABASTER_PALETTE } from "../../theme/tokens";
import {
  buildKnowledgeGraphModel,
  classifyWikiHealth,
  computeNodeRadius,
  detectTopicClusters,
  filterLocalNeighbourhood,
} from "./knowledge-graph-model";

describe("knowledge-graph-model (Karpathy Wiki + Obsidian clusters)", () => {
  test("extracts wikilinks, markdown relative links, @citekey/DOI citations, and hub-star shared tags", () => {
    const nodes: KnowledgeNode[] = [
      { id: "protocols/scvi.md", path: "protocols/scvi.md", title: "scVI 跨组织整合标准参数", kind: "note", tags: ["scRNA-seq", "scVI"] },
      { id: "protocols/harmony.md", path: "protocols/harmony.md", title: "Harmony 批次校正对照", kind: "note", tags: ["scRNA-seq"] },
      { id: "analysis/il17a.md", path: "analysis/il17a.md", title: "IL17A+ 黏膜迁移群标志基因", kind: "note", tags: ["肺肠轴"] },
      { id: "notes/qc-checklist.md", path: "notes/qc-checklist.md", title: "单细胞质控清单", kind: "note", tags: ["scRNA-seq"] },
      { id: "notes/orphan.md", path: "notes/orphan.md", title: "未整理实验备忘", kind: "note", tags: [] },
    ];
    const docs: KnowledgeDocument[] = [
      {
        path: "protocols/scvi.md",
        title: "scVI 跨组织整合标准参数",
        content: "参见 @lopez2018 与 [Harmony 对照](./harmony.md#params)。",
        updatedAt: 1700000001000,
        tags: ["scRNA-seq", "scVI"],
      },
      {
        path: "protocols/harmony.md",
        title: "Harmony 批次校正对照",
        content: "对比 [[scVI 跨组织整合标准参数|scVI]] 与 DOI 10.1038/s41592-018-0229-2。",
        updatedAt: 1700000002000,
        tags: ["scRNA-seq"],
      },
      {
        path: "analysis/il17a.md",
        title: "IL17A+ 黏膜迁移群标志基因",
        content: "基于 [[protocols/scvi#latent]] 完成整合，参考 #scRNA-seq 流程。",
        updatedAt: 1700000003000,
        tags: ["肺肠轴"],
      },
      {
        path: "notes/qc-checklist.md",
        title: "单细胞质控清单",
        content: "基础线粒体比例阈值记录，无显式双链。",
        updatedAt: 1700000004000,
        tags: ["scRNA-seq"],
      },
      {
        path: "notes/orphan.md",
        title: "未整理实验备忘",
        content: "临时记录，无标签无双链。",
        updatedAt: 1700000005000,
        tags: [],
      },
    ];
    const literature: LiteratureRecord[] = [
      {
        id: "lopez2018",
        title: "Deep generative modeling for single-cell transcriptomics",
        authors: "Lopez et al.",
        journal: "Nature Methods",
        year: 2018,
        doi: "10.1038/s41592-018-0229-2",
        verification: "verified",
        abstractZh: "",
        abstractEn: "",
        previewKind: "pdf",
        previewPath: "",
      },
    ];

    const res = buildKnowledgeGraphModel(nodes, docs, literature, {
      colorMode: "cluster",
      includeTagLinks: true,
      graphTokens: LIGHT_GLASS_PALETTE.graph,
    });

    const edgeKinds = new Set(res.data.edges.map((e) => e.data?.kind));
    expect(edgeKinds.has("wikilink")).toBe(true);
    expect(edgeKinds.has("citation")).toBe(true);
    expect(edgeKinds.has("tag")).toBe(true);

    // Markdown relative link protocols/scvi.md -> protocols/harmony.md
    expect(res.data.edges.some((e) => e.from === "protocols/scvi.md" && e.to === "protocols/harmony.md" && e.data?.kind === "wikilink")).toBe(true);
    // Citation edge via @lopez2018 and DOI
    expect(res.data.edges.some((e) => e.from === "protocols/scvi.md" && e.to === "lit:lopez2018" && e.data?.kind === "citation")).toBe(true);
    expect(res.data.edges.some((e) => e.from === "protocols/harmony.md" && e.to === "lit:lopez2018" && e.data?.kind === "citation")).toBe(true);
    // Shared tag hub-star edge for qc-checklist
    expect(res.data.edges.some((e) => (e.from === "notes/qc-checklist.md" || e.to === "notes/qc-checklist.md") && e.data?.kind === "tag")).toBe(true);

    // Health counts & Karpathy Hub Signal
    const scviNode = res.data.nodes.find((n) => n.id === "protocols/scvi.md")!;
    const orphanNode = res.data.nodes.find((n) => n.id === "notes/orphan.md")!;
    expect(scviNode.data?.inDegree).toBeGreaterThanOrEqual(2);
    expect(scviNode.data?.health).toBe("hub");
    expect(scviNode.size).toBeGreaterThanOrEqual(10.5);
    expect(scviNode.size).toBeLessThanOrEqual(13.5);

    expect(orphanNode.data?.health).toBe("orphan");
    expect(orphanNode.size).toBe(5.5);
    expect(orphanNode.group).toBeUndefined();
    expect(orphanNode.color).toBe(LIGHT_GLASS_PALETTE.graph.health.isolated);
  });

  test("computeNodeRadius and classifyWikiHealth stratify orphan, normal, uncited, and hub tiers", () => {
    expect(computeNodeRadius(0, 0)).toBe(5.5);
    const normal = computeNodeRadius(1, 2);
    expect(normal).toBeGreaterThanOrEqual(6.2);
    expect(normal).toBeLessThanOrEqual(8.5);
    const hub = computeNodeRadius(4, 6);
    expect(hub).toBeGreaterThanOrEqual(10.5);
    expect(hub).toBeLessThanOrEqual(13.5);

    expect(classifyWikiHealth(2, 2, 2)).toBe("hub");
    expect(classifyWikiHealth(1, 4, 4)).toBe("hub");
    expect(classifyWikiHealth(1, 2, 2)).toBe("healthy");
    expect(classifyWikiHealth(0, 1, 2)).toBe("uncited");
    expect(classifyWikiHealth(0, 0, 0)).toBe("orphan");
  });

  test("detectTopicClusters deterministically separates communities and ranks by size", () => {
    const ids = ["a1", "a2", "a3", "a4", "b1", "b2", "solo"];
    const edges = [
      { from: "a1", to: "a2", kind: "wikilink" as const },
      { from: "a2", to: "a3", kind: "wikilink" as const },
      { from: "a3", to: "a1", kind: "wikilink" as const },
      { from: "a4", to: "a1", kind: "wikilink" as const },
      { from: "b1", to: "b2", kind: "wikilink" as const },
    ];
    const c1 = detectTopicClusters(ids, edges);
    const c2 = detectTopicClusters([...ids].reverse(), edges);
    for (const id of ids) expect(c1.get(id)).toBe(c2.get(id));

    // Largest cluster (a1..a4) gets rank 0; second (b1..b2) gets rank 1; solo gets -1
    expect(c1.get("a1")).toBe(0);
    expect(c1.get("a4")).toBe(0);
    expect(c1.get("b1")).toBe(1);
    expect(c1.get("b2")).toBe(1);
    expect(c1.get("solo")).toBe(-1);
  });

  test("filterLocalNeighbourhood and scope local-1 / local-2 restrict visible nodes cleanly", () => {
    const ids = ["n0", "n1", "n2", "n3"];
    const edges = [
      { from: "n0", to: "n1" },
      { from: "n1", to: "n2" },
      { from: "n2", to: "n3" },
    ];
    expect([...filterLocalNeighbourhood("n0", ids, edges, 1)].sort()).toEqual(["n0", "n1"]);
    expect([...filterLocalNeighbourhood("n0", ids, edges, 2)].sort()).toEqual(["n0", "n1", "n2"]);

    const tree: KnowledgeNode[] = ids.map((id) => ({ id: `${id}.md`, path: `${id}.md`, title: id, kind: "note", tags: [] }));
    const docs: KnowledgeDocument[] = [
      { path: "n0.md", title: "n0", content: "[[n1]]", updatedAt: 1, tags: [] },
      { path: "n1.md", title: "n1", content: "[[n2]]", updatedAt: 2, tags: [] },
      { path: "n2.md", title: "n2", content: "[[n3]]", updatedAt: 3, tags: [] },
      { path: "n3.md", title: "n3", content: "leaf", updatedAt: 4, tags: [] },
    ];
    const hop1 = buildKnowledgeGraphModel(tree, docs, [], {
      scope: "local-1",
      focusNodeId: "n0.md",
      colorMode: "health",
      graphTokens: WARM_ALABASTER_PALETTE.graph,
    });
    expect(hop1.visibleNodeCount).toBe(2);
    expect(hop1.data.nodes.filter((n) => !n.hidden).map((n) => n.id).sort()).toEqual(["n0.md", "n1.md"]);
  });

  test("builds 526-note Karpathy Wiki graph in < 150ms", () => {
    const nodes: KnowledgeNode[] = [];
    const docs: KnowledgeDocument[] = [];
    for (let i = 0; i < 526; i += 1) {
      const folder = i % 3 === 0 ? "Notes" : i % 3 === 1 ? "Protocols" : "Analysis";
      const path = `${folder}/note-${i}.md`;
      const title = i === 0 ? "Master Hub" : `Note ${i}`;
      const tags = i < 18 ? [`topic-${i % 3}`] : [];
      nodes.push({ id: path, path, title, kind: "note", tags });
      const next = (i + 1) % 526;
      const hubLink = i % 15 === 0 ? "[[Master Hub]]" : "";
      docs.push({ path, title, content: `See [[note-${next}]] ${hubLink}`, updatedAt: 1700000000000 + i, tags });
    }
    const res = buildKnowledgeGraphModel(nodes, docs, [], {
      colorMode: "cluster",
      includeTagLinks: true,
      graphTokens: LIGHT_GLASS_PALETTE.graph,
    });
    expect(res.nodeCount).toBe(526);
    expect(res.edgeCount).toBeGreaterThanOrEqual(526);
    expect(res.hubCount).toBeGreaterThanOrEqual(1);
    expect(res.buildMs).toBeLessThan(150);
  });

  test("rejects relative path traversal, resolves implicit sibling/child links, prioritizes exact paths, and trims @citekey punctuation", () => {
    const docs: KnowledgeDocument[] = [
      { path: "archive/harmony.md", title: "Overview", content: "Old harmony.", updatedAt: 1, tags: [] },
      { path: "overview.md", title: "Root Overview", content: "Root doc.", updatedAt: 2, tags: [] },
      { path: "protocols/harmony.md", title: "Current Harmony", content: "Current harmony.", updatedAt: 3, tags: [] },
      { path: "protocols/child/helper.md", title: "Helper Note", content: "Helper body.", updatedAt: 4, tags: [] },
      { path: "notes/secret.md", title: "Secret", content: "Should not link via traversal.", updatedAt: 5, tags: [] },
      {
        path: "protocols/scvi.md",
        title: "scVI",
        content: [
          "Sibling: [H](harmony.md)",
          "Child: [Helper](child/helper.MD)",
          "Exact path wins over earlier title: [[overview.md]]",
          "Traversal rejected: [Leak](../../../notes/secret.md) and [Mid](foo/../../../notes/secret.md)",
          "Punctuated cite: See @lopez2018. Also @lopez2018: confirmed.",
        ].join("\n"),
        updatedAt: 6,
        tags: [],
      },
    ];
    const lit: LiteratureRecord[] = [
      {
        id: "lopez2018", title: "scVI Paper", authors: "Lopez et al.", journal: "Nature Methods",
        year: 2018, doi: "10.1038/s41592-018-0229-2", verification: "verified",
        abstractZh: "", abstractEn: "", previewKind: "pdf", previewPath: "",
      },
    ];

    const res = buildKnowledgeGraphModel([], docs, lit, { includeTagLinks: false });
    const outgoing = res.data.edges.filter((e) => e.from === "protocols/scvi.md").map((e) => e.to).sort();
    expect(outgoing).toEqual([
      "lit:lopez2018",
      "overview.md",
      "protocols/child/helper.md",
      "protocols/harmony.md",
    ]);
    // Traversal links must never attach to notes/secret.md or wrong sibling archive/harmony.md
    expect(outgoing.includes("notes/secret.md")).toBe(false);
    expect(outgoing.includes("archive/harmony.md")).toBe(false);
  });

  test("handles empty vault, single node, cycle graph, orphan-only directories without hub inflation, and maxNodes graceful cap", () => {
    // Empty vault
    const empty = buildKnowledgeGraphModel([], [], []);
    expect(empty.nodeCount).toBe(0);
    expect(empty.visibleNodeCount).toBe(0);
    expect(empty.topHubId).toBeNull();
    expect(empty.truncated).toBe(false);

    // Single node
    const single = buildKnowledgeGraphModel([], [{ path: "solo.md", title: "Solo", content: "Alone", updatedAt: 1, tags: [] }]);
    expect(single.nodeCount).toBe(1);
    expect(single.orphanCount).toBe(1);
    expect(single.topHubId).toBe("solo.md");

    // Pure-orphan folder + real hub with includeDirectoryLinks: true
    const docs: KnowledgeDocument[] = [
      { path: "protocols/hub.md", title: "Real Hub", content: "Main hub", updatedAt: 1, tags: [] },
      { path: "protocols/c1.md", title: "C1", content: "[[protocols/hub]]", updatedAt: 2, tags: [] },
      { path: "protocols/c2.md", title: "C2", content: "[[protocols/hub]]", updatedAt: 3, tags: [] },
    ];
    for (let i = 0; i < 10; i += 1) {
      docs.push({ path: `inbox/orphan-${i}.md`, title: `Orphan ${i}`, content: "Unlinked", updatedAt: 10 + i, tags: [] });
    }
    const built = buildKnowledgeGraphModel([], docs, [], { includeDirectoryLinks: true, includeTagLinks: true });
    expect(built.topHubId).toBe("protocols/hub.md");
    expect(built.orphanCount).toBe(10);
    const orphan0 = built.data.nodes.find((n) => n.id === "inbox/orphan-0.md")!;
    expect(orphan0.data?.health).toBe("orphan");
    expect(orphan0.size).toBe(5.5);
    expect(orphan0.group).toBeUndefined();

    // Graceful maxNodes cap preserves focusNodeId and search matches without dangling edges
    const capped = buildKnowledgeGraphModel([], docs, [], {
      maxNodes: 5,
      focusNodeId: "inbox/orphan-9.md",
      searchQuery: "Orphan 8",
    });
    expect(capped.truncated).toBe(true);
    expect(capped.totalNodeCount).toBe(13);
    expect(capped.nodeCount).toBe(5);
    const cappedIds = new Set(capped.data.nodes.map((n) => n.id));
    expect(cappedIds.has("inbox/orphan-9.md")).toBe(true);
    expect(cappedIds.has("inbox/orphan-8.md")).toBe(true);
    expect(cappedIds.has("protocols/hub.md")).toBe(true);
    expect(capped.data.edges.every((e) => cappedIds.has(e.from) && cappedIds.has(e.to))).toBe(true);
  });

  test("KnowledgeScreen graph tab handles zero-match empty state, hidden detail card clearing, local-1 + quick orphan filter, and return to vault", async () => {
    const app = await open("../../../tests/harnesses/screens/knowledge/__harness__.tsx", {
      width: 1280,
      height: 800,
      platform: "macos",
    });

    await app.waitFor("id:knowledge-top-tabs");
    await app.waitFor("id:knowledge-doc-title");

    // Switch to full-width Graph tab
    await app.press("图谱");
    await app.waitFor("id:knowledge-graph-view");
    await app.waitFor("id:knowledge-graph-detail-card");
    expect(app.shows("id:knowledge-graph-empty-state")).toBe(false);

    // Search with zero matches hides detail card safely and shows empty state with reset button
    await app.type("id:knowledge-graph-search", "zzz-no-match-node-999");
    await app.waitFor("id:knowledge-graph-empty-state");
    expect(app.shows("id:knowledge-graph-detail-card")).toBe(false);
    await app.press("id:knowledge-graph-empty-reset");
    await app.waitFor("id:knowledge-graph-detail-card");
    expect(app.shows("id:knowledge-graph-empty-state")).toBe(false);

    // Switch to 1-hop local scope, then click quick orphan chip -> resets scope to global so orphan is visible (not empty)
    await app.press("id:knowledge-graph-scope-local-1");
    await app.press("id:knowledge-graph-orphan-chip");
    expect(app.shows("id:knowledge-graph-empty-state")).toBe(false);

    // Zoom controls do not throw
    await app.press("id:knowledge-graph-zoom-in");
    await app.press("id:knowledge-graph-zoom-out");
    await app.press("id:knowledge-graph-fit-btn");

    // Clear filter and click Open Note on detail card to return to Vault reading view
    await app.press("id:knowledge-graph-legend-clear");
    await app.waitFor("id:knowledge-graph-open-btn");
    await app.press("id:knowledge-graph-open-btn");
    await app.waitFor("id:knowledge-vault-tab-body");
    await app.waitFor("id:knowledge-doc-title");
  });

  test("defaults to active theme palette().graph dynamically when graphTokens option is omitted", () => {
    const prevPreset = droneThemePreset();
    const docs: KnowledgeDocument[] = [
      { path: "notes/a.md", title: "Hub A", content: "[[b]]", updatedAt: 1, tags: [] },
      { path: "notes/b.md", title: "Node B", content: "[[a]]", updatedAt: 2, tags: [] },
      { path: "notes/c.md", title: "Node C", content: "[[a]]", updatedAt: 3, tags: [] },
    ];
    try {
      setDroneThemePreset("warm-alabaster", { persist: false });
      const warmCluster = buildKnowledgeGraphModel([], docs, [], { colorMode: "cluster" });
      const warmHealth = buildKnowledgeGraphModel([], docs, [], { colorMode: "health" });
      expect(warmCluster.clusters[0]?.color).toBe(WARM_ALABASTER_PALETTE.graph.clusterPalette[0]);
      expect(warmHealth.data.nodes.find((n) => n.id === "notes/a.md")?.color).toBe(WARM_ALABASTER_PALETTE.graph.health.hub);

      setDroneThemePreset("light-glass", { persist: false });
      const glassCluster = buildKnowledgeGraphModel([], docs, [], { colorMode: "cluster" });
      const glassHealth = buildKnowledgeGraphModel([], docs, [], { colorMode: "health" });
      expect(glassCluster.clusters[0]?.color).toBe(LIGHT_GLASS_PALETTE.graph.clusterPalette[0]);
      expect(glassHealth.data.nodes.find((n) => n.id === "notes/a.md")?.color).toBe(LIGHT_GLASS_PALETTE.graph.health.hub);
    } finally {
      setDroneThemePreset(prevPreset, { persist: false });
    }
  });
});
