import { describe, expect, open, test } from "nsh/test";
import { INITIAL_LITERATURE } from "../../../tests/mocks/mock-fixtures";
import {
  computeViewportRenderWindow,
  fetchContinuousWindowPages,
  parseWebViewMessage,
  PdfPageCache,
  repairPdfSelectionSpacing,
  resolveAdaptiveRailLayout,
  sharedPdfPageCache,
} from "./reader-pdf-perf";
import { stitchContinuousPdfHtml } from "./reader-continuous-pdf";
import { buildStructuredRefinedBlocks } from "./refined-blocks";
import { cleanLiteratureAbstract, cleanLiteratureTitle } from "./text-clean";

describe("Item #513 Literature Reader performance, typography, wrapping & adaptive layout", () => {
  test("1. Continuous PDF viewport windowing (currentPage ± 2), page cache reuse, and selection spacing repair", async () => {
    // Strict ±2 active DOM window
    expect(computeViewportRenderWindow(10, 30)).toEqual({ start: 8, end: 12 });
    expect(computeViewportRenderWindow(1, 30)).toEqual({ start: 1, end: 3 });
    expect(computeViewportRenderWindow(30, 30)).toEqual({ start: 28, end: 30 });

    const pages = Array.from({ length: 10 }, (_, idx) => ({
      page: idx + 1,
      html: `<!doctype html><html><head><meta charset="utf-8"></head><body><p>Page ${idx + 1} content</p></body></html>`,
    }));
    const stitched = stitchContinuousPdfHtml(pages, pages[0]!.html, 5, [], 10);

    // Pages 3..7 (5 ± 2) start hydrated; distant pages (1, 2, 8, 9, 10) start dehydrated as placeholders
    expect(stitched).toContain('<section id="page-5" data-page="5">');
    expect(stitched).toMatch(/id="page-5"[^>]*>[\s\S]*?data-hydrated="1"/);
    expect(stitched).toMatch(/id="page-1"[^>]*>[\s\S]*?data-hydrated="0"[\s\S]*?drone-page-placeholder/);
    expect(stitched).toMatch(/id="page-10"[^>]*>[\s\S]*?data-hydrated="0"[\s\S]*?drone-page-placeholder/);
    expect(stitched).toContain("template class=\"drone-page-tpl\"");
    expect(stitched).toContain("requestAnimationFrame");
    expect(stitched).toContain('type:"page"');

    // Page cache avoids redundant IPC calls
    const cache = new PdfPageCache();
    cache.set("p1", 2, { html: "<p>cached</p>", pages: 10 });
    expect(cache.get("p1", 2)?.html).toBe("<p>cached</p>");

    sharedPdfPageCache.clearPaper("cache-test-paper");
    let rpcCalls = 0;
    const fetchPage = async (_id: string, p: number) => {
      rpcCalls += 1;
      return { html: `<p>page ${p}</p>`, pages: 10 };
    };
    await fetchContinuousWindowPages({
      paperId: "cache-test-paper",
      startPage: 1,
      endPage: 4,
      totalPages: 10,
      activePage: 1,
      activeHtml: "<p>page 1</p>",
      fetchPage,
      isStale: () => false,
    });
    expect(rpcCalls).toBe(3); // pages 2, 3, 4 fetched; page 1 already active
    await fetchContinuousWindowPages({
      paperId: "cache-test-paper",
      startPage: 1,
      endPage: 4,
      totalPages: 10,
      activePage: 2,
      activeHtml: "<p>page 2</p>",
      fetchPage,
      isStale: () => false,
    });
    expect(rpcCalls).toBe(3); // 0 new RPC calls: all served from cache

    // Selection spacing repair & WebView structured message parsing
    expect(repairPdfSelectionSpacing("thediagnostics.The evolu-\ntion ofBayesian")).toBe(
      "the diagnostics. The evolution of Bayesian",
    );
    expect(parseWebViewMessage(JSON.stringify({ type: "page", page: 7 }))).toEqual({
      type: "page",
      page: 7,
    });
    expect(parseWebViewMessage(JSON.stringify({ type: "selection", text: "thediagnostics,used" }))).toEqual({
      type: "selection",
      text: "the diagnostics, used",
    });
  });

  test("2 & 3. RefinedTextView structured blocks + smart fallback segmentation + inline figure extraction", () => {
    const paper = INITIAL_LITERATURE[0]!;
    const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    // Backend structured blocks preserved verbatim with all kinds
    const structured = buildStructuredRefinedBlocks({
      paper,
      page: 2,
      blocks: [
        { kind: "heading", level: 1, text: "2. Methods" },
        { kind: "paragraph", text: "We ran Bayesian MCMC sampling across 10M generations." },
        { kind: "code", text: "> beast -threads 8 alignment.xml" },
        { kind: "list", items: ["Burn-in 25%", "ESS > 200"] },
        { kind: "figure", src: tinyPng, label: "Figure 1", caption: "Posterior convergence trace." },
      ],
    });
    expect(structured.map((b) => b.kind)).toEqual(["heading", "paragraph", "code", "list", "figure"]);
    expect(structured[4]!.src).toBe(tinyPng);

    // Backend contract compatibility (`imageUrl` + `text`) and strict image URI allowlist
    const backendContract = buildStructuredRefinedBlocks({
      paper,
      page: 4,
      blocks: [
        { kind: "heading", level: 4, text: "3. Results" },
        { kind: "figure", imageUrl: tinyPng, text: "Fig. 2. Backend figure via imageUrl." },
        { kind: "figure", imageUrl: "javascript:alert(1)", text: "XSS figure" },
        { kind: "figure", src: "file:///etc/passwd", caption: "Local file figure" },
        { kind: "figure", src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=", caption: "SVG figure" },
      ],
    });
    expect(backendContract.map((b) => b.kind)).toEqual(["heading", "figure"]);
    expect(backendContract[0]!.level).toBe(3);
    expect(backendContract[1]!.src).toBe(tinyPng);
    expect(backendContract[1]!.caption).toBe("Fig. 2. Backend figure via imageUrl.");

    // Fallback plain text + HTML image smartly segments without flattening into a single brick
    const fallbackText = [
      "1. Introduction",
      "Mitogenome evolution varies substantially across insect orders.",
      "> mcmctree control.ctl",
      "• First key finding",
      "• Second key finding",
      "Figure 1. Phylogenetic tree showing elevated Ka/Ks ratios.",
    ].join("\n");
    const fallbackHtml = `<html><body><img src="${tinyPng}" /><p>${fallbackText}</p></body></html>`;
    const fallback = buildStructuredRefinedBlocks({
      paper,
      page: 3,
      text: fallbackText,
      html: fallbackHtml,
    });
    expect(fallback.map((b) => b.kind)).toEqual([
      "heading",
      "paragraph",
      "code",
      "list",
      "caption",
      "figure",
    ]);
    expect(fallback.find((b) => b.kind === "figure")?.src).toBe(tinyPng);
  });

  test("5. Cleans Figure 4 real title HTML tags and vertical-wrapped abstract fragments", () => {
    const dirtyTitle = "<i>fmd</i> / <i>fmd2/DHX16</i> regulates pre-mRNA splicing &amp; <sup>1</sup>H dynamics";
    expect(cleanLiteratureTitle(dirtyTitle)).toBe(
      "fmd / fmd2/DHX16 regulates pre-mRNA splicing & 1H dynamics",
    );

    const dirtyAbstract = [
      "<jats:p>Haplodiploidy accelerates mitogenome evolution in insects. Specifically, the",
      "<i>cytochrome",
      " c",
      " oxidase</i>",
      "subunit I gene exhibits elevated",
      "K",
      "a",
      "/",
      "K",
      "s",
      "ratios across hymenopteran lineages.</jats:p>",
      "",
      "<jats:p>These findings confirm relaxed purifying selection.</jats:p>",
    ].join("\n");

    const cleaned = cleanLiteratureAbstract(dirtyAbstract);
    expect(cleaned).not.toContain("<jats:");
    expect(cleaned).not.toContain("<i>");
    expect(cleaned).toContain("cytochrome c oxidase");
    expect(cleaned).toContain("Ka/Ks");
    // Genuine paragraph break preserved, zero stray single-word vertical lines
    const paras = cleaned.split("\n\n");
    expect(paras.length).toBe(2);
    expect(paras[0]).not.toContain("\n");
    expect(paras[1]).toBe("These findings confirm relaxed purifying selection.");

    // Preserve scientific inequalities and strip lone UTF-16 surrogates
    expect(cleanLiteratureTitle("Selection when x <alpha and beta> 0 and k <i and j> n")).toBe(
      "Selection when x <alpha and beta> 0 and k <i and j> n",
    );
    expect(cleanLiteratureAbstract("Significant at q <p and r> 0 &#xD800;end")).toBe(
      "Significant at q <p and r> 0 end",
    );
  });

  test("4 & 6. Adaptive rail auto-collapses on narrow container (<860px) and page flips keep status badge steady", async () => {
    // Pure layout clamping math
    expect(resolveAdaptiveRailLayout(780, 390).isWide).toBe(false);
    const medium = resolveAdaptiveRailLayout(900, 520);
    expect(medium.isWide).toBe(true);
    expect(900 - medium.clampedRailWidth).toBeGreaterThanOrEqual(420);

    // Narrow viewport (760px < 860px): rail auto-collapses by default so PDF gets full width
    const narrowApp = await open("../../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 760,
      height: 820,
      platform: "macos",
    });
    await narrowApp.waitFor("id:lit-detail-title");
    await narrowApp.press("id:lit-row-lit-001");
    await narrowApp.waitFor("id:lit-open-preview-btn");
    await narrowApp.press("id:lit-open-preview-btn");
    await narrowApp.waitFor("id:literature-reader-view");
    await narrowApp.waitFor("id:lazy-artifact-webview");
    expect(narrowApp.count("id:lit-reader-tools-column")).toBe(0);

    // User can toggle rail open on demand in narrow mode, and translate tab renders glossary terms without overflow
    await narrowApp.press("id:lit-reader-toggle-rail");
    await narrowApp.waitFor("id:lit-reader-tools-column");
    await narrowApp.press("id:lit-translate-sample-en");
    await narrowApp.press("id:lit-translate-submit-btn");
    await narrowApp.waitFor("id:lit-translate-result");
    await narrowApp.waitFor("id:lit-translate-result-text");

    // Flip page -> header status remains "原排版已就绪" without jumping back to loading
    await narrowApp.waitUntil(() => narrowApp.texts().includes("原排版已就绪"));
    await narrowApp.press("id:pdf-next");
    await narrowApp.waitUntil(() => narrowApp.value("id:pdf-page-input") === "2");
    expect(narrowApp.texts()).toContain("原排版已就绪");
    expect(narrowApp.texts()).not.toContain("正在挂载阅览器…");
    expect(narrowApp.count("id:lazy-artifact-webview")).toBe(1);
  });
});
