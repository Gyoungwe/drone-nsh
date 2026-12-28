import { describe, expect, open, test } from "nsh/test";
import {
  buildMarkdownDiffModel,
  looksLikeUnifiedDiff,
  MAX_MD_DIFF_BYTES,
  MAX_MD_DIFF_LINES,
  parseUnifiedDiffRows,
  parseUnifiedDiffToMarkdownBlocks,
} from "./kb-diff-markdown-model";

const HARNESS = "../../../tests/harnesses/screens/knowledge/__i669_kb_diff_markdown_harness__.tsx";

describe("Item #669: kb-diff-markdown-model pure parser", () => {
  test("parses multi-hunk unified diff, strips ---/+++ noise and +/- prefixes, preserves Markdown syntax and table headers", () => {
    const raw = [
      "diff --git a/Wiki/scvi.md b/Wiki/scvi.md",
      "--- a/Wiki/scvi.md",
      "+++ b/Wiki/scvi.md",
      "@@ -1,5 +1,6 @@ ## Parameters",
      " # Title",
      "-Old **bold** with `code`",
      "+New **bold** with `code`",
      "+- Bullet item 1",
      "+- Bullet item 2",
      "@@ -20,3 +21,5 @@ ## Metrics",
      " | Metric | Value |",
      " | --- | --- |",
      "-| Recall | 85% |",
      "+| Recall | 92% |",
    ].join("\n");

    expect(looksLikeUnifiedDiff(raw)).toBe(true);
    const model = parseUnifiedDiffToMarkdownBlocks(raw);
    expect(model.sourceKind).toBe("unified-diff");
    expect(model.hasChanges).toBe(true);
    expect(model.truncated).toBe(false);
    expect(model.addedLines).toBe(4);
    expect(model.removedLines).toBe(2);

    const hunks = model.blocks.filter((b) => b.kind === "hunk");
    expect(hunks.length).toBe(2);
    expect(hunks[0]?.hunkLabel).toContain("L1–L6");
    expect(hunks[0]?.hunkLabel).toContain("## Parameters");
    expect(hunks[1]?.hunkLabel).toContain("L21–L25");

    const added = model.blocks.filter((b) => b.kind === "added");
    expect(added[0]?.markdown).toBe("New **bold** with `code`\n- Bullet item 1\n- Bullet item 2");
    expect(added[0]?.markdown).not.toMatch(/^\+/m);

    // Table header from context is propagated to removed/added table-row blocks (and orphan header omitted)
    const removed = model.blocks.filter((b) => b.kind === "removed");
    expect(removed[0]?.markdown).toBe("Old **bold** with `code`");
    expect(removed[1]?.markdown).toBe("| Metric | Value |\n| --- | --- |\n| Recall | 85% |");
    expect(added[1]?.markdown).toBe("| Metric | Value |\n| --- | --- |\n| Recall | 92% |");
  });

  test("keeps fenced code blocks valid across added/removed lines, language renames, unclosed removed fences, and 4-tick/tilde fences", () => {
    const raw = [
      "@@ -1,5 +1,5 @@",
      " ```python",
      " model = SCVI(adata)",
      "-patience = 10",
      "+patience = 20",
      " model.train()",
      " ```",
    ].join("\n");

    const model = parseUnifiedDiffToMarkdownBlocks(raw);
    const nonHunk = model.blocks.filter((b) => b.kind !== "hunk");
    expect(nonHunk.length).toBe(4);
    expect(nonHunk[0]?.markdown).toBe("```python\nmodel = SCVI(adata)\n```");
    expect(nonHunk[1]?.markdown).toBe("```python\npatience = 10\n```");
    expect(nonHunk[2]?.markdown).toBe("```python\npatience = 20\n```");
    expect(nonHunk[3]?.markdown).toBe("```python\nmodel.train()\n```");

    // Dual-stream fence tracking: renaming fence language (-```js -> +```ts) must NOT corrupt into ```js\n```ts\n```
    const langRename = parseUnifiedDiffToMarkdownBlocks([
      "@@ -1,3 +1,3 @@",
      "-```js",
      "+```ts",
      " const x = 1;",
      " ```",
    ].join("\n"));
    const renameNonHunk = langRename.blocks.filter((b) => b.kind !== "hunk");
    expect(renameNonHunk.length).toBe(1);
    expect(renameNonHunk[0]?.kind).toBe("context");
    expect(renameNonHunk[0]?.markdown).toBe("```ts\nconst x = 1;\n```");

    // Unclosed fence in removed lines must NOT swallow subsequent added/context Markdown prose
    const unclosedRemoved = parseUnifiedDiffToMarkdownBlocks([
      "@@ -1,3 +1,2 @@",
      "-```python",
      "-broken_call()",
      "+Fixed **bold** prose.",
      " Keep this paragraph.",
    ].join("\n"));
    const urBlocks = unclosedRemoved.blocks.filter((b) => b.kind !== "hunk");
    expect(urBlocks[0]?.kind).toBe("removed");
    expect(urBlocks[0]?.markdown).toBe("```python\nbroken_call()\n```");
    expect(urBlocks[1]?.kind).toBe("added");
    expect(urBlocks[1]?.markdown).toBe("Fixed **bold** prose.");
    expect(urBlocks[2]?.kind).toBe("context");
    expect(urBlocks[2]?.markdown).toBe("Keep this paragraph.");

    // 4-backtick fence containing 3-backtick inner line stays open until 4-backtick closer
    const quadFence = parseUnifiedDiffToMarkdownBlocks([
      "@@ -1,5 +1,5 @@",
      " ````markdown",
      "-```js",
      "+```ts",
      " ````",
    ].join("\n"));
    expect(quadFence.blocks.find((b) => b.kind === "removed")?.markdown).toBe("````markdown\n```js\n````");
    expect(quadFence.blocks.find((b) => b.kind === "added")?.markdown).toBe("````markdown\n```ts\n````");
  });

  test("handles HR (---), YAML frontmatter, removed -- / added ++ lines, empty +/- lines, nested lists, blockquotes, and git meta safely", () => {
    const raw = [
      "diff --git a/note.md b/note.md",
      "index 1111111..2222222 100644",
      "--- a/note.md",
      "+++ b/note.md",
      "@@ -1,10 +1,11 @@",
      " ---",
      " title: Test",
      " ---",
      " ",
      "----",
      "+---",
      "--- old comment",
      "+++ new counter",
      "+",
      "-",
      " > Base quote",
      "+> Updated quote",
      " - Parent",
      "+    - Deep nested bullet",
      "\\ No newline at end of file",
      "",
    ].join("\n");

    const model = parseUnifiedDiffToMarkdownBlocks(raw);
    const removedMd = model.blocks.filter((b) => b.kind === "removed").map((b) => b.markdown).join("\n");
    const addedMd = model.blocks.filter((b) => b.kind === "added").map((b) => b.markdown).join("\n");

    // --- old comment inside hunk is removed "-- old comment", NOT stripped as diff header!
    expect(removedMd).toContain("---");
    expect(removedMd).toContain("-- old comment");
    expect(addedMd).toContain("++ new counter");
    expect(addedMd).toContain("> Updated quote");
    // Deep nested list item is dedented so CommonMark does not turn it into an indented code block
    expect(addedMd).toContain("- Deep nested bullet");
    expect(addedMd).not.toContain("    - Deep nested bullet");

    // Trailing newline + "\ No newline at end of file" produce no phantom blank row in parseUnifiedDiffRows
    const rows = parseUnifiedDiffRows(raw);
    expect(rows.rows.some((r) => r.text.includes("No newline"))).toBe(false);
    expect(rows.rows.some((r) => r.kind === "del" && r.text === "-- old comment")).toBe(true);
    expect(rows.rows.some((r) => r.kind === "add" && r.text === "++ new counter")).toBe(true);
    expect(rows.rows[rows.rows.length - 1]?.text).toBe("    - Deep nested bullet");
  });

  test("does not misclassify a new Markdown document containing a fenced diff snippet as a unified diff", () => {
    const mdWithDiffFence = [
      "# Git Patch Guide",
      "",
      "```diff",
      "--- a/foo.md",
      "+++ b/foo.md",
      "@@ -1,2 +1,2 @@",
      "-old",
      "+new",
      "```",
    ].join("\n");

    expect(looksLikeUnifiedDiff(mdWithDiffFence)).toBe(false);
    const model = buildMarkdownDiffModel("", mdWithDiffFence);
    expect(model.sourceKind).toBe("new-doc");
    expect(model.isNewDocument).toBe(true);
    expect(model.blocks.length).toBe(1);
    expect(model.blocks[0]?.kind).toBe("added");
    expect(model.blocks[0]?.markdown).toContain("--- a/foo.md");
  });

  test("handles pure newly-created Markdown document and CRLF normalization", () => {
    const md = "# New Protocol\r\n\r\n- Step 1\r\n- Step 2\r\n";
    expect(looksLikeUnifiedDiff(md)).toBe(false);

    const model = buildMarkdownDiffModel("", md);
    expect(model.sourceKind).toBe("new-doc");
    expect(model.isNewDocument).toBe(true);
    expect(model.hasChanges).toBe(true);
    expect(model.truncated).toBe(false);
    expect(model.blocks.length).toBe(1);
    expect(model.blocks[0]?.kind).toBe("added");
    expect(model.blocks[0]?.markdown).toContain("# New Protocol");
    expect(model.blocks[0]?.markdown).not.toContain("\r");
  });

  test("enforces safe line and byte truncation guards for oversized diffs", () => {
    const manyLines = Array.from({ length: MAX_MD_DIFF_LINES + 250 }, (_, i) => `+line ${i}`).join("\n");
    const lineTrunc = parseUnifiedDiffToMarkdownBlocks(`@@ -0,0 +1,${MAX_MD_DIFF_LINES + 250} @@\n${manyLines}`);
    expect(lineTrunc.truncated).toBe(true);
    expect(lineTrunc.hasChanges).toBe(true);

    const hugeBytes = "x".repeat(MAX_MD_DIFF_BYTES + 1024);
    const byteTrunc = buildMarkdownDiffModel("", hugeBytes);
    expect(byteTrunc.truncated).toBe(true);
    expect(byteTrunc.hasChanges).toBe(true);
    expect(byteTrunc.blocks.length).toBe(0);
  });
});

describe("Item #669: DiffPreviewCard Rich Markdown Diff UI, security & toggle", () => {
  test("defaults to Rendered Markdown Diff, strips +/- prefixes, toggles cleanly to Raw Diff, resets mode on path switch, and handles XSS, wide tables, whitespace-only, unified diff, new doc, huge diff, and empty states", async () => {
    const app = await open(HARNESS, { width: 1100, height: 760, platform: "macos" });
    await app.waitFor("id:i669-harness");
    await app.waitFor("id:diff-rendered-scroll");

    // Rendered view is default with visible height > 0 and semantic added/removed blocks
    const scrollBox = app.layout("id:diff-rendered-scroll")!;
    expect(scrollBox.height).toBeGreaterThanOrEqual(200);
    expect(app.shows("id:diff-md-block-added")).toBe(true);
    expect(app.shows("id:diff-md-block-removed")).toBe(true);
    expect(app.shows("id:diff-unified-scroll")).toBe(false);

    const renderedText = app.texts("id:diff-rendered-scroll").join("\n");
    expect(renderedText).toContain("scVI Integration Protocol");
    expect(renderedText).toContain("patience = 20");
    expect(renderedText).not.toContain("+patience = 20");
    expect(renderedText).not.toContain("-patience = 10");

    // Toggle to Raw Diff -> preserves exact +/- lines
    await app.press("id:diff-mode-raw");
    await app.waitFor("id:diff-unified-scroll");
    const rawText = app.texts("id:diff-unified-scroll").join("\n");
    expect(rawText).toContain("-patience = 10");
    expect(rawText).toContain("+patience = 20");

    // Toggle back to Rendered Diff
    await app.press("id:diff-mode-rendered");
    await app.waitFor("id:diff-rendered-scroll");

    // Unified diff input (fallback when previewProposal has not returned before/after yet)
    await app.press("id:sc-unified");
    await app.waitFor("id:diff-md-hunk-divider");
    const unifiedRendered = app.texts("id:diff-rendered-scroll").join("\n");
    expect(unifiedRendered).toContain("变更片段");
    expect(unifiedRendered).toContain("stable convergence");
    expect(unifiedRendered).not.toContain("--- a/protocols/scvi.md");

    // Pure new document -> renders Markdown with "新增内容" badge
    await app.press("id:sc-newdoc");
    await app.waitFor("id:diff-new-doc-badge");
    expect(app.texts("id:diff-new-doc-badge").join("")).toContain("新增内容");
    expect(app.texts("id:diff-rendered-scroll").join("\n")).toContain("Spatial Spot QC");

    // XSS / remote tracking pixel -> neutralized to safe text & [image: SpyPixel] placeholder
    await app.press("id:sc-xss");
    await app.waitFor("id:diff-rendered-scroll");
    const xssText = app.texts("id:diff-rendered-scroll").join("\n");
    expect(xssText).toContain("[image: SpyPixel]");
    expect(xssText).toContain("BadJS");
    expect(xssText).not.toContain("javascript:alert(1)");
    expect(xssText).toContain("SafeDocs");

    // Wide 7-column table + long code block -> renders WideTable for both removed/added rows and never overflows card bounds
    await app.press("id:sc-wide");
    await app.waitFor("id:diff-md-block-removed >> id:wide-table");
    await app.waitFor("id:diff-md-block-added >> id:wide-table");
    const cardBox = app.layout("id:i669-diff-card")!;
    const removedTableBox = app.layout("id:diff-md-block-removed >> id:wide-table")!;
    const addedTableBox = app.layout("id:diff-md-block-added >> id:wide-table")!;
    expect(removedTableBox.x + removedTableBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
    expect(addedTableBox.x + addedTableBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);

    // Whitespace-only diff -> renders friendly hint instead of blank scrollbox
    await app.press("id:sc-whitespace");
    await app.waitFor("id:diff-rendered-whitespace-only");
    expect(app.texts("id:diff-rendered-whitespace-only").join("")).toContain("原始 Diff");

    // Oversized diff -> shows truncation banner with one-click switch to Raw Diff (native DiffView)
    await app.press("id:sc-huge");
    await app.waitFor("id:diff-rendered-truncated-banner");
    await app.press("id:diff-switch-to-raw-btn");
    await app.waitFor("id:diff-native-view");

    // Switching to another document path resets mode cleanly back to Rendered (no raw-mode crosstalk!)
    await app.press("id:sc-rich");
    await app.waitFor("id:diff-rendered-scroll");
    expect(app.shows("id:diff-unified-scroll")).toBe(false);

    // Empty / identical diff -> restrained empty hint
    await app.press("id:sc-empty");
    await app.waitUntil(() => !app.shows("id:diff-native-view") && !app.shows("id:diff-rendered-scroll"));
    expect(app.texts("id:i669-diff-card").join("\n")).toContain("暂无变更");
  });
});
