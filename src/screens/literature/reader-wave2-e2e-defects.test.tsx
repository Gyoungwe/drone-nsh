import { describe, expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import { applyDroneTheme, setDroneThemePreset } from "../../theme";
import { createWebViewReadyController } from "./LazyArtifactWebView";
import {
  computeFrameZoomStyles,
  createContinuousPageRecycler,
  createScrollFallbackThrottle,
  resolveFrameWidthVar,
  rewriteTextLayerVwToFrameVar,
} from "./reader-continuous-helpers";
import { buildContinuousReaderShellHtml, stitchContinuousPdfHtml } from "./reader-continuous-pdf";

const HARNESS = "../../../tests/harnesses/screens/literature/__wave2_defects_harness__.tsx";

describe("Item #646 Wave 2 real-device macOS E2E defect regressions", () => {
  test("P0 #2(a): LazyArtifactWebView 120ms fallback never suppresses real onLoad onReady", () => {
    let readyCalls = 0;
    const ctrl = createWebViewReadyController(() => { readyCalls += 1; });

    // Cold WKWebView: fallback fires at 120ms, then real onLoad fires at 200ms
    ctrl.notifyFallback();
    expect(readyCalls).toBe(1);
    ctrl.notifyRealLoad();
    expect(readyCalls).toBe(2);
    // Duplicate onLoad on the same source does NOT fire again
    ctrl.notifyRealLoad();
    expect(readyCalls).toBe(2);

    // Reset on new HTML: if real onLoad fires first, fallback is suppressed
    ctrl.reset();
    ctrl.notifyRealLoad();
    ctrl.notifyFallback();
    expect(readyCalls).toBe(3);
  });

  test("P0 #3: Scroll handler recovers via timer fallback when requestAnimationFrame is paused", async () => {
    // Verify generated shell runtime embeds rAF + 80ms timer race and reader_ready emission
    const shell = buildContinuousReaderShellHtml({ totalPages: 10, initialPage: 1, zoom: "fit", bridgeToken: "tok_w2" });
    expect(shell).toContain('post({type:"reader_ready"})');
    expect(shell).toContain("scrollTimer=setTimeout(flushScroll,80)");
    expect(shell).toContain("if(rafId&&typeof cancelAnimationFrame===\"function\")cancelAnimationFrame(rafId)");
    expect(shell).toContain("rafId=0;scrollTimer=0;");

    // Behavioral test: mock requestAnimationFrame as a permanent no-op returning non-zero IDs
    let nextRafId = 100;
    const cancelledRafIds: number[] = [];
    const emittedPages: number[] = [];
    let currentVisible = 4;

    const throttle = createScrollFallbackThrottle({
      requestAnimationFrame: () => ++nextRafId,
      cancelAnimationFrame: (id) => { cancelledRafIds.push(id); },
      delayMs: 30,
      onFlush: () => { emittedPages.push(currentVisible); },
    });

    // First scroll while rAF never fires -> timer fallback fires & cancels stuck rAF
    throttle.trigger();
    expect(throttle.isPending()).toBe(true);
    await new Promise((r) => setTimeout(r, 60));
    expect(emittedPages).toEqual([4]);
    expect(cancelledRafIds).toEqual([101]);
    expect(throttle.isPending()).toBe(false);

    // Second scroll MUST NOT be deadlocked -> timer fallback fires cleanly again
    currentVisible = 7;
    throttle.trigger();
    await new Promise((r) => setTimeout(r, 60));
    expect(emittedPages).toEqual([4, 7]);
    expect(cancelledRafIds).toEqual([101, 102]);
  });

  test("P1 #4: setZoom sets distinct numeric frame widths without max-width transition, and rewrites vw font-size", () => {
    const shell = buildContinuousReaderShellHtml({ totalPages: 3, initialPage: 1, zoom: "fit" });
    expect(shell).not.toContain("transition:max-width");
    expect(shell).toContain("overflow-x:auto");
    expect(shell).toContain("new ResizeObserver(alignHydrated)");
    expect(shell).toContain('f.style.width="100%";f.style.maxWidth="820px";f.style.minWidth="0"');
    expect(shell).toContain('f.style.width=tp;f.style.minWidth=tp;f.style.maxWidth="none"');
    expect(shell).toContain('frame.style.setProperty("--drone-frame-w",w+"px")');
    expect(shell).toContain('font-size:calc($1 * var(--drone-frame-w, 820px) / 100)');

    // Verify exact frame geometry for fit vs 0.75 / 1 / 1.25 / 1.5
    expect(computeFrameZoomStyles("fit")).toEqual({ width: "100%", minWidth: "0", maxWidth: "820px", targetPx: 0 });
    for (const [preset, expectedPx, targetNum] of [
      ["0.75", "615px", 615],
      ["1", "820px", 820],
      ["1.25", "1025px", 1025],
      ["1.5", "1230px", 1230],
    ] as const) {
      expect(computeFrameZoomStyles(preset)).toEqual({
        width: expectedPx,
        minWidth: expectedPx,
        maxWidth: "none",
        targetPx: targetNum,
      });
      expect(resolveFrameWidthVar(0, targetNum)).toBe(expectedPx);
    }
    expect(resolveFrameWidthVar(910, 1230)).toBe("910px");

    // Verify vw -> --drone-frame-w rewrite on backend literature-pdf-columns.ts span markup
    const rewritten = rewriteTextLayerVwToFrameVar(
      '<span data-width="0.25" style="left:10%;top:20%;font-size:1.75vw">Sample</span>',
    );
    expect(rewritten).toContain("font-size:calc(1.75 * var(--drone-frame-w, 820px) / 100)");
    expect(rewritten).not.toContain("1.75vw");
  });

  test("P0 #1 & P0 #2(b): Same-paper pdfPage/lastPage updates keep scheduler alive; reader_ready re-syncs bridge & pages", async () => {
    const app = await open(HARNESS, { width: 1024, height: 760, platform: "macos" });
    await app.waitUntil(() => app.texts().includes("shell:ready"), { timeout: 1500 });

    // Early onReady fires before pdfPage arrives (simulating 120ms fallback before WKWebView finishes)
    await app.press("id:w2-early-ready");
    await app.wait(30);

    // Late pdfPage arrives (~200ms) + inspectedPaper lastPage update (~800ms) on the SAME paperId
    await app.press("id:w2-update-pdfpage");
    await app.wait(20);
    await app.press("id:w2-update-paper-lastpage");
    await app.wait(20);

    // Clear log, then send authenticated `reader_ready` -> MUST re-sync setZoom, setTool, setAnnotations, and mount p1
    await app.press("id:w2-clear-log");
    await app.press("id:w2-send-reader-ready");
    await app.waitUntil(() => {
      const log = app.texts().join("\n");
      return log.includes("setZoom(") && log.includes("setTool(") && log.includes("setAnnotations(") && log.includes("mountPage(1,");
    }, { timeout: 1500 });

    // Scheduler MUST still be alive after same-paper updates: jumping to p5 and p10 fetches & mounts them!
    await app.press("id:w2-jump-p5");
    await app.waitUntil(() => app.texts().join("\n").includes("mountPage(5,"), { timeout: 1500 });
    await app.press("id:w2-jump-p10");
    await app.waitUntil(() => app.texts().join("\n").includes("mountPage(10,"), { timeout: 1500 });
  });

  test("P1 #5 & P2 #6: AnnotationFloatingBar stays reactive while visible; toolbar labels compact & detail hides empty quote", async () => {
    const app = await open(HARNESS, { width: 1024, height: 760, platform: "macos" });
    await app.press("id:w2-mode-bar");

    // 1. Open as pin_ready (kind: "note") -> Save is disabled while note is empty
    await app.press("id:w2-bar-pin");
    await app.waitFor("id:lit-ann-note-save");
    let saveDisabledOnPin = false;
    try { await app.press("id:lit-ann-note-save"); } catch { saveDisabledOnPin = true; }
    expect(saveDisabledOnPin).toBe(true);
    expect(app.texts()).toContain("saved:0");

    // 2. While staying visible, switch to area_ready (kind: "area") -> mode updates & Save becomes enabled!
    await app.press("id:w2-bar-area");
    await app.waitUntil(() => app.texts().includes("框选") || app.texts().includes("Area"));
    await app.press("id:lit-ann-note-save");
    await app.waitUntil(() => app.texts().includes("saved:1"));

    // 3. Open highlight draft -> click 批注 toggle -> comment input box opens
    await app.press("id:w2-bar-highlight");
    await app.waitFor("id:lit-ann-note-toggle");
    expect(app.count("id:lit-ann-note-input")).toBe(0);
    await app.press("id:lit-ann-note-toggle");
    await app.waitFor("id:lit-ann-note-input");

    // 4. Open edit popover (yellow), switch to green while staying visible -> active indicator updates
    await app.press("id:w2-bar-edit-yellow");
    await app.waitFor("id:lit-annotation-edit-popover");
    await app.press("id:w2-bar-edit-green");
    await app.wait(20);
    expect(app.count("id:lit-ann-edit-color-green")).toBe(1);

    // P2 #6: Compact toolbar labels + LiteratureDetailPane empty-quote badge polish
    await app.press("id:w2-mode-td");
    await app.waitFor("id:lit-reader-toolbar");
    const tdTexts = app.texts().join("\n");
    expect(tdTexts).toContain("文本");
    expect(tdTexts).toContain("框选");
    expect(tdTexts).toContain("图钉");
    expect(tdTexts).toContain("⌘F");

    // Open annotations tab in LiteratureDetailPane
    await app.press("id:lit-body-tab-annotations");
    await app.waitFor("id:lit-detail-annotations-list");
    // Highlight has quote + kind badge; area & pin have empty/whitespace quote -> NO quote element, HAVE kind badge!
    expect(app.count("id:lit-detail-ann-kind-ann-hl")).toBe(1);
    expect(app.count("id:lit-detail-ann-quote-ann-hl")).toBe(1);
    expect(app.count("id:lit-detail-ann-kind-ann-area")).toBe(1);
    expect(app.count("id:lit-detail-ann-quote-ann-area")).toBe(0);
    expect(app.count("id:lit-detail-ann-kind-ann-pin")).toBe(1);
    expect(app.count("id:lit-detail-ann-quote-ann-pin")).toBe(0);
  });

  test("Round 2 #1 (P0) & #2 (P1): Hot-update effects track signals when handle starts null, and editingAnnotation derives live state", async () => {
    const app = await open(HARNESS, { width: 1024, height: 760, platform: "macos" });
    await app.waitUntil(() => app.texts().includes("shell:ready"), { timeout: 1500 });

    // Mount completed with webViewHandle === null; now fire onReady asynchronously
    await app.press("id:w2-early-ready");
    await app.wait(30);
    await app.press("id:w2-clear-log");
    await app.wait(10);

    // 1. Mutate zoom -> MUST inject setZoom("1.25")
    await app.press("id:w2-set-zoom-125");
    await app.waitUntil(() => app.texts().join("\n").includes('setZoom("1.25")'), { timeout: 1500 });

    // 2. Mutate annotationTool -> MUST inject setTool("area")
    await app.press("id:w2-set-tool-area");
    await app.waitUntil(() => app.texts().join("\n").includes('setTool("area")'), { timeout: 1500 });

    // 3. Add annotation -> MUST inject setAnnotations with "yellow"
    await app.press("id:w2-clear-log");
    await app.press("id:w2-add-ann");
    await app.waitUntil(() => {
      const log = app.texts().join("\n");
      return log.includes("setAnnotations(") && log.includes('"yellow"');
    }, { timeout: 1500 });

    // 4. Open edit popover for the annotation, then recolor to green:
    //    - editingAnnotation()?.color MUST immediately update to "green"
    //    - setAnnotations with "green" MUST be injected into webViewHandle
    await app.press("id:w2-click-first-ann");
    await app.waitFor("id:lit-annotation-edit-popover");
    expect(app.texts().some((t) => t.startsWith("editing:") && t.endsWith(":yellow"))).toBe(true);

    await app.press("id:w2-clear-log");
    await app.press("id:lit-ann-edit-color-green");
    await app.waitUntil(() => app.texts().some((t) => t.startsWith("editing:") && t.endsWith(":green")), { timeout: 1500 });
    await app.waitUntil(() => {
      const log = app.texts().join("\n");
      return log.includes("setAnnotations(") && log.includes('"green"');
    }, { timeout: 1500 });

    // 5. Delete the annotation directly from annotations (simulating sidebar delete):
    //    - editingAnnotation() MUST automatically become null (dismissing the floating bar)
    //    - setAnnotations([]) MUST be injected into webViewHandle
    await app.press("id:w2-clear-log");
    await app.press("id:w2-delete-first-ann");
    await app.waitUntil(() => app.texts().includes("editing:none:none"), { timeout: 1500 });
    expect(app.count("id:lit-annotation-edit-popover")).toBe(0);
    await app.waitUntil(() => app.texts().join("\n").includes("setAnnotations([])"), { timeout: 1500 });
  });

  test("Round 2 #3 (P1): .drone-page-sec uses contain:style without contain:layout so horizontal zoom overflow propagates", () => {
    const shell = buildContinuousReaderShellHtml({ totalPages: 3, initialPage: 1, zoom: "fit" });
    expect(shell).not.toContain("contain:layout");
    expect(shell).toContain(".drone-page-sec{margin:0 0 18px;contain:style;}");
  });

  test("Round 2 #4 (P2): Programmatic scrollToPage(p) recycles distant hydrated pages back to skeleton", () => {
    const shell = buildContinuousReaderShellHtml({ totalPages: 12, initialPage: 1, zoom: "fit", bridgeToken: "tok_r2" });
    expect(shell).toContain("guardUntil=Date.now()+350;lastReported=p;recycleDistant(p);");

    const recycler = createContinuousPageRecycler(12);
    recycler.mountPage(1);
    recycler.mountPage(10);
    expect(recycler.getPage(1)).toEqual({ page: 1, hydrated: true, content: "mounted" });
    expect(recycler.getPage(10)).toEqual({ page: 10, hydrated: true, content: "mounted" });

    // Programmatic jump to page 10 MUST recycle distant page 1 back to skeleton while keeping page 10 mounted
    recycler.scrollToPage(10);
    expect(recycler.getPage(1)).toEqual({ page: 1, hydrated: false, content: "skeleton" });
    expect(recycler.getPage(10)).toEqual({ page: 10, hydrated: true, content: "mounted" });
  });

  test("S3-C: Continuous PDF shell uses active theme colors (no hardcoded Warm Alabaster green) and localized English page badges", () => {
    try {
      setLanguage("en");
      setDroneThemePreset("light-glass");
      applyDroneTheme();
      const glassShell = buildContinuousReaderShellHtml({ totalPages: 3, initialPage: 1, zoom: "fit" });
      expect(glassShell).toContain("Page 1 / 3");
      expect(glassShell).not.toContain("第 1 / 3 页");
      expect(glassShell).not.toContain("rgba(47,102,85,0.12)");
      expect(glassShell).toContain("color-mix(in srgb, #A65438 12%, transparent)");

      const stitchedEn = stitchContinuousPdfHtml(["<p>One</p>"], "", 1, undefined, 3);
      expect(stitchedEn).toContain("Page 1 / 3");
      expect(stitchedEn).not.toContain("第 1 / 3 页");

      setLanguage("zh");
      setDroneThemePreset("warm-alabaster");
      applyDroneTheme();
      const warmShell = buildContinuousReaderShellHtml({ totalPages: 2, initialPage: 1, zoom: "fit" });
      expect(warmShell).toContain("第 1 / 2 页");
      expect(warmShell).toContain("color-mix(in srgb, #2F6655 12%, transparent)");
    } finally {
      setLanguage("zh");
      setDroneThemePreset("warm-alabaster");
      applyDroneTheme();
    }
  });

  test("S3-C: Pressing Escape dismisses the open annotation floating bar without swallowing input typing", async () => {
    const app = await open(HARNESS, { width: 1024, height: 760, platform: "macos" });
    await app.waitUntil(() => app.texts().includes("shell:ready"), { timeout: 1500 });
    await app.press("id:w2-add-ann");
    await app.press("id:w2-click-first-ann");
    await app.waitFor("id:lit-annotation-edit-popover");
    expect(app.texts().some((t) => t.startsWith("editing:") && t.endsWith(":yellow"))).toBe(true);

    // Typing inside the floating bar note input must work normally before Escape dismisses
    await app.waitFor("id:lit-ann-note-input");
    await app.type("id:lit-ann-note-input", "draft-note");
    expect(app.value("id:lit-ann-note-input")).toContain("draft-note");

    await app.keyboard.press("escape");
    await app.waitUntil(() => app.texts().includes("editing:none:none"), { timeout: 1500 });
    expect(app.count("id:lit-annotation-edit-popover")).toBe(0);
  });
});
