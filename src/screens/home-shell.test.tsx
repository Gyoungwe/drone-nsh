import { expect, open, test } from "nsh/test";
import { createDroneApp } from "../app/use-drone-app";
import type { PipeTransport } from "../client/types";
import { filterVisibleEntries, isHiddenEntryName } from "./shell/hidden-files";

const HARNESS = "../../tests/harnesses/screens/shell/__test_harness.tsx";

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

  // Single-layer Orca chrome: the expanded sidebar owns the only [◧], at its header's top-right
  const leftPanel = app.layout("id:workbench-left-panel")!;
  const headerToggle = app.layout("id:topbar-toggle-sidebar")!;
  expect(app.shows("id:sidebar-header-toggle-slot")).toBe(true);
  expect(app.shows("id:center-strip-sidebar-slot")).toBe(false);
  expect(headerToggle.x + headerToggle.width).toBeLessThanOrEqual(leftPanel.x + leftPanel.width);
  expect(headerToggle.x).toBeGreaterThan(leftPanel.x + leftPanel.width / 2);
  expect(headerToggle.y).toBeLessThan(leftPanel.y + 48);
  // Home page: no [◨] inspector toggle at all
  expect(app.shows("id:topbar-toggle-inspector")).toBe(false);

  await app.press("id:topbar-toggle-sidebar");
  expect(app.shows("id:workbench-sidebar")).toBe(false);
  expect(app.shows("id:sidebar-icon-rail")).toBe(true);
  expect(app.layout("id:workbench-left-panel")?.width).toBe(52);
  // Collapsed: the one expand toggle moves to the center title strip, the header one is gone
  expect(app.shows("id:center-strip-sidebar-slot")).toBe(true);
  expect(app.shows("id:sidebar-header-toggle-slot")).toBe(false);
  // Clicking nav icons inside the 52px collapsed icon rail still navigates cleanly
  await app.press("id:sidebar-nav-literature");
  expect(app.texts()).toContain("route:literature");
  // System Settings gear is pinned to the bottom of the 52px rail; the StatusBar no longer hosts it
  expect(app.shows("id:sidebar-settings-footer-rail")).toBe(true);
  expect(app.shows("id:statusbar-system-settings")).toBe(false);
  await app.press("id:sidebar-system-settings");
  expect(app.texts()).toContain("route:settings");
  await app.press("id:sidebar-nav-home");
  expect(app.texts()).toContain("route:home");

  await app.press("id:topbar-toggle-sidebar");
  expect(app.shows("id:workbench-sidebar")).toBe(true);
  expect(app.shows("id:sidebar-icon-rail")).toBe(false);
  expect(app.shows("id:sidebar-header-toggle-slot")).toBe(true);

  // System Settings lives at the bottom of the expanded sidebar card (not as a nav route)
  expect(app.shows("id:sidebar-settings-footer-row")).toBe(true);
  expect(app.shows("id:sidebar-nav-settings")).toBe(false);
  await app.press("id:sidebar-system-settings");
  expect(app.texts()).toContain("route:settings");
  await app.press("id:sidebar-nav-home");
  expect(app.texts()).toContain("route:home");

  // Fixed layout preset button is gone from the TopBar (free drag + right-click tab menu only)
  expect(app.shows("id:topbar-layout-menu-btn")).toBe(false);
  expect(app.shows("id:topbar-layout-menu")).toBe(false);

  // In a conversation in progress the [◨] shows top-right and toggles the inspector
  await app.press("id:sidebar-session-open-sess-lung");
  await app.waitFor("id:topbar-toggle-inspector");
  await app.press("id:topbar-toggle-inspector");
  expect(app.shows("id:workbench-inspector")).toBe(true);
  await app.press("id:topbar-toggle-inspector");
  expect(app.shows("id:workbench-inspector")).toBe(false);
  // Back home: the toggle disappears again
  await app.press("id:sidebar-nav-home");
  expect(app.shows("id:topbar-toggle-inspector")).toBe(false);

  // Bottom StatusBar renders System Settings + multi-provider subscription logos & quotas (no redundant project slot)
  expect(app.shows("id:statusbar-project")).toBe(false);
  expect(app.shows("id:statusbar-logo-quota-0-anthropic")).toBe(true);
  expect(app.shows("id:statusbar-logo-quota-1-openai")).toBe(true);
  await app.press("id:statusbar-quota");
  expect(app.texts()).toContain("route:settings");
  await app.press("id:sidebar-nav-projects");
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

  // Archive session removes it from visible list (hover row first to reveal quick-action button)
  await app.hover("id:sidebar-session-sess-virome");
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
  // The inspector belongs to a conversation in progress (home shows none)
  await app.press("id:sidebar-session-open-sess-lung");
  await app.waitFor("id:inspector-stage-section");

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

  // Submit from the home composer, then return to the conversation: its inspector shows the new usage
  await app.press("id:sidebar-nav-home");
  await app.type("id:research-composer-input", "检查统计分析");
  await app.press("id:composer-submit-btn");
  await app.press("id:sidebar-session-open-sess-lung");
  await app.waitFor("id:inspector-context-panel");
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

  // Active todos present -> Card 1 visible with three-state checklist items and progress counter even when idle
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
  expect(todoApp.shows("id:inspector-todo-progress")).toBe(true);
  const todoTexts = todoApp.texts();
  expect(todoTexts).toContain("1/3");
  expect(todoApp.shows("id:ui-icon-check")).toBe(true);
  expect(todoApp.shows("id:ui-icon-clock")).toBe(true);
  expect(todoApp.shows("id:ui-icon-circle")).toBe(true);
  const joinedTodos = todoTexts.join("\n");
  expect(joinedTodos).toContain("汇总 124,860 细胞 iLISI/cLISI 指标");
  expect(joinedTodos).toContain("比对 scVI 与 Harmony 批次校正结果");
  expect(joinedTodos).toContain("导出 Fig. 2B 矢量坐标表");
});

test("createDroneApp updates active session todos from stream_delta and clears on home/new session", async () => {
  let pushLine: ((line: string) => void) | undefined;
  let seq = 0;

  const pipeFactory = (): PipeTransport => ({
    listen(onLine) {
      pushLine = onLine;
    },
    write(raw) {
      const frame = JSON.parse(raw) as { type: string; id?: string; method?: string };
      if (frame.type === "hello") {
        queueMicrotask(() => {
          pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 4242 }));
        });
        return;
      }
      if (frame.type === "invoke" && frame.id) {
        let data: unknown = [];
        if (frame.method === "sessions.list") {
          data = [
            {
              id: "sess-a",
              title: "Session A",
              cwd: "/tmp/proj",
              botId: "bee",
              updatedAt: 1_765_500_000_000,
              messageCount: 2,
              running: true,
            },
          ];
        } else if (frame.method === "sessions.create") {
          data = {
            id: "sess-new",
            title: "New Session",
            cwd: "/tmp/proj",
            botId: "bee",
            updatedAt: 1_765_500_100_000,
            messageCount: 0,
            running: false,
          };
        } else if (frame.method === "sessions.contextUsage") {
          data = { usedTokens: 0, maxTokens: 200_000, ratio: 0 };
        } else if (frame.method === "settings.get") {
          data = { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" };
        } else if (frame.method === "settings.getFastBrain" || frame.method === "statusBar.quota") {
          data = null;
        }
        queueMicrotask(() => {
          pushLine?.(JSON.stringify({ type: "result", id: frame.id, ok: true, data }));
        });
      }
    },
    close() {},
  });

  const app = createDroneApp({ kind: "rust-pipe", pipeFactory });
  try {
    // Wait for pipe welcome + initial sessions list
    for (let i = 0; i < 20 && app.connectionState() !== "connected"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(app.connectionState()).toBe("connected");

    app.openSession("sess-a");
    expect(app.todos()).toEqual([]);

    // Hydrate from sessions.get detail.todos
    app.syncSessionTodos("sess-a", [
      { content: "拉取原始测序数据", status: "completed" },
      { content: "运行质控脚本", status: "pending" },
    ]);
    expect(app.todos()).toEqual([
      { id: "todo-0", label: "拉取原始测序数据", done: true, status: "completed" },
      { id: "todo-1", label: "运行质控脚本", done: false, status: "pending" },
    ]);

    // Real-time stream_delta for active session replaces todos
    pushLine?.(
      JSON.stringify({
        type: "event",
        seq: ++seq,
        event: {
          type: "stream_delta",
          sessionId: "sess-a",
          messageId: "msg-1",
          delta: "",
          todos: [
            { content: "拉取原始测序数据", status: "completed" },
            { content: "运行质控脚本", status: "in_progress" },
            { content: "生成报告图表", status: "pending" },
          ],
        },
      }),
    );
    expect(app.todos()).toEqual([
      { id: "todo-0", label: "拉取原始测序数据", done: true, status: "completed" },
      { id: "todo-1", label: "运行质控脚本", done: false, status: "in_progress" },
      { id: "todo-2", label: "生成报告图表", done: false, status: "pending" },
    ]);

    // stream_delta for another session must NOT overwrite active session todos
    pushLine?.(
      JSON.stringify({
        type: "event",
        seq: ++seq,
        event: {
          type: "stream_delta",
          sessionId: "sess-other",
          messageId: "msg-2",
          delta: "",
          todos: [{ content: "无关会话待办", status: "pending" }],
        },
      }),
    );
    expect(app.todos().length).toBe(3);

    // Returning to home clears todos
    app.setRoute("home");
    expect(app.todos()).toEqual([]);

    // Re-populate and verify creating a new empty session clears todos
    app.openSession("sess-a");
    app.syncSessionTodos("sess-a", [{ content: "临时步骤", status: "in_progress" }]);
    expect(app.todos().length).toBe(1);
    await app.createNewSession();
    expect(app.activeSessionId()).toBe("sess-new");
    expect(app.todos()).toEqual([]);
  } finally {
    app.dispose();
  }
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

  // Open left sessions EditorialSheet — compact mode keeps Settings accessible since StatusBar is hidden
  await app.press("id:topbar-toggle-sidebar");
  expect(app.texts()).toContain("研究会话");
  expect(app.shows("id:sidebar-session-sess-lung")).toBe(true);
  expect(app.shows("id:sidebar-nav-settings")).toBe(true);
  await app.press("id:sidebar-nav-settings");
  expect(app.texts()).toContain("route:settings");

  // Re-open left sessions sheet and select a session -> navigates to conversation
  await app.press("id:topbar-toggle-sidebar");
  await app.press("id:sidebar-session-open-sess-lung");
  expect(app.texts()).toContain("route:conversation");

  // Open bottom inspector EditorialSheet
  await app.press("id:topbar-toggle-inspector");
  expect(app.texts()).toContain("文件与记忆");
  expect(app.shows("id:inspector-files-panel")).toBe(true);
});

test("RightInspectorPane formats 1M / 1.5M / 200k context limits accurately", async () => {
  const oneMApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", contextMaxTokens: 1_000_000 },
    },
  });
  expect(oneMApp.texts()).toContain("上限 1M");
  expect(oneMApp.texts()).toContain("4%");

  const binaryOneMApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", contextMaxTokens: 1_048_576 },
    },
  });
  expect(binaryOneMApp.texts()).toContain("上限 1M");

  const onePointFiveMApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", contextMaxTokens: 1_500_000 },
    },
  });
  expect(onePointFiveMApp.texts()).toContain("上限 1.5M");

  const twoHundredKApp = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", contextMaxTokens: 200_000 },
    },
  });
  expect(twoHundredKApp.texts()).toContain("上限 200k");
});

test("createDroneApp uses configured model contextWindow (1M) for empty sessions and refreshes after handleModelsChanged", async () => {
  let pushLine: ((line: string) => void) | undefined;
  let contextUsageCalls = 0;
  let serverContextMax = 0;

  const pipeFactory = (): PipeTransport => ({
    listen(onLine) {
      pushLine = onLine;
    },
    write(raw) {
      const frame = JSON.parse(raw) as { type: string; id?: string; method?: string };
      if (frame.type === "hello") {
        queueMicrotask(() => {
          pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 4242 }));
        });
        return;
      }
      if (frame.type === "invoke" && frame.id) {
        let data: unknown = [];
        if (frame.method === "sessions.list") {
          data = [];
        } else if (frame.method === "sessions.create") {
          data = {
            id: "sess-empty-1m",
            title: "1M Session",
            cwd: "/tmp/proj",
            botId: "bee",
            updatedAt: 1_765_500_200_000,
            messageCount: 0,
            running: false,
          };
        } else if (frame.method === "sessions.contextUsage") {
          contextUsageCalls += 1;
          data = {
            usedTokens: 0,
            maxTokens: serverContextMax,
            ratio: 0,
          };
        } else if (frame.method === "settings.listModels") {
          data = [
            {
              provider: "antigravity",
              id: "gemini-4-neon",
              label: "Gemini 4 Neon",
              contextWindow: 1_000_000,
              enabled: true,
            },
            {
              provider: "anthropic",
              id: "claude-sonnet-4",
              label: "Claude Sonnet 4",
              contextWindow: 200_000,
              enabled: true,
            },
          ];
        } else if (frame.method === "settings.listProviders") {
          data = [
            { provider: "antigravity", label: "Antigravity", authKind: "oauth", connected: true },
            { provider: "anthropic", label: "Anthropic", authKind: "api-key", connected: true },
          ];
        } else if (frame.method === "settings.get") {
          data = {
            language: "zh",
            defaultModel: "antigravity/gemini-4-neon",
            autoCompact: true,
            permissionMode: "default",
          };
        } else if (frame.method === "settings.getFastBrain" || frame.method === "statusBar.quota") {
          data = null;
        }
        queueMicrotask(() => {
          pushLine?.(JSON.stringify({ type: "result", id: frame.id, ok: true, data }));
        });
      }
    },
    close() {},
  });

  const app = createDroneApp({ kind: "rust-pipe", pipeFactory });
  try {
    for (let i = 0; i < 30 && app.selectedModelId() !== "antigravity/gemini-4-neon"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(app.selectedModelId()).toBe("antigravity/gemini-4-neon");
    expect(app.contextUsage().maxTokens).toBe(1_000_000);

    // Creating a new empty session when backend returns maxTokens: 0 preserves 1M
    await app.createNewSession();
    await new Promise((r) => setTimeout(r, 20));
    expect(app.activeSessionId()).toBe("sess-empty-1m");
    expect(app.contextUsage().maxTokens).toBe(1_000_000);

    // Switching to 200k model updates contextUsage immediately
    app.selectModel("anthropic/claude-sonnet-4");
    expect(app.contextUsage().maxTokens).toBe(200_000);

    // Simulating Settings configureModel -> handleModelsChanged updates to 1M and refreshes sessions.contextUsage
    const callsBefore = contextUsageCalls;
    serverContextMax = 1_000_000;
    app.handleModelsChanged(
      app.models().map((m) =>
        m.id === "claude-sonnet-4" ? { ...m, contextWindow: 1_000_000 } : m,
      ),
    );
    expect(app.contextUsage().maxTokens).toBe(1_000_000);
    await new Promise((r) => setTimeout(r, 20));
    expect(contextUsageCalls).toBeGreaterThan(callsBefore);
    expect(app.contextUsage().maxTokens).toBe(1_000_000);
  } finally {
    app.dispose();
  }
});

test("sidebar groups sessions by project with accordion collapse, >5 show-all, project new-session, and full session rename/move/delete/archive flows", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", richSidebarProjects: true } },
  });

  // Group 0 = 日常空间 (pinned first), Group 1 = 肺肠轴多组学 (6 sessions), Group 2 = 宏病毒组分析 (1 session)
  expect(app.shows("id:sidebar-project-group-0")).toBe(true);
  expect(app.shows("id:sidebar-project-group-1")).toBe(true);
  expect(app.shows("id:sidebar-project-group-2")).toBe(true);
  expect(app.texts()).toContain("日常空间");
  expect(app.texts()).toContain("肺肠轴多组学");
  expect(app.texts()).toContain("宏病毒组分析");

  // Default shows 5 sessions in 肺肠轴多组学, 6th session hidden until "展开全部 6 条" is clicked
  expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(true);
  expect(app.shows("id:sidebar-session-sess-lung-6")).toBe(false);
  expect(app.shows("id:sidebar-project-show-all-1")).toBe(true);
  await app.press("id:sidebar-project-show-all-1");
  expect(app.shows("id:sidebar-session-sess-lung-6")).toBe(true);
  await app.press("id:sidebar-project-show-all-1");
  expect(app.shows("id:sidebar-session-sess-lung-6")).toBe(false);

  // Collapse & re-expand project group 1
  await app.press("id:sidebar-project-toggle-1");
  expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(false);
  await app.press("id:sidebar-project-toggle-1");
  expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(true);

  // Quick '+' button on project group 2 creates a new session in /research/virome-pipeline
  await app.press("id:sidebar-project-new-session-2");
  expect(app.texts().join("\n")).toContain("projAction:new-in:/research/virome-pipeline");

  // Right-click session -> Rename session modal
  await app.rightClick("id:sidebar-session-sess-virome-1");
  await app.press("重命名会话");
  await app.waitFor("id:sidebar-rename-session-modal");
  await app.clear("id:sidebar-rename-session-input");
  await app.type("id:sidebar-rename-session-input", "宏病毒组重命名测试");
  await app.press("id:sidebar-rename-session-confirm");
  expect(app.texts()).toContain("宏病毒组重命名测试");
  expect(app.texts().join("\n")).toContain("projAction:renamed:sess-virome-1:宏病毒组重命名测试");

  // Right-click session -> Move to project modal
  await app.rightClick("id:sidebar-session-sess-virome-1");
  await app.press("移动到项目…");
  await app.waitFor("id:sidebar-move-session-modal");
  await app.press("id:sidebar-move-target-0");
  expect(app.texts().join("\n")).toContain("projAction:moved:sess-virome-1:/research/lung-gut-atlas");

  // Right-click session -> Delete session confirmation modal
  await app.rightClick("id:sidebar-session-sess-daily-1");
  await app.press("删除会话");
  await app.waitFor("id:sidebar-delete-session-modal");
  await app.press("id:sidebar-delete-session-confirm");
  expect(app.shows("id:sidebar-session-sess-daily-1")).toBe(false);
  expect(app.texts().join("\n")).toContain("projAction:deleted:sess-daily-1");
});

test("hidden-files utility detects dotfiles and internal directories and counts hidden entries", () => {
  expect(isHiddenEntryName(".git")).toBe(true);
  expect(isHiddenEntryName(".DS_Store")).toBe(true);
  expect(isHiddenEntryName(".obsidian/workspace.json")).toBe(true);
  expect(isHiddenEntryName("notes/.trash/old.md")).toBe(true);
  expect(isHiddenEntryName(".venv")).toBe(true);
  expect(isHiddenEntryName(".drone")).toBe(true);
  expect(isHiddenEntryName(".pi")).toBe(true);
  expect(isHiddenEntryName("node_modules")).toBe(true);
  expect(isHiddenEntryName("scripts/__pycache__/mod.pyc")).toBe(true);
  expect(isHiddenEntryName("scvi_eval.py")).toBe(false);
  expect(isHiddenEntryName("protocols/scvi-integration.md")).toBe(false);

  const sample = [
    { name: ".git", path: "/Users/alice/proj/.git" },
    { name: ".DS_Store", path: "/Users/alice/proj/.DS_Store" },
    { name: "node_modules", path: "/Users/alice/proj/node_modules" },
    { name: "README.md", path: "/Users/alice/.workspace/proj/README.md" },
  ];
  const hiddenOff = filterVisibleEntries(sample, false);
  expect(hiddenOff.visible.map((e) => e.name)).toEqual(["README.md"]);
  expect(hiddenOff.hiddenCount).toBe(3);

  const hiddenOn = filterVisibleEntries(sample, true);
  expect(hiddenOn.visible.length).toBe(4);
  expect(hiddenOn.hiddenCount).toBe(3);
});

test("RightInspectorPane hides dotfiles by default, expands directory via large hit target, and toggles hidden files", async () => {
  const app = await open(HARNESS, {
    width: 960,
    height: 760,
    platform: "macos",
    host: {
      params: { standaloneInspectorMode: "conversation", withHiddenFiles: true },
    },
  });

  // Visible entries shown; dotfiles & node_modules hidden by default
  expect(app.shows("id:inspector-file-scripts")).toBe(true);
  expect(app.shows("id:inspector-file-scvi_eval.py")).toBe(true);
  expect(app.shows("id:inspector-file-.git")).toBe(false);
  expect(app.shows("id:inspector-file-.DS_Store")).toBe(false);
  expect(app.shows("id:inspector-file-node_modules")).toBe(false);
  expect(app.shows("id:inspector-hidden-files-row")).toBe(false);
  expect(app.shows("id:inspector-hidden-files-inline")).toBe(true);
  expect(app.shows("id:inspector-toggle-hidden-files")).toBe(true);
  expect(app.shows("id:inspector-hidden-files-count")).toBe(true);
  expect(app.texts()).toContain("隐藏");
  expect(app.texts("id:inspector-hidden-files-count").join("")).toBe("(3)");

  // Enlarged folder hit target (>= 34pt) expands subdir on full-row press and filters subdir dotfiles too
  const dirLayout = app.layout("id:inspector-file-scripts");
  expect(dirLayout).toBeDefined();
  expect(dirLayout!.height).toBeGreaterThanOrEqual(34);

  await app.press("id:inspector-file-scripts");
  await app.waitFor("id:inspector-file-run_scvi.py");
  expect(app.shows("id:inspector-file-.env")).toBe(false);
  expect(app.shows("id:inspector-file-__pycache__")).toBe(false);
  expect(app.texts("id:inspector-hidden-files-count").join("")).toBe("(5)");

  // Toggle hidden files Switch ON reveals root & subdir dotfiles/internal dirs
  await app.press("id:inspector-toggle-hidden-files");
  expect(app.shows("id:inspector-file-.git")).toBe(true);
  expect(app.shows("id:inspector-file-.DS_Store")).toBe(true);
  expect(app.shows("id:inspector-file-node_modules")).toBe(true);
  expect(app.shows("id:inspector-file-.env")).toBe(true);
  expect(app.shows("id:inspector-file-__pycache__")).toBe(true);
  expect(app.texts()).toContain("隐藏");

  // Toggle hidden files Switch OFF hides them again
  await app.press("id:inspector-toggle-hidden-files");
  expect(app.shows("id:inspector-file-.git")).toBe(false);
  expect(app.shows("id:inspector-file-.env")).toBe(false);
  expect(app.texts("id:inspector-hidden-files-count").join("")).toBe("(5)");
});
