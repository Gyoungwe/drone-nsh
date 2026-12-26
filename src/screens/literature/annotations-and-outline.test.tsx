import { createMockFixtureDriver } from "../../../tests/mocks";
import { describe, expect, open, test } from "nsh/test";
import { type LiteratureAnnotation } from "../../client";
import { buildAnnotationsScript, parseRefinedBlocks } from "./annotations";
import { computeContinuousWindow, stitchContinuousPdfHtml } from "./LiteratureReaderView";
import { INITIAL_LITERATURE } from "../../../tests/mocks/mock-fixtures";

describe("Literature continuous outline jump, annotations, and refined text mode (W4)", () => {
  test("computeContinuousWindow and stitchContinuousPdfHtml anchor #page-10 with badges and XSS-safe annotations", () => {
    // <= 12 pages loads full range
    expect(computeContinuousWindow(5, 10)).toEqual({
      start: 1,
      end: 10,
      hasPrev: false,
      hasNext: false,
    });
    // > 12 pages loads [max(1, target-2), min(total, target+5)]
    expect(computeContinuousWindow(10, 22)).toEqual({
      start: 8,
      end: 15,
      hasPrev: true,
      hasNext: true,
    });
    expect(computeContinuousWindow(1, 22)).toEqual({
      start: 1,
      end: 6,
      hasPrev: false,
      hasNext: true,
    });

    const pages = [8, 9, 10, 11].map((p) => ({
      page: p,
      html: `<!doctype html><html><head><meta charset="utf-8"></head><body><span>Page ${p} content</span></body></html>`,
    }));
    const maliciousAnn: LiteratureAnnotation = {
      id: "ann-1",
      paperId: "lit-001",
      page: 10,
      kind: "highlight",
      color: "yellow",
      sortIndex: "00010|000001",
      quote: "Page 10 </script><img src=x onerror=alert(1)>",
      createdAt: 1,
      updatedAt: 1,
    };
    const underlineAnn: LiteratureAnnotation = {
      id: "ann-2",
      paperId: "lit-001",
      page: 10,
      kind: "underline",
      color: "blue",
      sortIndex: "00010|000002",
      quote: "Page 10 content",
      createdAt: 2,
      updatedAt: 2,
    };

    const stitched = stitchContinuousPdfHtml(
      pages,
      pages[0]!.html,
      10,
      [maliciousAnn, underlineAnn],
      22,
    );
    expect(stitched).toContain('<section id="page-10" data-page="10">');
    expect(stitched).toContain("第 10 / 22 页");
    expect(stitched).toContain('document.getElementById("page-10")');
    expect(stitched).toContain('scrollIntoView({behavior:"instant",block:"start"})');
    expect(stitched).toContain("data-drone-ann");
    expect(stitched).not.toContain("innerHTML");
    expect(stitched).not.toContain("</script><img");
    expect(stitched).toContain("\\u003c/script\\u003e");

    const singleScript = buildAnnotationsScript([maliciousAnn, underlineAnn], 10);
    expect(singleScript).not.toContain("innerHTML");
    expect(singleScript).toContain("border-bottom:2px solid");

    // Refined blocks parser extracts structured headings & paragraphs
    const blocks = parseRefinedBlocks(
      "1. Introduction\n\nFirst academic paragraph.\n\n2.1 Statistical methods\n\nSecond paragraph.",
      undefined,
      INITIAL_LITERATURE[0]!,
      1,
    );
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "subheading", "paragraph"]);
  });

  test("mock driver persists listAnnotations, saveAnnotation, and deleteAnnotation", async () => {
    const client = createMockFixtureDriver({ streamChunkDelayMs: 1 });
    await client.connect();
    expect(await client.literature.listAnnotations!("lit-001")).toEqual([]);

    const saved = await client.literature.saveAnnotation!("lit-001", {
      page: 10,
      kind: "highlight",
      color: "green",
      quote: "Cross-batch harmonization",
      note: "Key finding",
    });
    expect(saved.page).toBe(10);
    expect(saved.color).toBe("green");

    const updated = await client.literature.saveAnnotation!("lit-001", {
      id: saved.id,
      page: 10,
      kind: "highlight",
      color: "green",
      quote: "Cross-batch harmonization",
      note: "Updated key finding",
    });
    expect(updated.id).toBe(saved.id);
    expect(updated.note).toBe("Updated key finding");

    const listed = await client.literature.listAnnotations!("lit-001");
    expect(listed.length).toBe(1);
    expect(listed[0]!.note).toBe("Updated key finding");

    await client.literature.deleteAnnotation!("lit-001", saved.id);
    expect(await client.literature.listAnnotations!("lit-001")).toEqual([]);
    client.disconnect();
  });

  test("continuous outline jump to p.10, original <-> refined text toggle, and annotation lifecycle", async () => {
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

    // 1. Switch to Continuous scroll mode and jump to page 10 via Outline
    await app.press("id:pdf-scroll-mode-continuous");
    await app.press("id:lit-tab-outline");
    await app.waitFor("id:lit-reader-outline");
    // Item 6 in mock outline is "4. Discussion & Limitations" on p.10
    await app.press("id:lit-outline-item-6");
    await app.waitUntil(() => app.value("id:pdf-page-input") === "10");

    // 2. Switch to Refined Text reading mode (精排文本) and verify clickable paragraphs
    await app.press("id:lit-view-mode-refined");
    await app.waitFor("id:lit-refined-view");
    await app.waitFor("id:lit-refined-font-size");
    await app.press("id:lit-refined-font-lg");
    expect(app.count("id:lazy-artifact-webview")).toBe(0);

    // Click first paragraph -> activates Quick Annotation Bar
    await app.waitFor("id:lit-refined-para-0");
    await app.press("id:lit-refined-para-0");
    await app.waitFor("id:lit-annotation-bar");

    // 3. Add a yellow highlight, a note, and a bookmark
    await app.press("id:lit-ann-hl-yellow");
    await app.press("id:lit-ann-note-toggle");
    await app.waitFor("id:lit-ann-note-input");
    await app.type("id:lit-ann-note-input", "Important discussion point");
    await app.press("id:lit-ann-note-save");
    await app.press("id:lit-ann-bookmark");

    // 4. Open Annotations tab (标注 (3)) and verify items, export to Vault, and delete
    await app.press("id:lit-tab-annotations");
    await app.waitFor("id:lit-annotations-list");
    await app.waitUntil(() => app.texts().join("\n").includes("标注 (3)"));
    expect(app.texts().join("\n")).toContain("Important discussion point");
    expect(app.texts().join("\n")).toContain("p.10");

    // Export all annotations to Knowledge Vault
    await app.press("id:lit-annotations-export-vault");
    await app.waitFor("id:lit-annotations-vault-banner");

    // Delete the first annotation -> count drops from 3 to 2
    await app.press("id:lit-annotations-list >> 删除 >> nth=0");
    await app.waitUntil(() => app.texts().join("\n").includes("标注 (2)"));

    // 5. Switch back to Original Layout (原排版) -> WebView mounts cleanly
    await app.press("id:lit-view-mode-original");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);
  });
});
