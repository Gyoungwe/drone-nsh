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

  test("Unified right rail supports All / Knowledge / Memory segmented filtering", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:inspector-proposal-filter");
    await app.waitFor("id:wiki-proposal-kp-create-spatial-qc");
    await app.waitFor("id:wiki-proposal-kp-update-scvi");
    await app.waitFor("id:memory-proposal-prop-1");
    await app.waitFor("id:memory-proposal-prop-2");

    // Filter: Knowledge proposals only
    await app.press("id:proposal-filter-knowledge");
    await app.waitUntil(() => !app.shows("id:memory-proposal-prop-1"));
    expect(app.shows("id:wiki-proposal-kp-create-spatial-qc")).toBe(true);
    expect(app.shows("id:wiki-proposal-kp-update-scvi")).toBe(true);

    // Filter: Memory proposals only
    await app.press("id:proposal-filter-memory");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-create-spatial-qc"));
    expect(app.shows("id:memory-proposal-prop-1")).toBe(true);
    expect(app.shows("id:memory-proposal-prop-2")).toBe(true);

    // Back to All
    await app.press("id:proposal-filter-all");
    await app.waitFor("id:wiki-proposal-kp-create-spatial-qc");
    expect(app.shows("id:memory-proposal-prop-1")).toBe(true);
  });

  test("Knowledge proposal diff preview expands safely with warnings and accepts with proposalHash + tree refresh", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { previewWarningsMode: true } },
    });

    await app.waitFor("id:wiki-proposal-preview-kp-update-scvi");
    await app.press("id:wiki-proposal-preview-kp-update-scvi");
    await app.waitFor("id:wiki-proposal-diff-kp-update-scvi");
    await app.waitFor("id:wiki-proposal-warnings-kp-update-scvi");

    const diffText = app.texts().join("\n");
    expect(diffText).toContain("early_stopping_patience = 20");
    expect(diffText).toContain("目标笔记在提案生成后已有外部编辑");

    // Accept update proposal -> passes proposalHash & projectCwd, refreshes active note
    await app.press("id:wiki-proposal-accept-kp-update-scvi");
    await app.waitFor("id:harness-wiki-resolve-call");
    expect(app.texts().join("\n")).toContain(
      "wiki:kp-update-scvi:accept:sha256:4a8e1c6f9d2b73e0:/research/lung-gut-atlas",
    );
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-update-scvi"));
    // Updated note content is now visible in KnowledgeEditor
    await app.waitUntil(() => app.texts().join("\n").includes("early_stopping_patience = 20"));

    // Accept create proposal -> new note appears in left KnowledgeTree!
    await app.press("id:wiki-proposal-accept-kp-create-spatial-qc");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-create-spatial-qc"));
    await app.waitUntil(() => app.texts().join("\n").includes("空间转录组斑点质控与边界过滤规程"));
    expect(app.shows("id:knowledge-tree-pane")).toBe(true);
  });

  test("Conflict (CONFLICT) error surfaces explicit InlineBanner without swallowing errors", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { conflictMode: true } },
    });

    await app.waitFor("id:wiki-proposal-accept-kp-update-scvi");
    await app.press("id:wiki-proposal-accept-kp-update-scvi");

    await app.waitFor("id:inspector-proposal-error");
    const errText = app.texts().join("\n");
    expect(errText).toContain("提案处理失败");
    expect(errText).toContain("CONFLICT");
    // Proposal remains pending so user can re-preview or retry
    expect(app.shows("id:wiki-proposal-kp-update-scvi")).toBe(true);
  });

  test("Rejecting all wiki proposals and dismissing all memory proposals auto-collapses the right rail", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:knowledge-rail");
    await app.waitFor("id:wiki-proposal-reject-kp-create-spatial-qc");
    await app.press("id:wiki-proposal-reject-kp-create-spatial-qc");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-create-spatial-qc"));

    await app.press("id:wiki-proposal-reject-kp-update-scvi");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-update-scvi"));

    // Still open because 2 memory proposals remain pending!
    expect(app.shows("id:knowledge-rail")).toBe(true);
    expect(app.shows("id:memory-proposal-prop-1")).toBe(true);

    // Dismiss both memory proposals -> right rail auto-collapses!
    await app.press("id:proposal-open-prop-1");
    await app.waitFor("id:proposal-dismiss-prop-1");
    await app.press("id:proposal-dismiss-prop-1");
    await app.waitUntil(() => !app.shows("id:memory-proposal-prop-1"));

    await app.press("id:proposal-open-prop-2");
    await app.waitFor("id:proposal-dismiss-prop-2");
    await app.press("id:proposal-dismiss-prop-2");

    await app.waitUntil(() => !app.shows("id:knowledge-rail"));
    expect(app.shows("id:inspector-kb-proposals")).toBe(false);
  });

  test("Diff preview renders HTML/script payloads as plain literal text without XSS execution", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { xssDiffMode: true } },
    });

    await app.waitFor("id:wiki-proposal-preview-kp-create-spatial-qc");
    await app.press("id:wiki-proposal-preview-kp-create-spatial-qc");
    await app.waitFor("id:wiki-proposal-diff-kp-create-spatial-qc");

    expect(app.texts().join("\n")).toContain('+<script>alert("xss")</script>');
  });

  test("Re-previewing after CONFLICT fetches a fresh proposalHash and recovers cleanly", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { conflictRecoverMode: true } },
    });

    await app.waitFor("id:wiki-proposal-preview-kp-update-scvi");
    await app.press("id:wiki-proposal-preview-kp-update-scvi");
    await app.waitFor("id:wiki-proposal-diff-kp-update-scvi");

    // First accept hits CONFLICT and invalidates cached preview
    await app.press("id:wiki-proposal-accept-kp-update-scvi");
    await app.waitFor("id:inspector-proposal-error");

    // Collapse & re-open preview -> must re-fetch fresh proposalHash instead of returning stale cache
    await app.press("id:wiki-proposal-preview-kp-update-scvi");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-diff-kp-update-scvi"));
    await app.press("id:wiki-proposal-preview-kp-update-scvi");
    await app.waitFor("id:wiki-proposal-diff-kp-update-scvi");
    await app.waitUntil(() => app.texts().join("\n").includes("+# refreshed diff v2"));

    // Accept now passes the refreshed proposalHash and succeeds
    await app.press("id:wiki-proposal-accept-kp-update-scvi");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-update-scvi"));
    expect(app.texts().join("\n")).toContain(
      "wiki:kp-update-scvi:accept:sha256:refreshed-hash-v2:/research/lung-gut-atlas",
    );
  });

  test("Unified diff parser counts deleted Markdown --- frontmatter lines and added +++ lines accurately", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { frontmatterDiffMode: true } },
    });

    await app.waitFor("id:wiki-proposal-preview-kp-update-scvi");
    await app.press("id:wiki-proposal-preview-kp-update-scvi");
    await app.waitFor("id:wiki-proposal-diff-kp-update-scvi");

    expect(app.shows("id:wiki-proposal-diff-kp-update-scvi >> text:+1")).toBe(true);
    expect(app.shows("id:wiki-proposal-diff-kp-update-scvi >> text:-2")).toBe(true);
  });

  test("Accepting a wiki proposal while editing an unsaved note preserves the dirty draft and refreshes the tree", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:knowledge-editor-tabs");
    await app.press("id:knowledge-editor-tabs >> text:源码模式");
    await app.waitFor("id:knowledge-editor-input");
    await app.type("id:knowledge-editor-input", "# Unsaved Draft Note\nKeep my local edits!");

    // Accept create proposal for a different note -> tree updates, unsaved draft is NOT overwritten!
    await app.waitFor("id:wiki-proposal-accept-kp-create-spatial-qc");
    await app.press("id:wiki-proposal-accept-kp-create-spatial-qc");
    await app.waitUntil(() => !app.shows("id:wiki-proposal-kp-create-spatial-qc"));
    await app.waitUntil(() => app.texts().join("\n").includes("空间转录组斑点质控与边界过滤规程"));
    expect(app.shows("id:knowledge-editor-input")).toBe(true);
    expect(app.value("id:knowledge-editor-input")).toContain("Keep my local edits!");
  });
});
