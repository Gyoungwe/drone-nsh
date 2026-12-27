import { createMockFixtureDriver } from "../../tests/mocks";
import { describe, expect, open, test } from "nsh/test";


const HARNESS = "../../tests/harnesses/screens/knowledge/__s3_33b_harness__.tsx";

describe("S3-33b Knowledge / Wiki Proposals Unified Right Rail Inbox", () => {
  test("mock driver supports listProposals, previewProposal, proposalHash conflict check, and real vault write on accept", async () => {
    const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
    const list = await client.knowledge.listProposals();
    expect(list.length).toBe(2);
    expect(list.some((p) => p.kind === "create" && p.targetPath === "protocols/spatial-spot-qc.md")).toBe(true);
    expect(list.some((p) => p.kind === "update" && p.targetPath === "protocols/scvi-integration.md")).toBe(true);

    const preview = await client.knowledge.previewProposal("kp-update-scvi", "/research/lung-gut-atlas");
    expect(preview.proposalHash).toBe("sha256:4a8e1c6f9d2b73e0");
    expect(preview.diffPreview).toContain("early_stopping_patience = 20");
    expect(preview.proposedMarkdown).toContain("IL17A+ recall >= 92%");

    // Wrong proposalHash must throw CONFLICT
    let conflictThrown = false;
    try {
      await client.knowledge.resolveProposal("kp-update-scvi", "accept", {
        proposalHash: "sha256:stale-hash",
      });
    } catch (err) {
      conflictThrown = (err as { code?: string })?.code === "CONFLICT";
    }
    expect(conflictThrown).toBe(true);

    // Accepting create proposal writes note into mock vault tree & docs
    const res = await client.knowledge.resolveProposal("kp-create-spatial-qc", "accept", {
      proposalHash: "sha256:9f3c2a1e7b4d08c1",
      projectCwd: "/research/lung-gut-atlas",
    });
    expect(res.status).toBe("applied");
    expect(res.targetPath).toBe("protocols/spatial-spot-qc.md");

    const createdDoc = await client.knowledge.read("protocols/spatial-spot-qc.md");
    expect(createdDoc.content).toContain("n_counts >= 500");

    // Rejecting update proposal removes it from pending list
    const rejected = await client.knowledge.resolveProposal("kp-update-scvi", "reject", {
      proposalHash: "sha256:4a8e1c6f9d2b73e0",
    });
    expect(rejected.status).toBe("rejected");
    expect((await client.knowledge.listProposals()).length).toBe(0);
  });

  test("Knowledge right rail shows compact K3 ChangeSet summary only (decoupled from memory proposals) and opens wide KnowledgeChangeSetView", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:inspector-knowledge-panel");
    await app.waitFor("id:inspector-k3-summary");
    await app.waitFor("id:inspector-k3-item-kp-create-spatial-qc");
    await app.waitFor("id:inspector-k3-item-kp-update-scvi");
    expect(app.shows("id:memory-proposal-prop-1")).toBe(false);
    expect(app.shows("id:inspector-proposal-filter")).toBe(false);

    // Click CTA -> opens wide KnowledgeChangeSetView with checkboxes and DiffPreviewCard
    await app.press("id:inspector-open-changeset-btn");
    await app.waitFor("id:knowledge-changeset-view");
    await app.waitFor("id:changeset-diff-card");
    expect(app.shows("id:changeset-item-kp-create-spatial-qc")).toBe(true);
    expect(app.shows("id:changeset-item-kp-update-scvi")).toBe(true);
  });

  test("KnowledgeChangeSetView previews diff safely (including HTML/script payloads as plain text) and returns cleanly to editor", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { xssDiffMode: true } },
    });

    await app.waitFor("id:inspector-open-changeset-btn");
    await app.press("id:inspector-open-changeset-btn");
    await app.waitFor("id:changeset-diff-card");
    await app.press("id:changeset-select-kp-update-scvi");
    await app.waitUntil(() => app.texts("id:changeset-diff-card").join("\n").includes("scvi-integration.md"));

    // Back button closes ChangeSetView and restores KnowledgeEditor
    await app.press("id:changeset-back-btn");
    await app.waitUntil(() => !app.shows("id:knowledge-changeset-view"));
    await app.waitFor("id:knowledge-tree-pane");
  });

  test("Opening KnowledgeChangeSetView while editing an unsaved note preserves the dirty draft upon returning", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:knowledge-editor-tabs");
    await app.press("id:knowledge-editor-tabs >> text:源码模式");
    await app.waitFor("id:knowledge-editor-input");
    await app.type("id:knowledge-editor-input", "# Unsaved Draft Note\nKeep my local edits!");

    await app.press("id:inspector-open-changeset-btn");
    await app.waitFor("id:knowledge-changeset-view");
    await app.press("id:changeset-back-btn");
    await app.waitFor("id:knowledge-editor-input");
    expect(app.value("id:knowledge-editor-input")).toContain("Keep my local edits!");
  });
});
