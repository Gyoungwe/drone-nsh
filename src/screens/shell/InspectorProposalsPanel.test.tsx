import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/shell/__i650_w3c_inspector_proposals_harness__.tsx";

describe("Item #650 W3-C: InspectorProposalsPanel (decoupled from memory)", () => {
  test("never renders memory proposals or mixed All|Knowledge|Memory filter, shows K3 summary CTA, and caps recent history at 5 with open/undo/conflict", async () => {
    const app = await open(HARNESS, { width: 340, height: 820, platform: "macos" });
    await app.waitFor("id:inspector-knowledge-panel");

    // Zero memory mix: no memory proposals and no All|Knowledge|Memory segmented filter
    const allText = app.texts("id:inspector-knowledge-panel").join("\n");
    expect(allText).not.toContain("应该彻底隐藏的记忆提案");
    expect(app.shows("id:inspector-proposal-filter")).toBe(false);
    expect(app.shows("id:inspector-memory-proposals")).toBe(false);

    // K3 summary with wide-diff CTA
    expect(app.shows("id:inspector-k3-summary")).toBe(true);
    expect(app.texts("id:inspector-k3-count").join("")).toBe("1");
    await app.press("id:inspector-open-changeset-btn");
    await app.waitUntil(() => app.texts("id:w3c-inspector-diag").join("") === "open-changeset");

    // Recent history capped at 5 (h-1..h-5 shown, h-6 omitted)
    expect(app.shows("id:inspector-kb-history")).toBe(true);
    expect(app.shows("id:inspector-history-item-h-1")).toBe(true);
    expect(app.shows("id:inspector-history-item-h-5")).toBe(true);
    expect(app.shows("id:inspector-history-item-h-6")).toBe(false);

    // Open note action
    await app.press("id:inspector-history-open-h-1");
    await app.waitUntil(() => app.texts("id:w3c-inspector-diag").join("") === "open-note:Wiki/note-1.md");

    // Undo K1 succeeds; Undo K2 shows inline CONFLICT feedback
    await app.press("id:inspector-history-undo-h-1");
    await app.waitUntil(() => app.texts("id:w3c-inspector-diag").join("") === "undo:h-1");
    await app.press("id:inspector-history-undo-h-2");
    await app.waitFor("id:inspector-history-conflict-h-2");
    expect(app.texts("id:inspector-history-conflict-h-2").join("")).toContain("笔记已被手动修改");

    // When k3Count === 0, K3 summary hides cleanly while history stays visible
    await app.press("id:w3c-toggle-k3");
    await app.waitUntil(() => !app.shows("id:inspector-k3-summary"));
    expect(app.shows("id:inspector-k3-count")).toBe(false);
    expect(app.shows("id:inspector-kb-history")).toBe(true);
  });
});
