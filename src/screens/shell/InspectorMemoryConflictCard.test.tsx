import { describe, expect, open, test } from "nsh/test";
import { countInspectorLinks } from "./InspectorLinksTab";

const HARNESS = "../../../tests/harnesses/screens/shell/__inspector_memory_lifecycle_harness__.tsx";

describe("Item #650 W3-A InspectorMemoryConflictCard & InspectorLinksTab Decoupling", () => {
  test("0 conflicts hides conflict card completely, caps recent auto memories at 3, and decouples knowledge proposals", async () => {
    const app = await open(HARNESS, { width: 420, height: 720, platform: "macos", host: { params: { hasConflicts: false } } });
    await app.waitFor("id:inspector-links-tab");

    // Conflict card renders 0 height when 0 conflicts
    expect(app.shows("id:inspector-memory-conflict-card")).toBe(false);

    // Knowledge proposals card pile is completely removed from InspectorLinksTab
    expect(app.shows("id:inspector-links-proposals")).toBe(false);
    expect(app.texts().join(" ")).not.toContain("不应在右栏出现");

    // Recent auto-remembered list is capped at 3 items
    expect(app.shows("id:inspector-recent-auto-memories")).toBe(true);
    expect(app.shows("id:inspector-auto-memory-auto-1")).toBe(true);
    expect(app.shows("id:inspector-auto-memory-auto-2")).toBe(true);
    expect(app.shows("id:inspector-auto-memory-auto-3")).toBe(true);
    expect(app.shows("id:inspector-auto-memory-auto-4")).toBe(false);

    // Lightweight Lock & Undo actions work inline
    await app.press("id:inspector-auto-memory-lock-auto-1");
    expect(app.texts("id:inspector-lifecycle-log").join("")).toContain("lock:auto-1:true");

    await app.press("id:inspector-auto-memory-undo-auto-1");
    expect(app.texts("id:inspector-lifecycle-log").join("")).toContain("undo:auto-1");
    expect(app.shows("id:inspector-auto-memory-auto-1")).toBe(false);
  });

  test("L3 locked conflict card renders warn surface header and resolves via keep_existing", async () => {
    const app = await open(HARNESS, { width: 420, height: 720, platform: "macos", host: { params: { hasConflicts: true } } });
    await app.waitFor("id:inspector-memory-conflict-card");
    expect(app.texts("id:inspector-memory-conflict-card").join(" ")).toContain("触碰已加锁铁律");
    expect(app.texts("id:inspector-memory-conflict-badge").join("")).toBe("1");
    expect(app.shows("id:inspector-conflict-existing-diff-cf-locked-1")).toBe(true);
    expect(app.shows("id:inspector-conflict-candidate-diff-cf-locked-1")).toBe(true);

    await app.press("id:conflict-keep-cf-locked-1");
    expect(app.texts("id:inspector-lifecycle-log").join("")).toContain("resolve:cf-locked-1:keep_existing");
    expect(app.shows("id:inspector-memory-conflict-card")).toBe(false);
  });

  test("Item #656 P1-1: blank titles omit dangling colons and long CJK/ASCII spans stay inside 296px right rail", async () => {
    const app = await open(HARNESS, { width: 296, height: 720, platform: "macos", host: { params: { blankLongConflict: true } } });
    await app.waitFor("id:inspector-memory-conflict-card");
    const texts = app.texts();
    expect(texts).toContain("已加锁铁律");
    expect(texts).toContain("新提取候选");
    expect(texts).not.toContain("已加锁铁律：");
    expect(texts).not.toContain("新提取候选：");

    const card = app.layout("id:inspector-memory-conflict-card")!;
    const existingDiff = app.layout("id:inspector-conflict-existing-diff-cf-blank-long")!;
    const candidateDiff = app.layout("id:inspector-conflict-candidate-diff-cf-blank-long")!;
    expect(existingDiff.x + existingDiff.width).toBeLessThanOrEqual(card.x + card.width + 1);
    expect(candidateDiff.x + candidateDiff.width).toBeLessThanOrEqual(card.x + card.width + 1);
  });

  test("regression: Inspector recent auto-memory surfaces CONFLICT error inline instead of swallowing it", async () => {
    const app = await open(HARNESS, { width: 420, height: 720, platform: "macos", host: { params: { hasConflicts: false, undoConflict: true } } });
    await app.waitFor("id:inspector-auto-memory-undo-auto-1");
    await app.press("id:inspector-auto-memory-undo-auto-1");
    await app.waitFor("id:inspector-auto-memory-error");
    const errText = app.texts("id:inspector-auto-memory-error").join("");
    expect(errText).toContain("无法自动撤销");
    expect(errText).not.toContain("CONFLICT");
  });

  test("countInspectorLinks counts only linked assets + pending L3 conflicts", () => {
    expect(
      countInspectorLinks({
        sessionId: "s1",
        linkedNotes: [{ id: "n1", path: "a.md", title: "N1" }],
        linkedPapers: [{ id: "p1", title: "P1" }],
        knowledgeProposals: [
          { id: "kp1", proposalHash: "h", kind: "update", targetPath: "x.md", title: "X", summary: "S", status: "pending", createdAt: "2026-12-27T00:00:00Z" },
        ],
        memoryProposals: [
          { id: "mp1", sourcePath: "s", sourceSessionId: "s1", title: "M", summary: "S", suggestedScope: "global", status: "pending" },
        ],
        memoryConflicts: [
          { conflictId: "c1", kind: "locked_rule", scope: "global", createdAt: "2026-12-27T00:00:00Z", existingTitle: "A", existingText: "1", candidateTitle: "A", candidateText: "2", reason: "locked", status: "pending" },
        ],
      }),
    ).toBe(3);
  });
});
