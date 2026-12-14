import { describe, expect, open, test } from "nsh/test";

test("项目新建与迁移选择目录后仍可修改路径", async () => {
  const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.press("id:project-migrate-toggle-btn");
  await app.press("id:project-migrate-pick");
  await app.press("id:project-migrate-cwd-btn");
  await app.waitFor("/research/研究资料");
  await app.press("id:project-create-open-btn");
  await app.type("id:project-create-name-input", "新课题");
  await app.press("id:project-create-pick");
  await app.type("id:project-create-cwd-input", "/第二期");
  await app.press("id:project-create-submit-btn");
  await app.waitFor("/research/研究资料/第二期");
});

describe("NSH-8c ProjectsScreen & Knowledge/Memory Screen Upgrades", () => {
  test("ProjectsScreen collapses path migration by default, validates & migrates on expand, edits background, and renders recent batches", async () => {
    const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:project-detail-name");
    expect(app.texts().join("\n")).toContain("肺肠轴单细胞多组学");

    // 1. Path migration box is collapsed by default
    expect(app.shows("id:project-cwd-input")).toBe(false);
    expect(app.shows("id:project-migrate-inline-box")).toBe(false);

    // 2. Background context & recent batches are immediately visible on first fold
    await app.waitFor("id:project-background-card");
    await app.waitFor("id:project-batch-batch-101");
    expect(app.texts().join("\n")).toContain("scVI v3 跨组织隐空间训练");
    expect(app.texts().join("\n")).toContain("Harmony vs scVI LISI 基准评测");

    // Edit and save project background context
    await app.press("id:project-bg-edit-btn");
    await app.waitFor("id:project-bg-input");
    await app.clear("id:project-bg-input");
    await app.type("id:project-bg-input", "新增 8 例配对供体空间转录组验证队列上下文。");
    await app.press("id:project-bg-save-btn");
    await app.waitFor("id:project-bg-text");
    expect(app.texts().join("\n")).toContain("新增 8 例配对供体空间转录组验证队列上下文。");

    // 3. Click '迁移目录' to expand inline migration input, reject '..', then migrate & auto-collapse
    await app.press("id:project-migrate-toggle-btn");
    await app.waitFor("id:project-cwd-input");

    await app.clear("id:project-cwd-input");
    await app.type("id:project-cwd-input", "/research/../invalid");
    await app.press("id:project-migrate-cwd-btn");
    await app.waitFor("id:project-notice-banner");
    expect(app.texts().join("\n")).toContain("..");
    expect(app.shows("id:project-cwd-input")).toBe(true);

    await app.clear("id:project-cwd-input");
    await app.type("id:project-cwd-input", "/research/lung-gut-atlas-v3");
    await app.press("id:project-migrate-cwd-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("/research/lung-gut-atlas-v3"));
    expect(app.shows("id:project-cwd-input")).toBe(false);
  });

  test("ProjectsScreen supports full lifecycle: create project, toggle trusted switch, and archive with confirmation", async () => {
    const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:project-detail-name");

    // 1. Create a new project via modal and verify auto-selection + onSelectProject callback
    await app.press("id:project-create-open-btn");
    await app.waitFor("id:project-create-modal");
    await app.type("id:project-create-name-input", "空间代谢组验证课题");
    await app.type("id:project-create-cwd-input", "/research/spatial-metab");
    await app.type("id:project-create-bg-input", "联合 MALDI-MSI 与单细胞数据解析代谢微环境。");
    await app.press("id:project-create-submit-btn");

    await app.waitUntil(() => app.texts().join("\n").includes("空间代谢组验证课题"));
    await app.waitFor("id:harness-selected-project");
    expect(app.texts().join("\n")).toContain("联合 MALDI-MSI 与单细胞数据解析代谢微环境。");

    // 2. Toggle trusted workspace switch OFF then back ON
    expect(app.texts().join("\n")).toContain("受信任工作区");
    await app.press("id:project-trusted-switch");
    await app.waitUntil(() => app.texts().join("\n").includes("已取消工作区信任标记"));
    await app.press("id:project-trusted-switch");
    await app.waitUntil(() => app.texts().join("\n").includes("已标记为受信任工作区"));

    // 3. Archive project with inline confirmation and verify removal from active list
    await app.press("id:project-archive-btn");
    await app.waitFor("id:project-archive-confirm-btn");
    await app.press("id:project-archive-confirm-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("已归档项目「空间代谢组验证课题」"));
    expect(app.texts().join("\n")).toContain("肺肠轴单细胞多组学");
  });

  test("KnowledgeScreen supports clean Read/Edit tabs, createNote, bindVault with post-bind tidy prompt, and kb-tidy banner", async () => {
    const app = await open("../../tests/harnesses/screens/knowledge/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:knowledge-top-tabs");
    await app.waitFor("id:knowledge-reader-view");
    await app.press("源码模式");
    await app.waitFor("id:knowledge-editor-tabs");

    // 1. Duplicate Diff / Side-by-Side tabs are removed; only Reading mode & Source mode remain
    const editorTabsText = app.texts().join("\n");
    expect(editorTabsText).toContain("阅读模式");
    expect(editorTabsText).toContain("源码模式");
    expect(editorTabsText).not.toContain("并排对照");
    expect(editorTabsText).not.toContain("变更 Diff");

    // Switch to Reading mode and back to Source mode
    await app.press("阅读模式");
    await app.waitFor("id:knowledge-reader-view");
    expect(app.shows("id:knowledge-editor-input")).toBe(false);

    await app.press("源码模式");
    await app.waitFor("id:knowledge-editor-input");
    expect(app.shows("id:knowledge-reader-view")).toBe(false);

    // 2. Create a new note from KnowledgeTree action bar
    await app.press("id:knowledge-new-note-btn");
    await app.waitFor("id:knowledge-create-note-modal");
    await app.type("id:knowledge-new-note-path-input", "findings/spatial-qc.md");
    await app.type("id:knowledge-new-note-title-input", "空间转录组质控阈值");
    await app.type("id:knowledge-new-note-content-input", "# 空间转录组质控阈值\n\n线粒体比例 < 15%。");
    await app.press("id:knowledge-new-note-submit-btn");

    await app.waitUntil(() => app.texts().join("\n").includes("空间转录组质控阈值"));
    expect(app.texts().join("\n")).toContain("findings/spatial-qc.md");

    // 3. Bind a new Vault -> immediately prompts whether to run kb-tidy -> run tidy & inspect banner
    await app.press("id:knowledge-vault-btn");
    await app.waitFor("id:knowledge-vault-modal");
    await app.type("id:knowledge-vault-name-input", "肿瘤免疫空间库");
    await app.type("id:knowledge-vault-path-input", "/vault/tumor-spatial-kb");
    await app.press("id:knowledge-vault-bind-btn");

    await app.waitFor("id:knowledge-tidy-prompt-modal");
    expect(app.texts().join("\n")).toContain("已选择新知识库，是否立即体检整理");

    await app.press("id:knowledge-tidy-prompt-run-btn");
    await app.waitFor("id:knowledge-tidy-banner");
    const tidyText = app.texts().join("\n");
    expect(tidyText).toContain("知识库体检整理完成");
    expect(tidyText).toContain("发现 3 处问题");
    expect(tidyText).toContain("自动修复 3 处");
  });

  test("KnowledgeScreen switches to Shared Memory tab and supports global/project MEMORY.md CRUD and search", async () => {
    const app = await open("../../tests/harnesses/screens/knowledge/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:knowledge-top-tabs");

    // Switch top tab to Shared Memory
    await app.press("共享记忆");
    await app.waitFor("id:shared-memory-pane");
    await app.waitFor("id:memory-item-mem-global-1");
    expect(app.texts().join("\n")).toContain("科研绘图与引文规范");
    expect(app.texts().join("\n")).toContain("全局共享记忆");

    // Switch to project shared memory scope
    await app.press("id:memory-scope-project-proj-1");
    await app.waitFor("id:memory-item-mem-proj-1");
    expect(app.texts().join("\n")).toContain("scVI 批次校正基准参数");

    // Add a new project memory entry
    await app.press("id:memory-add-btn");
    await app.waitFor("id:memory-create-form");
    await app.type("id:memory-create-title-input", "空间切片配准约定");
    await app.type("id:memory-create-content-input", "统一以 H&E 高清切片为参考坐标系进行刚性配准。");
    await app.press("id:memory-create-save-btn");

    await app.waitUntil(() => app.texts().join("\n").includes("空间切片配准约定"));

    // Search filter narrows down entries
    await app.type("id:memory-search-input", "刚性配准");
    await app.waitUntil(() => !app.texts().join("\n").includes("拟批量差异检验红线"));
    expect(app.texts().join("\n")).toContain("空间切片配准约定");
    await app.press("id:memory-search-clear");

    // Edit existing project memory entry in place
    await app.press("id:memory-item-edit-mem-proj-1");
    await app.waitFor("id:memory-item-edit-content-mem-proj-1");
    await app.type("id:memory-item-edit-content-mem-proj-1", " 同步校验 donor 独立重复。");
    await app.press("id:memory-item-edit-save-mem-proj-1");
    await app.waitUntil(() => app.texts().join("\n").includes("同步校验 donor 独立重复"));

    // Delete memory entry (requires two-step inline confirmation)
    await app.press("id:memory-item-delete-mem-proj-2");
    await app.waitFor("id:memory-item-delete-confirm-mem-proj-2");
    await app.press("id:memory-item-delete-confirm-mem-proj-2");
    await app.waitUntil(() => app.texts().join("\n").includes("已删除记忆「拟批量差异检验红线」"));
  });
});
