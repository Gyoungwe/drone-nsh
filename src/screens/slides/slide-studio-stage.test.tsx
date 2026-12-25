import { describe, expect, open, test } from "nsh/test";
import { buildSandboxedHtmlPreview } from "../literature/reader-continuous-pdf";

const HARNESS = "../../../tests/harnesses/screens/slides/__slide_studio_harness__.tsx";

describe("Slide Studio S4 three-pane workbench, race protection & annotation loop", () => {
  test("buildSandboxedHtmlPreview supports fitCanvas 16:9 centered SVG layout", () => {
    const html = buildSandboxedHtmlPreview("<svg><rect width='10' height='10'/></svg>", true, { fitCanvas: true });
    expect(html).toContain("object-fit:contain");
    expect(html).toContain("align-items:center");
  });

  test("State C switches slides, toggles SVG/PNG, saves notes, reuses ConversationScreen, and live-refreshes", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      host: { params: { mode: "stage", language: "zh" } },
    });
    await app.waitFor("id:slide-deck-open-deck-proj");
    await app.press("id:slide-deck-open-deck-proj");
    await app.waitFor("id:slide-studio-workbench");
    await app.waitFor("id:slide-thumbnail-rail");
    await app.waitFor("id:slide-canvas-webview");
    await app.waitFor("id:slide-studio-conversation");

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

    // Expand speaker notes drawer, edit & save
    await app.press("id:slide-notes-toggle");
    await app.waitFor("id:slide-notes-input");
    await app.type("id:slide-notes-input", "重点强调差异基因结果");
    await app.press("id:slide-notes-save-btn");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("saved-note:1:");

    // Switch to slide 2
    await app.press("id:slide-thumb-2");
    await app.waitFor("id:slide-thumb-indicator-2");

    // Trigger slide_deck_updated event and verify live refresh
    await app.press("id:harness-trigger-deck-update");
    await app.wait(50);
    expect(app.texts().join("\n")).toContain("封面已热更新");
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

    // Immediately jump to slide 2 while slide 1 preview is still pending
    await app.press("id:slide-thumb-2");
    await app.waitFor("id:slide-thumb-indicator-2");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("第二页结果备注");

    // Now resolve the stale slide 1 request: it must NOT overwrite slide 2's note!
    await app.press("id:harness-resolve-slow-slide1");
    await app.wait(40);
    const body = app.texts().join("\n");
    expect(body).toContain("第二页结果备注");
    expect(body).not.toContain("STALE_SLIDE_1");
  });
});
