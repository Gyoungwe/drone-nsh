import { describe, expect, test } from "nsh/test";
import type { KnowledgeNode } from "../../client";
import { computeLineDiff, MAX_LINE_DIFF_LINES } from "./DiffPreviewCard";
import {
  formatLocalShortDateTime,
  knowledgeProposalTierLabel,
  resolveKnowledgeUndoConflictMessage,
  resolveMemoryUndoConflictMessage,
  stripRawConflictCode,
} from "./knowledge-undo-helpers";
import { visibleNote, visibleTree } from "./notes";

describe("DiffPreviewCard computeLineDiff large-file guard", () => {
  test("computes full LCS rows for normal-sized notes", () => {
    const diff = computeLineDiff("a\nb\nc", "a\nB\nc\nd");
    expect(diff.truncated).toBe(false);
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
    expect(diff.rows.length).toBeGreaterThan(0);
  });

  test("returns zero changes quickly for identical large notes", () => {
    const big = Array.from({ length: MAX_LINE_DIFF_LINES + 100 }, (_, i) => `line ${i}`).join("\n");
    const diff = computeLineDiff(big, big);
    expect(diff.truncated).toBe(false);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
    expect(diff.rows).toEqual([]);
  });

  test("falls back without O(mn) DP allocation when line limit or cell budget is exceeded", () => {
    const beforeLines = Array.from({ length: MAX_LINE_DIFF_LINES + 50 }, (_, i) => `row-${i}`);
    const afterLines = [...beforeLines];
    afterLines[100] = "row-100-edited";
    afterLines.splice(101, 0, "row-inserted");
    const diff = computeLineDiff(beforeLines.join("\n"), afterLines.join("\n"));
    expect(diff.truncated).toBe(true);
    expect(diff.rows).toEqual([]);
    expect(diff.removed).toBe(1);
    expect(diff.added).toBe(2);

    // Also triggers when m * n > MAX_LINE_DIFF_CELLS even if both <= MAX_LINE_DIFF_LINES (360 * 360 = 129,600)
    const mediumA = Array.from({ length: 360 }, (_, i) => `m-${i}`).join("\n");
    const mediumB = Array.from({ length: 360 }, (_, i) => (i === 180 ? "m-180-x" : `m-${i}`)).join("\n");
    const mediumDiff = computeLineDiff(mediumA, mediumB);
    expect(mediumDiff.truncated).toBe(true);
    expect(mediumDiff.rows).toEqual([]);
    expect(mediumDiff.added).toBe(1);
    expect(mediumDiff.removed).toBe(1);
  });
});

describe("notes.ts hidden tag & folder alignment with backend knowledge-helpers", () => {
  test("hides bare system/template/index tags while preserving non-hidden user tags", () => {
    for (const tag of ["system", "#system", "System", "template", "index", "drone/system", "drone/system/meta"]) {
      expect(visibleNote("Wiki/n.md", "n", [tag])).toBe(false);
      expect(visibleNote("Wiki/n.md", "n", [], `---\ntags: [${tag}]\n---\n# Note`)).toBe(false);
    }
    for (const tag of ["research", "checklist", "navigation", "user/system", "rna-seq"]) {
      expect(visibleNote("Wiki/n.md", "n", [tag], `---\ntags: [${tag}]\n---\n# Note`)).toBe(true);
    }
  });

  test("hides backend-aligned system/template/asset/dot folders and Chinese hidden folders", () => {
    const hiddenDirs = [
      "indexes", "templates", "attachments", "_templates", "_index", "_system", "_meta",
      "system", "meta", "assets", "images", "00-system", "00-templates", "99-templates",
      ".obsidian", ".git", "模板", "笔记模板", "附件", "索引", "系统",
    ];
    for (const dir of hiddenDirs) {
      expect(visibleNote(`${dir}/note.md`, "Note")).toBe(false);
    }
    const tree: KnowledgeNode[] = [
      { id: "f1", kind: "folder", title: "_system", path: "_system", children: [{ id: "n1", kind: "note", title: "x", path: "_system/x.md" }] },
      { id: "f2", kind: "folder", title: "00-templates", path: "00-templates", children: [{ id: "n2", kind: "note", title: "y", path: "00-templates/y.md" }] },
      { id: "f3", kind: "folder", title: "Wiki", path: "Wiki", children: [{ id: "n3", kind: "note", title: "DESeq2", path: "Wiki/DESeq2.md" }] },
    ];
    const filtered = visibleTree(tree);
    expect(filtered.map((n) => n.path)).toEqual(["Wiki"]);
  });
});

describe("knowledge-undo-helpers", () => {
  test("formats local short datetime, K1-K3 labels, and strips raw CONFLICT error codes", () => {
    const formatted = formatLocalShortDateTime("2026-12-27T10:15:00Z");
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(formatLocalShortDateTime("not-a-date")).toBe("not-a-date");

    expect(knowledgeProposalTierLabel("K1", true)).toBe("K1 新建");
    expect(knowledgeProposalTierLabel("K2", false)).toBe("K2 Append");
    expect(knowledgeProposalTierLabel("K3", true)).toBe("K3 已采纳");

    expect(stripRawConflictCode("CONFLICT: file changed")).toBe("file changed");
    expect(stripRawConflictCode("CONFLICT：文件已被手动修改")).toBe("文件已被手动修改");
    expect(stripRawConflictCode("更新失败（CONFLICT）")).toBe("更新失败");
    expect(stripRawConflictCode("CONFLICT")).toBe("");

    expect(resolveMemoryUndoConflictMessage(true)).not.toContain("CONFLICT");
    expect(resolveMemoryUndoConflictMessage(false)).not.toContain("CONFLICT");
    expect(resolveKnowledgeUndoConflictMessage(true, "CONFLICT: manual edit")).toBe("manual edit");
  });
});
