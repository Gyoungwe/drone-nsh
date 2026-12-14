import { describe, expect, open, test } from "nsh/test";
import { actionError } from "../i18n/feedback";

describe("LiteratureScreen v2 (NSH-8d)", () => {
  test("drops multiple PDF paths and keeps them out of online search", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {width:1280,height:820,platform:"macos"});
    await app.waitFor("id:lit-import-open-btn");
    await app.press("id:lit-import-open-btn");
    await app.waitFor("id:lit-pick-folder");
    await app.dropFiles("id:lit-pick-pdf", ["file:///papers/a%20b.pdf", "file:///papers/c.pdf"]);
    expect(app.value("id:lit-import-query-input")).toBe("/papers/a b.pdf");
    expect(app.texts()).toContain("2 项已选择");
    await app.press("id:lit-import-submit-btn");
    await app.waitUntil(() => !app.shows("id:lit-import-modal"));
    expect(app.texts()).toContain("/papers/c.pdf");
  });

  test("supports dynamic category filtering stacked with verification filters, DOI/PDF import, and has zero Zotero buttons", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    await app.waitFor("id:lit-category-filters");

    // Zero Zotero anywhere in LiteratureScreen
    const initialText = app.texts().join("\n").toLowerCase();
    expect(initialText).not.toContain("zotero");

    // Detail pane has NO bottom zero-idle placeholder bar and strictly 0 idle WebViews
    expect(app.shows("id:lazy-webview-placeholder")).toBe(false);
    expect(app.shows("id:lazy-webview-open-placeholder")).toBe(false);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);

    // Dynamic category pills rendered from seeded records
    const headerTexts = app.texts().join("\n");
    expect(headerTexts).toContain("全部分类");
    expect(headerTexts).toContain("单细胞与空间转录组");
    expect(headerTexts).toContain("宏病毒组与微生物组");
    expect(headerTexts).toContain("方法学与基准评测");

    // Filter by category: 宏病毒组与微生物组 -> only lit-002 visible
    await app.press("id:lit-category-filters >> 宏病毒组与微生物组");
    await app.waitUntil(() =>
      app.texts().includes("The gut-lung axis in respiratory mucosal immunity and microbial metabolite signaling"),
    );
    expect(app.texts()).toContain("1");

    // Stack verification filter ("冲突") on top of category ("宏病毒组与微生物组") -> 0 matches
    await app.press("id:lit-verification-filters >> 冲突");
    await app.waitUntil(() => app.texts().includes("当前筛选条件下暂无文献"));

    // Reset both filters back to all
    await app.press("id:lit-category-filters >> 全部分类");
    await app.press("id:lit-verification-filters >> 全部");
    await app.waitFor("id:lit-detail-title");

    // Import DOI / Local PDF via modal -> immediately added & selected
    await app.press("id:lit-import-open-btn");
    await app.waitFor("id:lit-import-modal");
    await app.type("id:lit-import-query-input", "10.1038/s41586-026-00999-1");
    await app.press("id:lit-import-cat-方法学与基准评测");
    await app.press("id:lit-import-submit-btn");

    await app.waitUntil(() =>
      app.texts().includes("Imported Record (10.1038/s41586-026-00999-1)"),
    );
    expect(app.shows("id:lit-import-modal")).toBe(false);
    expect(app.texts().join("\n")).toContain("DOI: 10.1038/s41586-026-00999-1");
  });

  test("hides institution login capsule and modal from the LiteratureScreen topbar", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    expect(app.shows("id:lit-institution-capsule")).toBe(false);
    expect(app.shows("id:lit-institution-modal")).toBe(false);
  });

  test("enters immersive dual-column PDF reader (1 WebView), runs selection translation & 3-tab Ask Dragonfly, and destroys WebView on return (0)", async () => {
    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    expect(app.count("id:lazy-artifact-webview")).toBe(0);

    // Select a local PDF (lit-001)
    await app.press("id:lit-row-lit-001");
    await app.waitFor("id:lit-open-preview-btn");

    // Clicking "文献问答" in detail pane opens in-page Ask Dragonfly without navigating away
    await app.press("id:lit-ask-drone-btn");
    await app.waitFor("id:lit-detail-ask-card");
    expect(app.shows("id:literature-screen")).toBe(true);

    // Click "阅读 PDF" -> enters immersive dual-column reader & mounts strictly 1 WebView
    await app.press("id:lit-open-preview-btn");
    await app.waitFor("id:literature-reader-view");
    await app.waitFor("id:lit-reader-pdf-column");
    await app.waitFor("id:lit-reader-tools-column");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    // Tab 1: Selection translation (EN -> ZH via sample chip, then ZH -> EN)
    await app.press("id:lit-translate-sample-en");
    await app.press("id:lit-translate-submit-btn");
    await app.waitFor("id:lit-translate-result");
    await app.waitFor("id:lit-translate-model-badge");
    await app.waitFor("id:lit-translate-terms");
    expect(app.texts().join("\n")).toContain("【学术译文】");

    await app.press("id:lit-translate-sample-zh");
    await app.press("id:lit-translate-submit-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("[Academic Translation]"));

    // Tab 2: In-page Ask Dragonfly (quick prompt + custom question, stays in reader view)
    await app.press("id:lit-reader-right-tabs >> 文献助手");
    await app.waitFor("id:lit-ask-quick-innovation");
    await app.press("id:lit-ask-quick-innovation");
    await app.waitFor("id:lit-ask-citation");
    expect(app.texts().join("\n")).toContain("总结核心创新点");
    expect(app.shows("id:literature-reader-view")).toBe(true);

    await app.type("id:lit-ask-input", "批次校正的供体重复设计如何？");
    await app.press("id:lit-ask-submit-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("批次校正的供体重复设计如何？"));
    expect(app.shows("id:literature-reader-view")).toBe(true);

    // Click "← 返回文献库" -> exits reader & immediately destroys WebView back to 0
    await app.press("id:lit-reader-back-btn");
    await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
    expect(app.shows("id:literature-reader-view")).toBe(false);
    expect(app.shows("id:literature-table-container")).toBe(true);
  });

  test("shows localized PDF_PARSE_FAILED error with retry button and recovers on retry", async () => {
    expect(actionError({ code: "FILE_NOT_FOUND" }, "fallback", "fallback")).toContain("找不到本地 PDF 原文件");
    expect(actionError({ code: "INVALID_PATH" }, "fallback", "fallback")).toContain("PDF 文件路径无效");
    expect(actionError({ code: "INVALID_FILE" }, "fallback", "fallback")).toContain("超出渲染上限");

    const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { failFirstPreviewCode: "PDF_PARSE_FAILED" } },
    });

    await app.waitFor("id:lit-detail-title");
    await app.press("id:lit-row-lit-001");
    await app.waitFor("id:lit-open-preview-btn");

    // First attempt fails with PDF_PARSE_FAILED -> shows precise error banner + Retry button
    await app.press("id:lit-open-preview-btn");
    await app.waitFor("id:lazy-webview-retry");
    expect(app.texts().join("\n")).toContain(
      "无法解析或渲染此 PDF 页面，可点击重试或检查原文件是否损坏。",
    );

    // Pressing Retry re-fetches and mounts the PDF WebView cleanly
    await app.press("id:lazy-webview-retry");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.shows("id:lazy-webview-retry")).toBe(false);
    expect(app.count("id:lazy-artifact-webview")).toBe(1);
  });
});
