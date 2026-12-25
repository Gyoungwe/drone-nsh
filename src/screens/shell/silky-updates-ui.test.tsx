import { describe, expect, open, test } from "nsh/test";
import { parseDroneDeepLink, registerDesktopIntegration } from "../../app/desktop-integration";

const HARNESS = "../../../tests/harnesses/screens/shell/__i634_silky_updates_harness__.tsx";

describe("Item #634 silky auto-update UI (T6 + T7)", () => {
  test("T6.1 & T6.2: sidebar pill (row + rail), once-only foreground toast, and silent supersede (notify=false)", async () => {
    const app = await open(HARNESS, { width: 1120, height: 860, platform: "macos" });
    await app.waitFor("id:btn-push-ready");
    expect(app.shows("id:sidebar-update-pill-row")).toBe(false);
    expect(app.shows("id:sidebar-update-pill-rail")).toBe(false);

    // 1. First ready event (notify=true) -> shows row & rail pills + 1 foreground toast
    await app.press("id:btn-push-ready");
    await app.waitFor("id:sidebar-update-pill-row");
    await app.waitFor("id:sidebar-update-pill-rail");
    await app.waitFor("id:sidebar-update-pill-dot-row");
    await app.waitFor("id:sidebar-update-pill-dot-rail");
    await app.waitFor("id:drone-toast-drone-update-ready");

    const textsAfterReady = app.texts().join("\n");
    expect(textsAfterReady).toContain("重启以更新");
    expect(textsAfterReady).toContain("v0.43.1");
    expect(textsAfterReady).toContain("新版本已就绪");
    expect(textsAfterReady).toContain("查看更新内容");

    // Dismiss toast, then push supersede (notify=false) -> NO second toast, changelog updates silently
    await app.press("id:drone-toast-close-drone-update-ready");
    await app.waitUntil(() => !app.shows("id:drone-toast-drone-update-ready"));
    await app.press("id:btn-push-supersede");
    await new Promise((r) => setTimeout(r, 120));
    expect(app.shows("id:drone-toast-drone-update-ready")).toBe(false);
    expect(app.texts().join("\n")).toContain("osNotif:0");

    // Clicking expanded pill opens SoftwareUpdateModal with superseded rolling seq arrow + combined notes
    await app.press("id:sidebar-update-pill-row");
    await app.waitFor("id:software-update-modal");
    const modalText = app.texts().join("\n");
    expect(modalText).toContain("软件更新");
    expect(modalText).toContain("滚动预览");
    expect(modalText).toContain("v0.43.0 (#1766510) → v0.43.1 (#1766999)");
    expect(modalText).toContain("含 2 次推送");
    expect(modalText).toContain("第二批推送：新增双语摘要");
    expect(modalText).toContain("第一批推送：丝滑无感更新");
    expect(modalText).toContain("新版本已在后台就绪，确认后约 1–2 秒重启生效");
    expect(modalText).toContain("当前有 2 个进行中研究会话");

    // Language switch to EN switches changelog & modal labels
    await app.press("id:update-modal-later-btn");
    await app.waitUntil(() => !app.shows("id:software-update-modal"));
    // Later keeps pill visible
    expect(app.shows("id:sidebar-update-pill-row")).toBe(true);
    await app.press("id:btn-set-en");
    await app.press("id:sidebar-update-pill-rail");
    await app.waitFor("id:software-update-modal");
    const enModal = app.texts().join("\n");
    expect(enModal).toContain("Software Update");
    expect(enModal).toContain("Rolling Preview");
    expect(enModal).toContain("Second build: bilingual summaries");
    expect(enModal).toContain("2 active research session(s) running");
  });

  test("T6.3: background OS notification (drone://update deep link), skip version hides pill, and dev-mode restart notice", async () => {
    expect(parseDroneDeepLink("drone://update")).toEqual({ kind: "update" });
    expect(parseDroneDeepLink("drone://update/extra")).toBeNull();

    let openedUpdate = 0;
    const integration = registerDesktopIntegration(
      {
        runningJobsCount: () => 0,
        runningSessionsCount: () => 0,
        onOpenSession: () => {},
        onOpenJob: () => {},
        onOpenNote: () => {},
        onOpenPaper: () => {},
        onNewResearch: () => {},
        onToggleQuickCapture: () => {},
        onOpenUpdate: () => { openedUpdate += 1; },
      },
      { isDesktop: false },
    );
    expect(integration.handleDeepLink("drone://update")).toBe(true);
    expect(openedUpdate).toBe(1);
    integration.dispose();

    // Unfocused window routes notification to native OS notifyDesktop instead of toast
    const bgApp = await open(HARNESS, {
      width: 1120,
      height: 860,
      platform: "macos",
      host: { params: { scenario: "dev-restart-unsupported", focused: false } },
    });
    await bgApp.waitFor("id:btn-push-ready");
    await bgApp.press("id:btn-push-ready");
    await bgApp.waitUntil(() => bgApp.texts().join("\n").includes("osNotif:1"));
    expect(bgApp.shows("id:drone-toast-drone-update-ready")).toBe(false);

    // Open modal -> Restart in dev mode shows gentle unsupported notice
    await bgApp.press("id:sidebar-update-pill-row");
    await bgApp.waitFor("id:update-modal-restart-btn");
    await bgApp.press("id:update-modal-restart-btn");
    await bgApp.waitFor("id:update-modal-notice");
    expect(bgApp.texts().join("\n")).toContain("当前为开发运行模式，请手动退出并重新打开应用");
    expect(bgApp.texts().join("\n")).toContain("restart:1");

    // Skip this version -> calls updates.skipVersion, closes modal, hides sidebar pill
    await bgApp.press("id:update-modal-skip-btn");
    await bgApp.waitUntil(() => !bgApp.shows("id:software-update-modal"));
    await bgApp.waitUntil(() => !bgApp.shows("id:sidebar-update-pill-row"));
    expect(bgApp.texts().join("\n")).toContain("skip:1");
  });

  test("T7.1: cold-shell Homebrew upgrade shows progress & transitions to Restart, non-Homebrew blocks unsafe URLs", async () => {
    // 1. Homebrew cold upgrade
    const brewApp = await open(HARNESS, {
      width: 1120,
      height: 860,
      platform: "macos",
      host: { params: { scenario: "cold-brew" } },
    });
    await brewApp.waitFor("id:btn-push-cold");
    await brewApp.press("id:btn-push-cold");
    await brewApp.waitFor("id:sidebar-update-pill-row");
    expect(brewApp.texts().join("\n")).toContain("有新版本");
    await brewApp.press("id:sidebar-update-pill-row");
    await brewApp.waitFor("id:update-modal-brew-btn");
    expect(brewApp.texts().join("\n")).toContain("Homebrew 一键升级");

    await brewApp.press("id:update-modal-brew-btn");
    await brewApp.waitFor("id:updates-progress-box");
    expect(brewApp.texts().join("\n")).toContain("正在下载 Homebrew 安装包…");

    // Finish Homebrew upgrade -> primary CTA transitions smoothly to 立即重启更新
    await brewApp.waitFor("id:update-modal-restart-btn");
    expect(brewApp.texts().join("\n")).toContain("立即重启更新");

    // 2. Non-Homebrew with unsafe URL -> strictly blocked
    const unsafeApp = await open(HARNESS, {
      width: 1120,
      height: 860,
      platform: "macos",
      host: { params: { scenario: "cold-unsafe-url" } },
    });
    await unsafeApp.waitFor("id:btn-push-cold");
    await unsafeApp.press("id:btn-push-cold");
    await unsafeApp.waitFor("id:sidebar-update-pill-row");
    await unsafeApp.press("id:sidebar-update-pill-row");
    await unsafeApp.waitFor("id:update-modal-download-installer-btn");
    await unsafeApp.press("id:update-modal-download-installer-btn");
    await unsafeApp.waitFor("id:update-modal-notice");
    expect(unsafeApp.texts().join("\n")).toContain("已拦截非官方下载链接");
  });

  test("T7.2: Settings AppUpdatesCard shares single global store (0 redundant status calls) & syncs preferences and modal", async () => {
    const app = await open(HARNESS, { width: 1120, height: 900, platform: "macos" });
    await app.waitUntil(() => app.texts().join("\n").includes("status:1"));

    // Push ready state, then mount Settings AppUpdatesCard -> statusCalls MUST stay 1 (zero redundant fetch!)
    await app.press("id:btn-push-ready");
    await app.waitFor("id:sidebar-update-pill-row");
    await app.press("id:btn-toggle-settings");
    await app.waitFor("id:settings-updates-card");
    await app.waitFor("id:updates-preferences-row");
    await app.waitFor("id:updates-view-notes-btn");
    await new Promise((r) => setTimeout(r, 80));
    expect(app.texts().join("\n")).toContain("status:1");

    // Toggle auto-download switch -> persists via updates.setPreferences
    await app.press("id:updates-auto-download-switch");
    await app.waitUntil(() => app.texts().join("\n").includes("prefs:1"));

    // Click 查看更新内容 -> opens the shared SoftwareUpdateModal directly
    await app.press("id:updates-view-notes-btn");
    await app.waitFor("id:software-update-modal");
    expect(app.texts().join("\n")).toContain("丝滑无感后台更新与一键重启");
  });
});
