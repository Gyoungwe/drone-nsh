import { describe, expect, open, test } from "nsh/test";
import { buildJobTroubleshootPayload } from "./InspectorComputeTab";
import { countInspectorLinks, linkTargetToPreview } from "./InspectorLinksTab";

const HARNESS = "../../../tests/harnesses/screens/shell/__wave2_inspector_harness__.tsx";

describe("RightInspectorPane 5-tab workbench (总览 / 蜂群 / 关联 / 文件 / 算力)", () => {
  test("pure helpers count links, map link preview, and build structured job troubleshoot payload", () => {
    expect(
      countInspectorLinks({
        sessionId: "sess-lung",
        linkedNotes: [{ id: "n1", path: "a.md", title: "A" }],
        matchedMemories: [{ id: "m1", scope: "project", title: "M", content: "C", updatedAt: 1 }],
        linkedPapers: [{ id: "p1", title: "P" }],
        knowledgeProposals: [
          { id: "kp1", proposalHash: "h1", kind: "create", targetPath: "x.md", title: "X", summary: "S1", status: "pending", createdAt: "2026-12-16T00:00:00Z" },
          { id: "kp2", proposalHash: "h2", kind: "update", targetPath: "y.md", title: "Y", summary: "S2", status: "applied", createdAt: "2026-12-16T00:00:00Z" },
        ],
        memoryProposals: [
          { id: "mp1", sourcePath: "s", sourceSessionId: "sess-lung", title: "MP", summary: "S", suggestedScope: "project", status: "pending" },
          { id: "mp-other", sourcePath: "s2", sourceSessionId: "sess-other", title: "Other", summary: "S", suggestedScope: "project", status: "pending" },
        ],
        memoryConflicts: [
          { conflictId: "c1", kind: "locked_rule", scope: "global", createdAt: "2026-12-27T00:00:00Z", existingTitle: "Font", existingText: "Arial 8pt", candidateTitle: "Font", candidateText: "Times 10pt", reason: "locked", status: "pending" },
          { conflictId: "c2", kind: "rule_contradiction", scope: "global", createdAt: "2026-12-27T00:00:00Z", existingTitle: "Done", existingText: "A", candidateTitle: "B", candidateText: "B", reason: "resolved", status: "resolved" },
        ],
      }),
    ).toBe(4);

    const preview = linkTargetToPreview(
      { kind: "note", id: "n1", title: "DESeq2 手册", path: "protocols/deseq2.md", summary: "Wald test" },
      true,
    );
    expect(preview.info.kind).toBe("笔记");
    expect(preview.body).toBe("Wald test");

    const payload = buildJobTroubleshootPayload(
      {
        id: "job-99",
        hostId: "h1",
        name: "align_reads",
        state: "failed",
        progress: 80,
        elapsed: "12m",
        exitCode: 137,
        logSnippet: "line1\nline2\nCUDA out of memory",
      },
      { id: "h1", label: "Cluster-A", address: "a.edu", scheduler: "slurm", online: true, cpuUsage: 50, memUsage: 90 },
    );
    expect(payload.jobId).toBe("job-99");
    expect(payload.hostLabel).toBe("Cluster-A");
    expect(payload.state).toBe("failed");
    expect(payload.exitCode).toBe(137);
    expect(payload.logTail).toContain("CUDA out of memory");
    expect(payload.prompt).toContain("job-99");
    expect(payload.prompt).toContain("Cluster-A");
  });

  test("switches across 5 tabs, previews linked items in-pane, handles ArtifactPreviewSlot overlay, and sends compute job to assistant", async () => {
    const app = await open(HARNESS, {
      width: 1080,
      height: 780,
      platform: "macos",
    });

    // 1. Default Overview tab shows todos, files, context + compact button, and subagent status
    expect(app.shows("id:inspector-tabs")).toBe(true);
    expect(app.shows("id:inspector-stage-section")).toBe(true);
    expect(app.shows("id:inspector-files-panel")).toBe(true);
    expect(app.shows("id:inspector-context-panel")).toBe(true);
    expect(app.shows("id:inspector-subagents-panel")).toBe(true);
    expect(app.texts()).toContain("1/3");

    await app.press("id:inspector-compact-context-btn");
    expect(app.texts()).toContain("compact:1");

    // External ArtifactPreviewSlot override via clicking a workspace file + returning
    await app.press("id:inspector-file-deseq2.R");
    expect(app.shows("id:inspector-artifact-preview")).toBe(true);
    expect(app.shows("id:external-artifact-slot")).toBe(true);
    expect(app.texts()).toContain("ExternalSlot:deseq2.R");
    await app.press("id:inspector-artifact-close");
    expect(app.shows("id:inspector-artifact-preview")).toBe(false);

    // 2. Switch to Swarm tab (蜂群): shows compact status header + split expand CTA
    await app.press("id:inspector-tab-swarm");
    await app.waitFor("id:inspector-swarm-tab");
    expect(app.shows("id:inspector-swarm-header")).toBe(true);
    expect(app.shows("id:inspector-swarm-expand-split")).toBe(true);

    // 3. Switch to Links tab (关联): shows pinned memory section, notes, memories, papers (wiki proposals decoupled to Knowledge screen)
    await app.press("id:inspector-tab-links");
    await app.waitFor("id:inspector-links-tab");
    expect(app.shows("id:inspector-memory-proposals-section")).toBe(true);
    expect(app.shows("id:inspector-links-notes")).toBe(true);
    expect(app.shows("id:inspector-links-memories")).toBe(true);
    expect(app.shows("id:inspector-links-papers")).toBe(true);
    expect(app.shows("id:inspector-links-proposals")).toBe(false);

    // Clicking a linked note opens right-pane comparison preview without leaving
    await app.press("id:inspector-link-note-note-1");
    expect(app.texts()).toContain("link:note:note-1");
    expect(app.shows("id:inspector-artifact-preview")).toBe(true);
    expect(app.shows("id:inspector-link-preview-body")).toBe(true);
    expect(app.texts().join("\n")).toContain("DESeq2 Wald 检验手册");

    // Return back to Links tab
    await app.press("id:inspector-artifact-close");
    expect(app.shows("id:inspector-artifact-preview")).toBe(false);
    expect(app.shows("id:inspector-links-tab")).toBe(true);

    // 3. Switch to Files tab (文件): shows dedicated tree card & workspace path
    await app.press("id:inspector-tab-files");
    await app.waitFor("id:inspector-files-tab");
    expect(app.shows("id:inspector-files-tree-card")).toBe(true);
    expect(app.shows("id:inspector-tree-file-deseq2.R")).toBe(true);

    // 4. Switch to Compute tab (算力): shows current-project hosts/jobs only, hides other & unscoped logs
    await app.press("id:inspector-tab-compute");
    await app.waitFor("id:inspector-compute-tab");
    expect(app.shows("id:inspector-compute-hosts")).toBe(true);
    expect(app.shows("id:inspector-compute-host-hpc-slurm-1")).toBe(true);
    expect(app.shows("id:inspector-compute-job-job-4091")).toBe(true);
    expect(app.shows("id:inspector-job-log-job-4091")).toBe(true);
    expect(app.shows("id:inspector-compute-job-job-other-proj")).toBe(false);
    expect(app.shows("id:inspector-compute-job-job-unscoped")).toBe(false);
    expect(app.shows("id:inspector-compute-unscoped-hint")).toBe(true);
    expect(app.texts().join("\n")).not.toContain("OTHER_PROJECT_LOG_LEAK");
    expect(app.texts().join("\n")).not.toContain("UNSCOPED_REMOTE_LOG");

    await app.press("id:inspector-job-troubleshoot-job-4091");
    const joined = app.texts().join("\n");
    expect(joined).toContain("troubleshoot:job-4091|BioHPC Slurm|failed|");
    expect(joined).toContain("CUDA out of memory");
  });
});
