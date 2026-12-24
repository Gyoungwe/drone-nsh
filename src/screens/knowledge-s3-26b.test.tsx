import { describe, expect, open, test } from "nsh/test";
import { extractSearchSnippet, sections, stripDuplicateH1 } from "./knowledge/notes";

const HARNESS = "../../tests/harnesses/screens/knowledge/__s3_26b_harness__.tsx";

describe("S3-26b Knowledge & Memory Screen Redesign", () => {
  test("stripDuplicateH1 collapses matching H1 while preserving non-matching H1 and subheadings", () => {
    const raw = "# scVI 标准参数\n\n## 隐空间\n- n_latent = 30\n";
    expect(stripDuplicateH1(raw, "scVI 标准参数")).toBe("## 隐空间\n- n_latent = 30\n");
    expect(stripDuplicateH1(raw, "不同标题")).toBe(raw);
    const parts = sections(raw, "", "protocols/scvi.md", "scVI 标准参数");
    expect(parts.map((p) => p.title)).toEqual(["隐空间"]);

    const snippet = extractSearchSnippet("---\ntags: [a]\n---\n# 标题\n核心指标 iLISI >= 2.1", "iLISI");
    expect(snippet).toContain("iLISI >= 2.1");
  });

  test("Plan B minimalist proposal right rail works on both tabs, selects target project, and auto-collapses when empty", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    // Right rail shows ONLY proposals inbox (no outline/backlinks/related/diff cards)
    await app.waitFor("id:inspector-kb-proposals");
    await app.waitFor("id:knowledge-rail");
    await app.waitFor("id:rail-resize");
    expect(app.shows("id:note-outline")).toBe(false);
    expect(app.shows("id:note-backlinks")).toBe(false);
    expect(app.shows("id:note-related")).toBe(false);
    expect(app.shows("id:inspector-kb-diff-section")).toBe(false);

    // Pending proposals button is visible on Vault tab AND stays visible on Shared Memory tab!
    expect(app.shows("id:knowledge-pending")).toBe(true);
    await app.press("共享记忆");
    await app.waitFor("id:shared-memory-pane");
    expect(app.shows("id:knowledge-pending")).toBe(true);
    expect(app.shows("id:inspector-kb-proposals")).toBe(true);

    // Expand proposal 1, pick target project explicitly, and accept to project
    await app.press("id:proposal-open-prop-1");
    await app.waitFor("id:proposal-target-project-prop-1");
    await app.press("id:proposal-target-project-prop-1");
    await app.waitFor("id:proposal-target-menu-prop-1");
    await app.press("id:proposal-target-option-prop-1-proj-2");
    await app.press("id:proposal-accept-project-prop-1");

    await app.waitFor("id:harness-resolve-call");
    expect(app.texts().join("\n")).toContain("resolve:prop-1:accept_project:/research/virome-pipeline");

    // Dismiss remaining proposal -> right rail auto-collapses when pending count reaches 0
    await app.press("id:proposal-open-prop-2");
    await app.waitFor("id:proposal-dismiss-prop-2");
    await app.press("id:proposal-dismiss-prop-2");
    await app.waitUntil(() => !app.shows("id:knowledge-rail"));
    expect(app.shows("id:inspector-kb-proposals")).toBe(false);
  });

  test("Proposal resolve failure surfaces explicit error banner instead of swallowing errors", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { failProposal: true } },
    });

    await app.waitFor("id:inspector-kb-proposals");
    await app.press("id:proposal-open-prop-1");
    await app.waitFor("id:proposal-accept-project-prop-1");
    await app.press("id:proposal-accept-project-prop-1");

    await app.waitFor("id:inspector-proposal-error");
    expect(app.texts().join("\n")).toContain("提案处理失败");
    expect(app.texts().join("\n")).toContain("无法处理该记忆提案");
  });

  test("Top-bar Outline & Relations popover shows headings, backlinks, related notes, and properties", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:knowledge-outline-popover-btn");
    await app.press("id:knowledge-outline-popover-btn");
    await app.waitFor("id:knowledge-outline-popover");
    await app.waitFor("id:knowledge-popover-outline");
    await app.waitFor("id:knowledge-popover-backlinks");
    await app.waitFor("id:knowledge-popover-related");
    await app.waitFor("id:knowledge-popover-properties");

    const popText = app.texts().join("\n");
    expect(popText).toContain("参数配置");
    expect(popText).toContain("质量门槛");
    expect(popText).toContain("IL17A+ 黏膜迁移亚群标志基因");
    expect(popText).toContain("拟批量差异表达核查清单");

    await app.press("id:knowledge-outline-popover-close");
    await app.waitUntil(() => !app.shows("id:knowledge-outline-popover"));
  });

  test("Narrow stage (< 720px) switches both Vault and Shared Memory tabs to compact top switcher bars", async () => {
    const app = await open(HARNESS, {
      width: 1080,
      height: 760,
      platform: "macos",
    });

    // At 1080px with sidebar(248) + inspector(296), stageWidth < 720 -> narrow switcher active!
    await app.waitFor("id:knowledge-narrow-switcher");
    expect(app.shows("id:knowledge-tree-pane")).toBe(false);

    // Open note switcher menu and switch to another note
    await app.press("id:knowledge-note-switcher-trigger");
    await app.waitFor("id:knowledge-note-switcher-menu");
    await app.press("id:knowledge-switcher-note-kn-pseudobulk");
    await app.waitUntil(() => app.texts().join("\n").includes("protocols/pseudobulk-deseq2.md"));

    // Switch to Shared Memory tab -> compact top scope switcher active!
    await app.press("共享记忆");
    await app.waitFor("id:memory-narrow-switcher");
    expect(app.shows("id:memory-scope-sidebar")).toBe(false);
    await app.press("id:memory-scope-switcher-trigger");
    await app.waitFor("id:memory-scope-switcher-menu");
    await app.press("id:memory-scope-project-proj-1");
    await app.waitUntil(() => app.texts().join("\n").includes("scVI 批次校正基准参数"));
  });

  test("Folder expand/collapse arrows reactively toggle ▾/▸, bind vault picks folder, and tidy passes mode", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    // Top folders are auto-expanded with vector chevron-down (zero Unicode ▾)
    await app.waitFor("id:knowledge-node-arrow-kn-root-protocols");
    expect(app.shows("id:ui-icon-chevron-down")).toBe(true);

    // Collapse all -> arrows turn to vector chevron-right (zero Unicode ▸)
    await app.press("id:knowledge-toggle-folders");
    await app.waitUntil(() => !app.shows("id:knowledge-node-kn-scvi"));
    expect(app.shows("id:ui-icon-chevron-right")).toBe(true);

    // Bind vault modal has native folder picker and "绑定并切换" label
    await app.press("id:knowledge-vault-btn");
    await app.waitFor("id:knowledge-vault-pick-btn");
    expect(app.texts().join("\n")).toContain("绑定并切换");
    await app.press("id:knowledge-vault-pick-btn");
    await app.waitUntil(() => app.value("id:knowledge-vault-path-input") === "/research/obsidian-vault");
    await app.press("id:knowledge-vault-bind-btn");

    // Post-bind tidy prompt: choose check-only mode and verify passthrough + banner
    await app.waitFor("id:knowledge-tidy-prompt-modal");
    await app.press("仅巡检报告（不改写原笔记）");
    await app.press("id:knowledge-tidy-prompt-run-btn");
    await app.waitFor("id:knowledge-tidy-banner");
    expect(app.texts().join("\n")).toContain("tidy:check-only");
    expect(app.texts().join("\n")).toContain("仅巡检未改写");
  });

  test("Note inline rename & delete with confirmation, and Shared Memory delete passes projectCwd", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:knowledge-rename-btn");
    await app.press("id:knowledge-rename-btn");
    await app.waitFor("id:knowledge-rename-input");
    await app.clear("id:knowledge-rename-input");
    await app.type("id:knowledge-rename-input", "protocols/scvi-v2.md");
    await app.press("id:knowledge-rename-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("protocols/scvi-v2.md"));

    // Delete note with two-step confirmation
    await app.press("id:knowledge-delete-btn");
    await app.waitFor("id:knowledge-delete-confirm-btn");
    await app.press("id:knowledge-delete-confirm-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("已删除笔记"));

    // Shared Memory delete passes projectCwd
    await app.press("共享记忆");
    await app.waitFor("id:memory-scope-project-proj-1");
    await app.press("id:memory-scope-project-proj-1");
    await app.waitFor("id:memory-item-delete-mem-proj-1");
    await app.press("id:memory-item-delete-mem-proj-1");
    await app.waitFor("id:memory-item-delete-confirm-mem-proj-1");
    await app.press("id:memory-item-delete-confirm-mem-proj-1");
    await app.waitFor("id:harness-remove-call");
    expect(app.texts().join("\n")).toContain("remove:mem-proj-1:/research/lung-gut-atlas");
  });

  test("Empty vault state shows unified EmptyState with Bind Local Knowledge Base CTA", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { startNoVault: true } },
    });

    await app.waitFor("id:knowledge-empty-vault");
    await app.waitFor("id:knowledge-empty-bind-btn");
    expect(app.texts().join("\n")).toContain("尚未绑定本地知识库");
  });

  test("Fast note switch A->B prevents stale relations A from overwriting B", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { raceRelations: true } },
    });

    // Wait for auto-opened note A, then immediately switch to note B before A's 120ms relations resolves
    await app.waitFor("id:knowledge-node-kn-pseudobulk");
    await app.press("id:knowledge-node-kn-pseudobulk");
    await app.waitUntil(() => app.texts().join("\n").includes("protocols/pseudobulk-deseq2.md"));

    // Wait past A's 120ms delayed relations response and open Outline & Relations popover
    await new Promise((r) => setTimeout(r, 180));
    await app.press("id:knowledge-outline-popover-btn");
    await app.waitFor("id:knowledge-popover-backlinks");
    const text = app.texts().join("\n");
    expect(text).toContain("FRESH_BACKLINK_FOR_B");
    expect(text).not.toContain("STALE_BACKLINK_FROM_A");
  });

  test("Plan B right rail still auto-collapses after clicking Pending Proposals shortcut and clearing all proposals", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:knowledge-pending");
    await app.press("id:knowledge-pending");
    await app.waitFor("id:inspector-kb-proposals");

    await app.press("id:proposal-open-prop-1");
    await app.waitFor("id:proposal-dismiss-prop-1");
    await app.press("id:proposal-dismiss-prop-1");

    await app.press("id:proposal-open-prop-2");
    await app.waitFor("id:proposal-dismiss-prop-2");
    await app.press("id:proposal-dismiss-prop-2");

    await app.waitUntil(() => !app.shows("id:knowledge-rail"));
    expect(app.shows("id:inspector-kb-proposals")).toBe(false);
  });

  test("pickVaultFolder PRIVATE_PATH error surfaces bind error without falling back to pickProjectFolder", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { failPickPrivate: true } },
    });

    await app.waitFor("id:knowledge-vault-btn");
    await app.press("id:knowledge-vault-btn");
    await app.waitFor("id:knowledge-vault-pick-btn");
    await app.press("id:knowledge-vault-pick-btn");

    await app.waitFor("id:knowledge-vault-error");
    expect(app.shows("id:harness-fallback-pick-called")).toBe(false);
  });

  test("SharedMemoryPane preserves distinct project entries that share the same host ref id", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { duplicateMemoryIds: true } },
    });

    await app.waitFor("id:knowledge-top-tabs");
    await app.press("共享记忆");
    await app.waitFor("id:memory-scope-project-proj-1");

    await app.press("id:memory-scope-project-proj-1");
    await app.waitUntil(() => app.texts().join("\n").includes("Project 1 Shared Ref ID"));

    await app.press("id:memory-scope-project-proj-2");
    await app.waitUntil(() => app.texts().join("\n").includes("Project 2 Shared Ref ID"));
  });

  test("Default workspace proposal acceptance passes undefined projectCwd instead of empty string", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { defaultWorkspaceMode: true } },
    });

    await app.waitFor("id:inspector-kb-proposals");
    await app.press("id:proposal-open-prop-1");
    await app.waitFor("id:proposal-accept-project-prop-1");
    await app.press("id:proposal-accept-project-prop-1");

    await app.waitFor("id:harness-resolve-call");
    expect(app.texts().join("\n")).toContain("resolve:prop-1:accept_project:UNDEFINED");
  });
});
