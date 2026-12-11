import { expect, open, test } from "nsh/test";

test("E2E 1: boots to pure Paper Light HomeScreen with 6 scenario cards & StatusBar, submits prompt into ConversationScreen with default-open right inspector, editable Memory, and file preview", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });

  // Lands on HomeScreen with 6 research scenario cards, no dark-mode toggle, and global bottom StatusBar
  await app.waitFor("id:screen-home");
  await app.waitFor("id:workbench-status-bar");
  await app.waitFor("id:quick-prompt-sc-omics");
  await app.waitFor("id:quick-prompt-fig-repro");
  expect(app.shows("id:sidebar-toggle-theme")).toBe(false);
  expect(app.shows("id:topbar-insect-squadron")).toBe(false);
  expect(app.shows("id:workbench-inspector")).toBe(false);

  const homeText = app.texts().join("\n");
  expect(homeText).toContain("Mock 演示");
  expect(homeText).toContain("账号 Gyoungwe · 5h 78% · 7d 42%");
  expect(homeText).toContain("HPC 2/2 在线 · 1 作业运行中");
  expect(homeText).toContain("快脑 ON · 12ms");

  // Type a research prompt in HomeScreen ResearchComposer and submit
  await app.type("id:research-composer-input", "肺肠轴 scVI 整合与 IL17A+ 亚群验证");
  await app.press("id:composer-submit-btn");

  // Automatically switches into ConversationScreen with right inspector OPEN by default
  await app.waitFor("id:screen-conversation");
  await app.waitFor("id:workbench-inspector");
  await app.waitFor("id:inspector-conversation-panel");
  await app.waitUntil(() => app.texts().join("\n").includes("IL17A"), { timeout: 4000 });
  expect(app.texts().join("\n")).toContain("肺肠轴 scVI 整合与 IL17A+ 亚群验证");

  // Add a new shared memory item directly in the right inspector (A6)
  await app.press("id:inspector-memory-add-btn");
  await app.waitFor("id:inspector-memory-editor");
  await app.type("id:inspector-memory-title-input", "IL17A 标记阈值");
  await app.type("id:inspector-memory-body-input", "log2FC > 1.2 且 BH-FDR < 0.01");
  await app.press("id:inspector-memory-save-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("IL17A 标记阈值"));

  // Click a workspace file for read-only code preview ("产物名 + 返回")
  const hasFileRow = app.texts().join("\n").includes("run_scvi.py");
  if (hasFileRow) {
    await app.press("run_scvi.py");
    await app.waitFor("id:artifact-preview-code");
    expect(app.texts().join("\n")).toContain("scvi");
    expect(app.texts().join("\n")).toContain("← 返回");
    await app.press("id:inspector-artifact-close");
    await app.waitFor("id:inspector-conversation-panel");
  }
});

test("E2E 2: 6-item sidebar, StatusBar quick jumps, and CommandPalette fuzzy-navigation (no dark theme)", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // Verify 6 primary sidebar nav items (no redundant "conversation" tab)
  expect(app.shows("id:sidebar-nav-home")).toBe(true);
  expect(app.shows("id:sidebar-nav-projects")).toBe(true);
  expect(app.shows("id:sidebar-nav-knowledge")).toBe(true);
  expect(app.shows("id:sidebar-nav-literature")).toBe(true);
  expect(app.shows("id:sidebar-nav-squadron")).toBe(true);
  expect(app.shows("id:sidebar-nav-settings")).toBe(true);
  expect(app.shows("id:sidebar-nav-conversation")).toBe(false);

  // StatusBar click -> Projects
  await app.press("id:statusbar-project");
  await app.waitFor("id:screen-projects");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // StatusBar click -> Squadron Compute tab
  await app.press("id:statusbar-compute");
  await app.waitFor("id:screen-squadron");
  await app.waitFor("id:ops-compute-tab");
  expect(app.shows("id:ops-compute-plot")).toBe(true);

  // CommandPalette -> Knowledge & Memory
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "知识");
  await app.press("前往知识与记忆");
  await app.waitFor("id:screen-knowledge");
  expect(app.shows("id:command-palette-root")).toBe(false);
  // Knowledge screen opens right inspector by default
  expect(app.shows("id:inspector-knowledge-panel")).toBe(true);

  // CommandPalette -> Literature via alias "lit"
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "lit");
  await app.press("前往文献检索与核验");
  await app.waitFor("id:screen-literature");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // CommandPalette -> English language switch via StatusBar and back to Chinese
  await app.press("id:statusbar-lang");
  await app.waitUntil(() => app.texts().join("\n").includes("New Research"));
  await app.press("id:statusbar-lang");
  await app.waitUntil(() => app.texts().join("\n").includes("新建研究"));
});

test("E2E 3: ProjectsScreen goal editing & cwd migration + KnowledgeScreen Diff & Memory Proposal acceptance + Literature zero-idle WebView", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. ProjectsScreen: add goal, toggle goal, and migrate cwd
  await app.press("id:sidebar-nav-projects");
  await app.waitFor("id:screen-projects");
  await app.type("id:project-goal-add-input", "补充空间转录组验证队列");
  await app.press("id:project-goal-add-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("补充空间转录组验证队列"));

  // Invalid path traversal rejected cleanly before migrating to valid path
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

  // 2. KnowledgeScreen: edit -> right inspector live Diff + accept memory proposal to Project
  await app.press("id:sidebar-nav-knowledge");
  await app.waitFor("id:knowledge-editor-input");
  await app.waitFor("id:inspector-kb-proposals");

  await app.type("id:knowledge-editor-input", "\n- NSH-7 记忆沉淀验证通过");
  await app.waitFor("id:inspector-kb-diff-text");
  expect(app.texts().join("\n")).toContain("NSH-7 记忆沉淀验证通过");

  await app.press("id:proposal-accept-project-prop-1");
  await app.waitUntil(() => app.texts().join("\n").includes("已采纳"));

  await app.press("id:knowledge-preview-diff-btn");
  await app.waitFor("id:diff-preview-card");
  await app.press("id:diff-apply-btn");
  await app.waitFor("id:knowledge-status-banner");

  // 3. LiteratureScreen: strict zero-idle WebView (0 -> 1 -> 0) & Ask Dragonfly
  await app.press("id:sidebar-nav-literature");
  await app.waitFor("id:lit-detail-title");
  expect(app.count("id:lazy-artifact-webview")).toBe(0);

  await app.press("id:lit-open-preview-btn");
  await app.waitFor("id:lazy-artifact-webview");
  expect(app.count("id:lazy-artifact-webview")).toBe(1);
  await app.press("id:lazy-webview-close");
  await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);

  await app.press("id:lit-ask-drone-btn");
  await app.waitFor("id:screen-conversation");
});

test("E2E 4: ExtensionsSettingsScreen local extension hot-load, Fast-Brain toggle synced with StatusBar, provider test, and driver hot-switch", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // Open Extensions & Settings via StatusBar fast-brain slot
  await app.press("id:statusbar-fastbrain");
  await app.waitFor("id:screen-settings");
  await app.waitFor("id:settings-section-extensions");

  // Verify built-in locked extensions, reject invalid traversal path, & add valid local extension
  expect(app.texts().join("\n")).toContain("@gyoungwe/drone-harness");
  await app.type("id:settings-local-ext-input", "../evil-ext");
  await app.press("id:settings-local-ext-add-btn");
  await app.waitFor("id:settings-local-ext-error");
  await app.clear("id:settings-local-ext-input");
  await app.type("id:settings-local-ext-input", "~/dev/spatial-qc-ext");
  await app.press("id:settings-local-ext-add-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("spatial-qc-ext"));

  // Toggle Fast-Brain OFF -> StatusBar updates live to "快脑 OFF"
  expect(app.texts().join("\n")).toContain("快脑 ON · 12ms");
  await app.press("id:settings-fastbrain-switch");
  await app.waitUntil(() => app.texts().join("\n").includes("快脑 OFF"));

  // One-click provider connectivity test
  await app.press("id:settings-test-provider-btn");
  await app.waitFor("id:settings-test-result-banner");
  expect(app.texts().join("\n")).toContain("142 ms");

  // Hot-switch Mock -> MobileGateway -> back to Mock
  await app.press("Mobile Gateway");
  await app.waitFor("id:settings-gateway-form");
  await app.clear("id:settings-gateway-origin-input");
  await app.type("id:settings-gateway-origin-input", "http://127.0.0.1:49999");
  await app.type("id:settings-device-token-input", "tok_e2e_verify");
  await app.press("id:settings-connect-live-btn");

  await app.press("本地演示");
  await app.waitFor("id:settings-switch-mock-btn");
  await app.press("id:settings-switch-mock-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("已连接"), { timeout: 3000 });
});

test("E2E 5: Desktop 1280x820 layout geometry — centered Cmd+K modal, bounded pending cards with open right pane, and visible Literature year/status columns", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. Open seeded conversation via sidebar session row -> right pane opens coplanar alongside message list
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:conversation-message-list");
  await app.waitFor("id:conv-pending-tray");
  await app.waitFor("id:workbench-inspector");
  const listLayout = app.layout("id:conversation-message-list");
  const trayLayout = app.layout("id:conv-pending-tray");
  expect(listLayout).toBeDefined();
  expect(trayLayout).toBeDefined();
  expect(listLayout!.height).toBeGreaterThanOrEqual(240);
  expect(trayLayout!.height).toBeLessThanOrEqual(250);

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
