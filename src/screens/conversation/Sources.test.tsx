import { expect, test } from "nsh/test";
import type { ProcessTraceStep } from "../../client";
import { setLanguage } from "../../i18n";
import { isRawShellOrCodeLine, sanitizeAndDedupeSources, sourceLabel } from "./Sources";

test("isRawShellOrCodeLine filters residual bash commands and code fences while preserving research memory titles", () => {
  expect(isRawShellOrCodeLine("python3 scripts/run_scvi.py --epochs 200")).toBe(true);
  expect(isRawShellOrCodeLine("python scripts/run_scvi.py --epochs 200")).toBe(true);
  expect(isRawShellOrCodeLine("chmod +x run_pipeline.sh")).toBe(true);
  expect(isRawShellOrCodeLine("export PATH=/usr/local/bin:$PATH")).toBe(true);
  expect(isRawShellOrCodeLine("git status")).toBe(true);
  expect(isRawShellOrCodeLine("docker run --rm alpine")).toBe(true);
  expect(isRawShellOrCodeLine("cat results/summary.tsv")).toBe(true);
  expect(isRawShellOrCodeLine("```bash\nls -la\n```")).toBe(true);
  expect(isRawShellOrCodeLine("$ git status")).toBe(true);
  expect(isRawShellOrCodeLine("#!/usr/bin/env bash")).toBe(true);

  expect(isRawShellOrCodeLine("scVI 潜空间基准参数（n_latent=30, gene_likelihood=nb）")).toBe(false);
  expect(isRawShellOrCodeLine("全局图表规范：主图 300 DPI 导出")).toBe(false);
  expect(isRawShellOrCodeLine("Harmony vs scVI batch correction benchmark")).toBe(false);
  expect(isRawShellOrCodeLine("Python environment setup for scVI")).toBe(false);
  expect(isRawShellOrCodeLine("Git workflow conventions for Drone")).toBe(false);
  expect(isRawShellOrCodeLine("Docker image registry mirror settings")).toBe(false);
  expect(isRawShellOrCodeLine("Conda environment activation rules")).toBe(false);
  expect(isRawShellOrCodeLine("Export figures at 300 DPI")).toBe(false);
  expect(isRawShellOrCodeLine("export figures at 300 dpi")).toBe(false);
  expect(isRawShellOrCodeLine("Cat genome assembly notes")).toBe(false);
  expect(isRawShellOrCodeLine("UV sterilization protocol")).toBe(false);
  expect(isRawShellOrCodeLine("SSH cluster tunnel policy")).toBe(false);
  expect(isRawShellOrCodeLine("Node runtime version policy")).toBe(false);
});

test("sanitizeAndDedupeSources deduplicates items and aligns sourceLabel count with rendered items", () => {
  setLanguage("zh");
  const step: ProcessTraceStep = {
    id: "step-1",
    kind: "memory",
    label: "召回记忆 4 条",
    status: "done",
    sourceCount: 4,
    sources: [
      { title: "scVI 潜空间基准参数（n_latent=30）", scope: "project" },
      { title: "scVI 潜空间基准参数（n_latent=30）", scope: "project" },
      { title: "python3 scripts/run_scvi.py --epochs 200", scope: "project" },
      { title: "肺肠轴多中心批次效应校正统一采用 Harmony + scVI", scope: "project" },
      { title: "全局图表规范：300 DPI 矢量导出", scope: "global" },
    ],
  };

  const clean = sanitizeAndDedupeSources(step.sources, step.kind);
  expect(clean).toHaveLength(3);
  expect(clean.map((s) => s.title)).toEqual([
    "scVI 潜空间基准参数（n_latent=30）",
    "肺肠轴多中心批次效应校正统一采用 Harmony + scVI",
    "全局图表规范：300 DPI 矢量导出",
  ]);
  expect(sourceLabel(step)).toBe("召回记忆 3 条");

  const allShellStep: ProcessTraceStep = {
    id: "step-2",
    kind: "memory",
    label: "召回记忆 2 条",
    status: "done",
    sourceCount: 2,
    sources: [
      { title: "python3 scripts/run_scvi.py", scope: "project" },
      { title: "chmod +x run.sh", scope: "project" },
    ],
  };
  expect(sanitizeAndDedupeSources(allShellStep.sources, allShellStep.kind)).toHaveLength(0);
  expect(sourceLabel(allShellStep)).toBe("召回记忆 0 条");
});
