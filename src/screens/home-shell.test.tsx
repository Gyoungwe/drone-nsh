import { expect, open, test } from "nsh/test";

const HARNESS = "./shell/__test_harness.tsx";

test("desktop 3-pane collapse/expand, slim TopBar without bots, 6-item sidebar, and global StatusBar", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", hour: 9, defaultInspectorOpen: false } },
  });

  // Left sidebar open by default, right inspector collapsed, global StatusBar visible, no TopBar bots
  expect(app.shows("id:workbench-sidebar")).toBe(true);
  expect(app.shows("id:workbench-inspector")).toBe(false);
  expect(app.shows("id:workbench-status-bar")).toBe(true);
  expect(app.shows("id:topbar-insect-squadron")).toBe(false);

  // Collapse and re-expand left sidebar
  await app.press("id:topbar-toggle-sidebar");
  expect(app.shows("id:workbench-sidebar")).toBe(false);
  await app.press("id:topbar-toggle-sidebar");
  expect(app.shows("id:workbench-sidebar")).toBe(true);

  // Expand and collapse right inspector
  await app.press("id:topbar-toggle-inspector");
  expect(app.shows("id:workbench-inspector")).toBe(true);
  await app.press("id:topbar-toggle-inspector");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // Clicking StatusBar project slot navigates to projects
  await app.press("id:statusbar-project");
  expect(app.texts()).toContain("route:projects");
});

test("sidebar session search filtering and archiving", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop" } },
  });

  expect(app.shows("id:sidebar-session-sess-lung")).toBe(true);
  expect(app.shows("id:sidebar-session-sess-virome")).toBe(true);

  // Filter sessions via search input
  await app.type("id:sidebar-session-search", "宏病毒");
  expect(app.shows("id:sidebar-session-sess-virome")).toBe(true);
  expect(app.shows("id:sidebar-session-sess-lung")).toBe(false);

  // Clear search restores both
  await app.clear("id:sidebar-session-search");
  expect(app.shows("id:sidebar-session-sess-lung")).toBe(true);

  // Archive session removes it from visible list
  await app.press("id:sidebar-session-archive-sess-virome");
  expect(app.shows("id:sidebar-session-sess-virome")).toBe(false);
  expect(app.shows("id:sidebar-session-sess-lung")).toBe(true);
});

test("HomeScreen editorial clock greeting, assistant avatars, and MeadowLine", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", hour: 15 } },
  });

  // Afternoon editorial clock & MeadowLine closure
  expect(app.texts()).toContain("15:30");
  expect(app.texts()).toContain("午后");
  expect(app.texts()).toContain("午后好，继续推进手头的实验与分析");
  expect(app.shows("id:home-meadow-line")).toBe(true);

  expect(app.shows("id:research-quick-prompts")).toBe(false);
  expect(app.shows("id:avatar-bee")).toBe(true);
  await app.press("id:composer-bot-select");
  for (const id of ["dragonfly", "beetle", "mantis", "ant"]) {
    expect(app.shows("id:avatar-" + id)).toBe(true);
  }
  await app.press("文献助手");
  expect(app.shows("id:avatar-dragonfly")).toBe(true);
});

test("ResearchComposer blocks submission during IME composition and submits after", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop" } },
  });

  await app.type("id:research-composer-input", "RNA-seq 批次效应检查");

  // Enter IME composition state — must NOT render a layout-shifting composing banner
  const beforeCompose = app.layout("id:research-composer-card");
  await app.compose("id:research-composer-input", "ceshi");
  expect(app.texts()).not.toContain("输入法组合中…");
  const duringCompose = app.layout("id:research-composer-card");
  expect(duringCompose?.height).toBe(beforeCompose?.height);

  // Pressing Enter while composing must NOT submit
  await app.keyboard.press("enter");
  expect(app.texts()).toContain("submitted:");

  // End IME composition, then submit succeeds
  await app.compose("id:research-composer-input", "");
  await app.submit("id:research-composer-input");
  expect(app.texts().join("\n")).toContain("submitted:bee|anthropic/claude-sonnet-4|RNA-seq 批次效应检查");
});

test("RightInspectorPane card-separated stage/files/context breakdown (no shared memory) and artifact preview with back button", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", defaultInspectorOpen: true } },
  });

  // Card-separated conversation inspector shows stage, files, RollingNumber context + breakdown, and NO shared memory
  expect(app.shows("id:inspector-stage-section")).toBe(true);
  expect(app.shows("id:inspector-files-panel")).toBe(true);
  expect(app.shows("id:inspector-context-panel")).toBe(true);
  expect(app.shows("id:inspector-context-breakdown")).toBe(true);
  expect(app.shows("id:context-breakdown-system")).toBe(true);
  expect(app.shows("id:context-breakdown-tools")).toBe(true);
  expect(app.shows("id:context-breakdown-history")).toBe(true);
  expect(app.shows("id:context-breakdown-files")).toBe(true);
  expect(app.shows("id:context-breakdown-memory")).toBe(true);
  expect(app.shows("id:inspector-memory-section")).toBe(false);
  expect(app.texts()).toContain("42,680 tok");
  expect(app.texts()).toContain("21%");

  // Clicking a file switches inspector to artifact preview ("产物名 + 返回")
  await app.press("id:inspector-file-scvi_eval.py");
  expect(app.texts()).toContain("file:/research/lung-gut-atlas/scvi_eval.py");
  expect(app.shows("id:inspector-artifact-preview")).toBe(true);
  expect(app.texts()).toContain("Previewing: /research/lung-gut-atlas/scvi_eval.py");

  // Click back button to return to inspector
  await app.press("id:inspector-artifact-close");
  expect(app.shows("id:inspector-artifact-preview")).toBe(false);

  await app.type("id:research-composer-input", "检查统计分析");
  await app.press("id:composer-submit-btn");
  expect(app.texts()).toContain("44,000 tok");
  expect(app.texts()).toContain("22%");
});

test("RightInspectorPane auto-hides Task/Todo card when idle and shows todos when active", async () => {
  // Idle conversation: no running task, empty stageSummary, no todos -> Card 1 hidden
  const idleApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", idleInspector: true, withTodos: false },
    },
  });
  expect(idleApp.shows("id:inspector-stage-section")).toBe(false);
  expect(idleApp.shows("id:inspector-files-panel")).toBe(true);
  expect(idleApp.shows("id:inspector-context-breakdown")).toBe(true);

  // Active todos present -> Card 1 visible with checklist items
  const todoApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", idleInspector: true, withTodos: true },
    },
  });
  expect(todoApp.shows("id:inspector-stage-section")).toBe(true);
  expect(todoApp.shows("id:inspector-todo-list")).toBe(true);
  expect(todoApp.texts().join("\n")).toContain("导出 Fig. 2B 矢量坐标表");
});

test("RightInspectorPane knowledge mode hides clean diff, supports inline proposal refinement, and projects/custom modes work", async () => {
  // 1. Knowledge mode with clean diff -> Diff card hidden; proposal inline edit passes ResolveProposalOptions
  const kbApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "knowledge", withKnowledgeDiff: false },
    },
  });
  expect(kbApp.shows("id:inspector-kb-proposals")).toBe(true);
  expect(kbApp.shows("id:inspector-kb-diff-section")).toBe(false);


  // Click inline refine, edit title & body, then accept to project
  await kbApp.press("id:proposal-open-prop-1");
  await kbApp.waitFor("id:proposal-diff-prop-1");
  expect(kbApp.texts().join("\n")).toContain("肺肠轴单细胞多组学图谱整合");
  await kbApp.press("id:proposal-edit-prop-1");
  await kbApp.clear("id:proposal-title-input-prop-1");
  await kbApp.type("id:proposal-title-input-prop-1", "scVI 潜空间终版参数");
  await kbApp.clear("id:proposal-body-input-prop-1");
  await kbApp.type("id:proposal-body-input-prop-1", "n_latent=30 且启用早停");
  await kbApp.press("id:proposal-accept-project-prop-1");

  const resolved = kbApp.texts().join("\n");
  expect(resolved).toContain("resolved:prop-1:accept_project:scVI 潜空间终版参数|n_latent=30 且启用早停");
  expect(kbApp.shows("id:proposal-open-prop-1")).toBe(false);

  // 2. Projects mode renders single deduplicated workspace files tree (hides duplicate artifacts card when recentArtifacts omitted)
  const projApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: { params: { standaloneInspectorMode: "projects" } },
  });
  expect(projApp.shows("id:inspector-projects-panel")).toBe(true);
  expect(projApp.shows("id:inspector-files-panel")).toBe(true);
  expect(projApp.shows("id:inspector-projects-artifacts")).toBe(false);
  await projApp.press("id:inspector-file-lisi_report.md");
  expect(projApp.shows("id:inspector-artifact-preview")).toBe(true);

  // 3. Generic customSlot renders coplanar card with customTitle
  const customApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: { params: { standaloneInspectorMode: "custom" } },
  });
  expect(customApp.shows("id:inspector-custom-panel")).toBe(true);
  expect(customApp.texts().join("\n")).toContain("蜜蜂 · SOUL.md 编辑器");
  expect(customApp.texts().join("\n")).toContain("自定义同平面右栏内容：SOUL.md 实时编辑");
});

test("compact mobile viewport shows >=44pt bottom tab bar and EditorialSheet drawers", async () => {
  const app = await open(HARNESS, {
    width: 390,
    height: 844,
    platform: "ios",
    host: { params: { viewportMode: "compact" } },
  });

  // Fixed desktop rails are hidden; bottom tab bar is visible
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  expect(app.shows("id:workbench-sidebar")).toBe(false);
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // Touch targets in bottom tab bar are >= 44pt
  const homeTabLayout = app.layout("id:mobile-tab-home");
  expect(homeTabLayout).toBeDefined();
  expect(homeTabLayout!.height).toBeGreaterThanOrEqual(44);

  // Switch route via bottom tab bar
  await app.press("id:mobile-tab-knowledge");
  expect(app.texts()).toContain("route:knowledge");

  await app.press("id:mobile-tab-squadron");
  expect(app.texts()).toContain("route:squadron");

  // Open left sessions EditorialSheet
  await app.press("id:topbar-toggle-sidebar");
  expect(app.texts()).toContain("研究会话");
  expect(app.shows("id:sidebar-session-sess-lung")).toBe(true);

  // Selecting a session closes sheet and navigates to conversation
  await app.press("id:sidebar-session-open-sess-lung");
  expect(app.texts()).toContain("route:conversation");

  // Open bottom inspector EditorialSheet
  await app.press("id:topbar-toggle-inspector");
  expect(app.texts()).toContain("文件与记忆");
  expect(app.shows("id:inspector-files-panel")).toBe(true);
});
