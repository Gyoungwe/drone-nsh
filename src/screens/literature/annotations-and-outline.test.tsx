import { Storage } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import { createMockFixtureDriver } from "../../../tests/mocks";
import { type LiteratureAnnotation } from "../../client";
import {
  ANNOTATION_COLORS,
  createPaperAnnotation,
  deletePaperAnnotation,
  loadPaperAnnotations,
  sortAnnotations,
  updatePaperAnnotation,
} from "./annotations";
import { buildContinuousReaderShellHtml, stitchContinuousPdfHtml } from "./LiteratureReaderView";
import { extractMountablePageHtml } from "./reader-pdf-perf";
import {
  buildScrollToPageJs,
  buildSetAnnotationsJs,
  computeAnnotationSortIndex,
  mergeSameLineRects,
  normalizeAnnotationRects,
  parseReaderBridgeMessage,
} from "./reader-webview-annotations";

describe("Item #646 Mount-Once continuous reader, Zotero 5-color annotations & persistence", () => {
  test("Mount-Once shell fixes H4 frame origin, embeds Zotero multiply overlay, and XSS-hardens annotations", () => {
    const shell = buildContinuousReaderShellHtml({
      totalPages: 14,
      pageDimensions: [{ page: 1, width: 612, height: 792 }],
      initialPage: 3,
      zoom: "fit",
      bridgeToken: "br_test_token_123",
    });
    expect(shell).toContain('data-drone-continuous="1"');
    expect(shell).toContain('http-equiv="Content-Security-Policy"');
    expect(shell).toContain("img-src data:; connect-src 'none'; object-src 'none'");
    expect(shell).toContain('<section id="page-1" data-page="1" class="drone-page-sec">');
    expect(shell).toContain('<section id="page-14" data-page="14" class="drone-page-sec">');
    expect(shell).toContain(".drone-page-frame{position:relative;");
    expect(shell).toContain(".drone-ann-layer{position:absolute;inset:0;pointer-events:none;}");
    expect(shell).not.toContain(".drone-ann-layer{position:absolute;inset:0;pointer-events:none;z-index:");
    expect(shell).toContain("mix-blend-mode:multiply");
    expect(shell).toContain("window.__droneReader");
    expect(shell).toContain("br_test_token_123");
    expect(shell).toContain("el.dataset.annId===annId");
    expect(shell).toContain("aspect-ratio:612/792");
    expect(shell).toContain("第 14 / 14 页");

    // P1-2 adversarial: bridgeToken authentication rejects missing/wrong token & plain text
    expect(parseReaderBridgeMessage({ type: "viewport", visiblePage: 4, token: "br_test_token_123" }, "br_test_token_123")).toEqual({
      type: "viewport", visiblePage: 4, windowStart: 2, windowEnd: 6,
    });
    expect(parseReaderBridgeMessage({ type: "viewport", visiblePage: 4 }, "br_test_token_123")).toBeNull();
    expect(parseReaderBridgeMessage({ type: "viewport", visiblePage: 4, token: "wrong" }, "br_test_token_123")).toBeNull();
    expect(parseReaderBridgeMessage("unauthenticated plain text", "br_test_token_123")).toBeNull();

    // P1-3 adversarial: extractMountablePageHtml strips external imgs, srcset, svg, foreignObject while keeping safe base64 PNG + spans
    const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const hostilePage = `<body><img src="${tinyPng}"><img src="https://evil.example/leak.png" srcset="https://evil.example/2x.png 2x"><video poster="https://evil.example/p.png"></video><svg><foreignObject><iframe src="https://evil.example"></iframe></foreignObject><animate attributeName="href" values="javascript:alert(1)"/></svg><span data-width="0.4">Safe text</span></body>`;
    const cleanedPage = extractMountablePageHtml(hostilePage);
    expect(cleanedPage).toContain(tinyPng);
    expect(cleanedPage).toContain("Safe text");
    expect(cleanedPage).not.toContain("evil.example");
    expect(cleanedPage).not.toContain("srcset=");
    expect(cleanedPage).not.toMatch(/<svg|<foreignObject|<video|<animate/i);

    // 5 Warm Alabaster academic colors including purple
    expect(ANNOTATION_COLORS).toEqual(["yellow", "green", "blue", "pink", "purple"]);

    // Same-line rect merging (|dy| < 0.006, gap < 0.008) + out-of-bounds clamping
    const merged = mergeSameLineRects([
      { x: 0.1, y: 0.2, w: 0.12, h: 0.02 },
      { x: 0.224, y: 0.201, w: 0.15, h: 0.02 }, // merges with first
      { x: 0.1, y: 0.25, w: 0.3, h: 0.02 }, // second line
    ]);
    expect(merged.length).toBe(2);
    expect(merged[0]!.x).toBe(0.1);
    expect(merged[0]!.w).toBeCloseTo(0.274, 3);
    expect(merged[1]!.y).toBe(0.25);

    const clamped = normalizeAnnotationRects([{ x: -0.2, y: 0.9, w: 1.5, h: 0.5 }]);
    expect(clamped[0]).toEqual({ x: 0, y: 0.9, w: 1, h: 0.1 });

    // Zotero sortIndex ordering
    expect(computeAnnotationSortIndex(3, [{ x: 0.115, y: 0.412, w: 0.2, h: 0.02 }])).toBe("00003|04120|01150");

    // XSS-safe setAnnotations injection
    const maliciousAnn: LiteratureAnnotation = {
      id: "ann-1",
      paperId: "lit-001",
      page: 10,
      kind: "highlight",
      color: "purple",
      rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
      sortIndex: "00010|02000|01000",
      quote: "Page 10 </script><img src=x onerror=alert(1)>",
      comment: "Check </script> safety",
      createdAt: 1,
      updatedAt: 1,
    };
    const js = buildSetAnnotationsJs([maliciousAnn]);
    expect(js).toContain("window.__droneReader");
    expect(js).not.toContain("</script>");
    expect(js).toContain("\\u003c/script\\u003e");

    // Scroll + pulse respects reduceMotion
    expect(buildScrollToPageJs(5, { pulseAnnotationId: "ann-1", reduceMotion: true })).toContain('"behavior":"instant"');
    expect(buildScrollToPageJs(5, { pulseAnnotationId: "ann-1", reduceMotion: false })).toContain('"behavior":"smooth"');

    // Bridge message parsing for viewport, selection_ready, area_ready, pin_ready, annotation_click
    expect(parseReaderBridgeMessage({ type: "viewport", visiblePage: 4, windowStart: 2, windowEnd: 6 })).toEqual({
      type: "viewport",
      visiblePage: 4,
      windowStart: 2,
      windowEnd: 6,
    });
    const selMsg = parseReaderBridgeMessage({
      type: "selection_ready",
      page: 2,
      quote: "thediagnostics",
      rects: [{ x: 0.1, y: 0.2, w: 0.1, h: 0.02 }, { x: 0.203, y: 0.2, w: 0.1, h: 0.02 }],
      anchor: { clientX: 120, clientY: 200 },
    });
    expect(selMsg?.type).toBe("selection_ready");
    if (selMsg?.type === "selection_ready") {
      expect(selMsg.quote).toBe("the diagnostics");
      expect(selMsg.rects.length).toBe(1);
    }
    expect(parseReaderBridgeMessage({ type: "area_ready", page: 3, rects: [{ x: 0.1, y: 0.2, w: 0.4, h: 0.3 }], anchor: { clientX: 50, clientY: 60 } })?.type).toBe("area_ready");
    expect(parseReaderBridgeMessage({ type: "pin_ready", page: 4, rects: [{ x: 0.5, y: 0.5, w: 0, h: 0 }], anchor: { clientX: 50, clientY: 60 } })?.type).toBe("pin_ready");
    expect(parseReaderBridgeMessage({ type: "annotation_click", id: "ann-1", page: 4, anchor: { clientX: 50, clientY: 60 } })?.type).toBe("annotation_click");

    // Legacy stitchContinuousPdfHtml still fixes H4 with .drone-page-frame{position:relative;}
    const stitched = stitchContinuousPdfHtml([{ page: 10, html: "<body><span>Hi</span></body>" }], "<head></head>", 10, [], 22);
    expect(stitched).toContain(".drone-page-frame{position:relative;}");
  });

  test("v2 annotations API (create/update/delete/exportToVault/pageMetrics) + orphan local migration", async () => {
    const client = createMockFixtureDriver({ streamChunkDelayMs: 1 });
    await client.connect();

    const metrics = await client.literature.pageMetrics!("lit-001");
    expect(metrics.pageCount).toBeGreaterThanOrEqual(1);
    expect(metrics.pages.length).toBe(metrics.pageCount);

    // Seed an orphan local annotation in Storage and verify loadPaperAnnotations migrates it once
    const orphanKey = "drone.literature.annotations.lit-001";
    await Storage.setItem(
      orphanKey,
      JSON.stringify([
        {
          id: "ann-local-legacy-1",
          paperId: "lit-001",
          page: 2,
          kind: "highlight",
          color: "purple",
          sortIndex: "00002|01000|01000",
          quote: "Legacy orphan highlight",
          note: "Preserved on upgrade",
          createdAt: 100,
          updatedAt: 100,
        },
      ]),
    );

    const loaded = await loadPaperAnnotations(client, "lit-001");
    expect(loaded.length).toBe(1);
    expect(loaded[0]!.quote).toBe("Legacy orphan highlight");
    expect(loaded[0]!.color).toBe("purple");
    expect(loaded[0]!.id.startsWith("ann-local-")).toBe(false);

    // Create area & note annotations and verify sortIndex order
    const areaAnn = await createPaperAnnotation(client, "lit-001", {
      page: 1,
      kind: "area",
      color: "green",
      rects: [{ x: 0.1, y: 0.3, w: 0.5, h: 0.25 }],
      quote: "",
      comment: "Figure 1A UMAP cluster",
    });
    expect(areaAnn.kind).toBe("area");
    expect(areaAnn.sortIndex).toBe("00001|03000|01000");

    const updated = await updatePaperAnnotation(client, "lit-001", areaAnn, {
      color: "pink",
      comment: "Updated Figure 1A",
    });
    expect(updated.color).toBe("pink");
    expect(updated.comment).toBe("Updated Figure 1A");

    const all = sortAnnotations(await client.literature.annotations!.list("lit-001"));
    expect(all.map((a) => a.page)).toEqual([1, 2]);

    const exported = await client.literature.annotations!.exportToVault("lit-001");
    expect(exported.path).toContain("lit-001");

    await deletePaperAnnotation(client, "lit-001", updated.id);
    expect((await client.literature.annotations!.list("lit-001")).length).toBe(1);
    client.disconnect();
  });

  test("unified continuous reader removes single/continuous & refined toggles, supports Zotero tools, filter & search", async () => {
    const app = await open("../../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    await app.press("id:lit-row-lit-001");
    await app.waitFor("id:lit-open-preview-btn");
    await app.press("id:lit-open-preview-btn");
    await app.waitFor("id:literature-reader-view");
    await app.waitFor("id:lazy-artifact-webview");

    // Verify Plan A & unified continuous mode: old toggles are completely removed
    expect(app.count("id:lit-reader-view-mode")).toBe(0);
    expect(app.count("id:pdf-scroll-mode-segmented")).toBe(0);
    expect(app.count("id:pdf-continuous-load-prev")).toBe(0);
    expect(app.count("id:pdf-continuous-load-next")).toBe(0);
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Verify Zotero annotation tool buttons exist
    await app.waitFor("id:pdf-tool-select");
    await app.waitFor("id:pdf-tool-area");
    await app.waitFor("id:pdf-tool-note");
    await app.press("id:pdf-tool-area");
    await app.press("id:pdf-tool-select");

    // Jump to page 10 via Outline (Mount-Once WebView stays 1)
    await app.press("id:lit-tab-outline");
    await app.waitFor("id:lit-reader-outline");
    await app.press("id:lit-outline-item-6");
    await app.waitUntil(() => app.value("id:pdf-page-input") === "10");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Open Annotations tab, add a bookmark, verify 5-color filter + search + export + delete
    await app.press("id:lit-tab-annotations");
    await app.waitFor("id:lit-annotations-bookmark-btn");
    await app.press("id:lit-annotations-bookmark-btn");
    await app.waitFor("id:lit-annotations-list");
    await app.waitUntil(() => app.texts().join("\n").includes("标注 (1)"));
    await app.waitFor("id:lit-annotations-color-filter");
    await app.waitFor("id:lit-ann-filter-purple");
    await app.waitFor("id:lit-annotations-search-input");

    // Filter by purple (0 items) -> shows empty search result; switch back to All -> 1 item
    await app.press("id:lit-ann-filter-purple");
    await app.waitFor("id:lit-annotations-empty");
    await app.press("id:lit-ann-filter-all");
    await app.waitFor("id:lit-annotations-list");

    // Export all annotations to Vault
    await app.press("id:lit-annotations-export-vault");
    await app.waitFor("id:lit-annotations-vault-banner");

    // Delete annotation -> count drops to 0
    await app.press("id:lit-annotations-list >> 删除 >> nth=0");
    await app.waitUntil(() => app.texts().join("\n").includes("标注 (0)"));
  });
});
