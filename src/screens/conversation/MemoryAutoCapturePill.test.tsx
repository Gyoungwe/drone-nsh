import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/conversation/__memory_auto_capture_pill_harness__.tsx";

describe("Item #650 W3-A MemoryAutoCapturePill & TurnProposals", () => {
  test("single L1 memory pill supports lock toggle and zero-modal instant undo with fade-out", async () => {
    const app = await open(HARNESS, { width: 720, height: 320, platform: "macos", host: { params: { mode: "single-l1" } } });
    await app.waitFor("id:memory-pill-single");
    expect(app.texts("id:memory-pill-single").join(" ")).toContain("已记住：干实验默认跑 10.2.151.153");
    expect(app.shows("id:memory-pill-lock")).toBe(true);
    expect(app.shows("id:memory-pill-undo")).toBe(true);

    await app.press("id:memory-pill-lock");
    expect(app.texts("id:pill-harness-log").join("")).toContain("lock:act-1:true");

    await app.press("id:memory-pill-undo");
    await app.waitFor("id:memory-pill-undone-notice");
    expect(app.texts("id:memory-pill-undone-notice").join(" ")).toContain("已撤销（原记录已恢复）");
    expect(app.texts("id:pill-harness-log").join("")).toContain("undoMem:act-1:");

    await app.waitUntil(() => !app.shows("id:memory-pill-undone-notice"));
  });

  test("single L2 superseded memory pill displays archive notice without lock action", async () => {
    const app = await open(HARNESS, { width: 720, height: 320, platform: "macos", host: { params: { mode: "single-l2" } } });
    await app.waitFor("id:memory-pill-single");
    expect(app.texts("id:memory-pill-single").join(" ")).toContain("已更新偏好：图表字体默认 Arial 8pt（旧版已归档）");
    expect(app.shows("id:memory-pill-lock")).toBe(false);
    expect(app.shows("id:memory-pill-undo")).toBe(true);
  });

  test("multi-item (>=2) auto-collapses, expands inline list, and supports undo all", async () => {
    const app = await open(HARNESS, { width: 720, height: 360, platform: "macos", host: { params: { mode: "multi" } } });
    await app.waitFor("id:memory-pill-multi");
    expect(app.texts("id:memory-pill-multi").join(" ")).toContain("本轮已记住 2 条新偏好");
    expect(app.shows("id:memory-pill-expanded-list")).toBe(false);

    await app.press("id:memory-pill-expand");
    await app.waitFor("id:memory-pill-expanded-list");
    expect(app.shows("id:memory-pill-item-act-m1")).toBe(true);
    expect(app.shows("id:memory-pill-item-act-m2")).toBe(true);

    await app.press("id:memory-pill-undo-all");
    await app.waitFor("id:memory-pill-undone-notice");
    expect(app.texts("id:pill-harness-log").join("")).toContain("undoMem:act-m1:grp-1");
  });

  test("CONFLICT on undo shows inline error without hiding pill", async () => {
    const app = await open(HARNESS, { width: 720, height: 320, platform: "macos", host: { params: { mode: "conflict" } } });
    await app.waitFor("id:memory-pill-single");
    await app.press("id:memory-pill-undo");
    await app.waitFor("id:memory-pill-conflict-error");
    expect(app.texts("id:memory-pill-conflict-error").join(" ")).toContain("无法自动撤销");
    expect(app.shows("id:memory-pill-single")).toBe(true);
  });

  test("K1/K2 knowledge pills collapse to single line when >=2, expand for open/undo, and K3 renders single jump bar", async () => {
    const app = await open(HARNESS, { width: 720, height: 360, platform: "macos", host: { params: { mode: "knowledge" } } });
    await app.waitFor("id:memory-pill-multi");
    expect(app.texts("id:memory-pill-multi").join(" ")).toContain("本轮自动沉淀：2 篇知识");
    expect(app.shows("id:memory-pill-expanded-list")).toBe(false);

    await app.press("id:memory-pill-expand");
    await app.waitFor("id:knowledge-pill-kp-k1");
    expect(app.texts("id:knowledge-pill-kp-k1").join(" ")).toContain("已沉淀新笔记：《Nature 火山图绘制规范》");
    expect(app.texts("id:knowledge-pill-kp-k2").join(" ")).toContain("已向《DESeq2 批次校正》末尾追加");

    await app.press("id:knowledge-pill-open-kp-k1");
    expect(app.texts("id:pill-harness-log").join("")).toContain("openNote:Wiki/volcano.md");

    await app.press("id:knowledge-pill-undo-kp-k2");
    expect(app.texts("id:pill-harness-log").join("")).toContain("undoKnow:kp-k2:h2");
    await app.waitUntil(() => !app.shows("id:knowledge-pill-kp-k2"));

    const k3App = await open(HARNESS, { width: 720, height: 320, platform: "macos", host: { params: { mode: "k3" } } });
    await k3App.waitFor("id:turn-k3-review-jump-bar");
    expect(k3App.texts("id:turn-k3-review-jump-bar").join(" ")).toContain("知识库有 2 处正文改写待审");
    await k3App.press("id:turn-k3-review-jump-bar");
    expect(k3App.texts("id:pill-harness-log").join("")).toContain("reviewK3");
  });

  test("mixed memory + knowledge + K3 collapses into single 28px pill with inline K3 badge and unified undo-all", async () => {
    const app = await open(HARNESS, { width: 720, height: 360, platform: "macos", host: { params: { mode: "mixed-with-k3" } } });
    await app.waitFor("id:memory-pill-multi");
    expect(app.texts("id:memory-pill-multi").join(" ")).toContain("本轮自动沉淀：1 条记忆 · 2 篇知识");
    expect(app.shows("id:memory-pill-expanded-list")).toBe(false);
    expect(app.shows("id:turn-k3-review-jump-bar")).toBe(true);
    expect(app.texts("id:turn-k3-review-jump-bar").join(" ")).toContain("待审 2");

    await app.press("id:turn-k3-review-jump-bar");
    expect(app.texts("id:pill-harness-log").join("")).toContain("reviewK3");

    await app.press("id:memory-pill-expand");
    await app.waitFor("id:memory-pill-expanded-list");
    expect(app.shows("id:memory-pill-item-act-mix1")).toBe(true);
    expect(app.shows("id:knowledge-pill-kp-k1")).toBe(true);
    expect(app.shows("id:knowledge-pill-kp-k2")).toBe(true);

    await app.press("id:memory-pill-undo-all");
    await app.waitFor("id:memory-pill-undone-notice");
    const log = app.texts("id:pill-harness-log").join("");
    expect(log).toContain("undoMem:act-mix1:");
    expect(log).toContain("undoKnow:kp-k1:h1");
    expect(log).toContain("undoKnow:kp-k2:h2");
  });

  test("regression: ungrouped multi-memory undo-all undoes every entry and locked entries can be unlocked", async () => {
    const app = await open(HARNESS, { width: 720, height: 320, platform: "macos", host: { params: { mode: "multi-ungrouped" } } });
    await app.waitFor("id:memory-pill-multi");
    await app.press("id:memory-pill-undo-all");
    await app.waitFor("id:memory-pill-undone-notice");
    const log = app.texts("id:pill-harness-log").join("");
    expect(log).toContain("undoMem:act-u1:");
    expect(log).toContain("undoMem:act-u2:");

    const lockApp = await open(HARNESS, { width: 720, height: 320, platform: "macos", host: { params: { mode: "single-locked" } } });
    await lockApp.waitFor("id:memory-pill-lock");
    expect(lockApp.texts("id:memory-pill-lock").join("")).toContain("已加锁");
    await lockApp.press("id:memory-pill-lock");
    await lockApp.waitUntil(() => lockApp.texts("id:memory-pill-lock").join("").includes("加锁") && !lockApp.texts("id:memory-pill-lock").join("").includes("已加锁"));
    expect(lockApp.texts("id:pill-harness-log").join("")).toContain("lock:act-locked:false");
  });
});
