import { expect, test } from "nsh/test";
import type { ProcessTraceStep } from "../../client";
import { setLanguage } from "../../i18n";
import { isRawShellOrCodeLine, sanitizeAndDedupeSources, sourceLabel } from "./Sources";

test("isRawShellOrCodeLine filters residual bash commands and code fences while preserving research memory titles", () => {
  expect(isRawShellOrCodeLine("python3 scripts/run_scvi.py --epochs 200")).toBe(true);
  expect(isRawShellOrCodeLine("chmod +x run_pipeline.sh")).toBe(true);
  expect(isRawShellOrCodeLine("```bash\nls -la\n```")).toBe(true);
  expect(isRawShellOrCodeLine("$ git status")).toBe(true);
  expect(isRawShellOrCodeLine("#!/usr/bin/env bash")).toBe(true);

  expect(isRawShellOrCodeLine("scVI 潜空间基准参数（n_latent=30, gene_likelihood=nb）")).toBe(false);
  expect(isRawShellOrCodeLine("全局图表规范：主图 300 DPI 导出")).toBe(false);
  expect(isRawShellOrCodeLine("Harmony vs scVI batch correction benchmark")).toBe(false);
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
});
