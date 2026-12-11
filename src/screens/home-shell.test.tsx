import { expect, open, test } from "nsh/test";

const HARNESS = "./shell/__test_harness.tsx";

test("desktop 3-pane collapse/expand and 5-insect squadron switching", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", hour: 9, defaultInspectorOpen: false } },
  });

  // Left sidebar open by default, right inspector collapsed by default
  expect(app.shows("id:workbench-sidebar")).toBe(true);
  expect(app.shows("id:workbench-inspector")).toBe(false);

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

  // Switch across all 5 insects in TopBar squadron bar
  expect(app.texts()).toContain("bot:bee");
  await app.press("id:topbar-bot-dragonfly");
  expect(app.texts()).toContain("bot:dragonfly");
  await app.press("id:topbar-bot-beetle");
  expect(app.texts()).toContain("bot:beetle");
  await app.press("id:topbar-bot-mantis");
  expect(app.texts()).toContain("bot:mantis");
  await app.press("id:topbar-bot-ant");
  expect(app.texts()).toContain("bot:ant");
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

test("HomeScreen editorial clock greeting, quick prompt submit, and MeadowLine", async () => {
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

  // Clicking a bioinformatics quick-prompt capsule submits immediately
  await app.press("id:quick-prompt-sc-trajectory");
  const joined = app.texts().join("\n");
  expect(joined).toContain("submitted:bee|claude-sonnet-4|基于当前肺肠轴单细胞数据设计 Monocle3");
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

test("RightInspectorPane RollingNumber, file click callback, and artifact preview", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", defaultInspectorOpen: true } },
  });

  // Files tab active by default; clicking a file invokes callback and opens preview slot
  expect(app.shows("id:inspector-files-panel")).toBe(true);
  await app.press("id:inspector-file-scvi_eval.py");
  expect(app.texts()).toContain("file:/research/lung-gut-atlas/scvi_eval.py");
  expect(app.shows("id:inspector-artifact-preview")).toBe(true);
  expect(app.texts()).toContain("Previewing: /research/lung-gut-atlas/scvi_eval.py");

  // Close artifact preview
  await app.press("id:inspector-artifact-close");
  expect(app.shows("id:inspector-artifact-preview")).toBe(false);

  // Switch to Context & Tasks tab and verify RollingNumber tokens + quota
  await app.press("上下文与任务");
  expect(app.shows("id:inspector-context-panel")).toBe(true);
  expect(app.texts()).toContain("42,680 tok");
  expect(app.texts()).toContain("21%");

  // Submitting a quick prompt increments RollingNumber live
  await app.press("id:quick-prompt-rnaseq-de");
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

  // Trigger Ops tab
  await app.press("id:mobile-tab-ops");
  expect(app.texts()).toContain("ops:1");

  // Open left sessions EditorialSheet
  await app.press("id:topbar-toggle-sidebar");
  expect(app.texts()).toContain("研究会话");
  expect(app.shows("id:sidebar-session-sess-lung")).toBe(true);

  // Selecting a session closes sheet and navigates to conversation
  await app.press("id:sidebar-session-open-sess-lung");
  expect(app.texts()).toContain("route:conversation");

  // Open bottom inspector EditorialSheet
  await app.press("id:topbar-toggle-inspector");
  expect(app.texts()).toContain("文件与上下文");
  expect(app.shows("id:inspector-files-panel")).toBe(true);
});
