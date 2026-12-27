import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/settings/__skills_translate_harness__.tsx";

describe("Item #480: Translation & Summary model + Skills batch translation", () => {
  test("shows 翻译简介 (N), translates in 2 batches with live merge, hides button when done, and shows zh summary banner in preview", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 820,
      platform: "macos",
      host: { params: { mode: "batch-two", language: "zh" } },
    });

    await app.waitFor("id:skills-translate-btn");
    expect(app.texts().join("\n")).toContain("翻译简介 (3)");

    await app.press("id:skills-translate-btn");

    // All 3 skills translated across 2 batches; button auto-hides when done
    await app.waitUntil(() => !app.shows("id:skills-translate-btn") && !app.shows("id:skills-translate-progress"));
    await app.waitFor("id:settings-skills-notice");

    const texts = app.texts().join("\n");
    expect(texts).toContain("calls:2");
    expect(texts).toContain("使用 DESeq2 进行转录组差异表达分析。");
    expect(texts).toContain("单细胞 RNA-seq 质控与双细胞过滤。");
    expect(texts).toContain("蛋白质结构预测与 pLDDT 置信度评估。");
    expect(texts).toContain("已完成 3 条技能中文简介翻译并缓存");
    // Per-row usage chips were removed (#544 round 3); frequency lives in the usage heatmap.
    expect(texts).not.toContain("7 次");

    // Click a translated skill to verify inspector shows zh summary banner + original detailMarkdown
    await app.press("id:settings-skill-select-sk-1");
    await app.waitFor("id:resources-skill-inspector");
    await app.waitFor("id:resources-skill-inspector-summary");
    const previewTexts = app.texts().join("\n");
    expect(previewTexts).toContain("中文简介摘要");
    expect(previewTexts).toContain("使用 DESeq2 进行转录组差异表达分析。");
    expect(previewTexts).toContain("Original English SKILL.md guide for DESeq2 workflows.");
  });

  test("stops loop immediately and shows warning banner when backend returns an error", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 820,
      platform: "macos",
      host: { params: { mode: "error", language: "zh" } },
    });

    await app.waitFor("id:skills-translate-btn");
    await app.press("id:skills-translate-btn");

    await app.waitFor("id:settings-skills-notice");
    await app.waitFor("id:skills-translate-btn");

    const texts = app.texts().join("\n");
    expect(texts).toContain("calls:1");
    expect(texts).toContain("未配置翻译与轻量摘要模型");
  });

  test("clicking 停止 cleanly aborts subsequent batches while keeping completed translations", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 820,
      platform: "macos",
      host: { params: { mode: "stop", language: "zh" } },
    });

    await app.waitFor("id:skills-translate-btn");
    await app.press("id:skills-translate-btn");

    await app.waitFor("id:skills-translate-stop-btn");
    await app.press("id:skills-translate-stop-btn");

    // Wait for batch 1 to settle and return to idle with 2 remaining
    await app.waitFor("id:skills-translate-btn");
    const texts = app.texts().join("\n");
    expect(texts).toContain("calls:1");
    expect(texts).toContain("使用 DESeq2 进行转录组差异表达分析。");
    expect(texts).toContain("翻译简介 (2)");
    expect(texts).toContain("已停止翻译，已完成并缓存 1 条技能中文简介");
  });

  test("terminates cleanly without infinite loop if backend returns empty updatedSkills with non-zero remainingCount", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 820,
      platform: "macos",
      host: { params: { mode: "stalled", language: "zh" } },
    });

    await app.waitFor("id:skills-translate-btn");
    await app.press("id:skills-translate-btn");

    await app.waitUntil(() => app.texts().join("\n").includes("calls:1"));
    await app.waitFor("id:skills-translate-btn");
    expect(app.texts().join("\n")).toContain("calls:1");
  });

  test("Models & Providers page shows unified 翻译与轻量摘要模型 label and description", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 820,
      platform: "macos",
      host: { params: { mode: "models", language: "zh" } },
    });

    await app.waitFor("id:settings-tab-models");
    await app.waitUntil(() => app.texts().join("\n").includes("翻译与轻量摘要模型"));
    const texts = app.texts().join("\n");
    expect(texts).toContain("翻译与轻量摘要模型");
    expect(texts).toContain("同时用于文献划词翻译、技能/扩展英文简介翻译与记忆变更与冲突摘要，不影响主对话");
  });
});
