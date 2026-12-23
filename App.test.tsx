import { expect, open, test } from "nsh/test";

test("E2E 1: HomeScreen -> ConversationScreen (clean header, merged process bar, coplanar subagent, fork, card-separated right inspector with context breakdown & file preview)", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });

  // Lands on HomeScreen no dark-mode toggle, and global bottom StatusBar
  await app.waitFor("id:screen-home");
  await app.waitFor("id:workbench-status-bar");
  await app.waitFor("id:composer-thinking-select");
  expect(app.shows("id:research-quick-prompts")).toBe(false);
  expect(app.shows("id:topbar-cmdk-chip")).toBe(false);
  expect(app.shows("id:sidebar-toggle-theme")).toBe(false);
  expect(app.shows("id:topbar-insect-squadron")).toBe(false);
  expect(app.shows("id:workbench-inspector")).toBe(false);

  const homeText = app.texts().join("\n");
  expect(homeText).not.toContain("Mock");
  expect(homeText).not.toContain("NSH");
  expect(app.shows("id:statusbar-driver")).toBe(false);
  expect(app.shows("id:backend-unavailable")).toBe(false);
  expect(app.shows("id:sidebar-system-settings")).toBe(true);
  expect(app.shows("id:statusbar-project")).toBe(false);
  expect(homeText).toContain("5h 78% · 7d 42%");
  expect(homeText).toContain("5h 91% · 7d 68%");
  // Status bar 主机 / 任务辅助 are icon buttons: their full wording is the tooltip / accessibility label.
  expect(app.shows("label:HPC 2/2 在线 · 1 作业运行中")).toBe(true);
  expect(app.shows("label:任务辅助已开启 · 12ms")).toBe(true);

  // Open seeded conversation via sidebar session row
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.press("id:review-later");
  await app.waitFor("id:dock-conversation-sess-lung-gut-01");
  await app.waitFor("id:workbench-inspector");
  await app.waitFor("id:inspector-conversation-panel");

  // No redundant stress button or legacy shared memory card in conversation right inspector
  expect(app.shows("id:conv-stress-200-btn")).toBe(false);
  expect(app.shows("id:inspector-memory-add-btn")).toBe(false);
  expect(app.shows("id:conversation-bot-select")).toBe(true);
  expect(app.shows("id:conversation-model-select")).toBe(true);

  // Merged 1-line process bar & context breakdown visible
  await app.waitFor("id:msg-process-bar-msg-a1");
  await app.waitFor("id:inspector-context-panel");
  const convText = app.texts().join("\n");
  expect(convText).toContain("内容构成明细");

  // Coplanar subagent receipt row -> expand inline -> enter child view & return without modal
  await app.waitFor("id:msg-subagent-card-msg-a1");
  await app.press("id:msg-subagent-card-msg-a1");
  await app.waitFor("id:subbot-receipt-open-child-msg-a1");
  await app.press("id:subbot-receipt-open-child-msg-a1");
  await app.waitFor("id:subagent-child-view");
  await app.press("id:subagent-back-btn");
  await app.waitFor("id:conversation-message-list");

  // Click workspace file for multi-format code preview ("产物名 + 返回" + Rendered/Source toggle)
  if (app.texts().join("\n").includes("run_scvi.py")) {
    await app.press("run_scvi.py");
    await app.waitFor("id:artifact-preview-code");
    expect(app.shows("id:artifact-preview-format-badge")).toBe(true);
    expect(app.shows("id:artifact-preview-mode-toggle")).toBe(true);
    expect(app.shows("id:artifact-preview-open-external")).toBe(true);
    expect(app.texts().join("\n")).toContain("Python");
    expect(app.texts().join("\n")).toContain("scvi");
    expect(app.texts().join("\n")).toContain("← 返回");
    // Toggle Rendered -> Source -> Rendered cleanly
    await app.press("id:artifact-preview-mode-toggle");
    await app.waitFor("id:artifact-preview-code");
    expect(app.texts().join("\n")).toContain("渲染");
    await app.press("id:artifact-preview-mode-toggle");
    await app.waitFor("id:artifact-preview-code");
    await app.press("id:inspector-artifact-close");
    await app.waitFor("id:inspector-conversation-panel");
  }

  // Fork from turn-end metadata creates a new forked session
  await app.press("id:msg-fork-msg-a1");
  await app.waitUntil(() => app.texts().join("\n").includes("分叉 ·"), { timeout: 4000 });
});

test("E2E 2: 6-item sidebar, StatusBar quick jumps (Projects default-open inspector & slimmed Compute + right-pane log), CommandPalette navigation", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // Verify 5 primary sidebar nav items + bottom StatusBar System Settings (no redundant "conversation" or "project" slot)
  expect(app.shows("id:sidebar-nav-home")).toBe(true);
  expect(app.shows("id:sidebar-nav-projects")).toBe(true);
  expect(app.shows("id:sidebar-nav-knowledge")).toBe(true);
  expect(app.shows("id:sidebar-nav-literature")).toBe(true);
  expect(app.shows("id:sidebar-nav-squadron")).toBe(true);
  expect(app.shows("id:sidebar-system-settings")).toBe(true);
  expect(app.shows("id:sidebar-nav-conversation")).toBe(false);

  // Sidebar click -> Projects with default-open coplanar right inspector
  await app.press("id:sidebar-nav-projects");
  await app.waitFor("id:screen-projects");
  await app.waitFor("id:workbench-inspector");
  await app.waitFor("id:inspector-projects-panel");

  // StatusBar click -> Squadron Compute tab (NO CPU/MEM plot, shows command, opens job log in right pane)
  await app.press("id:statusbar-compute");
  await app.waitFor("id:screen-squadron");
  await app.waitFor("id:ops-compute-tab");
  expect(app.shows("id:ops-compute-plot")).toBe(false);
  expect(app.shows("id:workbench-inspector")).toBe(false);
  expect(app.texts().join("\n")).toContain("sbatch --gres=gpu:a100:4");

  await app.press("id:ops-job-log-btn-job-4821");
  await app.waitFor("id:ops-job-log-panel-job-4821");
  await app.waitUntil(() => app.texts().join("\n").includes("Epoch 170/250"));
  await app.press("id:ops-job-log-btn-job-4821");
  await app.waitUntil(() => !app.shows("id:ops-job-log-panel-job-4821"));

  // CommandPalette -> Knowledge & Memory (Plan B minimalist proposal right inspector opens when proposals exist)
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "知识");
  await app.press("前往知识与记忆");
  await app.waitFor("id:screen-knowledge");
  expect(app.shows("id:command-palette-root")).toBe(false);
  expect(app.shows("id:inspector-knowledge-panel")).toBe(true);

  // CommandPalette -> Literature via alias "lit" (outer right inspector collapsed)
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "lit");
  await app.press("前往文献检索与核验");
  await app.waitFor("id:screen-literature");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // Language switch via StatusBar and back to Chinese
  await app.press("id:statusbar-lang");
  await app.waitUntil(() => app.texts().join("\n").includes("New Research"));
  await app.press("id:statusbar-lang");
  await app.waitUntil(() => app.texts().join("\n").includes("新建研究"));
});

test("E2E 3: ProjectsScreen collapsible cwd migration/create/trust/archive & right-pane tree + KnowledgeScreen dual-tab inline proposal accept syncs SharedMemoryPane", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. ProjectsScreen: right inspector open by default, migration input collapsed by default
  await app.press("id:sidebar-nav-projects");
  await app.waitFor("id:screen-projects");
  await app.waitFor("id:inspector-projects-panel");
  expect(app.shows("id:project-cwd-input")).toBe(false);

  await app.type("id:project-goal-add-input", "补充空间转录组验证队列");
  await app.press("id:project-goal-add-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("补充空间转录组验证队列"));

  // Expand directory migration on demand -> reject invalid traversal -> migrate valid path
  await app.press("id:project-migrate-toggle-btn");
  await app.waitFor("id:project-cwd-input");
  await app.clear("id:project-cwd-input");
  await app.type("id:project-cwd-input", "/research/../etc");
  await app.press("id:project-migrate-cwd-btn");
  await app.waitFor("id:project-notice-banner");
  expect(app.texts().join("\n")).toContain("..");

  await app.clear("id:project-cwd-input");
  await app.type("id:project-cwd-input", "/research/lung-gut-atlas-v2");
  await app.press("id:project-migrate-cwd-btn");
  await app.waitFor("id:project-notice-banner");
  expect(app.texts().join("\n")).toContain("/research/lung-gut-atlas-v2");
  expect(app.shows("id:project-cwd-input")).toBe(false);

  // Create new project -> toggle trust -> archive with confirmation
  await app.press("id:project-create-open-btn");
  await app.waitFor("id:project-create-modal");
  await app.type("id:project-create-name-input", "空间代谢验证子课题");
  await app.type("id:project-create-cwd-input", "/research/spatial-metab");
  await app.press("id:project-create-submit-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("空间代谢验证子课题"));
  await app.press("id:project-trusted-switch");
  await app.press("id:project-archive-btn");
  await app.waitFor("id:project-archive-confirm-btn");
  await app.press("id:project-archive-confirm-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("已归档项目「空间代谢验证子课题」"));

  // 2. KnowledgeScreen: auto-opens first note, Plan B minimalist proposal right rail, draft guard, & SharedMemoryPane sync
  await app.press("id:sidebar-nav-knowledge");
  await app.waitFor("id:knowledge-reader-view");
  await app.waitFor("id:inspector-kb-proposals");
  expect(app.shows("id:note-outline")).toBe(false);
  expect(app.shows("id:note-backlinks")).toBe(false);
  expect(app.shows("id:note-related")).toBe(false);
  expect(app.shows("id:inspector-kb-diff-section")).toBe(false);

  // Top-bar Outline & Relations popover opens cleanly
  await app.press("id:knowledge-outline-popover-btn");
  await app.waitFor("id:knowledge-outline-popover");
  await app.press("id:knowledge-outline-popover-close");

  // Edit source draft -> route-leave guard protects unsaved changes
  await app.press("源码模式");
  await app.waitFor("id:knowledge-editor-input");
  await app.type("id:knowledge-editor-input", "\n- NSH-8f 记忆沉淀验证通过");
  await app.press("id:sidebar-nav-home");
  await app.waitFor("id:knowledge-status-banner");
  expect(app.shows("id:screen-knowledge")).toBe(true);
  expect(app.value("id:knowledge-editor-input")).toContain("NSH-8f 记忆沉淀验证通过");

  // Inline refine proposal prop-1 and accept to Global so SharedMemoryPane updates immediately
  await app.press("id:proposal-open-prop-1");
  await app.waitFor("id:proposal-diff-prop-1");
  await app.press("id:proposal-edit-prop-1");
  await app.waitFor("id:proposal-title-input-prop-1");
  await app.clear("id:proposal-title-input-prop-1");
  await app.type("id:proposal-title-input-prop-1", "scVI 批次整合精炼结论");
  await app.press("id:proposal-accept-global-prop-1");
  await app.waitUntil(() => !app.shows("id:proposal-open-prop-1"));

  // Reset draft before switching to Shared Memory tab (tab switch is protected by unsaved guard)
  await app.press("id:knowledge-reset-btn");
  await app.press("id:knowledge-top-tabs >> 共享记忆");
  await app.waitFor("id:shared-memory-pane");
  await app.waitUntil(() => app.texts().join("\n").includes("scVI 批次整合精炼结论"));
});

test("E2E 4: LiteratureScreen categories, DOI import, zero Zotero, hidden institution login, immersive PDF reader with 3-tab translate & Ask Dragonfly", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  await app.press("id:sidebar-nav-literature");
  await app.waitFor("id:lit-detail-title");
  await app.waitFor("id:lit-category-filters");
  expect(app.shows("id:lit-institution-capsule")).toBe(false);
  expect(app.shows("id:topbar-toggle-inspector")).toBe(false);
  expect(app.count("id:lazy-artifact-webview")).toBe(0);
  expect(app.texts().join("\n").toLowerCase()).not.toContain("zotero");

  // Import DOI record
  await app.press("id:lit-import-open-btn");
  await app.waitFor("id:lit-import-modal");
  await app.type("id:lit-import-query-input", "10.1038/s41586-026-88888-0");
  await app.press("id:lit-import-submit-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("10.1038/s41586-026-88888-0"));

  // Enter immersive dual-column PDF reader (0 -> 1 WebView), run translation + in-page Ask Dragonfly (stays on LiteratureScreen)
  await app.press("id:lit-open-preview-btn");
  await app.waitFor("id:literature-reader-view");
  await app.waitFor("id:lazy-artifact-webview");
  expect(app.count("id:lazy-artifact-webview")).toBe(1);

  await app.press("id:lit-translate-sample-en");
  await app.press("id:lit-translate-submit-btn");
  await app.waitFor("id:lit-translate-result");
  expect(app.texts().join("\n")).toContain("【学术译文】");

  await app.press("id:lit-reader-right-tabs >> 文献助手");
  await app.waitFor("id:lit-ask-quick-innovation");
  await app.press("id:lit-ask-quick-innovation");
  await app.waitFor("id:lit-ask-citation");
  expect(app.shows("id:literature-reader-view")).toBe(true);
  expect(app.shows("id:screen-conversation")).toBe(false);

  // Return to list destroys WebView back to 0
  await app.press("id:lit-reader-back-btn");
  await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
  expect(app.count("id:lazy-artifact-webview")).toBe(0);
});

test("E2E 5: Squadron SOUL.md right-pane editor + Settings 4 tabs (model sync to conversation, skill right-pane preview, Task Assistance StatusBar sync, sync settings)", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. Squadron -> click SOUL.md -> opens coplanar right-pane editor -> edit & save
  await app.press("id:sidebar-nav-squadron");
  await app.waitFor("id:screen-squadron");
  await app.waitFor("id:ops-bot-doc-soul");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  await app.press("id:ops-bot-doc-soul");
  await app.waitFor("id:inspector-botdoc-slot");
  await app.waitFor("id:inspector-botdoc-stats");
  await app.type("id:inspector-botdoc-input", "\n- 严格遵循配对供体统计红线");
  await app.press("id:inspector-botdoc-save-btn");
  await app.waitFor("id:inspector-botdoc-saved");
  await app.press("id:inspector-botdoc-close");
  await app.waitUntil(() => !app.shows("id:workbench-inspector"));

  // 2. StatusBar Task Assistance slot jumps directly to Settings -> Task Assistance tab
  await app.press("id:statusbar-fastbrain");
  await app.waitFor("id:screen-settings");
  await app.waitFor("id:settings-tab-about");
  expect(app.shows("label:任务辅助已开启 · 12ms")).toBe(true);
  await app.waitFor("id:assistance-mode");
  await app.press("id:assistance-mode >> Jev 密钥");
  await app.waitFor("id:assistance-key");
  expect(app.shows("label:任务辅助待设置密钥")).toBe(true);
  await app.press("id:assistance-mode >> 关闭");
  await app.waitUntil(() => app.shows("label:任务辅助已关闭"));

  // 3. 资源库 › 拓展 local extension hot-load, then Skill shelf (groups folded) -> right-pane overview
  expect(app.shows("id:settings-nav-skills")).toBe(false);
  await app.press("id:sidebar-nav-resources");
  await app.waitFor("id:screen-resources");
  await app.press("id:resources-tab-extensions");
  await app.waitFor("id:settings-tab-extensions");
  expect(app.texts().join("\n")).not.toContain("@gyoungwe/drone-harness");
  await app.type("id:settings-local-ext-input", "~/dev/spatial-qc-ext");
  await app.press("id:settings-local-ext-add-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("spatial-qc-ext"));

  await app.press("id:resources-tab-skill");
  await app.waitFor("id:settings-tab-skills");
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  await app.press("id:settings-skill-select-skill-nature-figure");
  await app.waitFor("id:resources-skill-inspector");
  await app.press("id:resources-skill-full-preview-btn");
  await app.waitFor("id:inspector-skill-slot");
  await app.waitFor("id:inspector-skill-summary");
  expect(app.texts().join("\n")).toContain("nature-figure");
  await app.press("id:inspector-skill-close");
  await app.waitUntil(() => !app.shows("id:workbench-inspector"));

  // 4. Models & Providers domain: disable deepseek-r1 & test provider connectivity
  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:settings-left-nav");
  await app.press("id:settings-nav-models");
  await app.waitFor("id:settings-tab-models");
  await app.press("id:provider-collapse-deepseek");
  await app.waitFor("id:settings-model-toggle-deepseek-r1");
  await app.press("id:settings-model-toggle-deepseek-r1");
  await app.press("id:settings-test-provider-btn");
  await app.waitFor("id:settings-test-result-banner");
  expect(app.texts().join("\n")).toContain("142 ms");

  await app.press("id:settings-nav-sync");
  await app.waitFor("id:settings-tab-sync");
  expect(app.shows("id:settings-webdav-card")).toBe(true);
  expect(app.shows("id:settings-section-driver")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("本地原生管道");
  await app.press("id:sidebar-nav-squadron");
  await app.waitFor("id:bot-model-select");
  await app.press("id:bot-model-select");
  expect(app.texts()).toContain("Gemini 3.5 Pro");
  expect(app.texts()).not.toContain("DeepSeek R1");
  await app.press("Gemini 3.5 Pro");
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.press("id:review-later");
  await app.waitFor("id:conversation-model-select");
  await app.press("id:conversation-model-select");
  expect(app.texts()).toContain("Claude Opus 4.6");
  expect(app.texts()).not.toContain("DeepSeek R1");
  await app.press("Claude Opus 4.6");
  await app.press("id:sidebar-nav-home");
  await app.press("id:composer-model-select");
  expect(app.texts()).toContain("Gemini 3.5 Pro");
  expect(app.texts()).not.toContain("DeepSeek R1");
});

test("Home creates the selected session and validates attachments before its first send", async () => {
  const app = await open("./tests/harnesses/screens/home/__first_turn__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:composer-model-select");
  await app.press("id:composer-model-select");
  await app.press("Gemini 3.5 Pro");
  await app.press("id:composer-thinking-select");
  await app.press("思考 · 高");
  await app.press("id:composer-attach-btn");
  await app.press("id:attachment-remove-agenda");
  expect(app.shows("id:attachment-remove-agenda")).toBe(false);
  await app.press("id:composer-attach-btn");
  await app.type("id:research-composer-input", "整理议程");
  await app.press("id:composer-submit-btn");
  await app.waitFor("id:conversation-input");
  expect(app.texts()).toContain("google/gemini-3.5-pro|high|checked:/research/议程.txt|sent:/research/议程.txt");
});

test("Home project picker switches target project and creates session under selected project cwd", async () => {
  const app = await open("./tests/harnesses/screens/home/__first_turn__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:composer-project-select");
  expect(app.texts().join("\n")).toContain("项目 · 肺肠轴单细胞多组学");

  // Switch to the second project ("宏病毒组组装管线" -> /research/virome-pipeline)
  await app.press("id:composer-project-select");
  await app.press("项目 · 宏病毒组组装管线");
  await app.waitUntil(() => app.texts().join("\n").includes("项目 · 宏病毒组组装管线"));

  await app.type("id:research-composer-input", "检查宏病毒组 CheckV 质控阈值");
  await app.press("id:composer-submit-btn");
  await app.waitFor("id:conversation-input");
  expect(app.texts()).toContain("cwd:/research/virome-pipeline");

  // Also verify selecting "默认工作区" creates session with empty cwd ("")
  const defaultApp = await open("./tests/harnesses/screens/home/__first_turn__.tsx", { width: 1280, height: 820, platform: "macos" });
  await defaultApp.waitFor("id:composer-project-select");
  await defaultApp.press("id:composer-project-select");
  await defaultApp.press("默认工作区");
  await defaultApp.type("id:research-composer-input", "独立草稿分析");
  await defaultApp.press("id:composer-submit-btn");
  await defaultApp.waitFor("id:conversation-input");
  expect(defaultApp.texts()).toContain("cwd:");
});

test("E2E 6: Desktop 1280x820 layout geometry — centered approval dialog with open right pane, visible Literature year/status columns, centered Cmd+K modal", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. Open seeded conversation via sidebar session row -> right pane opens coplanar alongside message list
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:conversation-message-list");
  await app.waitFor("id:review-dialog");
  await app.waitFor("id:workbench-inspector");
  const listLayout = app.layout("id:conversation-message-list");
  const trayLayout = app.layout("id:perm-card-perm-slurm-01");
  expect(listLayout).toBeDefined();
  expect(trayLayout).toBeDefined();
  expect(listLayout!.height).toBeGreaterThanOrEqual(240);
  expect(trayLayout!.height).toBeLessThanOrEqual(500);
  await app.press("id:review-later");

  // 2. LiteratureTable displays Year and Verification Status inside table bounds at 1280x820
  await app.press("id:sidebar-nav-literature");
  await app.waitFor("id:lit-year-lit-001");
  await app.waitFor("id:lit-status-lit-001");
  const tableLayout = app.layout("id:literature-table-container");
  const yearLayout = app.layout("id:lit-year-lit-001");
  const statusLayout = app.layout("id:lit-status-lit-001");
  expect(tableLayout).toBeDefined();
  expect(yearLayout).toBeDefined();
  expect(statusLayout).toBeDefined();
  expect(yearLayout!.x + yearLayout!.width).toBeLessThanOrEqual(
    tableLayout!.x + tableLayout!.width + 2,
  );
  expect(statusLayout!.x + statusLayout!.width).toBeLessThanOrEqual(
    tableLayout!.x + tableLayout!.width + 2,
  );

  // 3. CommandPalette (EditorialModal) is horizontally centered in 1280x820
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  const cmdLayout = app.layout("id:command-palette-root");
  expect(cmdLayout).toBeDefined();
  const cmdCenterX = cmdLayout!.x + cmdLayout!.width / 2;
  expect(cmdCenterX).toBeGreaterThanOrEqual(560);
  expect(cmdCenterX).toBeLessThanOrEqual(720);
  expect(cmdLayout!.y).toBeGreaterThanOrEqual(40);
});

test("main screens fill the center card edge to edge and sit under the in-card session strip", async () => {
  for (const width of [1280, 2020]) {
    const app = await open("./__app_harness__.tsx", { width, height: 880, platform: "macos" });
    await app.waitFor("id:screen-home");
    for (const route of ["home", "projects", "knowledge", "literature", "squadron", "resources", "settings"]) {
      if (route === "settings") await app.press("id:sidebar-system-settings");
      else if (route !== "home") await app.press("id:sidebar-nav-" + route);
      await app.waitFor("id:screen-" + route);
      const stage = app.layout("id:workbench-stage")!;
      const page = app.layout("id:screen-" + route)!;
      // No 1440 cap any more: every function page takes the full stage width (no side gutters on wide screens).
      expect(Math.abs(page.width - stage.width) <= 2).toBe(true);
      expect(Math.abs(page.x - stage.x) <= 2).toBe(true);
      // The Dock pane tab bar is the single top row inside the center card; the page starts right below its hairline.
      const tab = app.layout("id:dock-tab-stage")!;
      const card = app.layout("id:workbench-center-panel")!;
      expect(tab.y - card.y).toBeLessThanOrEqual(12);
      expect(card.y).toBeLessThanOrEqual(8);
      expect(page.y).toBeGreaterThanOrEqual(tab.y + tab.height);
      expect(page.y).toBeLessThanOrEqual(tab.y + tab.height + 12);
    }
  }
});

test("assistant models are independent, persist across navigation and fall back when unchecked", async () => {
  const app = await open("./__app_harness__.tsx", { width: 1320, height: 860, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-nav-squadron");
  await app.waitFor("id:bot-model-select");
  expect(app.texts()).toContain("跟随默认模型");

  const choose = async (label: string) => {
    await app.press("id:bot-model-select");
    await app.press(label);
    await app.waitUntil(() => app.texts().includes(label));
  };
  await choose("DeepSeek R1");
  await app.press("id:ops-bot-row-dragonfly");
  expect(app.texts()).toContain("跟随默认模型");
  await choose("Gemini 3.5 Pro");
  await app.press("id:ops-bot-row-bee");
  expect(app.texts()).toContain("DeepSeek R1");

  await app.press("id:sidebar-system-settings");
  await app.press("id:settings-nav-models");
  await app.press("id:provider-collapse-deepseek");
  await app.waitFor("id:settings-model-toggle-deepseek-r1");
  await app.press("id:settings-model-toggle-deepseek-r1");
  await app.press("id:sidebar-nav-squadron");
  await app.waitFor("id:bot-model-note");
  expect(app.texts()).toContain("跟随默认模型");
  expect(app.texts().join(" ")).toContain("原先使用的模型已取消勾选");
  await app.press("id:ops-bot-row-dragonfly");
  expect(app.shows("id:bot-model-note")).toBe(false);
  expect(app.texts()).toContain("Gemini 3.5 Pro");
  await choose("跟随默认模型");
  await app.press("id:ops-bot-row-bee");
  await app.press("id:ops-bot-row-dragonfly");
  expect(app.texts()).toContain("跟随默认模型");
});
