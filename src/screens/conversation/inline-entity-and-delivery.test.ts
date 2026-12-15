import { expect, test } from "nsh/test";
import { TextView } from "nsh/base";
import { extractDeliveryArtifacts } from "./DeliveryArtifactCard";
import {
  extractInlineEntities,
  INLINE_ENTITY_EXTENSIONS,
  inlineEntityFromCustomNode,
} from "./InlineEntityChips";

test("extractInlineEntities parses [[Note]], [Author, Year], and workspace paths while ignoring fenced code", () => {
  const md = [
    "根据 [[DESeq2 批次效应]] 和 [[Library/Scripts/volcano.R|火山图脚本]] 的流程，",
    "并参考 [Wang et al., 2024] 与 [Smith & Jones, 2025] 的校正参数，",
    "已生成 results/volcano.png 与 scripts/run_deseq2.R，详见 [文档](https://example.com)。",
    "```r",
    "[[IgnoredInsideCode]] [Fake, 2024] ignored/path.R",
    "```",
  ].join("\n");

  const entities = extractInlineEntities(md);
  expect(entities.map((e) => `${e.kind}:${e.label}`)).toEqual([
    "note:DESeq2 批次效应",
    "script:火山图脚本",
    "paper:Wang et al., 2024",
    "paper:Smith & Jones, 2025",
    "file:volcano.png",
    "script:run_deseq2.R",
  ]);
});

test("INLINE_ENTITY_EXTENSIONS parse via native TextView.parse into custom nodes", () => {
  const doc = TextView.parse(
    "见 [[RNA 笔记]] 与 [Chen, 2025] 以及 results/summary.md。",
    { math: true, alerts: true, links: true },
    INLINE_ENTITY_EXTENSIONS,
  );
  expect(doc.blocks.length).toBeGreaterThan(0);

  const noteEntity = inlineEntityFromCustomNode({
    name: "wiki_note",
    text: "[[RNA 笔记]]",
    attributes: { "1": "RNA 笔记" },
  });
  expect(noteEntity?.kind).toBe("note");
  expect(noteEntity?.target).toBe("RNA 笔记");

  const paperEntity = inlineEntityFromCustomNode({
    name: "paper_cite",
    text: "[Chen, 2025]",
    attributes: { "1": "Chen, 2025" },
  });
  expect(paperEntity?.kind).toBe("paper");
  expect(paperEntity?.label).toBe("Chen, 2025");

  const pathEntity = inlineEntityFromCustomNode({
    name: "workspace_path",
    text: "results/summary.md",
    attributes: { "1": "results/summary.md" },
  });
  expect(pathEntity?.kind).toBe("file");
  expect(pathEntity?.target).toBe("results/summary.md");
});

test("extractDeliveryArtifacts classifies reports, scripts, figures, and data tables with cwd resolution", () => {
  const artifacts = extractDeliveryArtifacts(
    {
      role: "assistant",
      content: [
        "本次分析已产出以下交付物：",
        "- 分析报告：reports/deg_report.md",
        "- 绘图脚本：scripts/volcano.R",
        "- 火山图：figures/volcano.png",
        "- 显著基因表：tables/deg_results.tsv",
        "- 重复引用：reports/deg_report.md",
      ].join("\n"),
    },
    "/research/project-a",
  );

  expect(artifacts.map((a) => `${a.kind}:${a.name}:${a.ext}`)).toEqual([
    "report:deg_report.md:MD",
    "script:volcano.R:R",
    "image:volcano.png:PNG",
    "data:deg_results.tsv:TSV",
  ]);
  expect(artifacts[0]!.resolvedPath).toBe("/research/project-a/reports/deg_report.md");

  // User messages do not emit delivery cards
  expect(
    extractDeliveryArtifacts({ role: "user", content: "请看 reports/deg_report.md" }),
  ).toEqual([]);
});
