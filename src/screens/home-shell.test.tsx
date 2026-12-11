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

test("HomeScreen editorial clock greeting, 6 scenario cards with bot matching, and MeadowLine", async () => {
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

  // Clicking a bioinformatics scenario card matches its insect bot (beetle) and submits
  await app.press("id:quick-prompt-sc-omics");
  const joined = app.texts().join("\n");
  expect(joined).toContain("submitted:beetle|claude-sonnet-4|基于当前肺肠轴单细胞数据设计 Harmony");
});

test("ResearchComposer blocks submission during IME composition and submits after", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop" } },
  });

  await app.type("id:research-composer-input", "RNA-seq 批次效应检查");

  // Enter IME composition state
  await app.compose("id:research-composer-input", "ceshi");
  expect(app.texts()).toContain("输入法组合中…");

  // Pressing Enter while composing must NOT submit
  await app.keyboard.press("enter");
  expect(app.texts()).toContain("submitted:");

  // End IME composition, then submit succeeds
  await app.compose("id:research-composer-input", "");
  await app.submit("id:research-composer-input");
  expect(app.texts().join("\n")).toContain("submitted:bee|claude-sonnet-4|RNA-seq 批次效应检查");
});

test("RightInspectorPane unified stage/files/context RollingNumber and artifact preview with back button", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", defaultInspectorOpen: true } },
  });

  // Unified conversation inspector shows stage, files, and RollingNumber context simultaneously
  expect(app.shows("id:inspector-files-panel")).toBe(true);
  expect(app.shows("id:inspector-context-panel")).toBe(true);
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

  // Submitting a scenario card increments RollingNumber live
  await app.press("id:quick-prompt-exp-stats");
  expect(app.texts()).toContain("44,000 tok");
  expect(app.texts()).toContain("22%");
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
