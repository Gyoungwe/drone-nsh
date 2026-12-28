import { describe, expect, open, test } from "nsh/test";
import {
  buildMarkdownDiffModel,
  looksLikeUnifiedDiff,
  MAX_MD_DIFF_BYTES,
  MAX_MD_DIFF_LINES,
  parseUnifiedDiffToMarkdownBlocks,
} from "./kb-diff-markdown-model";

const HARNESS = "../../../tests/harnesses/screens/knowledge/__i669_kb_diff_markdown_harness__.tsx";

describe("Item #669: kb-diff-markdown-model pure parser", () => {
  test("parses multi-hunk unified diff, strips ---/+++ noise and +/- prefixes, and preserves Markdown syntax", () => {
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

    const removed = model.blocks.filter((b) => b.kind === "removed");
    expect(removed[0]?.markdown).toBe("Old **bold** with `code`");
    expect(removed[0]?.markdown).not.toMatch(/^-/m);
  });

  test("keeps fenced code blocks valid when added/removed lines occur inside a multi-line fence", () => {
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
    expect(nonHunk[0]?.kind).toBe("context");
    expect(nonHunk[0]?.markdown).toBe("```python\nmodel = SCVI(adata)\n```");
    expect(nonHunk[1]?.kind).toBe("removed");
    expect(nonHunk[1]?.markdown).toBe("```python\npatience = 10\n```");
    expect(nonHunk[2]?.kind).toBe("added");
    expect(nonHunk[2]?.markdown).toBe("```python\npatience = 20\n```");
    expect(nonHunk[3]?.kind).toBe("context");
    expect(nonHunk[3]?.markdown).toBe("```python\nmodel.train()\n```");
  });

  test("handles pure newly-created Markdown document without diff headers", () => {
    const md = "# New Protocol\n\n- Step 1\n- Step 2\n";
    expect(looksLikeUnifiedDiff(md)).toBe(false);

    const model = buildMarkdownDiffModel("", md);
    expect(model.sourceKind).toBe("new-doc");
    expect(model.isNewDocument).toBe(true);
    expect(model.hasChanges).toBe(true);
    expect(model.truncated).toBe(false);
    expect(model.blocks.length).toBe(1);
    expect(model.blocks[0]?.kind).toBe("added");
    expect(model.blocks[0]?.markdown).toContain("# New Protocol");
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

describe("Item #669: DiffPreviewCard Rich Markdown Diff UI & toggle", () => {
  test("defaults to Rendered Markdown Diff, strips +/- prefixes, toggles cleanly to Raw Diff, and handles unified diff, new doc, huge diff, and empty states", async () => {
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

    // Oversized diff -> shows truncation banner with one-click switch to Raw Diff (native DiffView)
    await app.press("id:sc-huge");
    await app.waitFor("id:diff-rendered-truncated-banner");
    await app.press("id:diff-switch-to-raw-btn");
    await app.waitFor("id:diff-native-view");

    // Empty / identical diff -> restrained empty hint
    await app.press("id:sc-empty");
    await app.waitUntil(() => !app.shows("id:diff-native-view") && !app.shows("id:diff-rendered-scroll"));
    expect(app.texts("id:i669-diff-card").join("\n")).toContain("暂无变更");
  });
});
