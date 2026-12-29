import { expect, test } from "nsh/test";
import { getPaletteForPreset, resetThemeStateForTests } from "../../theme";
import { resolveLoadBarColor } from "./InspectorComputeTab";
import { buildInspectorTabItems, INSPECTOR_ICON_TABS_MIN_WIDTH } from "./inspector-tabs";
import { projectEntityColor } from "../projects/project-helpers";
import { resolveProjectSwatchColor, resolveSessionTypeIcon } from "./sidebar-visuals";

test("resolveProjectSwatchColor maps projects deterministically to active botanical-mineral chartSeries without cold blue", () => {
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    resetThemeStateForTests(preset, 14);
    const p = getPaletteForPreset(preset);

    expect(resolveProjectSwatchColor("__daily__", true)).toBe(p.inkSubtle);

    const a1 = resolveProjectSwatchColor("/research/sc-rna", false);
    const a2 = resolveProjectSwatchColor("/research/sc-rna", false);
    expect(a1).toBe(a2);
    expect(a1).toBe(projectEntityColor({ id: "proj-sc-rna", cwd: "/research/sc-rna/", name: "Single-Cell" }));
    expect(p.chartSeries).toContain(a1);
    expect(a1).not.toBe("#2563EB");
    expect(a1).not.toBe("#007AFF");
  }
  resetThemeStateForTests();
});

test("resolveSessionTypeIcon assigns distinct semantic icons across conversation, literature, analysis, review, plan, swarm, and slides", () => {
  expect(resolveSessionTypeIcon({ botId: "bee", title: "肺腺癌差异表达讨论" })).toBe("message-square");
  expect(resolveSessionTypeIcon({ botId: "dragonfly", title: "单细胞综述整理" })).toBe("book-open");
  expect(resolveSessionTypeIcon({ botId: "bee", title: "Literature DOI audit" })).toBe("book-open");
  expect(resolveSessionTypeIcon({ botId: "beetle", title: "DESeq2 差异分析" })).toBe("dna");
  expect(resolveSessionTypeIcon({ botId: "mantis", title: "稿件审校" })).toBe("check-circle");
  expect(resolveSessionTypeIcon({ botId: "ant", title: "知识图谱同步" })).toBe("layers");
  expect(resolveSessionTypeIcon({ botId: "bee", title: "研究计划 v2" })).toBe("layers");
  expect(resolveSessionTypeIcon({ botId: "bee", title: "蜂群并行分析子代理" })).toBe("bot");
  expect(resolveSessionTypeIcon({ botId: "bee", title: "组会演示 Slide Deck" })).toBe("presentation");
});

test("buildInspectorTabItems omits icons at narrow 296px width and enables semantic icons once widened", () => {
  const narrow = buildInspectorTabItems({
    panelWidth: 296,
    swarmBadgeCount: 2,
    linkCount: 3,
    activeJobsCount: 1,
    ledgerBadgeCount: 5,
  });
  expect(narrow).toHaveLength(6);
  expect(narrow.every((tab) => tab.icon === undefined)).toBe(true);
  expect(narrow.find((t) => t.id === "swarm")?.count).toBe(2);
  expect(narrow.find((t) => t.id === "links")?.count).toBe(3);
  expect(narrow.find((t) => t.id === "compute")?.count).toBe(1);
  expect(narrow.find((t) => t.id === "ledger")?.count).toBe(5);

  const wide = buildInspectorTabItems({
    panelWidth: INSPECTOR_ICON_TABS_MIN_WIDTH,
    linkCount: 0,
    activeJobsCount: 0,
  });
  expect(wide.every((tab) => typeof tab.icon === "string" && tab.icon.length > 0)).toBe(true);
  expect(wide.find((t) => t.id === "links")?.count).toBeUndefined();
  expect(wide.find((t) => t.id === "compute")?.count).toBeUndefined();
});

test("resolveLoadBarColor stays calm at low load and escalates to accent, warn, and destructive at peaks", () => {
  resetThemeStateForTests("warm-alabaster", 14);
  const p = getPaletteForPreset("warm-alabaster");
  expect(resolveLoadBarColor(Number.NaN)).toBe(p.borderStrong);
  expect(resolveLoadBarColor(18)).toBe(p.inkMuted);
  expect(resolveLoadBarColor(55)).toBe(p.accent);
  expect(resolveLoadBarColor(80)).toBe(p.warn);
  expect(resolveLoadBarColor(95)).toBe(p.destructive);
  resetThemeStateForTests();
});
