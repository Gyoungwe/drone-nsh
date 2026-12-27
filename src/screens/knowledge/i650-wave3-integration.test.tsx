import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/knowledge/__i650_wave3_integration_harness__.tsx";

describe("Item #650 Wave 3 End-to-End Integration", () => {
  test("memory_ledger_changed live-updates conversation micro-pill, right inspector, and Memory 3-section screen; pill undo calls memory.undoActivity", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
    await app.waitFor("id:i650-w3-integration-harness");

    // Emit live memory_ledger_changed event -> updates micro-pill + right inspector immediately
    await app.press("id:w3-int-emit-ledger");
    await app.waitFor("id:memory-pill-single");
    expect(app.texts("id:memory-pill-single").join(" ")).toContain("干实验默认跑 10.2.151.153");
    await app.waitFor("id:inspector-memory-conflict-card");
    expect(app.texts("id:inspector-memory-conflict-card").join(" ")).toContain("图表字体铁律");
    await app.waitFor("id:inspector-auto-memory-act-live-1");

    // Switch to Memory 3-section screen -> verifies Core Profile, Conflict Inbox, Activity Timeline all live-updated
    await app.press("id:w3-int-tab-memory");
    await app.waitFor("id:core-profile-section");
    expect(app.texts("id:core-profile-section").join(" ")).toContain("干实验默认跑 10.2.151.153");
    await app.waitFor("id:memory-conflict-inbox");
    expect(app.texts("id:memory-conflict-inbox").join(" ")).toContain("图表字体铁律");
    await app.waitFor("id:memory-activity-timeline");
    expect(app.texts("id:memory-activity-timeline").join(" ")).toContain("干实验默认跑 10.2.151.153");

    // Return to Conversation and click [撤销] on micro-pill -> calls memory.undoActivity and cleans state
    await app.press("id:w3-int-tab-conv");
    await app.waitFor("id:memory-pill-undo");
    await app.press("id:memory-pill-undo");
    await app.waitUntil(() => app.texts("id:w3-int-diag").join("").includes("undoActivity:act-live-1"));
    await app.waitUntil(() => !app.shows("id:inspector-auto-memory-act-live-1"));
  });

  test("clicking K3 jump bar opens wide KnowledgeChangeSetView with batch checkboxes and DiffPreviewCard", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
    await app.waitFor("id:i650-w3-integration-harness");

    await app.waitFor("id:turn-k3-review-jump-bar");
    expect(app.texts("id:turn-k3-review-jump-bar").join(" ")).toContain("2");

    await app.press("id:turn-k3-review-jump-bar");
    await app.waitFor("id:knowledge-changeset-view");
    expect(app.shows("id:changeset-group-batch-w3")).toBe(true);
    expect(app.shows("id:changeset-check-k3-1")).toBe(true);
    expect(app.shows("id:changeset-check-k3-2")).toBe(true);
    await app.waitFor("id:changeset-diff-card");
  });
});
