import { describe, expect, open, test } from "nsh/test";
import { linkedNote, readingMarkdown, visibleTree } from "./knowledge/notes";
import { modelOptions, connectedModels } from "../client/model-options";
import { computeLineDiff } from "./knowledge/DiffPreviewCard";
import { resolveWebViewSource } from "./literature";

test("frontmatter is hidden and aliased Wiki links open the target path", () => {
  const raw = "---\r\nschema: drone-note/1\r\n---\r\n# Home\n[[Indexes/Wiki|概念]]";
  const markdown = readingMarkdown(raw);
  expect(markdown).toBe("# Home\n[概念](#wiki-Indexes%2FWiki)");
  const nodes = visibleTree([
    {id:"template",kind:"folder",path:"Templates",title:"Templates"},
    {id:"wiki",kind:"note",title:"索引",path:"Indexes/Wiki.md"}
  ]);
  expect(nodes.length).toBe(1);
  expect(linkedNote(markdown.split("(")[1]!.slice(0,-1), nodes, "Home.md")).toBe("Indexes/Wiki.md");
  expect(linkedNote("#wiki-Wiki", nodes, "Home.md")).toBe("Indexes/Wiki.md");
  expect(readingMarkdown("Body\n---\nText\n---\n")).toBe("Body\n---\nText\n---\n");
});

test("assistant and conversation offer only checked models from connected providers", () => {
  const model = {provider:"a",id:"same",label:"Shared",contextWindow:1024};
  const rows = connectedModels([model, {...model,enabled:true}, {...model,enabled:false}, {...model,provider:"b",enabled:true}], [
    {provider:"a",label:"A",connected:true,authKind:"oauth"},
    {provider:"b",label:"B",connected:false,authKind:"api-key"}
  ]);
  expect(modelOptions(rows).map(o => o.value)).toEqual(["a/same"]);
});

describe("KnowledgeScreen & LiteratureScreen (NSH-4)", () => {
  test("Item #402: resolveWebViewSource renders inline data:text/html via html prop and passes real URLs through src", () => {
    const page = "<!doctype html><h1>Paper &amp; 论文</h1>";
    expect(resolveWebViewSource(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)).toEqual({ html: page });
    expect(resolveWebViewSource(`data:text/html;base64,${btoa("<p>ok</p>")}`)).toEqual({ html: "<p>ok</p>" });
    // Other schemes are untouched
    const gw = "http://127.0.0.1:4319/mobile/html-preview/abc/summary.html";
    expect(resolveWebViewSource(gw)).toEqual({ src: gw });
    expect(resolveWebViewSource("file:///vault/a.pdf")).toEqual({ src: "file:///vault/a.pdf" });
    expect(resolveWebViewSource("data:image/png;base64,AAAA")).toEqual({ src: "data:image/png;base64,AAAA" });
    // Malformed percent-encoding falls back to src rather than throwing
    expect(resolveWebViewSource("data:text/html,%E0%A4%A")).toEqual({ src: "data:text/html,%E0%A4%A" });
    expect(resolveWebViewSource(null)).toEqual({});
  });

  test("computeLineDiff produces accurate line numbers and +/- counts", () => {
    const before = "# Title\nline a\nline b";
    const after = "# Title\nline a edited\nline b\nline c";
    const diff = computeLineDiff(before, after);

    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
    expect(diff.rows.some((r) => r.kind === "del" && r.text === "line a" && r.oldLine === 2)).toBe(true);
    expect(diff.rows.some((r) => r.kind === "add" && r.text === "line c" && r.newLine === 4)).toBe(true);
  });

  test("KnowledgeScreen expands/collapses tree folders and performs live search", async () => {
    const app = await open("./knowledge/__harness__.tsx", {
      width: 1280,
      height: 800,
      platform: "macos",
    });

    await app.waitFor("id:knowledge-toggle-folders");
    expect(app.shows("id:knowledge-node-kn-scvi")).toBe(false);
    expect(app.shows("id:knowledge-doc-title")).toBe(false);
    await app.press("id:knowledge-toggle-folders");
    await app.waitFor("id:knowledge-node-kn-scvi");
    expect(app.texts()).toContain("scVI 跨组织整合标准参数");
    expect(app.texts()).toContain("实验与分析规程");

    // Collapse all folders, then expand all again
    await app.press("id:knowledge-toggle-folders");
    expect(app.texts()).toContain("展开全部");
    await app.press("id:knowledge-toggle-folders");
    expect(app.texts()).toContain("收起全部");

    // Live full-text search via client.knowledge.search
    await app.type("id:knowledge-search-input", "IL17A");
    await app.waitFor("id:knowledge-search-hit-findings/il17-axis-markers.md");
    await app.press("id:knowledge-search-hit-findings/il17-axis-markers.md");

    await app.waitUntil(() => app.texts().includes("IL17A+ 黏膜迁移亚群标志基因"));
    expect(app.texts()).toContain("findings/il17-axis-markers.md");

    // Clear search restores native directory tree
    await app.press("id:knowledge-search-clear");
    await app.waitFor("id:knowledge-native-tree");
    expect(app.shows("id:knowledge-native-tree")).toBe(true);
  });

  test("KnowledgeScreen edits Markdown in place, previews unified Diff, and applies patch", async () => {
    const app = await open("./knowledge/__harness__.tsx", {
      width: 1280,
      height: 800,
      platform: "macos",
    });

    await app.waitFor("id:knowledge-toggle-folders");
    await app.press("id:knowledge-toggle-folders");
    await app.press("id:knowledge-node-kn-scvi");
    await app.waitFor("id:knowledge-reader-view");
    await app.press("原地编辑");
    await app.waitFor("id:knowledge-editor-input");
    expect(app.texts()).toContain("已同步");

    // Edit note in place
    const appendedLine = "\n- 新增核验：donor_id 独立重复 n=6";
    await app.type("id:knowledge-editor-input", appendedLine);

    // Dirty indicator and diff preview button appear
    expect(app.texts()).toContain("有未保存修改");
    await app.press("id:knowledge-preview-diff-btn");

    // Unified Diff preview shows + line and added count
    await app.waitFor("id:diff-preview-card");
    const diffTexts = app.texts().join("\n");
    expect(diffTexts).toContain("+1 行");
    expect(diffTexts).toContain("donor_id 独立重复 n=6");

    // Apply patch persists to client.knowledge.applyPatch and clears dirty status
    await app.press("id:diff-apply-btn");
    await app.waitFor("id:knowledge-status-banner");
    expect(app.texts()).toContain("已安全落盘");
    expect(app.texts()).toContain("已同步");
    expect(app.value("id:knowledge-editor-input")).toContain("donor_id 独立重复 n=6");

    // Open in conversation callback
    await app.press("id:knowledge-open-chat-btn");
    await app.waitFor("id:harness-opened-chat");
    expect(app.texts()).toContain("chat:protocols/scvi-integration.md");
  });

  test("LiteratureScreen filters by verification status, sorts by year, and switches bilingual abstracts", async () => {
    const app = await open("./literature/__harness__.tsx", {
      width: 1280,
      height: 800,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");
    expect(app.shows("id:lit-abstract-zh-box")).toBe(true);
    expect(app.shows("id:lit-abstract-en-box")).toBe(true);

    // Switch abstract mode: Chinese only -> English only -> Bilingual
    await app.press("中文摘要");
    expect(app.shows("id:lit-abstract-zh-box")).toBe(true);
    expect(app.shows("id:lit-abstract-en-box")).toBe(false);

    await app.press("English Abstract");
    expect(app.shows("id:lit-abstract-zh-box")).toBe(false);
    expect(app.shows("id:lit-abstract-en-box")).toBe(true);

    await app.press("双语对照");
    expect(app.shows("id:lit-abstract-zh-box")).toBe(true);
    expect(app.shows("id:lit-abstract-en-box")).toBe(true);

    // Filter by conflict verification status
    await app.press("id:lit-verification-filters >> 冲突");
    await app.waitUntil(() =>
      app.texts().includes("Benchmarking atlas-level data integration in single-cell genomics"),
    );
    expect(app.texts()).toContain("引文核验冲突");

    // Restore all, search by DOI/keyword, & toggle year sort
    await app.press("id:lit-verification-filters >> 全部");
    await app.type("id:lit-search-input", "scANVI");
    await app.waitUntil(() =>
      app.texts().includes("Probabilistic harmonization and annotation of single-cell transcriptomics data with deep generative models"),
    );
    await app.press("id:lit-search-clear");
    await app.press("id:lit-year-sort-chip");
    expect(app.texts()).toContain("年份 ↑");

    // Ask Dragonfly callback
    await app.press("id:lit-ask-drone-btn");
    await app.waitFor("id:harness-asked-paper");
    expect(app.texts().some((line) => line.startsWith("ask:lit-"))).toBe(true);
  });

  test("LazyArtifactWebView enforces strict zero-idle WebView lifecycle (0 -> 1 -> 0)", async () => {
    const app = await open("./literature/__harness__.tsx", {
      width: 1280,
      height: 800,
      platform: "macos",
    });

    await app.waitFor("id:lit-detail-title");

    // 1. At rest: strictly 0 WebView nodes mounted
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
    expect(app.shows("id:lazy-artifact-webview")).toBe(false);
    expect(app.shows("id:lazy-webview-frame")).toBe(false);

    // 2. Click open preview -> resolves previewUrl and mounts exactly 1 WebView
    await app.press("id:lit-open-preview-btn");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);
    expect(app.shows("id:lazy-artifact-webview")).toBe(true);

    // 3. Click close preview -> immediately unmounts & destroys WebView (back to 0)
    await app.press("id:lazy-webview-close");
    await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
    expect(app.shows("id:lazy-artifact-webview")).toBe(false);

    // 4. Re-open preview, then switch paper -> WebView is automatically unmounted
    await app.press("id:lit-open-preview-btn");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    await app.press("id:lit-row-lit-003");
    await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
    expect(app.shows("id:lazy-artifact-webview")).toBe(false);
  });
});

test("reading an alias opens its note in place without rendering YAML", async () => {
  const app = await open("./knowledge/__harness__.tsx", { width:1280,height:820,platform:"macos" });
  await app.waitFor("id:knowledge-new-note-btn");
  await app.press("id:knowledge-new-note-btn");
  await app.type("id:knowledge-new-note-path-input", "index.md");
  await app.type("id:knowledge-new-note-content-input", "---\nschema: drone-note/1\n---\n[[protocols/scvi-integration|查看分析参数]]");
  await app.press("id:knowledge-new-note-submit-btn");
  await app.waitFor("id:knowledge-reader-view");
  expect(app.texts().join(" ")).not.toContain("drone-note/1");
  await app.press("查看分析参数", {position:{x:20,y:9}});
  await app.waitUntil(() => app.texts().includes("protocols/scvi-integration.md"), {timeout:1000});
});
