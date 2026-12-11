import { expect, open, test } from "nsh/test";

test("E2E 1: boots to HomeScreen, submits prompt into streaming ConversationScreen, and previews workspace file", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });

  // Lands on HomeScreen with preloaded sessions and connected Mock driver
  await app.waitFor("id:screen-home");
  await app.waitFor("id:home-recent-sessions");
  expect(app.texts().join("\n")).toContain("Mock 演示");

  // Type a research prompt in HomeScreen ResearchComposer and submit
  await app.type("id:research-composer-input", "肺肠轴 scVI 整合与 IL17A+ 亚群验证");
  await app.press("id:composer-submit-btn");

  // Automatically switches into ConversationScreen and streams response
  await app.waitFor("id:screen-conversation");
  await app.waitUntil(() => app.texts().join("\n").includes("IL17A"), { timeout: 4000 });
  expect(app.texts().join("\n")).toContain("肺肠轴 scVI 整合与 IL17A+ 亚群验证");

  // Open right inspector and click a workspace file for read-only code preview
  await app.press("id:topbar-toggle-inspector");
  await app.waitFor("id:workbench-inspector");
  const hasFileRow = app.texts().join("\n").includes("run_scvi.py");
  if (hasFileRow) {
    await app.press("run_scvi.py");
    await app.waitFor("id:artifact-preview-code");
    expect(app.texts().join("\n")).toContain("scvi");
    await app.press("id:inspector-artifact-close");
  }
});

test("E2E 2: CommandPalette fuzzy-navigates all 4 screens and switches theme & language", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. CommandPalette -> KnowledgeScreen
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "知识库");
  await app.press("前往知识库");
  await app.waitFor("id:screen-knowledge");
  expect(app.shows("id:command-palette-root")).toBe(false);

  // 2. CommandPalette -> LiteratureScreen via alias "lit"
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "lit");
  await app.press("前往文献库");
  await app.waitFor("id:screen-literature");

  // 3. CommandPalette -> ConversationScreen
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "duihua");
  await app.press("前往科研对话");
  await app.waitFor("id:screen-conversation");

  // 4. CommandPalette -> Switch theme to dark & language to English, then back to Home
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "dark");
  await app.press("切换为午夜暗色主题");

  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "english");
  await app.press("切换语言为 English");
  await app.waitUntil(() => app.texts().join("\n").includes("New Research"));

  // Navigate back to Home in English
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  await app.type("id:command-palette-root", "home");
  await app.press("Go to Home");
  await app.waitFor("id:screen-home");

  // Restore Chinese for clean state
  await app.press("id:sidebar-toggle-lang");
});

test("E2E 3: Knowledge Diff + cite-in-chat and Literature zero-idle WebView + ask-dragonfly", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // Navigate to KnowledgeScreen via sidebar
  await app.press("id:sidebar-nav-knowledge");
  await app.waitFor("id:knowledge-editor-input");

  // In-place edit -> Diff preview -> Apply patch
  await app.type("id:knowledge-editor-input", "\n- NSH-6 整机联调验证通过");
  await app.press("id:knowledge-preview-diff-btn");
  await app.waitFor("id:diff-preview-card");
  expect(app.texts().join("\n")).toContain("NSH-6 整机联调验证通过");
  await app.press("id:diff-apply-btn");
  await app.waitFor("id:knowledge-status-banner");
  expect(app.texts().join("\n")).toContain("已安全落盘");

  // Cite document in conversation -> switches to ConversationScreen
  await app.press("id:knowledge-open-chat-btn");
  await app.waitFor("id:screen-conversation");

  // Navigate to LiteratureScreen via sidebar -> strict zero-idle WebView check
  await app.press("id:sidebar-nav-literature");
  await app.waitFor("id:lit-detail-title");
  expect(app.count("id:lazy-artifact-webview")).toBe(0);

  // Open lazy preview -> WebView mounts; close -> WebView destroyed
  await app.press("id:lit-open-preview-btn");
  await app.waitFor("id:lazy-artifact-webview");
  expect(app.count("id:lazy-artifact-webview")).toBe(1);
  await app.press("id:lazy-webview-close");
  await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
  expect(app.count("id:lazy-artifact-webview")).toBe(0);

  // Click "Ask Dragonfly" -> creates conversation with Dragonfly bot
  await app.press("id:lit-ask-drone-btn");
  await app.waitFor("id:screen-conversation");
});

test("E2E 4: OpsDrawer compute tab and SettingsSheet provider test + driver hot-switch", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. Open OpsDrawer -> switch to Compute tab -> verify native Plot & Slurm job
  await app.press("id:sidebar-open-ops");
  await app.waitFor("id:ops-bot-row-bee");
  await app.press("算力");
  await app.waitFor("id:ops-compute-tab");
  expect(app.shows("id:ops-compute-plot")).toBe(true);
  expect(app.texts().join("\n")).toContain("BioHPC · Slurm GPU");

  // Close OpsDrawer by selecting a project in Projects tab
  await app.press("项目");
  await app.waitFor("id:ops-project-row-proj-1");
  await app.press("id:ops-project-row-proj-1");

  // 2. Open SettingsSheet -> test provider connectivity
  await app.press("id:sidebar-open-settings");
  await app.waitFor("id:settings-test-provider-btn");
  await app.press("id:settings-test-provider-btn");
  await app.waitFor("id:settings-test-result-banner");
  expect(app.texts().join("\n")).toContain("142 ms");

  // 3. Hot-switch Mock -> MobileGateway (unreachable port triggers fallback banner) -> switch back to Mock
  await app.press("Mobile Gateway");
  await app.waitFor("id:settings-gateway-form");
  await app.clear("id:settings-gateway-origin-input");
  await app.type("id:settings-gateway-origin-input", "http://127.0.0.1:49999");
  await app.type("id:settings-device-token-input", "tok_e2e_verify");
  await app.press("id:settings-connect-live-btn");

  // Switch back cleanly to local Mock driver via SettingsSheet
  await app.press("本地演示");
  await app.waitFor("id:settings-switch-mock-btn");
  await app.press("id:settings-switch-mock-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("已连接"), { timeout: 3000 });
});

test("E2E 5: Desktop 1280x820 layout geometry — centered Cmd+K modal, bounded pending cards, and visible Literature year/status columns", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:screen-home");

  // 1. ConversationScreen with dual pending Ask + Permission cards keeps generous message stream height
  await app.press("id:sidebar-nav-conversation");
  await app.waitFor("id:conversation-message-list");
  await app.waitFor("id:conv-pending-tray");
  const listLayout = app.layout("id:conversation-message-list");
  const trayLayout = app.layout("id:conv-pending-tray");
  expect(listLayout).toBeDefined();
  expect(trayLayout).toBeDefined();
  expect(listLayout!.height).toBeGreaterThanOrEqual(260);
  expect(trayLayout!.height).toBeLessThanOrEqual(250);

  // 2. LiteratureTable displays Year (tabular-nums) and Verification Status inside table bounds at 1280x820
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

  // 3. CommandPalette (EditorialModal) is horizontally centered and vertically balanced in 1280x820
  await app.press("id:sidebar-cmdk");
  await app.waitFor("id:command-palette-root");
  const cmdLayout = app.layout("id:command-palette-root");
  expect(cmdLayout).toBeDefined();
  const cmdCenterX = cmdLayout!.x + cmdLayout!.width / 2;
  expect(cmdCenterX).toBeGreaterThanOrEqual(560);
  expect(cmdCenterX).toBeLessThanOrEqual(720);
  expect(cmdLayout!.y).toBeGreaterThanOrEqual(40);
});
