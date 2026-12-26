import { describe, expect, open, test } from "nsh/test";
import {
  computeViewportRenderWindow,
  ContinuousPageScheduler,
  parseWebViewMessage,
  PdfPageCache,
  repairPdfSelectionSpacing,
  resolveAdaptiveRailLayout,
} from "./reader-pdf-perf";
import { cleanLiteratureAbstract, cleanLiteratureTitle } from "./text-clean";

async function waitUntil(predicate: () => boolean, timeoutMs = 2000, intervalMs = 10): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error(`waitUntil timed out after ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

describe("Item #513 / #646 Literature Reader performance, scheduler, text cleaning & adaptive layout", () => {
  test("1. ContinuousPageScheduler enforces concurrency <= 2, distance priority, generation cancellation & LRU cache", async () => {
    expect(computeViewportRenderWindow(10, 30)).toEqual({ start: 8, end: 12 });
    expect(computeViewportRenderWindow(1, 30)).toEqual({ start: 1, end: 3 });
    expect(computeViewportRenderWindow(30, 30)).toEqual({ start: 28, end: 30 });

    const cache = new PdfPageCache();
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchedOrder: number[] = [];
    const mountedPages: number[] = [];

    const scheduler = new ContinuousPageScheduler({
      paperId: "sched-paper",
      totalPages: 20,
      cache,
      maxConcurrency: 2,
      radius: 2,
      fetchPage: async (_id, page) => {
        fetchedOrder.push(page);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 8));
        inFlight -= 1;
        return { html: `<body><span>Page ${page}</span></body>`, pages: 20 };
      },
      onPageReady: (page) => {
        mountedPages.push(page);
      },
    });

    scheduler.focusPage(5); // window 3..7, priority 5, 4, 6, 3, 7
    await waitUntil(() => mountedPages.length >= 5, 2000);
    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(fetchedOrder[0]).toBe(5);
    expect([...mountedPages].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7]);

    // Re-focusing page 5 triggers 0 new RPC calls (all served from cache/mounted)
    const callsBefore = fetchedOrder.length;
    scheduler.focusPage(5);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchedOrder.length).toBe(callsBefore);

    // Large jump (> 3 pages) increments generation and fetches new window around page 15
    scheduler.focusPage(15);
    await waitUntil(() => mountedPages.includes(15), 2000);
    expect(mountedPages).toContain(15);
    scheduler.dispose();

    // P1-1 regression: 2 slow in-flight requests hang while focusPage(20) jumps >3 pages;
    // releasing old slots MUST pump the new generation queue without deadlocking!
    const resolvers: Array<() => void> = [];
    const jumpMounted: number[] = [];
    const jumpScheduler = new ContinuousPageScheduler({
      paperId: "jump-deadlock-paper",
      totalPages: 30,
      cache: new PdfPageCache(),
      maxConcurrency: 2,
      radius: 2,
      fetchPage: async (_id, page) => {
        if (page <= 3) {
          await new Promise<void>((resolve) => { resolvers.push(resolve); });
        }
        return { html: `<body><span>Page ${page}</span></body>`, pages: 30 };
      },
      onPageReady: (page) => { jumpMounted.push(page); },
    });
    jumpScheduler.focusPage(1); // saturates concurrency = 2 with pages 1 and 2
    expect(resolvers.length).toBe(2);
    jumpScheduler.focusPage(20); // >3 page jump while activeCount === 2
    // Resolve both old-generation requests -> must drain and hydrate page 20!
    resolvers.splice(0).forEach((fn) => fn());
    await waitUntil(() => jumpMounted.includes(20), 2000);
    expect(jumpMounted).toContain(20);
    expect(jumpMounted).not.toContain(1);
    jumpScheduler.dispose();

    // Selection spacing repair & legacy WebView message parsing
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

  test("2. Cleans Figure 4 real title HTML tags and vertical-wrapped abstract fragments", () => {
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
    const paras = cleaned.split("\n\n");
    expect(paras.length).toBe(2);
    expect(paras[0]).not.toContain("\n");
    expect(paras[1]).toBe("These findings confirm relaxed purifying selection.");

    expect(cleanLiteratureTitle("Selection when x <alpha and beta> 0 and k <i and j> n")).toBe(
      "Selection when x <alpha and beta> 0 and k <i and j> n",
    );
    expect(cleanLiteratureAbstract("Significant at q <p and r> 0 &#xD800;end")).toBe(
      "Significant at q <p and r> 0 end",
    );
  });

  test("3. Adaptive rail auto-collapses on narrow container (<860px) and page flips keep status steady", async () => {
    expect(resolveAdaptiveRailLayout(780, 390).isWide).toBe(false);
    const medium = resolveAdaptiveRailLayout(900, 520);
    expect(medium.isWide).toBe(true);
    expect(900 - medium.clampedRailWidth).toBeGreaterThanOrEqual(420);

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

    await narrowApp.press("id:lit-reader-toggle-rail");
    await narrowApp.waitFor("id:lit-reader-tools-column");
    await narrowApp.press("id:lit-translate-sample-en");
    await narrowApp.press("id:lit-translate-submit-btn");
    await narrowApp.waitFor("id:lit-translate-result");
    await narrowApp.waitFor("id:lit-translate-result-text");

    await narrowApp.waitUntil(() => narrowApp.texts().includes("原排版已就绪"));
    await narrowApp.press("id:pdf-next");
    await narrowApp.waitUntil(() => narrowApp.value("id:pdf-page-input") === "2");
    expect(narrowApp.texts()).toContain("原排版已就绪");
    expect(narrowApp.texts()).not.toContain("正在挂载阅览器…");
    expect(narrowApp.count("id:lazy-artifact-webview")).toBe(1);
  });
});
