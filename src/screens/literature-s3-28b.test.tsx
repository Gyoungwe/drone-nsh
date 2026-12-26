import { describe, expect, open, test } from "nsh/test";
import {
  formatBibTeX,
  formatBibTeXBatch,
  formatImportError,
  formatRIS,
  formatRISBatch,
  normalizeCitations,
  normalizeTerms,
} from "./literature/bibtex";
import { buildHighlightScript, decoratePreviewHtml } from "./literature/LazyArtifactWebView";
import { stitchContinuousPdfHtml } from "./literature/LiteratureReaderView";
import { pickerPaths } from "./literature/LiteratureScreen";
import { createMockFixtureDriver } from "../../tests/mocks/mock-driver";
import { INITIAL_LITERATURE } from "../../tests/mocks/mock-fixtures";

describe("S3-28b LiteratureScreen comprehensive redesign", () => {
  test("formatImportError maps host error codes to precise Chinese guidance without swallowing details", () => {
    const perm = formatImportError(Object.assign(new Error("EPERM: /Users/test/Downloads/a.pdf"), { code: "PERMISSION_DENIED" }), true);
    expect(perm.summary).toContain("系统设置 → 隐私与安全性 → 文件与文件夹");
    expect(perm.detail).toContain("PERMISSION_DENIED");

    const large = formatImportError(Object.assign(new Error("exceeds 128 MiB"), { code: "IMPORT_FILE_TOO_LARGE" }), true);
    expect(large.summary).toContain("128 MiB");
    expect(large.detail).toContain("IMPORT_FILE_TOO_LARGE");

    const missing = formatImportError(Object.assign(new Error("missing file"), { code: "FILE_NOT_FOUND" }), true);
    expect(missing.summary).toContain("找不到");
    expect(missing.detail).toContain("FILE_NOT_FOUND");

    const parse = formatImportError(Object.assign(new Error("corrupt pdf"), { code: "PDF_PARSE_FAILED" }), true);
    expect(parse.summary).toContain("PDF 内容解析失败");
    expect(parse.detail).toContain("PDF_PARSE_FAILED");

    const oldHost = formatImportError(Object.assign(new Error("no method"), { code: "METHOD_NOT_FOUND" }), true);
    expect(oldHost.summary).toContain("后台宿主版本较旧");
    expect(oldHost.detail).toContain("METHOD_NOT_FOUND");

    const unknown = formatImportError(new Error("Unexpected SQLITE_BUSY"), true);
    expect(unknown.detail).toContain("SQLITE_BUSY");
  });

  test("BibTeX & RIS formatters and citation/term normalizers produce valid academic output", () => {
    const first = INITIAL_LITERATURE[0]!;
    const bib = formatBibTeX(first);
    expect(bib).toContain("@article{");
    expect(bib).toContain(`title = {${first.title}}`);
    expect(bib).toContain(`doi = {${first.doi}}`);
    expect(formatBibTeXBatch(INITIAL_LITERATURE)).toContain("10.1038/s41579-023-00874-1");

    const ris = formatRIS(first);
    expect(ris).toContain("TY  - JOUR");
    expect(ris).toContain(`DO  - ${first.doi}`);
    expect(ris).toContain("ER  - ");
    expect(formatRISBatch(INITIAL_LITERATURE)).toContain("Nature Methods");

    const cites = normalizeCitations(["p.3 · Methods", { page: 7, label: "p.7 · Results", snippet: "iLISI" }]);
    expect(cites.length).toBe(2);
    expect(cites[0]?.page).toBe(3);
    expect(cites[1]?.page).toBe(7);

    const terms = normalizeTerms([
      { source: "harmonization", target: "跨批次整合" },
      { term: "iLISI", translation: "整合局部逆辛普森指数" },
      { term: "pseudo-bulk", meaning: "伪批量聚合分析" },
    ]);
    expect(terms.length).toBe(3);
    expect(terms[1]?.source).toBe("iLISI");
    expect(terms[2]).toEqual({ source: "pseudo-bulk", target: "伪批量聚合分析" });

    // BibTeX & RIS special character & newline escaping
    const tricky = {
      ...first,
      title: "100% RNA & DNA_seq #1 $test$\nNextLine {brace}",
      journal: "J & A % Bio",
      abstractEn: "Line 1\nLine 2",
    };
    const trickyBib = formatBibTeX(tricky);
    expect(trickyBib).toContain("100\\% RNA \\& DNA\\_seq \\#1 \\$test\\$ NextLine \\{brace\\}");
    expect(trickyBib).not.toContain("\nNextLine");
    const trickyRis = formatRIS(tricky);
    expect(trickyRis).toContain("TI  - 100% RNA & DNA_seq #1 $test$ NextLine {brace}");
    expect(trickyRis).toContain("AB  - Line 1 Line 2");
  });

  test("security & cross-repo contract regressions: XSS-safe highlight, real-host continuous stitching, Windows picker, and Vault/Ask payloads", async () => {
    // 1. Highlight script never uses innerHTML and neutralizes </script> breakout
    const script = buildHighlightScript("</script><img src=x onerror=alert(1)>");
    expect(script).not.toContain("innerHTML");
    expect(script).not.toContain("</script><img");
    expect(script).toContain("\\u003c/script\\u003e");

    // 2. Real-host headless PDF HTML stitches cleanly with per-page relative sections
    const hostPage1 =
      '<!doctype html><meta charset="utf-8"><style>body{position:relative}span{position:absolute}</style><img src="data:image/jpeg;base64,AAA"><span data-width="0.5">P1</span><script>function align(){}</script>';
    const hostPage2 =
      '<!doctype html><meta charset="utf-8"><style>body{position:relative}span{position:absolute}</style><img src="data:image/jpeg;base64,BBB"><span data-width="0.5">P2</span><script>function align(){}</script>';
    const stitched = stitchContinuousPdfHtml([hostPage1, hostPage2], hostPage1);
    expect(stitched).toContain('.drone-page-frame{position:relative;}');
    expect(stitched).toContain('<section id="page-1" data-page="1">');
    expect(stitched).toContain('<section id="page-2" data-page="2">');
    expect(stitched).not.toContain('<section id="page-1" data-page="1"><!doctype');

    // 3. pickerPaths accepts Windows absolute drive paths while rejecting traversal/NUL
    expect(pickerPaths('["C:\\\\Users\\\\alice\\\\paper.pdf"]')).toEqual(["C:\\Users\\alice\\paper.pdf"]);

    // 4. Mock driver enforces canonical S3-28a saveExcerptToVault payload shape (quote/translation/qaSummary)
    const driver = createMockFixtureDriver({ streamChunkDelayMs: 1 });
    await driver.connect();
    const saved = await driver.literature.saveExcerptToVault!("lit-001", {
      title: "Test Note",
      quote: "Batch effect removal",
      translation: "批次效应校正",
      page: 2,
      tags: ["scRNA-seq"],
    });
    expect(saved.path).toBe("Literature/lit-001-notes.md");

    let emptyErrCode: string | undefined;
    try {
      await driver.literature.saveExcerptToVault!("lit-001", { page: 1 });
    } catch (err) {
      emptyErrCode = (err as { code?: string }).code;
    }
    expect(emptyErrCode).toBe("INVALID_ARGS");
    driver.disconnect();
  });

  test("red-team XSS & injection hardening: highlight script, continuous HTML stitching, BibTeX/RIS & path boundaries", () => {
    // Attack Vector 1: </script>, HTML comments, U+2028/U+2029, quotes/backticks, regex metacharacters & quantifiers
    const vectors = [
      "</script><img src=x onerror=alert(1)>",
      "foo\u2028bar\u2029baz",
      "<!-- comment --> `backtick` 'single' \"double\"",
      "(a+)+$",
      "a{5,2} \\cite{foo}",
    ];
    for (const v of vectors) {
      const s = buildHighlightScript(v);
      expect(s).not.toContain("innerHTML");
      expect(s.slice(8, -9)).not.toContain("</script");
      expect(s.slice(8, -9)).not.toContain("<!--");
      expect(s.slice(8, -9)).not.toContain("-->");
      expect(s).not.toContain("\u2028");
      expect(s).not.toContain("\u2029");
    }
    // Verify `{` and `}` are escaped in the highlight regex builder so `a{5,2}` cannot throw SyntaxError
    const braceScript = buildHighlightScript("a{5,2}");
    expect(braceScript).toContain("[.*+?^${}()|[\\]\\\\]");
    expect(braceScript).toContain("data-drone-hl");
    expect(braceScript).toContain("op.normalize()");

    // Attack Vector 1b & 2: decoratePreviewHtml prevents String.replace $`/$'/$& expansion XSS,
    // preserves literal \\$& in highlight script, rejects CSS breakout in zoom, and targets last </body>
    const sampleDoc =
      '<!doctype html><html><head><meta charset="utf-8"></head><body><p>literal </body> text</p></body></html>';
    const decorated = decoratePreviewHtml(sampleDoc, {
      zoom: "1;}</style><script>alert(1)</script><style>body{",
      highlightQuery: "$`;alert(1);// $& $' $$",
    })!;
    expect(decorated).not.toContain("<script>alert(1)</script>");
    expect(decorated).not.toContain("body{zoom:");
    expect(decorated).toContain('q="$`;alert(1);// $& $\' $$"');
    expect(decorated).toContain('"\\\\$&"');
    expect(decorated).not.toContain('"\\\\</body>"');
    expect(decorated.endsWith("</script></body></html>")).toBe(true);
    // Valid numeric zoom and fit zoom still apply cleanly
    expect(decoratePreviewHtml(sampleDoc, { zoom: "1.25" })).toContain("<style>body{zoom:1.25;}</style></head>");
    expect(decoratePreviewHtml(sampleDoc, { zoom: "fit" })).toContain("width:calc(100% - 24px) !important");

    // Attack Vector 3: stitchContinuousPdfHtml strips scripts in <body>/<head>, event handlers, javascript: URIs, and structural breakouts
    const maliciousHead =
      '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=javascript:alert(1)"><script>alert("head")</script><style>.ok{color:#111}</style></head><body></body></html>';
    const maliciousPage1 =
      '<body><img src="data:image/jpeg;base64,AAA" onerror="alert(1)"><img/onload=alert(2) src="data:image/png;base64,BBB"><a href="javascript:alert(3)">link</a><script>alert("body")</script><iframe src="https://evil.test"></iframe></section><span>P1</span></body>';
    const maliciousPage2 =
      '<div onclick=alert(4)>P2</div><script>unclosed_script()';
    const stitched = stitchContinuousPdfHtml([maliciousPage1, maliciousPage2], maliciousHead);
    expect(stitched).not.toContain('alert("head")');
    expect(stitched).not.toContain('alert("body")');
    expect(stitched).not.toContain("unclosed_script");
    expect(stitched).not.toContain("onerror");
    expect(stitched).not.toContain("onload");
    expect(stitched).not.toContain("onclick");
    expect(stitched).not.toContain("javascript:");
    expect(stitched).not.toContain("http-equiv");
    expect(stitched).not.toContain("<iframe");
    expect(stitched).toContain('src="data:image/jpeg;base64,AAA"');
    expect(stitched).toContain('src="data:image/png;base64,BBB"');
    expect(stitched).toContain(".ok{color:#111}");

    // Attack Vector 4: pickerPaths rejects traversal (`..`), UNC (`//`), and NUL bytes on both POSIX and Windows
    expect(() => pickerPaths('["/Users/alice/../secret.pdf"]')).toThrow();
    expect(() => pickerPaths('["C:\\\\Users\\\\..\\\\secret.pdf"]')).toThrow();
    expect(() => pickerPaths('["//server/share/paper.pdf"]')).toThrow();
    expect(() => pickerPaths('["/Users/alice/paper\\u0000.pdf"]')).toThrow();
    expect(pickerPaths('["/Users/alice/paper..v2.pdf"]')).toEqual(["/Users/alice/paper..v2.pdf"]);

    // Attack Vector 5: BibTeX & RIS resist ^, ~, U+2028/U+2029, NUL, and newline injection
    const base = INITIAL_LITERATURE[0]!;
    const bibInject = formatBibTeX({
      ...base,
      title: "x^2 ~approx\u2028line2\u0000{end}",
      doi: "10.1000/a\n}evil\u2029x",
    });
    expect(bibInject).toContain("\\textasciicircum{}");
    expect(bibInject).toContain("\\textasciitilde{}");
    expect(bibInject).not.toContain("\u2028");
    expect(bibInject).not.toContain("\u2029");
    expect(bibInject).not.toContain("\u0000");
    expect(bibInject).not.toContain("\n}evil");

    const risInject = formatRIS({
      ...base,
      title: "Paper\u2028ER  - \r\nTY  - BOOK\u0000",
      authors: "Alice\nER  - , Bob",
    });
    expect(risInject).not.toContain("\u2028");
    expect(risInject).not.toContain("\u0000");
    expect(risInject.split("\n").filter((l) => l.startsWith("ER  -")).length).toBe(1);
    expect(risInject.split("\n").filter((l) => l.startsWith("TY  -")).length).toBe(1);
  });

  test("initial load selects the 1st sorted row (Budden 2023), hides institution login, switches to Bookshelf, and handles empty search recovery", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    // Sorted by Year DESC -> 2023 Budden must be selected first (fixes default selection mismatch)
    expect(app.texts().join("\n")).toContain(
      "The gut-lung axis in respiratory mucosal immunity and microbial metabolite signaling",
    );
    expect(app.shows("id:lit-institution-capsule")).toBe(false);
    expect(app.shows("id:lit-institution-modal")).toBe(false);

    // Switch to Bookshelf view
    await app.press("id:lit-view-segmented >> 书架");
    await app.waitFor("id:literature-bookshelf");
    expect(app.shows("id:lit-shelf-card-lit-001")).toBe(true);
    expect(app.shows("id:lit-shelf-card-lit-002")).toBe(true);
    expect(app.shows("id:lit-shelf-card-lit-003")).toBe(true);
    expect(app.shows("id:lit-shelf-progress-lit-003")).toBe(true);

    // Empty search state offers Clear Filters + Online Import CTAs
    await app.type("id:lit-search-input", "CRISPR-Cas13-not-found");
    await app.waitFor("id:lit-empty-clear-btn");
    expect(app.shows("id:lit-empty-online-import-btn")).toBe(true);
    await app.press("id:lit-empty-clear-btn");
    await app.waitFor("id:lit-shelf-card-lit-001");

    // Switch back to List view
    await app.press("id:lit-view-segmented >> 列表");
    await app.waitFor("id:literature-table-container");
  });

  test("1080×760 narrow DroneApp viewport uses compact 3-column table (zero year/verification clipping) and hides topbar inspector icon", async () => {
    const app = await open("../../__app_harness__.tsx", {
      width: 1080,
      height: 760,
      platform: "macos",
    });

    await app.waitFor("id:screen-home");
    await app.press("id:sidebar-nav-literature");
    await app.waitFor("id:lit-detail-title");

    // Topbar right inspector icon is hidden on Literature route
    expect(app.shows("id:topbar-toggle-inspector")).toBe(false);
    // Compact table subtitle row merges authors+journal under title, keeping Year & Verification 100% intact
    expect(app.shows("id:lit-compact-sub-lit-002")).toBe(true);
    expect(app.shows("id:lit-year-lit-002")).toBe(true);
    expect(app.shows("id:lit-status-lit-002")).toBe(true);
    expect(app.texts().join("\n")).toContain("2023");
    expect(app.texts().join("\n")).toContain("已核验");
  });

  test("metadata edit, conflict reverify, delete with inline confirmation, and batch BibTeX export", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    // Select conflict paper lit-003 -> verify conflict closure actions exist and resolve conflict
    await app.press("id:lit-row-lit-003");
    await app.waitFor("id:lit-apply-suggested-btn");
    await app.press("id:lit-apply-suggested-btn");
    await app.waitUntil(() => !app.shows("id:lit-apply-suggested-btn"));

    // Edit metadata inline (inside ⋯ overflow menu since I582-F1 single-row action bar)
    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-edit-meta-btn");
    await app.press("id:lit-edit-meta-btn");
    await app.waitFor("id:lit-detail-edit-form");
    await app.type("id:lit-edit-category-input", "单细胞基准评测");
    await app.press("id:lit-edit-save-btn");
    await app.waitUntil(() => !app.shows("id:lit-detail-edit-form"));

    // Copy single BibTeX (inside ⋯ overflow menu)
    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-copy-bibtex-btn");
    await app.press("id:lit-copy-bibtex-btn");
    await app.waitFor("id:lit-detail-feedback");
    expect(app.texts().join("\n")).toContain("已复制 BibTeX");

    // Batch mode: select all & batch copy BibTeX
    await app.press("id:lit-batch-toggle-btn");
    await app.waitFor("id:lit-batch-bar");
    await app.press("id:lit-batch-select-all");
    await app.press("id:lit-batch-bibtex-btn");
    await app.waitFor("id:lit-batch-feedback");
    expect(app.texts().join("\n")).toContain("已复制 BibTeX");

    // Inline delete confirmation (inside ⋯ overflow menu)
    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-delete-btn");
    await app.press("id:lit-delete-btn");
    await app.waitFor("id:lit-delete-confirm-bar");
    await app.press("id:lit-delete-confirm-btn");
    await app.waitUntil(() => !app.shows("id:lit-row-lit-003"));
  });

  test("immersive PDF reader supports 3-tab right rail, glossary, Vault save, clickable p.N citations, outline jump, search, and continuous scroll", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1440,
      height: 900,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    // Open lit-003 (local PDF with lastPage = 4, pageCount = 14)
    await app.press("id:lit-row-lit-003");
    await app.waitFor("id:lit-open-preview-btn");
    await app.press("id:lit-open-preview-btn");

    await app.waitFor("id:literature-reader-view");
    await app.waitFor("id:lit-reader-toolbar");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Restores saved reading progress (p.4 / 14)
    expect(app.value("id:pdf-page-input")).toBe("4");
    expect(app.texts().join("\n")).toContain("/ 14");

    // Tab 1: Translate + glossary + Save to Vault
    await app.press("id:lit-translate-sample-en");
    await app.press("id:lit-translate-submit-btn");
    await app.waitFor("id:lit-translate-result");
    await app.waitFor("id:lit-translate-terms");
    expect(app.shows("id:lit-translate-auto-switch")).toBe(true);
    expect(app.shows("id:lit-translate-model-select")).toBe(true);

    await app.press("id:lit-translate-save-vault-btn");
    await app.waitFor("id:lit-vault-saved-banner");
    expect(app.texts().join("\n")).toContain("已写入知识库");

    // Tab 2: Ask Dragonfly -> clickable p.N citation jumps PDF page & save Q&A to Vault
    await app.press("id:lit-translate-quote-ask-btn");
    await app.waitFor("id:lit-ask-quote-bar");
    await app.press("id:lit-ask-quick-stats");
    await app.waitFor("id:lit-ask-citation");
    await app.press("id:lit-ask-citation >> nth=0");
    await app.waitUntil(() => app.value("id:pdf-page-input") === "3");
    await app.press("id:lit-ask-save-vault-btn");
    await app.waitFor("id:lit-ask-vault-banner");
    expect(app.texts().join("\n")).toContain("已写入知识库");

    // Multi-turn Ask Dragonfly sends canonical {role,text} history without error
    await app.press("id:lit-ask-quick-limits");
    await app.waitUntil(() => app.texts().join("\n").includes("核查样本量与局限"));

    // Switch to another local PDF inside reader -> stays in reader view (does not close reader!)
    await app.press("id:lit-reader-paper-select");
    await app.press("2021 · Probabilistic harmonization and annotation of single-cell transcriptomics data with deep generative models");
    await app.waitUntil(() =>
      app.texts().join("\n").includes("Probabilistic harmonization and annotation of single-cell transcriptomics data"),
    );
    expect(app.shows("id:literature-reader-view")).toBe(true);
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Tab 3: Info & Outline -> clicking outline item jumps page
    await app.press("id:lit-reader-right-tabs >> 详情与大纲");
    await app.waitFor("id:lit-reader-outline");
    await app.press("id:lit-outline-item-5");
    await app.waitUntil(() => app.value("id:pdf-page-input") === "8");

    // In-paper search bar (⌘F button)
    await app.press("id:pdf-search-toggle-btn");
    await app.waitFor("id:pdf-search-bar");
    await app.type("id:pdf-search-input", "batch");
    await app.press("id:pdf-search-submit-btn");
    await app.waitFor("id:pdf-search-hits");
    expect(app.texts().join("\n")).toContain("1 / 3");

    // Unified continuous scroll mode (no single/continuous toggle, strictly 1 WebView)
    expect(app.count("id:pdf-scroll-mode-segmented")).toBe(0);
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Return to library -> persists lastPage & destroys WebView
    await app.press("id:lit-reader-back-btn");
    await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
  });
});
