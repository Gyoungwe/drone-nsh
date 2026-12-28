import { describe, expect, open, test } from "nsh/test";
import {
  groupChangeSets,
  isK3PendingProposal,
  type KnowledgeChangeSetProposal,
} from "./KnowledgeChangeSetView";

const HARNESS = "../../../tests/harnesses/screens/knowledge/__i650_w3c_changeset_harness__.tsx";

describe("Item #650 W3-C: KnowledgeChangeSetView & KnowledgeScreenBody", () => {
  test("groupChangeSets groups K3 pending proposals by batchId and falls back to single-item groups", () => {
    const proposals: KnowledgeChangeSetProposal[] = [
      { id: "a", proposalHash: "1", title: "A", targetPath: "Wiki/a.md", summary: "s", kind: "update", tier: "K3", batchId: "b1", createdAt: "", status: "pending" },
      { id: "b", proposalHash: "2", title: "B", targetPath: "Wiki/b.md", summary: "s", kind: "update", tier: "K3", batchId: "b1", createdAt: "", status: "pending" },
      { id: "c", proposalHash: "3", title: "C", targetPath: "Inbox/c.md", summary: "s", kind: "update", createdAt: "", status: "pending" },
      { id: "k1", proposalHash: "4", title: "K1", targetPath: "Wiki/k1.md", summary: "s", kind: "create", tier: "K1", createdAt: "", status: "pending" },
      { id: "done", proposalHash: "5", title: "D", targetPath: "Wiki/d.md", summary: "s", kind: "update", tier: "K3", createdAt: "", status: "applied" },
    ];
    expect(isK3PendingProposal(proposals[0]!)).toBe(true);
    expect(isK3PendingProposal(proposals[2]!)).toBe(true);
    expect(isK3PendingProposal(proposals[3]!)).toBe(false);
    expect(isK3PendingProposal(proposals[4]!)).toBe(false);

    const groups = groupChangeSets(proposals);
    expect(groups.length).toBe(2);
    expect(groups[0]?.batchId).toBe("b1");
    expect(groups[0]?.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(groups[1]?.batchId).toBe("single:c");
    expect(groups[1]?.items.map((i) => i.id)).toEqual(["c"]);
  });

  test("auto-hides when 0 K3 pending, supports batch select/approve with partial conflict, diff preview, and history undo/conflict", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
    await app.waitFor("id:w3c-changeset-harness");
    await app.waitFor("id:knowledge-changeset-view");

    // Grouped by batch-alpha + single:k3-3, initially all 3 selected
    expect(app.shows("id:changeset-group-batch-alpha")).toBe(true);
    expect(app.shows("id:changeset-group-single:k3-3")).toBe(true);
    expect(app.texts("id:changeset-selected-count").join("")).toContain("已选 3 / 3 篇");
    expect(app.shows("id:changeset-diff-card")).toBe(true);
    // Item #650 polish: left card has no duplicate per-row accept/reject buttons; Diff header states K3 reason
    expect(app.shows("id:changeset-accept-k3-1")).toBe(false);
    expect(app.shows("id:changeset-reject-k3-1")).toBe(false);
    expect(app.texts("id:diff-header-subtitle").join("")).toContain("核心 Wiki 改写 · 需人工确认");

    // Uncheck "Select all" -> selection MUST stay at 0 / 3 (regression: must not snap back to 3 / 3)
    await app.press("id:changeset-select-all");
    await app.waitUntil(() => app.texts("id:changeset-selected-count").join("").includes("已选 0 / 3 篇"));
    // Re-check "Select all" -> returns to 3 / 3
    await app.press("id:changeset-select-all");
    await app.waitUntil(() => app.texts("id:changeset-selected-count").join("").includes("已选 3 / 3 篇"));

    // Uncheck k3-3 -> selected count drops to 2 / 3
    await app.press("id:changeset-check-k3-3");
    await app.waitUntil(() => app.texts("id:changeset-selected-count").join("").includes("已选 2 / 3 篇"));

    // Batch accept selected (k3-1 succeeds, k3-2 returns CONFLICT)
    await app.press("id:changeset-batch-accept");
    await app.waitFor("id:changeset-conflict-k3-2");
    expect(app.shows("id:changeset-item-k3-1")).toBe(false);
    expect(app.texts("id:changeset-conflict-k3-2").join("")).toContain("笔记已被手动修改");

    // Switch to history tab: K1 undo succeeds, K2 rollback shows CONFLICT banner
    await app.press("id:changeset-tab-history");
    await app.waitFor("id:changeset-history-list");
    await app.press("id:changeset-history-undo-hist-k1");
    await app.waitUntil(() => app.texts("id:w3c-diag").join("").includes("undo:hist-k1"));
    await app.press("id:changeset-history-undo-hist-k2");
    await app.waitFor("id:changeset-history-conflict-hist-k2");
    expect(app.texts("id:changeset-history-conflict-hist-k2").join("")).toContain("用户已手动编辑");

    // Empty mode: 0 K3 pending renders nothing (no nagging zero-state banner)
    await app.press("id:w3c-mode-empty");
    await app.waitUntil(() => !app.shows("id:knowledge-changeset-view"));
    expect(app.shows("id:knowledge-changeset-view")).toBe(false);
  });

  test("KnowledgeScreenBody hides top bar button when K3 count === 0 (ignoring legacy mixed pendingCount) and switches cleanly to ChangeSetView when K3 > 0", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
    await app.waitFor("id:w3c-changeset-harness");

    // Body with 0 K3 (even though legacy pendingCount=5 is passed) -> top bar button completely hidden
    await app.press("id:w3c-mode-body-zero");
    await app.waitFor("id:knowledge-screen");
    expect(app.shows("id:knowledge-k3-pending-btn")).toBe(false);
    expect(app.shows("id:knowledge-pending")).toBe(false);

    // Body with 3 K3 -> top bar button shows K3-only count and opens KnowledgeChangeSetView
    await app.press("id:w3c-mode-body-k3");
    await app.waitFor("id:knowledge-k3-pending-btn");
    expect(app.texts("id:knowledge-k3-pending-btn").join("")).toContain("待审变更 (3)");

    await app.press("id:knowledge-k3-pending-btn");
    await app.waitFor("id:knowledge-changeset-view");
    expect(app.shows("id:knowledge-vault-tab-body")).toBe(false);

    // Back button returns cleanly to vault stage
    await app.press("id:changeset-back-btn");
    await app.waitFor("id:knowledge-vault-tab-body");
    expect(app.shows("id:knowledge-changeset-view")).toBe(false);
  });

  test("Stage 2A regressions: default rendered Markdown diff, single diff prefix in raw mode, K3 apply/reject labels, compact 390px segmented labels, K3 Applied badge & stay on history at 0 pending", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
    await app.waitFor("id:changeset-diff-card");
    // Item #669: default mode is Rich Markdown Diff ("渲染对比")
    await app.waitFor("id:diff-rendered-scroll");
    expect(app.shows("id:diff-unified-scroll")).toBe(false);

    // Switch to Raw Diff ("原始 Diff") -> P1-4: single prefix in unified diff (no "- -" or "+ +")
    await app.press("id:diff-mode-raw");
    await app.waitFor("id:diff-unified-scroll");
    const diffText = app.texts("id:diff-unified-scroll").join("\n");
    expect(diffText).not.toContain("- -");
    expect(diffText).not.toContain("+ +");
    expect(diffText).toContain("-old line");
    expect(diffText).toContain("+new line");
    expect(app.texts("id:diff-apply-btn").join("")).toContain("采纳此篇");
    expect(app.texts("id:diff-reset-btn").join("")).toContain("忽略此篇");

    // P1-3: compact 390px viewport uses concise tab labels ("待审" / "近期历史")
    await app.press("id:w3c-mode-narrow");
    await app.waitUntil(() => app.texts("id:changeset-tab-history").join("").includes("近期历史"));
    expect(app.texts("id:changeset-tab-pending").join("")).toContain("待审");
    expect(app.texts("id:changeset-tab-history").join("")).not.toContain("近期自动沉淀与已采纳历史");

    // P2-3: history tab shows "K3 已采纳" and stays open even after K3 pending clears to 0
    await app.press("id:changeset-tab-history");
    await app.waitFor("id:changeset-history-item-hist-k3");
    expect(app.texts("id:changeset-history-item-hist-k3").join(" ")).toContain("K3 已采纳");
    await app.press("id:w3c-mode-clear-pending");
    await app.waitFor("id:changeset-history-list");
    expect(app.shows("id:knowledge-changeset-view")).toBe(true);
  });

  test("Item #656 P1-2 + Perf #1: DiffPreviewCard computed diff reacts on proposal switch, shows truncated badge on large diff, and keeps header inside bounds at 1440/1024/390", async () => {
    for (const vp of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
      const app = await open(HARNESS, { width: vp.width, height: vp.height, platform: "macos" });
      await app.waitFor("id:changeset-diff-card");
      await app.waitFor("id:diff-added-count");
      if (vp.width === 390) {
        await app.press("id:w3c-mode-narrow");
        await app.wait(30);
      }

      const card = app.layout("id:changeset-diff-card")!;
      const added = app.layout("id:diff-added-count")!;
      const removed = app.layout("id:diff-removed-count")!;
      expect(added.x + added.width).toBeLessThanOrEqual(card.x + card.width + 1);
      expect(removed.x + removed.width).toBeLessThanOrEqual(card.x + card.width + 1);

      // Switch to k3-2 (430-line large diff) -> computed() diff must reactively update to truncated badge without +N/-M
      await app.press("id:changeset-select-k3-2");
      await app.waitFor("id:diff-truncated-badge");
      expect(app.texts("id:diff-truncated-badge").join("")).toContain("大文档已折叠");
      expect(app.shows("id:diff-added-count")).toBe(false);
      expect(app.shows("id:diff-removed-count")).toBe(false);
      const badge = app.layout("id:diff-truncated-badge")!;
      expect(badge.x + badge.width).toBeLessThanOrEqual(card.x + card.width + 1);
    }
  });
});
