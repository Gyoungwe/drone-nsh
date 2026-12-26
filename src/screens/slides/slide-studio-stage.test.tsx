import { describe, expect, open, test } from "nsh/test";
import { buildSandboxedHtmlPreview } from "../literature/reader-continuous-pdf";
import { fitSlideCanvasSize } from "./SlideCanvasStage";
import { selectThumbnailWindow } from "./use-slide-deck-state";

const HARNESS = "../../../tests/harnesses/screens/slides/__slide_studio_harness__.tsx";

describe("Slide Studio S4 three-pane workbench, lifecycle, notes & annotation loop", () => {
  test("buildSandboxedHtmlPreview supports fitCanvas and selectThumbnailWindow covers >24 slides", () => {
    const html = buildSandboxedHtmlPreview("<svg><rect width='10' height='10'/></svg>", true, { fitCanvas: true });
    expect(html).toContain("object-fit:contain");
    expect(html).toContain("align-items:center");

    const many = Array.from({ length: 40 }, (_, i) => ({
      index: i + 1,
      id: `slide_${i + 1}`,
      title: `Slide ${i + 1}`,
      stage: "final" as const,
      svgRelativePath: `svg_final/slide_${i + 1}.svg`,
      hasNote: false,
      updatedAt: 1,
    }));
    const win = selectThumbnailWindow(many, 35);
    expect(win.some((s) => s.index === 1)).toBe(true);
    expect(win.some((s) => s.index === 35)).toBe(true);
    expect(win.some((s) => s.index === 40)).toBe(true);

    // P2-1: exact 16:9 canvas fitting eliminates vertical letterbox whitespace across stage sizes
    const tallStage = fitSlideCanvasSize({ width: 800, height: 700 }, "16:9");
    expect(tallStage).toEqual({ width: 764, height: 430 });
    const shortStage = fitSlideCanvasSize({ width: 800, height: 360 }, "16:9");
    expect(shortStage).toEqual({ width: 576, height: 324 });
    const narrowStage = fitSlideCanvasSize({ width: 460, height: 600 }, "16:9");
    expect(narrowStage).toEqual({ width: 424, height: 239 });
    const fourByThree = fitSlideCanvasSize({ width: 800, height: 700 }, "4:3");
    expect(fourByThree).toEqual({ width: 764, height: 573 });
  });

  test("State C switches slides, preserves dirty notes on hot-refresh, flushes on switch, unmounts WebView & unwatches when hidden", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      host: { params: { mode: "stage", language: "zh" } },
    });
    await app.waitFor("id:slide-deck-open-deck-proj");
    await app.waitFor("id:slide-deck-cover-deck-proj");
    await app.press("id:slide-deck-open-deck-proj");
    await app.waitFor("id:slide-studio-workbench");
    await app.waitFor("id:slide-thumbnail-rail");
    await app.waitFor("id:slide-thumb-img-1");
    await app.waitFor("id:slide-canvas-webview");
    await app.waitFor("id:slide-studio-conversation");
    await app.wait(40);
    // P2-4: persisted comments hydrated via client.comments.list
    expect(app.texts().join("\n")).not.toContain("clist:0|");

    // Toggle SVG -> Review PNG -> back to SVG
    await app.press("id:slide-view-png-btn");
    await app.wait(30);
    await app.press("id:slide-view-svg-btn");
    await app.waitFor("id:slide-canvas-webview");

    // Toggle annotate mode & switch to region overlay
    await app.press("id:slide-annotate-toggle-btn");
    await app.waitFor("id:slide-annotate-mode-region");
    await app.press("id:slide-annotate-mode-region");
    await app.waitFor("id:slide-svg-region-overlay");

    // P2-3: edit speaker note without clicking Save; hot-refresh MUST NOT overwrite dirty note
    await app.press("id:slide-notes-toggle");
    await app.waitFor("id:slide-notes-input");
    await app.type("id:slide-notes-input", "未保存草稿");
    await app.press("id:harness-trigger-deck-update");
    await app.wait(50);
    expect(app.texts().join("\n")).toContain("封面已热更新");

    // Switching to slide 2 auto-flushes slide 1 dirty note!
    await app.press("id:slide-thumb-2");
    await app.waitFor("id:slide-thumb-indicator-2");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("saved-note:1:");
    expect(app.texts().join("\n")).toContain("未保存草稿");

    // P2-1 & P2-2: hiding Slide Studio unmounts WebView & calls unwatchDeck; re-activating re-watches
    await app.press("id:harness-toggle-active");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("unwatch:1");
    expect(app.shows("id:slide-canvas-webview")).toBe(false);

    await app.press("id:harness-toggle-active");
    await app.waitFor("id:slide-canvas-webview");
    expect(app.texts().join("\n")).toContain("watch:3|unwatch:1");
  });

  test("State C prevents out-of-order slide preview responses from overwriting newer selection", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      host: { params: { mode: "stage-race", language: "zh" } },
    });
    await app.waitFor("id:slide-deck-open-deck-proj");
    await app.press("id:slide-deck-open-deck-proj");
    await app.waitFor("id:slide-studio-workbench");

    await app.press("id:slide-thumb-2");
    await app.waitFor("id:slide-thumb-indicator-2");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("第二页结果备注");

    await app.press("id:harness-resolve-slow-slide1");
    await app.wait(40);
    const body = app.texts().join("\n");
    expect(body).toContain("第二页结果备注");
    expect(body).not.toContain("STALE_SLIDE_1");
  });
});
