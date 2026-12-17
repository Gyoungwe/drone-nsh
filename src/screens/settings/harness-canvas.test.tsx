import { describe, expect, open, test } from "nsh/test";
import {
  dropSlotIndex,
  frameKeyAt,
  isMissingProjectDirError,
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
    const text = app.texts().join("\n");
    expect(text).toContain("项目目录已不存在，已自动切回全局视图");
    expect(text).toContain("/Users/lab/drone-nsh-test");
    expect(text).not.toContain("ENOENT");
    expect(app.shows("id:harness-feedback-banner")).toBe(false);
    // Global layer stays fully editable; the project layer is read-only.
    expect(app.shows("id:harness-fragment-add")).toBe(true);
    await app.press("id:harness-flow-project");
    await app.waitFor("id:harness-readonly-hint");
  });

  test("rules reorder in the lane, mark the draft dirty and save in the new priority order", async () => {
    const app = await open(HARNESS, {
      width: 1200,
      height: 860,
      host: { params: { projectTrusted: true } },
    });
    await app.waitFor("id:harness-rule-lane");
    await app.press("id:harness-fragment-add");
    await app.type("id:harness-fragment-title-1", "可重复性");
    await app.type("id:harness-fragment-content-1", "固定随机种子");
    await app.waitFor("id:harness-dirty-badge");

    // Move the new rule above the existing one (same path the drag gesture commits through).
    await app.press("id:harness-fragment-up-1");
    await app.waitUntil(() => {
      const t = app.texts();
      // The editor lane renders after the built-in inventory, so compare the last occurrences.
      return t.lastIndexOf("可重复性") >= 0 && t.lastIndexOf("可重复性") < t.lastIndexOf("统计置信区间");
    });
    expect(app.shows("id:harness-fragment-down-0")).toBe(true);

    await app.press("id:harness-save-btn");
    await app.waitFor("id:harness-feedback-banner");
    await app.waitUntil(() => !app.shows("id:harness-dirty-badge"));
    // Saved order survives the refreshed snapshot.
    const t = app.texts();
    expect(t.lastIndexOf("可重复性")).toBeLessThan(t.lastIndexOf("统计置信区间"));
    // The inventory lists the saved override in the same order.
    expect(t.indexOf("可重复性")).toBeLessThan(t.indexOf("统计置信区间"));
  });
});
