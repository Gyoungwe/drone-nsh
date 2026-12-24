import { expect, open, test } from "nsh/test";
import { IPHONE_16_PRO } from "./constants";
import { resolveMobileMessageFallback } from "./MobileChatMessageRow";

const HARNESS = "../../../tests/harnesses/screens/mobile/__iphone16pro_harness__.tsx";

test("IPHONE_16_PRO constant defines exact 393x852 pt dimensions and safe areas", () => {
  expect(IPHONE_16_PRO.width).toBe(393);
  expect(IPHONE_16_PRO.height).toBe(852);
  expect(IPHONE_16_PRO.topSafeArea).toBe(59);
  expect(IPHONE_16_PRO.bottomSafeArea).toBe(34);
  expect(IPHONE_16_PRO.label).toContain("393×852");
});

test("MobileAppShell on iPhone 16 Pro (393x852): 4 tabs, session switcher, proposal acceptance, and host files browser", async () => {
  const app = await open(HARNESS, {
    width: IPHONE_16_PRO.width,
    height: IPHONE_16_PRO.height,
    platform: "ios",
    host: { params: { mode: "shell" } },
  });

  // 1. Lands on chat tab with >= 44pt 4-tab bottom bar
  await app.waitFor("id:mobile-app-shell");
  await app.waitFor("id:mobile-view-chat");
  await app.waitFor("id:mobile-tab-bar");

  const chatTabLayout = app.layout("id:mobile-tab-chat");
  expect(chatTabLayout).toBeDefined();
  expect(chatTabLayout!.height).toBeGreaterThanOrEqual(44);
  expect(app.shows("id:mobile-tab-projects")).toBe(true);
  expect(app.shows("id:mobile-tab-knowledge")).toBe(true);
  expect(app.shows("id:mobile-tab-literature")).toBe(true);

  // 2. Open session switcher drawer and switch active session
  await app.press("id:mobile-chat-open-sessions");
  await app.waitFor("id:mobile-sessions-sheet");
  await app.waitFor("id:mobile-session-item-sess-virome-02");
  await app.press("id:mobile-session-item-sess-virome-02");
  await app.waitUntil(() => !app.shows("id:mobile-sessions-sheet"));

  // Switch back to lung-gut session so we can browse its nested scripts/ directory
  await app.press("id:mobile-chat-open-sessions");
  await app.waitFor("id:mobile-session-item-sess-lung-gut-01");
  await app.press("id:mobile-session-item-sess-lung-gut-01");
  await app.waitUntil(() => !app.shows("id:mobile-sessions-sheet"));

  // 3. Open Host Files remote browser drawer -> enter scripts/ -> preview run_scvi.py
  await app.press("id:mobile-chat-open-files");
  await app.waitFor("id:mobile-host-files-sheet");
  await app.waitFor("id:mobile-host-file-dir-scripts");
  await app.press("id:mobile-host-file-dir-scripts");
  await app.waitFor("id:mobile-host-file-item-run_scvi.py");
  await app.press("id:mobile-host-file-item-run_scvi.py");
  await app.waitFor("id:mobile-host-file-preview");
  await app.waitUntil(() => app.texts().join("\n").includes("scvi.model.SCVI"));

  // Return to folder and close host files drawer
  await app.press("id:mobile-host-file-preview-back");
  await app.waitFor("id:mobile-host-file-item-run_scvi.py");
  await app.press("id:mobile-host-files-close");
  await app.waitUntil(() => !app.shows("id:mobile-host-files-sheet"));

  // 4. Switch to Projects tab
  await app.press("id:mobile-tab-projects");
  await app.waitFor("id:mobile-view-projects");
  expect(app.texts().join("\n")).toContain("进入对话");
  expect(app.texts().join("\n")).toContain("宿主机文件");

  // 5. Switch to Knowledge tab -> Proposals segment -> accept a pending proposal
  await app.press("id:mobile-tab-knowledge");
  await app.waitFor("id:mobile-view-knowledge");
  await app.press("id:mobile-knowledge-seg-proposals");
  await app.waitFor("id:mobile-proposals-list");
  await app.waitFor("id:mobile-proposal-card-prop-1");
  await app.press("id:mobile-proposal-accept-project-prop-1");
  await app.waitUntil(() => !app.shows("id:mobile-proposal-card-prop-1"));

  // 6. Switch to Literature tab -> open a paper card
  await app.press("id:mobile-tab-literature");
  await app.waitFor("id:mobile-view-literature");
  await app.waitUntil(() => app.shows("id:mobile-lit-card-lit-001"));
  await app.press("id:mobile-lit-card-lit-001");
  await app.waitFor("id:mobile-lit-reader");
  expect(app.texts().join("\n")).toContain("文献助手");
  await app.press("id:mobile-lit-reader-back");
  await app.waitFor("id:mobile-lit-card-lit-001");
});

test("MobilePreviewModal opens at exact 393x852 iPhone 16 Pro frame and closes cleanly", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 980,
    platform: "macos",
    host: { params: { mode: "preview" } },
  });

  await app.waitFor("id:open-iphone16pro-preview");
  expect(app.shows("id:mobile-preview-device-frame")).toBe(false);

  // Open preview modal
  await app.press("id:open-iphone16pro-preview");
  await app.waitFor("id:mobile-preview-device-frame");
  await app.waitFor("id:mobile-preview-app-shell");
  await app.waitFor("id:mobile-preview-status-bar");
  await app.waitFor("id:mobile-preview-home-indicator");

  // Verify exact 393 x 852 logical dimensions
  const frameLayout = app.layout("id:mobile-preview-device-frame");
  expect(frameLayout).toBeDefined();
  expect(Math.round(frameLayout!.width)).toBe(IPHONE_16_PRO.width);
  expect(Math.round(frameLayout!.height)).toBe(IPHONE_16_PRO.height);
  expect(app.texts().join("\n")).toContain("iPhone 16 Pro · 393×852");

  // Close preview modal
  await app.press("id:mobile-preview-close");
  await app.waitUntil(() => !app.shows("id:mobile-preview-device-frame"));
});

test("DroneApp integrates iPhone 16 Pro mobile mode (393x852) and Settings -> LinkSync preview entry", async () => {
  // 1. Real narrow iOS viewport auto-renders MobileAppShell
  const phoneApp = await open("../../../__app_harness__.tsx", {
    width: IPHONE_16_PRO.width,
    height: IPHONE_16_PRO.height,
    platform: "ios",
  });
  await phoneApp.waitFor("id:drone-mobile-shell");
  expect(phoneApp.shows("id:drone-workbench-shell")).toBe(false);

  // 2. Desktop Settings -> Link & Sync -> Open iPhone 16 Pro preview modal
  const desktopApp = await open("../../../__app_harness__.tsx", {
    width: 1280,
    height: 820,
    platform: "macos",
  });
  await desktopApp.waitFor("id:sidebar-system-settings");
  await desktopApp.press("id:sidebar-system-settings");
  await desktopApp.waitFor("id:screen-settings");
  await desktopApp.press("id:settings-nav-sync");
  await desktopApp.waitFor("id:open-iphone16pro-preview");
  await desktopApp.press("id:open-iphone16pro-preview");
  await desktopApp.waitFor("id:mobile-preview-device-frame");
  await desktopApp.waitFor("id:mobile-preview-app-shell");
  await desktopApp.press("id:mobile-preview-close");
  await desktopApp.waitUntil(() => !desktopApp.shows("id:mobile-preview-device-frame"));
});

test("MobileHostFilesSheet and MobileKnowledgeView hide dotfiles by default, enforce >=48pt touch rows, and expand collapsed knowledge folders", async () => {
  const app = await open(HARNESS, {
    width: IPHONE_16_PRO.width,
    height: IPHONE_16_PRO.height,
    platform: "ios",
    host: { params: { mode: "shell", withHiddenEntries: true } },
  });

  await app.waitFor("id:mobile-app-shell");
  await app.waitFor("id:mobile-chat-open-files");

  // 1. MobileHostFilesSheet: dotfiles & node_modules hidden by default, >=48pt rows, toggle restores
  await app.press("id:mobile-chat-open-files");
  await app.waitFor("id:mobile-host-files-sheet");
  await app.waitFor("id:mobile-host-file-dir-scripts");

  const dirLayout = app.layout("id:mobile-host-file-dir-scripts");
  expect(dirLayout).toBeDefined();
  expect(dirLayout!.height).toBeGreaterThanOrEqual(48);

  expect(app.shows("id:mobile-host-file-dir-.git")).toBe(false);
  expect(app.shows("id:mobile-host-file-dir-node_modules")).toBe(false);
  expect(app.shows("id:mobile-host-file-item-.DS_Store")).toBe(false);
  expect(app.shows("id:mobile-host-files-toggle-hidden")).toBe(true);
  expect(app.texts()).toContain("显示隐藏文件 (3)");

  await app.press("id:mobile-host-files-toggle-hidden");
  expect(app.shows("id:mobile-host-file-dir-.git")).toBe(true);
  expect(app.shows("id:mobile-host-file-dir-node_modules")).toBe(true);
  expect(app.shows("id:mobile-host-file-item-.DS_Store")).toBe(true);
  expect(app.texts()).toContain("隐藏 . 开头文件");

  await app.press("id:mobile-host-files-toggle-hidden");
  expect(app.shows("id:mobile-host-file-dir-.git")).toBe(false);

  await app.press("id:mobile-host-files-close");
  await app.waitUntil(() => !app.shows("id:mobile-host-files-sheet"));

  // 2. MobileKnowledgeView: .obsidian/.trash hidden by default, folders collapsed by default with >=48pt rows
  await app.press("id:mobile-tab-knowledge");
  await app.waitFor("id:mobile-view-knowledge");
  await app.waitFor("id:mobile-knowledge-folder-kn-root-protocols");

  const folderLayout = app.layout("id:mobile-knowledge-folder-kn-root-protocols");
  expect(folderLayout).toBeDefined();
  expect(folderLayout!.height).toBeGreaterThanOrEqual(48);

  // Collapsed by default: child note is hidden until folder is tapped
  expect(app.shows("id:mobile-note-item-kn-scvi")).toBe(false);
  // Internal hidden folders (.obsidian, .trash) are filtered out by default
  expect(app.shows("id:mobile-knowledge-folder-kn-obsidian")).toBe(false);
  expect(app.shows("id:mobile-knowledge-folder-kn-trash")).toBe(false);
  expect(app.shows("id:mobile-knowledge-toggle-hidden")).toBe(true);

  // Tap folder row to expand and reveal child notes (>=48pt)
  await app.press("id:mobile-knowledge-folder-kn-root-protocols");
  await app.waitFor("id:mobile-note-item-kn-scvi");
  const noteLayout = app.layout("id:mobile-note-item-kn-scvi");
  expect(noteLayout).toBeDefined();
  expect(noteLayout!.height).toBeGreaterThanOrEqual(48);

  // Toggle hidden knowledge folders ON & OFF
  await app.press("id:mobile-knowledge-toggle-hidden");
  expect(app.shows("id:mobile-knowledge-folder-kn-obsidian")).toBe(true);
  expect(app.shows("id:mobile-knowledge-folder-kn-trash")).toBe(true);
  await app.press("id:mobile-knowledge-toggle-hidden");
  expect(app.shows("id:mobile-knowledge-folder-kn-obsidian")).toBe(false);

  // Tap note row opens note reader
  await app.press("id:mobile-note-item-kn-scvi");
  await app.waitFor("id:mobile-note-reader");
});

test("resolveMobileMessageFallback produces concise summaries for non-text assistant turns", () => {
  expect(
    resolveMobileMessageFallback(
      { id: "m1", role: "assistant", content: "正文回复", createdAt: 1 },
      true,
    ),
  ).toBeNull();

  const toolFb = resolveMobileMessageFallback(
    {
      id: "m2",
      role: "assistant",
      content: "",
      createdAt: 2,
      processSteps: [{ id: "p1", kind: "tool", label: "运行 CheckV", status: "done" }],
    },
    true,
  );
  expect(toolFb?.kind).toBe("tools");
  expect(toolFb?.summary).toContain("运行 CheckV");

  const handoffFb = resolveMobileMessageFallback(
    {
      id: "m3",
      role: "assistant",
      content: "",
      createdAt: 3,
      subagentHandoff: {
        childSessionId: "c1",
        botId: "beetle",
        title: "核验任务",
        status: "completed",
        summary: "完成 contig 核验",
        stepCount: 2,
        childMessages: [],
      },
    },
    true,
  );
  expect(handoffFb?.kind).toBe("handoff");
  expect(handoffFb?.summary).toContain("完成 contig 核验");

  const emptyFb = resolveMobileMessageFallback(
    { id: "m4", role: "assistant", content: "   ", createdAt: 4 },
    true,
  );
  expect(emptyFb?.kind).toBe("empty");
});

test("MobilePreviewModal renders messages (including tool-only fallback), handles load error/retry, and isolates session state from desktop", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: {
      params: {
        mode: "preview",
        withRichToolMessage: true,
        failFirstGetSession: "sess-virome-02",
      },
    },
  });

  await app.waitFor("id:open-iphone16pro-preview");
  await app.waitUntil(() => app.texts("id:open-iphone16pro-preview").join("").includes("desktop:sess-lung-gut-01"));

  // Open preview modal
  await app.press("id:open-iphone16pro-preview");
  await app.waitFor("id:mobile-preview-device-frame");
  await app.waitFor("id:mobile-chat-stream");
  const streamLayout = app.layout("id:mobile-chat-stream");
  expect(streamLayout).toBeDefined();
  expect(streamLayout!.height).toBeGreaterThan(200);

  // Switch session inside simulator -> first fetch fails -> shows explicit error state with retry and clears stale streaming
  await app.press("id:mobile-chat-open-sessions");
  await app.waitFor("id:mobile-session-item-sess-virome-02");
  await app.press("id:mobile-session-item-sess-virome-02");
  await app.waitFor("id:mobile-chat-error");
  expect(app.shows("id:mobile-chat-retry")).toBe(true);
  expect(app.shows("id:mobile-chat-running-dot")).toBe(false);
  expect(app.shows("id:mobile-chat-stop-btn")).toBe(false);

  // Retry succeeds -> renders both user message and tool-only assistant fallback (non-zero layout, never blank)
  await app.press("id:mobile-chat-retry");
  await app.waitFor("id:mobile-msg-m-tool-only");
  await app.waitFor("id:mobile-msg-fallback-m-tool-only");
  const fallbackLayout = app.layout("id:mobile-msg-fallback-m-tool-only");
  expect(fallbackLayout).toBeDefined();
  expect(fallbackLayout!.height).toBeGreaterThan(0);
  expect(app.texts("id:mobile-msg-fallback-m-tool-only").join(" ")).toContain("运行 CheckV");

  // Create a new session inside simulator
  await app.press("id:mobile-chat-new-session");
  await app.waitFor("id:mobile-chat-empty");

  // Close modal and verify desktop activeSessionId and callbacks were 100% untouched!
  await app.press("id:mobile-preview-close");
  await app.waitUntil(() => !app.shows("id:mobile-preview-device-frame"));
  const probe = app.texts("id:open-iphone16pro-preview").join("");
  expect(probe).toContain("desktop:sess-lung-gut-01");
  expect(probe).toContain("|sel:0|new:0");

  // Desktop updates a session title after simulator created a session -> reopening simulator reflects live desktop list (not stale localSessions snapshot)
  await app.press("id:desktop-rename-virome");
  await app.press("id:open-iphone16pro-preview");
  await app.waitFor("id:mobile-preview-device-frame");
  await app.press("id:mobile-chat-open-sessions");
  await app.waitFor("id:mobile-sessions-sheet");
  await app.waitUntil(() => app.texts().join("\n").includes("桌面重命名后的病毒组会话"));
  await app.press("id:mobile-sessions-close");
  await app.press("id:mobile-preview-close");
  await app.waitUntil(() => !app.shows("id:mobile-preview-device-frame"));
});
