import { describe, expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import { compactNumber, diffPathLabel, diffValueLabel, domainLabel, humanizePaths } from "./harness-copy";
import {
  dropSlotIndex,
  frameKeyAt,
  isMissingProjectDirError,
  laneKeyAt,
  moveAliasTag,
  reorderFragments,
} from "./harness-canvas-helpers";

const HARNESS = "../../../tests/harnesses/screens/settings/__harness_editor_harness__.tsx";

const frag = (id: string) => ({ id, title: id, content: "ok", enabled: true });

describe("Item #544 round 3: Harness pipeline canvas", () => {
  test("missing project folder errors are recognised (ENOENT / ENOTDIR / code)", () => {
    expect(isMissingProjectDirError(new Error("ENOENT: no such file or directory, realpath '/x'"))).toBe(true);
    expect(isMissingProjectDirError("ENOTDIR: not a directory")).toBe(true);
    expect(isMissingProjectDirError({ code: "ENOENT", message: "gone" })).toBe(true);
    expect(isMissingProjectDirError(new Error("PROJECT_UNTRUSTED"))).toBe(false);
    expect(isMissingProjectDirError(null)).toBe(false);
  });

  test("overview copy speaks plain language instead of config paths", () => {
    setLanguage("zh");
    expect(diffPathLabel("deliveryStyle.verbosity")).toBe("回复风格 · 回复详略");
    expect(diffPathLabel("domainAliases.statistics")).toBe("领域路由 · 统计分析");
    expect(diffPathLabel("evaporation.budgetTokens")).toBe("长文压缩 · 单次对话上下文预算");
    expect(diffPathLabel("promptFragments")).toBe("科研规则");
    expect(diffValueLabel("deliveryStyle.verbosity", "concise")).toBe("简明");
    expect(diffValueLabel("deliveryStyle.includeEvidenceSummary", true)).toBe("开启");
    expect(diffValueLabel("promptFragments", [{ id: "a", title: "引用核查" }, { id: "b", title: "" }])).toBe("引用核查、b");
    expect(diffValueLabel("evaporation.budgetTokens", 48000)).toBe("48,000");
    expect(compactNumber(48000)).toBe("48k");
    expect(compactNumber(56500)).toBe("56.5k");
    expect(compactNumber(800)).toBe("800");
    expect(domainLabel("unknown-domain")).toBe("unknown-domain");
    expect(humanizePaths("evaporation.budgetTokens 已按安全上界校准")).toBe("长文压缩 · 单次对话上下文预算 已按安全上界校准");
  });

  test("rule reorder and drop-slot math follow the pointer midpoint rule", () => {
    const list = [frag("a"), frag("b"), frag("c")];
    expect(reorderFragments(list, 0, 2).map((f) => f.id)).toEqual(["b", "c", "a"]);
    expect(reorderFragments(list, 2, 0).map((f) => f.id)).toEqual(["c", "a", "b"]);
    expect(reorderFragments(list, 5, 0).map((f) => f.id)).toEqual(["a", "b", "c"]);

    const frames = [
      { y: 0, height: 30 },
      { y: 36, height: 30 },
      { y: 72, height: 30 },
    ];
    // Dragging row 0 below the middle of row 2 lands it last.
    expect(dropSlotIndex(frames, 0, 95)).toBe(2);
    // Dragging row 2 above row 0's midpoint lands it first.
    expect(dropSlotIndex(frames, 2, 5)).toBe(0);
    expect(dropSlotIndex(frames, 2, 40)).toBe(1);
  });

  test("routing keywords move between domains without duplicates", () => {
    const aliases = { bioinformatics: ["scRNA", "DESeq2"], statistics: ["ANOVA"] };
    const moved = moveAliasTag(aliases, "DESeq2", "bioinformatics", "statistics");
    expect(moved).toEqual({ bioinformatics: ["scRNA"], statistics: ["ANOVA", "DESeq2"] });
    expect(aliases.bioinformatics).toEqual(["scRNA", "DESeq2"]);
    const emptied = moveAliasTag({ a: ["x"] }, "x", "a", "b");
    expect(emptied).toEqual({ b: ["x"] });
    expect(moveAliasTag(aliases, "ANOVA", "statistics", "statistics")).toEqual(aliases);

    const frames = { a: { y: 0, height: 40 }, b: { y: 50, height: 40 } };
    expect(frameKeyAt(frames, 60)).toBe("b");
    expect(frameKeyAt(frames, 45)).toBe("a");
    expect(frameKeyAt({}, 10)).toBe(null);

    // Side-by-side lanes: hit test by both axes, else the nearest lane centre.
    const lanes = { bio: { x: 0, y: 0, width: 200, height: 300 }, stats: { x: 210, y: 0, width: 200, height: 300 } };
    expect(laneKeyAt(lanes, 250, 120)).toBe("stats");
    expect(laneKeyAt(lanes, 40, 290)).toBe("bio");
    expect(laneKeyAt(lanes, 405, 400)).toBe("stats");
    expect(laneKeyAt({}, 1, 1)).toBe(null);
  });

  test("ENOENT on the active project falls back to the global canvas with a quiet notice", async () => {
    const app = await open(HARNESS, {
      width: 1200,
      height: 860,
      host: { params: { projectCwd: "/Users/lab/drone-nsh-test", missingProjectDir: true } },
    });
    await app.waitFor("id:harness-missing-project-banner");
    await app.waitFor("id:harness-pipeline-canvas");
    await app.waitFor("id:harness-editor-pane");
    await app.waitFor("id:harness-builtin-rules");
    const text = app.texts().join("\n");
    expect(text).toContain("项目目录已不存在，已自动切回全局视图");
    expect(text).toContain("/Users/lab/drone-nsh-test");
    expect(text).not.toContain("ENOENT");
    expect(app.shows("id:harness-feedback-banner")).toBe(false);
    // Global layer stays fully editable; the project layer is read-only.
    expect(app.shows("id:harness-fragment-add")).toBe(true);
    await app.press("id:harness-scope-project");
    await app.waitFor("id:harness-readonly-hint");
  });

  test("rules reorder in the lane, mark the draft dirty and save in the new priority order", async () => {
    const app = await open(HARNESS, {
      width: 1200,
      height: 860,
      host: { params: { projectTrusted: true } },
    });
    await app.waitFor("id:harness-rule-lane");
    expect(app.shows("id:harness-fragment-drag-0")).toBe(true);
    await app.press("id:harness-fragment-add");
    await app.type("id:harness-fragment-title-1", "可重复性");
    await app.type("id:harness-fragment-content-1", "固定随机种子");
    await app.waitFor("id:harness-dirty-badge");

    // Move the new rule above the existing one (same path the drag gesture commits through).
    await app.press("id:harness-fragment-up-1");
    await app.waitUntil(() => {
      const t = app.texts();
      return t.indexOf("可重复性") >= 0 && t.indexOf("可重复性") < t.indexOf("统计置信区间");
    });
    await app.press("id:harness-fragment-row-0");
    await app.waitFor("id:harness-fragment-down-0");

    await app.press("id:harness-save-btn");
    await app.waitFor("id:harness-feedback-banner");
    await app.waitUntil(() => !app.shows("id:harness-dirty-badge"));
    // Saved order survives the refreshed snapshot.
    const t = app.texts();
    expect(t.indexOf("可重复性")).toBeLessThan(t.indexOf("统计置信区间"));
  });

  test("a custom keyword dragged onto another domain lane is rerouted there and saves", async () => {
    const app = await open(HARNESS, { width: 1300, height: 900, host: { params: { projectTrusted: true } } });
    await app.waitFor("id:harness-mod-domainAliases");
    await app.press("id:harness-mod-domainAliases");
    await app.waitFor("id:harness-alias-lane");
    await app.type("id:harness-alias-input-bioinformatics", "spatial-omics");
    await app.press("id:harness-alias-add-bioinformatics");
    await app.waitFor("id:harness-alias-drag-bioinformatics-spatial-omics");
    const from = app.layout("id:harness-alias-drag-bioinformatics-spatial-omics");
    const to = app.layout("id:harness-alias-domain-statistics");
    if (!from || !to) throw new Error("missing lane layout");
    await app.drag("id:harness-alias-drag-bioinformatics-spatial-omics", {
      x: Math.round(to.x + to.width / 2 - (from.x + from.width / 2)),
      y: Math.round(to.y + to.height / 2 - (from.y + from.height / 2)),
    });
    await app.waitFor("id:harness-alias-tag-statistics-spatial-omics");
    expect(app.shows("id:harness-alias-tag-bioinformatics-spatial-omics")).toBe(false);
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => !app.shows("id:harness-dirty-badge"));
    expect(app.shows("id:harness-alias-tag-statistics-spatial-omics")).toBe(true);
  });

  test("dragging a rule by its handle above another reorders the lane", async () => {
    const app = await open(HARNESS, { width: 1200, height: 860, host: { params: { projectTrusted: true } } });
    await app.waitFor("id:harness-rule-lane");
    await app.press("id:harness-fragment-add");
    await app.type("id:harness-fragment-title-1", "可重复性");
    await app.type("id:harness-fragment-content-1", "固定随机种子");
    await app.press("id:harness-fragment-row-1");
    const from = app.layout("id:harness-fragment-card-1");
    const to = app.layout("id:harness-fragment-card-0");
    if (!from || !to) throw new Error("missing rule layout");
    await app.drag("id:harness-fragment-drag-1", { x: 0, y: Math.round(to.y + 4 - (from.y + from.height / 2)) });
    await app.waitUntil(() => {
      const t = app.texts();
      return t.indexOf("可重复性") >= 0 && t.indexOf("可重复性") < t.indexOf("统计置信区间");
    });
  });
});
