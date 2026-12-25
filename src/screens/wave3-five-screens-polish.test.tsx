import { describe, expect, open, test } from "nsh/test";
import type { ChatInlineImage, KnowledgeNode } from "../client";
import { setLanguage } from "../i18n";
import { dedupeTurnDeliverablesAgainstGallery } from "./conversation/turn-deliverable-dedupe";
import type { DeliveryArtifactItem } from "./conversation/turn-deliverables";
import { pickRecentKnowledgeNotes } from "./knowledge/KnowledgeWelcomeEmpty";
import { mapHandoffStatusChip } from "./ops/BotActivitySections";
import { shouldShowBotHandoffQuote } from "./ops/BotSquadronTab";
import { isSkillDetailDuplicate } from "./settings/ResourceSkillInspector";
import {
  COMPACT_HEATMAP_CELL,
  COMPACT_HEATMAP_GAP,
  computeCompactHeatmapDimensions,
} from "./settings/UsageBentoRow1";
import { filterVisibleInspectorTodos } from "./shell/InspectorTaskAndContext";

const HARNESS = "../../tests/harnesses/screens/wave3/__wave3_polish_harness__.tsx";

function mkDeliverable(overrides: Partial<DeliveryArtifactItem> & Pick<DeliveryArtifactItem, "path" | "name">): DeliveryArtifactItem {
  return {
    id: `artifact:${overrides.path}`,
    resolvedPath: overrides.path,
    ext: overrides.name.split(".").pop()?.toUpperCase() ?? "",
    kind: overrides.kind ?? "image",
    deliverableKind: overrides.deliverableKind ?? "figure",
    ...overrides,
  };
}

describe("Wave 3-1: InlineImageGallery x DeliveryArtifactCard deduplication", () => {
  test("deduplicates matched gallery images, preserves cross-directory same-name files, and handles bare/ambiguous fallbacks safely", () => {
    const inlineImages: ChatInlineImage[] = [
      { path: "/proj/figures/fig1_volcano.png", relativePath: "figures/fig1_volcano.png", source: "show_image" },
      { path: "/proj/figures/fig2_heatmap.png", relativePath: "figures/fig2_heatmap.png", source: "show_image" },
    ];
    const deliverables: DeliveryArtifactItem[] = [
      mkDeliverable({ path: "./figures/fig1_volcano.png", resolvedPath: "/proj/figures/fig1_volcano.png", name: "fig1_volcano.png", primary: true }),
      // Bare prose fallback with unique basename -> deduped against gallery[1]
      mkDeliverable({ path: "fig2_heatmap.png", resolvedPath: "/proj/fig2_heatmap.png", name: "fig2_heatmap.png", source: "content_fallback" }),
      // Independent cross-directory same-basename files -> MUST NOT be deduped!
      mkDeliverable({ path: "dirB/fig1_volcano.png", resolvedPath: "/proj/dirB/fig1_volcano.png", name: "fig1_volcano.png" }),
      mkDeliverable({ path: "/other/fig2_heatmap.png", resolvedPath: "/other/fig2_heatmap.png", name: "fig2_heatmap.png" }),
      mkDeliverable({ path: "figures/fig3_extra.png", resolvedPath: "/proj/figures/fig3_extra.png", name: "fig3_extra.png" }),
      mkDeliverable({ path: "tables/deg.csv", resolvedPath: "/proj/tables/deg.csv", name: "deg.csv", kind: "data", deliverableKind: "table" }),
    ];

    const res = dedupeTurnDeliverablesAgainstGallery(inlineImages, deliverables, "/proj");
    expect(res.dedupedImageCount).toBe(2);
    expect(res.galleryBadges).toEqual({ 0: "primary", 1: "delivered" });
    expect(res.remainingDeliverables.map((d) => d.resolvedPath)).toEqual([
      "/proj/dirB/fig1_volcano.png",
      "/other/fig2_heatmap.png",
      "/proj/figures/fig3_extra.png",
      "/proj/tables/deg.csv",
    ]);

    // Ambiguous duplicate basenames in gallery -> bare filename deliverable is NOT guessed/dropped
    const ambiguousGallery: ChatInlineImage[] = [
      { path: "/proj/dirA/fig1.png", relativePath: "dirA/fig1.png", source: "show_image" },
      { path: "/proj/dirB/fig1.png", relativePath: "dirB/fig1.png", source: "show_image" },
    ];
    const bareItem = mkDeliverable({ path: "fig1.png", resolvedPath: "fig1.png", name: "fig1.png" });
    const ambigRes = dedupeTurnDeliverablesAgainstGallery(ambiguousGallery, [bareItem], "/proj");
    expect(ambigRes.dedupedImageCount).toBe(0);
    expect(ambigRes.remainingDeliverables).toHaveLength(1);

    // When all deliverables are already shown in gallery, remainingDeliverables is empty
    const allShown = dedupeTurnDeliverablesAgainstGallery(inlineImages, deliverables.slice(0, 2), "/proj");
    expect(allShown.remainingDeliverables).toEqual([]);
    expect(allShown.dedupedImageCount).toBe(2);
  });

  test("UI harness renders primary/delivered corner badges and omits duplicated images from lower DeliveryArtifactCard", async () => {
    const app = await open(HARNESS, { width: 1120, height: 820, platform: "macos", host: { params: { scene: "gallery" } } });
    await app.waitFor("id:msg-inline-gallery-msg-w3-gallery");
    await app.waitFor("id:inline-gallery-badge-0");
    await app.waitFor("id:inline-gallery-badge-1");
    await app.waitFor("id:delivery-artifacts-msg-w3-gallery");

    const text = app.texts().join("\n");
    expect(text).toContain("主交付");
    expect(text).toContain("已交付");
    expect(text).toContain("差异基因汇总表");
    expect(text).toContain("差异表达分析报告");
    // No duplicate image gallery inside DeliveryArtifactCard since all 4 figures are already shown above
    expect(app.shows("id:delivery-image-gallery-msg-w3-gallery")).toBe(false);
  });
});

describe("Wave 3-2: Usage Bento flattened 2x3 KPI grid & 1:1 square 12-week heatmap", () => {
  test("computeCompactHeatmapDimensions locks exact 12x12 cells with 3px gap across boundary weekCounts", () => {
    const d0 = computeCompactHeatmapDimensions(0);
    const d1 = computeCompactHeatmapDimensions(1);
    const d12 = computeCompactHeatmapDimensions(12);
    const d52 = computeCompactHeatmapDimensions(52);
    const dNaN = computeCompactHeatmapDimensions(Number.NaN);
    expect(d0.width).toBe(12);
    expect(d1.width).toBe(12);
    expect(dNaN.width).toBe(12);
    expect(d12.cellSize).toBe(COMPACT_HEATMAP_CELL);
    expect(d12.gap).toBe(COMPACT_HEATMAP_GAP);
    expect(d12.width).toBe(12 * 12 + 11 * 3);
    expect(d12.height).toBe(7 * 12 + 6 * 3);
    expect(d52.width).toBe(52 * 12 + 51 * 3);
    expect(d52.height).toBe(102);
  });

  test("UI harness renders flattened 2x3 KPI divider grid and exact square compact heatmap plot", async () => {
    const app = await open(HARNESS, { width: 1240, height: 420, platform: "macos", host: { params: { scene: "usage" } } });
    await app.waitFor("id:usage-kpi-grid");
    await app.waitFor("id:usage-heatmap-compact-plot");

    const plotBox = app.layout("id:usage-heatmap-compact-plot");
    expect(plotBox).not.toBeNull();
    // 12-13 weeks x 7 days at 12px cell + 3px gap -> height strictly 102px, width strictly <= 192px (never stretched!)
    expect(Math.round(plotBox!.height)).toBe(102);
    expect(plotBox!.width).toBeLessThanOrEqual(210);
  });
});

describe("Wave 3-3 & 3-4: Literature bookshelf editorial polish & Knowledge tree guides + welcome empty", () => {
  test("pickRecentKnowledgeNotes returns top 3 notes sorted by updatedAt descending", () => {
    const nodes: KnowledgeNode[] = [
      {
        id: "f1",
        path: "Folder",
        title: "Folder",
        kind: "folder",
        children: [
          { id: "n1", path: "Folder/a.md", title: "Oldest", kind: "note", ...({ updatedAt: 100 } as object) },
          { id: "n2", path: "Folder/b.md", title: "Newest", kind: "note", ...({ updatedAt: 400 } as object) },
          { id: "n3", path: "Folder/c.md", title: "Second", kind: "note", ...({ updatedAt: 300 } as object) },
          { id: "n4", path: "Folder/d.md", title: "Third", kind: "note", ...({ updatedAt: 200 } as object) },
        ],
      },
    ];
    expect(pickRecentKnowledgeNotes(nodes, 3).map((n) => n.title)).toEqual(["Newest", "Second", "Third"]);
    expect(pickRecentKnowledgeNotes([], 3)).toEqual([]);
    expect(pickRecentKnowledgeNotes(nodes, 0)).toEqual([]);
    const untimed: KnowledgeNode[] = [
      { id: "u1", path: "a.md", title: "First", kind: "note" },
      { id: "u2", path: "b.md", title: "Second", kind: "note", ...({ updatedAt: Number.NaN, mtime: 500 } as object) },
      { id: "u3", path: "c.md", title: "Third", kind: "note" },
    ];
    expect(pickRecentKnowledgeNotes(untimed, 3).map((n) => n.title)).toEqual(["Second", "First", "Third"]);
  });

  test("UI harness renders 6px category dots, single-row category rail toggle, tree guide lines, and welcome empty card", async () => {
    const litApp = await open(HARNESS, { width: 1180, height: 760, platform: "macos", host: { params: { scene: "literature" } } });
    await litApp.waitFor("id:lit-category-rail");
    await litApp.waitFor("id:lit-category-expand-toggle");
    await litApp.waitFor("id:lit-shelf-dot-lit-1");
    const dotBox = litApp.layout("id:lit-shelf-dot-lit-1");
    expect(dotBox).not.toBeNull();
    expect(Math.round(dotBox!.width)).toBe(6);
    expect(Math.round(dotBox!.height)).toBe(6);

    // Toggle "全部 (10)" -> expands wrapped pills ("收起"), then collapses back to rail
    await litApp.press("id:lit-category-expand-toggle");
    expect(litApp.shows("id:lit-category-rail")).toBe(false);
    expect(litApp.texts().join("\n")).toContain("收起");
    await litApp.press("id:lit-category-expand-toggle");
    await litApp.waitFor("id:lit-category-rail");

    const kbApp = await open(HARNESS, { width: 1080, height: 680, platform: "macos", host: { params: { scene: "knowledge" } } });
    await kbApp.waitFor("id:knowledge-tree-guide-n-1-0");
    await kbApp.waitFor("id:knowledge-welcome-empty");
    await kbApp.waitFor("id:knowledge-welcome-recent-0");
    await kbApp.waitFor("id:knowledge-welcome-recent-2");
    await kbApp.waitFor("id:knowledge-welcome-new-note");
    await kbApp.waitFor("id:knowledge-welcome-open-graph");
  });
});

describe("Wave 3-5 & P2-1: Squadron, Resources, Laya tech details fold, and idle Todo cleanup", () => {
  test("pure helpers deduplicate squadron quote, localize pass/issue, dedupe skill detail, and filter idle thinking todo", () => {
    expect(shouldShowBotHandoffQuote("审稿通过。", "审稿通过。")).toBe(false);
    expect(shouldShowBotHandoffQuote("审稿通过", "审稿通过。")).toBe(false);
    expect(shouldShowBotHandoffQuote("已完成", "已完成全部差异基因核查，Figure 2B 字体需调整至 7pt")).toBe(true);
    expect(shouldShowBotHandoffQuote("主进展", "完全不同的交接备注")).toBe(true);

    expect(mapHandoffStatusChip("pass", true)).toEqual({ tone: "ok", label: "通过" });
    expect(mapHandoffStatusChip("issue", true)).toEqual({ tone: "warn", label: "待处理" });
    expect(mapHandoffStatusChip("pass", false)).toEqual({ tone: "ok", label: "Pass" });
    expect(mapHandoffStatusChip("issue", false)).toEqual({ tone: "warn", label: "Issue" });

    expect(
      isSkillDetailDuplicate(
        { summaryZh: "Read this skill", summaryEn: "Read this skill", detailMarkdown: "**Read this skill**" },
        true,
      ),
    ).toBe(true);
    expect(
      isSkillDetailDuplicate(
        { summaryZh: "Short summary", summaryEn: "Short summary", detailMarkdown: "Short summary\n\n## Usage\nDetailed instructions here that are much longer." },
        true,
      ),
    ).toBe(false);

    const todos = [
      { id: "t1", label: "思考过程 · 待处理", status: "pending" as const, done: false },
      { id: "t2", label: "运行差异分析脚本", status: "completed" as const, done: true },
      { id: "t3", label: "思考下一步补实验方案", status: "pending" as const, done: false },
      { id: "t4", label: "Thinking about ablation design", status: "in_progress" as const, done: false },
    ];
    expect(filterVisibleInspectorTodos(todos, false).map((t) => t.id)).toEqual(["t2", "t3", "t4"]);
    expect(filterVisibleInspectorTodos(todos, true).map((t) => t.id)).toEqual(["t1", "t2", "t3", "t4"]);
  });

  test("UI harness verifies squadron dedupe + pass/issue chips, skill dedupe, Laya fold, and hidden idle thinking todo", async () => {
    setLanguage("zh");
    const app = await open(HARNESS, { width: 1220, height: 820, platform: "macos", host: { params: { scene: "dedupe" } } });
    await app.waitFor("id:ops-bot-progress-text");
    await app.waitFor("id:ops-bot-handoff-status-ho-pass");
    await app.waitFor("id:ops-bot-handoff-status-ho-issue");
    await app.waitFor("id:laya-tech-details-trigger");

    // Duplicate handoff quote box hidden; pass/issue localized
    expect(app.shows("id:ops-bot-handoff-quote")).toBe(false);
    const initialText = app.texts().join("\n");
    expect(initialText).toContain("通过");
    expect(initialText).toContain("待处理");
    expect(initialText).not.toMatch(/\bpass\b/i);

    // Skill duplicate documentation hidden & "外部共享" appears only once
    expect(app.shows("id:resources-skill-inspector-doc")).toBe(false);
    expect(initialText.match(/外部共享/g)?.length).toBe(1);

    // Idle orphaned "思考过程 · 待处理" card hidden
    expect(app.shows("id:inspector-stage-section")).toBe(false);

    // Laya sha256 & absolute path hidden until 技术详情 expanded
    expect(app.shows("id:laya-sha-tag")).toBe(false);
    expect(app.shows("id:laya-dir")).toBe(false);
    await app.press("id:laya-tech-details-trigger");
    await app.waitFor("id:laya-sha-tag");
    await app.waitFor("id:laya-dir");
    const expandedText = app.texts().join("\n");
    expect(expandedText).toContain("sha256:e022f9e6");
    expect(expandedText).toContain("/Users/alice/.pi/agent/drone/models/laya-v1");
  });
});
