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
import { INITIAL_LITERATURE } from "../client/mock-fixtures";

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
    ]);
    expect(terms.length).toBe(2);
    expect(terms[1]?.source).toBe("iLISI");
  });

  test("initial load selects the 1st sorted row (Budden 2023), hides institution login, switches to Bookshelf, and handles empty search recovery", async () => {
    const app = await open("./literature/__v2_harness__.tsx", {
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
    const app = await open("./literature/__v2_harness__.tsx", {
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

    // Edit metadata inline
    await app.press("id:lit-edit-meta-btn");
    await app.waitFor("id:lit-detail-edit-form");
    await app.type("id:lit-edit-category-input", "单细胞基准评测");
    await app.press("id:lit-edit-save-btn");
    await app.waitUntil(() => !app.shows("id:lit-detail-edit-form"));

    // Copy single BibTeX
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

    // Inline delete confirmation
    await app.press("id:lit-delete-btn");
    await app.waitFor("id:lit-delete-confirm-bar");
    await app.press("id:lit-delete-confirm-btn");
    await app.waitUntil(() => !app.shows("id:lit-row-lit-003"));
  });

  test("immersive PDF reader supports 3-tab right rail, glossary, Vault save, clickable p.N citations, outline jump, search, and continuous scroll", async () => {
    const app = await open("./literature/__v2_harness__.tsx", {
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

    // Tab 2: Ask Dragonfly -> clickable p.N citation jumps PDF page
    await app.press("id:lit-translate-quote-ask-btn");
    await app.waitFor("id:lit-ask-quote-bar");
    await app.press("id:lit-ask-quick-stats");
    await app.waitFor("id:lit-ask-citation");
    await app.press("id:lit-ask-citation >> nth=0");
    await app.waitUntil(() => app.value("id:pdf-page-input") === "3");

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

    // Toggle continuous scroll mode (keeps strictly 1 WebView)
    await app.press("id:pdf-scroll-mode-segmented >> 连续");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Return to library -> persists lastPage & destroys WebView
    await app.press("id:lit-reader-back-btn");
    await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
  });
});
