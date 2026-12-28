import { describe, expect, open, test } from "nsh/test";
import { parseDroneDeepLink, registerDesktopIntegration } from "../../app/desktop-integration";
import { bindGlobalUpdatesClient, isUpdateSkipped, resetGlobalUpdatesForTests, setPreferences, skipCurrentUpdate, useGlobalUpdates } from "../../app/use-global-updates";
import { createUpdatesRpcApi } from "../../client/rust-pipe-updates";
import { clampPct } from "../settings/helpers";
import { formatUpdateError, isValidForwardUpdate, resolveRunningFloorVersion, sanitizeUpdateDiagnosticText } from "../settings/update-helpers";
import { hasValidStagedUpdate, isColdUpgradeSupersedingStaged, resolvePrimaryCta, resolveUpdatesStatusBadge } from "../settings/update-summary-model";
import { buildUpdateCountBadge, buildUpdateVersionArrow, resolveFlatChangelogMarkdown, resolveGroupedChangelogEntries, sanitizeChangelogBody } from "./update-modal-model";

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
    await app.wait(120);
    expect(app.shows("id:drone-toast-drone-update-ready")).toBe(false);
    expect(app.texts().join("\n")).toContain("osNotif:0");

    // Clicking expanded pill opens SoftwareUpdateModal with superseded rolling seq arrow + combined notes
    await app.press("id:sidebar-update-pill-row");
    await app.waitFor("id:software-update-modal");
    const scrollBox = app.layout("id:update-modal-changelog-scroll")!;
    expect(scrollBox.height).toBeGreaterThanOrEqual(140);
    const contentBox = app.layout("id:update-modal-changelog-content") ?? app.layout("id:update-modal-changelog-md")!;
    expect(contentBox.height).toBeGreaterThan(20);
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
    expect(brewApp.shows("id:update-modal-brew-btn")).toBe(true);
    expect(brewApp.enabled("id:update-modal-brew-btn")).toBe(false);
    const brewBtnLabel =
      brewApp.texts("id:update-modal-brew-btn").join("") ||
      brewApp.accessibility("id:update-modal-brew-btn")?.label ||
      "";
    expect(brewBtnLabel).toContain("正在升级…");
    expect(brewApp.texts().join("\n")).toContain("正在下载 Homebrew 安装包…");

    // Finish Homebrew upgrade deterministically -> primary CTA transitions smoothly to 立即重启更新
    await brewApp.keyboard.press("f9");
    await brewApp.waitFor("id:update-modal-restart-btn");
    expect(brewApp.texts().join("\n")).toContain("立即重启更新");

    // 1b. Homebrew Tap-not-synced (ok:true, tapNotSynced:true) -> shows inline warning + download fallback
    const tapApp = await open(HARNESS, {
      width: 1120,
      height: 860,
      platform: "macos",
      host: { params: { scenario: "cold-brew-tap-not-synced" } },
    });
    await tapApp.waitFor("id:btn-push-cold");
    await tapApp.press("id:btn-push-cold");
    await tapApp.waitFor("id:sidebar-update-pill-row");
    await tapApp.press("id:sidebar-update-pill-row");
    await tapApp.waitFor("id:update-modal-brew-btn");
    await tapApp.press("id:update-modal-brew-btn");
    await tapApp.waitFor("id:update-modal-notice");
    await tapApp.waitFor("id:update-modal-brew-fallback-btn");
    expect(tapApp.texts().join("\n")).toContain("Homebrew Tap 尚未同步到 v0.43.1");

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
    await app.wait(80);
    expect(app.texts().join("\n")).toContain("status:1");

    // Toggle auto-download switch -> persists via updates.setPreferences
    await app.press("id:updates-auto-download-switch");
    await app.waitUntil(() => app.texts().join("\n").includes("prefs:1"));

    // Click 查看更新内容 -> opens the shared SoftwareUpdateModal directly
    await app.press("id:updates-view-notes-btn");
    await app.waitFor("id:software-update-modal");
    expect(app.texts().join("\n")).toContain("丝滑无感后台更新与一键重启");

    // Reconnect while Settings is open -> status & subscribe increment ONLY ONCE (no duplicate fetch/sub)
    await app.press("id:update-modal-later-btn");
    await app.waitUntil(() => !app.shows("id:software-update-modal"));
    await app.press("id:btn-toggle-conn");
    await app.wait(40);
    await app.press("id:btn-toggle-conn");
    await app.waitUntil(() => app.texts().join("\n").includes("status:2 sub:2"));
    await app.wait(80);
    expect(app.texts().join("\n")).toContain("status:2 sub:2");
  });

  test("Security P1-1 & P1-2: RPC whitelist rejects prototype pollution/invalid args, diagnostics scrub secrets/paths/ANSI", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const api = createUpdatesRpcApi(async (method, args) => {
      calls.push({ method, args });
      return {} as never;
    });

    expect(() => api.setChannel("nightly" as never)).toThrow("Invalid update channel");
    expect(() => api.setPreferences(Object.create(null))).toThrow("Invalid update preferences");
    expect(() => api.setPreferences(JSON.parse('{"__proto__":{"p":1},"autoDownloadUpdates":true}'))).toThrow("Unsupported update preferences key");
    expect(() => api.setPreferences({ autoDownloadUpdates: true, extra: 1 } as never)).toThrow("Unsupported update preferences key");
    expect(() => api.setPreferences({ checkInterval: "every-second" as never })).toThrow("Invalid checkInterval");
    expect(() => api.skipVersion({ version: "1.0.0", seq: -1 } as never)).toThrow("Invalid skip seq");
    expect(() => api.skipVersion({ extra: true } as never)).toThrow("Unsupported skip version input key");

    await api.setChannel("rolling");
    await api.setPreferences({ autoDownloadUpdates: false, checkInterval: "daily" });
    await api.skipVersion({ version: "0.43.1", seq: 42 });
    expect(calls).toEqual([
      { method: "updates.setChannel", args: ["rolling"] },
      { method: "updates.setPreferences", args: [{ autoDownloadUpdates: false, checkInterval: "daily" }] },
      { method: "updates.skipVersion", args: [{ version: "0.43.1", seq: 42 }] },
    ]);

    const dirty = "\x1b[31mError\x1b[0m Bearer ghp_1234567890abcdef1234567890 hf_abcdefghijklm https://u:secret@example.com/a /Users/alice/.drone/key C:\\Users\\alice\\AppData\\x \u202ebidi";
    const clean = sanitizeUpdateDiagnosticText(dirty, 200);
    expect(clean).not.toContain("\x1b");
    expect(clean).not.toContain("ghp_1234567890");
    expect(clean).not.toContain("hf_abcdefghijklm");
    expect(clean).not.toContain("u:secret");
    expect(clean).not.toContain("/Users/alice");
    expect(clean).not.toContain("C:\\Users\\alice");
    expect(clean).not.toContain("\u202e");
    expect(formatUpdateError(dirty, "f", "f", true)).not.toContain("ghp_1234567890");
    expect(clampPct(Number.NaN)).toBe(0);
    expect(clampPct(Number.POSITIVE_INFINITY)).toBe(0);
  });

  test("State machine P2-3: SemVer <= skip check, out-of-order setPreferences & skip re-entrancy guard", async () => {
    const snapBase = {
      currentVersion: "0.43.0", shellVersion: "0.43.0", installMethod: "homebrew-cask" as const,
      activeSlot: null, previousSlot: null, highWaterSeq: 0, homebrewAvailable: true,
      lastCheckedAt: null, lastAppliedAt: null, lastResult: null, restartRecommended: false, channel: "stable" as const,
    };
    expect(isUpdateSkipped({ ...snapBase, skippedVersion: "0.43.1", stagedVersion: "v0.43.1" }, null)).toBe(true);
    expect(isUpdateSkipped({ ...snapBase, skippedVersion: "0.43.1", stagedVersion: "0.43.0" }, null)).toBe(true);
    expect(isUpdateSkipped({ ...snapBase, skippedVersion: "0.43.1", stagedVersion: "0.43.2" }, null)).toBe(false);

    resetGlobalUpdatesForTests();
    const deferred: {
      prefs: ((v: import("../../client").UpdateStatusSnapshot) => void) | null;
      skip: ((v: import("../../client").UpdateStatusSnapshot) => void) | null;
    } = { prefs: null, skip: null };
    let skipCount = 0;
    let statusCalled = false;
    const mockClient = {
      driverKind: "custom" as const,
      connect: async () => {},
      disconnect: () => {},
      events: { subscribe: () => () => {} },
      updates: {
        status: async () => {
          statusCalled = true;
          return { ...snapBase, preferences: { autoDownloadUpdates: true, checkInterval: "auto" as const } };
        },
        check: async () => { throw new Error("unused"); },
        applyHotUpdate: async () => { throw new Error("unused"); },
        upgradeHomebrew: async () => { throw new Error("unused"); },
        setUpdateChannel: async () => snapBase,
        restartApp: async () => ({ ok: true, method: "macos-open" as const, message: "ok" }),
        setPreferences: (patch: { autoDownloadUpdates?: boolean; checkInterval?: "auto" | "hours" | "daily" | "manual" }) => {
          if (patch.checkInterval === "daily") {
            return new Promise((r) => { deferred.prefs = r; });
          }
          return Promise.resolve({ ...snapBase, preferences: { autoDownloadUpdates: false, checkInterval: "manual" as const } });
        },
        skipVersion: () => {
          skipCount += 1;
          return new Promise((r) => { deferred.skip = r; });
        },
      },
    } as unknown as import("../../client").DroneClient;

    const unbind = bindGlobalUpdatesClient(mockClient, true);
    const deadline = Date.now() + 2000;
    while (!statusCalled && Date.now() < deadline) {
      await Promise.resolve();
    }
    await Promise.resolve();

    // Out-of-order setPreferences: slower first request must NOT overwrite newer second request
    const p1 = setPreferences({ checkInterval: "daily" });
    const p2 = setPreferences({ autoDownloadUpdates: false, checkInterval: "manual" });
    await p2;
    deferred.prefs?.({ ...snapBase, preferences: { autoDownloadUpdates: true, checkInterval: "daily" as const } });
    await p1;
    expect(useGlobalUpdates().preferences()).toEqual({ autoDownloadUpdates: false, checkInterval: "manual" });

    // skipCurrentUpdate re-entrancy guard: second concurrent call is ignored
    const s1 = skipCurrentUpdate({ version: "0.43.1" });
    const s2 = skipCurrentUpdate({ version: "0.43.1" });
    expect(await s2).toBeNull();
    expect(skipCount).toBe(1);
    deferred.skip?.({ ...snapBase, skippedVersion: "0.43.1", stage: "idle" });
    await s1;
    unbind();
    resetGlobalUpdatesForTests();
  });

  test("I660: SemVer downgrade guard blocks v0.45.0 -> v0.43.0 (#1798384309), cold shell supersedes stale staged hot slot, and grouped changelog >= 140px", async () => {
    // 1. Pure guard matrix
    expect(isValidForwardUpdate("0.45.0", 0, "0.43.0", 1798384309, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "0.43.0", 0, false)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 100, "0.45.0", 100, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 100, "0.45.0", 101, true)).toBe(true);
    expect(isValidForwardUpdate("0.45.0", 0, "0.45.0", 101, false)).toBe(false);
    expect(isValidForwardUpdate("0.43.0", 1798384309, "0.45.0", 0, true)).toBe(true);

    const downgradeArrow = buildUpdateVersionArrow(
      {
        currentVersion: "0.45.0", shellVersion: "0.45.0", runningVersion: "0.45.0", runningSeq: 0,
        stagedSlot: "0.43.0-seq1798384309-abc", stagedVersion: "0.43.0", stagedSeq: 1798384309,
        installMethod: "homebrew-cask", activeSlot: null, previousSlot: null, highWaterSeq: 1798384309,
        homebrewAvailable: true, lastCheckedAt: null, lastAppliedAt: null, lastResult: null,
        restartRecommended: true, channel: "rolling", stage: "ready",
      },
      null,
      "ready",
      true,
    );
    expect(downgradeArrow.isDowngradeBlocked).toBe(true);
    expect(downgradeArrow.text).toBe("v0.45.0");
    expect(downgradeArrow.text).not.toContain("0.43.0");

    // 2. Live UI: stale 0.43.0 staged slot on 0.45.0 shell must stay idle (zero pill, zero toast)
    const app = await open(HARNESS, { width: 1120, height: 860, platform: "macos" });
    await app.waitFor("id:btn-push-downgrade");
    await app.press("id:btn-push-downgrade");
    await app.wait(120);
    expect(app.shows("id:sidebar-update-pill-row")).toBe(false);
    expect(app.shows("id:sidebar-update-pill-rail")).toBe(false);
    expect(app.shows("id:drone-toast-drone-update-ready")).toBe(false);
    expect(app.texts().join("\n")).not.toContain("v0.45.0 → v0.43.0");

    // 3. Live UI: cold shell 0.45.0 supersedes stale staged 0.43.0 hot slot -> one-step cold upgrade + grouped changelog >= 140px
    await app.press("id:btn-push-cold-over-staged");
    await app.waitFor("id:sidebar-update-pill-row");
    const pillText = app.texts("id:sidebar-update-pill-row").join(" ");
    expect(pillText).toContain("有新版本");
    expect(pillText).toContain("v0.45.0");
    expect(pillText).not.toContain("重启以更新");

    await app.press("id:sidebar-update-pill-row");
    await app.waitFor("id:software-update-modal");
    await app.waitFor("id:update-modal-brew-btn");
    expect(app.shows("id:update-modal-restart-btn")).toBe(false);

    const scrollBox = app.layout("id:update-modal-changelog-scroll")!;
    expect(scrollBox.height).toBeGreaterThanOrEqual(200);
    const contentBox = app.layout("id:update-modal-changelog-content") ?? app.layout("id:update-modal-changelog-md")!;
    expect(contentBox.height).toBeGreaterThan(20);

    const modalText = app.texts().join("\n");
    expect(modalText).toContain("v0.43.0 → v0.45.0");
    expect(modalText).toContain("跨 3 个版本");
    expect(modalText).toContain("升级桌面客户端内核与更新体验");
    expect(modalText).toContain("优化文献阅读器排版");
    expect(buildUpdateCountBadge(null, null, "cold-update-available", true, true)).toBe("客户端大版本更新");
  });

  test("I660 adversarial: SemVer/seq edges, blank stagedVersion, cold/staged/skip precedence, stagedSeq:0 shadowing & Markdown sanitization", () => {
    // 1. isValidForwardUpdate boundary matrix
    expect(isValidForwardUpdate("", 0, "0.45.0", 0, false)).toBe(false);
    expect(isValidForwardUpdate("   ", 0, "0.45.0", 0, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "", 0, false)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "   ", 0, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "not-a-ver", 0, true)).toBe(false);
    expect(isValidForwardUpdate("v0.45.0", 0, "0.45.0", 0, false)).toBe(false);
    expect(isValidForwardUpdate("v0.45.0", 0, "0.45.0+build.1", 0, false)).toBe(false);
    expect(isValidForwardUpdate("0.45.0-beta.1", 0, "0.45.0", 0, false)).toBe(true);
    expect(isValidForwardUpdate("0.45.0", 0, "0.45.0-beta.1", 0, false)).toBe(false);
    expect(isValidForwardUpdate("0.45.0-alpha.2", 0, "0.45.0-alpha.10", 0, false)).toBe(true);
    expect(isValidForwardUpdate("0.45.0-alpha.10", 0, "0.45.0-alpha.2", 0, false)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "0.45.0", 1, true)).toBe(true);
    expect(isValidForwardUpdate("0.45.0", undefined, "0.45.0", 1, true)).toBe(true);
    expect(isValidForwardUpdate("0.45.0", Number.NaN, "0.45.0", 10, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", -1, "0.45.0", 10, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 10, "0.45.0", 10, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 10, "0.45.0", 9, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "0.45.0", 0, true)).toBe(false);
    expect(isValidForwardUpdate("0.45.0", 0, "0.45.0", Number.NaN, true)).toBe(false);

    // 2. resolveRunningFloorVersion ignores non-semver poisoning
    expect(resolveRunningFloorVersion("dev", "0.45.0", "0.43.0")).toBe("0.45.0");
    expect(resolveRunningFloorVersion("0.43.0", "v0.45.0", "bad")).toBe("v0.45.0");

    // 3. stagedSlot present with blank/null/invalid stagedVersion MUST NEVER pass as valid staged update
    const snapBase = {
      currentVersion: "0.45.0", shellVersion: "0.45.0", runningVersion: "0.45.0", runningSeq: 0,
      installMethod: "homebrew-cask" as const, activeSlot: null, previousSlot: null, highWaterSeq: 0,
      homebrewAvailable: true, lastCheckedAt: null, lastAppliedAt: null, lastResult: null,
      restartRecommended: true, channel: "rolling" as const, stage: "ready" as const,
    };
    expect(hasValidStagedUpdate({ ...snapBase, stagedSlot: "0.43.0-slot", stagedVersion: "" }, null)).toBe(false);
    expect(hasValidStagedUpdate({ ...snapBase, stagedSlot: "0.43.0-slot", stagedVersion: "   " }, null)).toBe(false);
    expect(hasValidStagedUpdate({ ...snapBase, stagedSlot: "0.43.0-slot", stagedVersion: null }, null)).toBe(false);
    expect(hasValidStagedUpdate({ ...snapBase, stagedSlot: "0.43.0-slot", stagedVersion: "bad-ver" }, null)).toBe(false);

    // 4. Settings badge & CTA never leak downgraded cold/hot updates
    const staleCheck = {
      currentVersion: "0.45.0", latestVersion: "0.43.0", minShellVersion: "0.43.0",
      updateAvailable: true, hotUpdateAvailable: false, homebrewUpgradeAvailable: true,
      installMethod: "homebrew-cask" as const, releaseNotes: "", assetBytes: null, verified: true,
      checkedAt: "", channel: "stable" as const, shellUpgradeRequired: true,
    };
    expect(resolveUpdatesStatusBadge({
      action: null, status: { ...snapBase, restartRecommended: false }, checkResult: staleCheck,
      shellUpgradeNeeded: true, coldUpgradeAvailable: true, canHotUpdate: false, checkWarning: false, isZh: true,
    }).label).toBe("已是最新");
    expect(resolvePrimaryCta({
      connected: true, busy: false, action: null, status: { ...snapBase, restartRecommended: false },
      checkResult: staleCheck, shellUpgradeNeeded: true, coldUpgradeAvailable: true, canHotUpdate: false,
      showBrewBtn: true, isZh: true,
    }).kind).toBe("idle");

    // 5. coldTarget vs stagedVersion precedence (===, >, <) and skip check with superseding cold upgrade
    const running43 = { ...snapBase, currentVersion: "0.43.0", shellVersion: "0.43.0", runningVersion: "0.43.0", runningSeq: 100 };
    const coldCheck = (ver: string) => ({ ...staleCheck, currentVersion: "0.43.0", latestVersion: ver, minShellVersion: ver, channel: "rolling" as const });
    expect(isColdUpgradeSupersedingStaged({ ...running43, stagedSlot: "s1", stagedVersion: "0.44.0", stagedSeq: 200 }, coldCheck("0.45.0"), true)).toBe(true);
    expect(isColdUpgradeSupersedingStaged({ ...running43, stagedSlot: "s1", stagedVersion: "0.45.0", stagedSeq: 200 }, coldCheck("0.45.0"), true)).toBe(false);
    expect(isColdUpgradeSupersedingStaged({ ...running43, stagedSlot: "s1", stagedVersion: "0.46.0", stagedSeq: 200 }, coldCheck("0.45.0"), true)).toBe(false);
    expect(isUpdateSkipped(
      { ...running43, stagedSlot: "s1", stagedVersion: "0.43.0", stagedSeq: 150, skippedVersion: "0.43.0", skippedSeq: 150 },
      coldCheck("0.45.0"),
    )).toBe(false);

    // 6. stagedSeq: 0 must NOT shadow check.latestSeq when stage === "available" on rolling same-semver
    const arrowAvail = buildUpdateVersionArrow(
      { ...snapBase, runningSeq: 100, stagedSlot: null, stagedVersion: null, stagedSeq: 0, restartRecommended: false, stage: "available" },
      { ...staleCheck, currentVersion: "0.45.0", latestVersion: "0.45.0", latestSeq: 200, minShellVersion: null, shellUpgradeRequired: false, hotUpdateAvailable: true, channel: "rolling" },
      "available",
      true,
    );
    expect(arrowAvail.isDowngradeBlocked).toBe(false);
    expect(arrowAvail.text).toBe("v0.45.0 (#100) → v0.45.0 (#200)");

    // 7. Changelog Markdown sanitization & whitespace locale fallback
    const unsafeMd = "### Notes\n- ![px](https://evil.example/a.png)\n- [xss](javascript:alert(1))\n- <script>alert(1)</script>\n- \x1b[31mred\x1b[0m\u202eok";
    const safeMd = sanitizeChangelogBody(unsafeMd, 4000);
    expect(safeMd).not.toContain("https://evil.example/a.png");
    expect(safeMd).not.toContain("javascript:");
    expect(safeMd).not.toContain("<script>");
    expect(safeMd).not.toContain("\x1b");
    expect(safeMd).not.toContain("\u202e");

    const groups = resolveGroupedChangelogEntries(
      {
        ...snapBase,
        changelogEntries: [
          { version: "0.45.0", publishedAt: "2026-12-28T00:00:00Z", notesZh: "   \n  ", notesEn: "### Fallback EN\n- ![t](https://evil.example/x.png) OK", isRolling: false },
          { version: "0.44.0", publishedAt: "2026-12-27T00:00:00Z", notesZh: "   ", notesEn: "   ", isRolling: false },
        ],
      },
      null,
      true,
    );
    expect(groups.length).toBe(1);
    expect(groups[0]!.versionTag).toBe("v0.45.0");
    expect(groups[0]!.markdown).toContain("Fallback EN");
    expect(groups[0]!.markdown).not.toContain("https://evil.example/x.png");
    expect(resolveFlatChangelogMarkdown({ ...snapBase, notesZh: "   ", notesEn: "English fallback" }, null, true)).toBe("English fallback");

    // 8. Equal-SemVer tie-breaker: formal v0.45.0 release notes appear before same-version rolling pushes (rolling pushes still sorted by seq desc)
    const tieGroups = resolveGroupedChangelogEntries(
      {
        ...snapBase,
        changelogEntries: [
          { version: "0.45.0", seq: 1798390100, publishedAt: "2026-12-28T08:30:00Z", notesZh: "- 滚动推送 1", notesEn: "- Rolling 1", isRolling: true },
          { version: "0.45.0", seq: 1798390200, publishedAt: "2026-12-28T09:00:00Z", notesZh: "- 滚动推送 2", notesEn: "- Rolling 2", isRolling: true },
          { version: "0.45.0", publishedAt: "2026-12-28T08:00:00Z", notesZh: "### v0.45.0 正式版亮点", notesEn: "### v0.45.0 Release Highlights", isRolling: false },
          { version: "0.44.0", publishedAt: "2026-12-27T08:00:00Z", notesZh: "### v0.44.0 正式版", notesEn: "### v0.44.0 Release", isRolling: false },
        ],
      },
      null,
      true,
    );
    expect(tieGroups.map((g) => `${g.versionTag}${g.seqLabel ?? ""}`)).toEqual([
      "v0.45.0",
      "v0.45.0#1798390200",
      "v0.45.0#1798390100",
      "v0.44.0",
    ]);
    expect(tieGroups[0]!.markdown).toContain("v0.45.0 正式版亮点");
    expect(tieGroups[1]!.markdown).toContain("滚动推送 2");
  });

  test("I660 viewport geometry: short (900x560) and narrow (390x844) keep changelog visible and footer buttons inside modal", async () => {
    // 1. Short viewport (900x560) with ready hint + 2 active sessions banner
    const shortApp = await open(HARNESS, { width: 900, height: 560, platform: "macos" });
    await shortApp.waitFor("id:btn-push-ready");
    await shortApp.press("id:btn-push-ready");
    await shortApp.waitFor("id:sidebar-update-pill-row");
    await shortApp.press("id:sidebar-update-pill-row");
    await shortApp.waitFor("id:software-update-modal");
    const shortModal = shortApp.layout("id:software-update-modal")!;
    const shortScroll = shortApp.layout("id:update-modal-changelog-scroll")!;
    const shortRestart = shortApp.layout("id:update-modal-restart-btn")!;
    const shortSkip = shortApp.layout("id:update-modal-skip-btn")!;
    expect(shortScroll.height).toBeGreaterThanOrEqual(120);
    expect(shortRestart.y + shortRestart.height).toBeLessThanOrEqual(shortModal.y + shortModal.height + 1);
    expect(shortRestart.y + shortRestart.height).toBeLessThanOrEqual(560);
    expect(shortSkip.y + shortSkip.height).toBeLessThanOrEqual(shortModal.y + shortModal.height + 1);
    expect(shortScroll.y + shortScroll.height).toBeLessThanOrEqual(shortRestart.y + 1);

    // 2. Narrow viewport (390x844) in English with Homebrew CTA (longest footer labels)
    const narrowApp = await open(HARNESS, {
      width: 390,
      height: 844,
      platform: "macos",
      host: { params: { scenario: "cold-brew", language: "en" } },
    });
    await narrowApp.waitFor("id:btn-push-cold-over-staged");
    await narrowApp.press("id:btn-push-cold-over-staged");
    await narrowApp.waitFor("id:sidebar-update-pill-row");
    await narrowApp.press("id:sidebar-update-pill-row");
    await narrowApp.waitFor("id:software-update-modal");
    const narrowModal = narrowApp.layout("id:software-update-modal")!;
    const narrowScroll = narrowApp.layout("id:update-modal-changelog-scroll")!;
    const narrowBrew = narrowApp.layout("id:update-modal-brew-btn")!;
    const narrowLater = narrowApp.layout("id:update-modal-later-btn")!;
    const narrowSkip = narrowApp.layout("id:update-modal-skip-btn")!;
    expect(narrowScroll.height).toBeGreaterThanOrEqual(140);
    expect(narrowBrew.x + narrowBrew.width).toBeLessThanOrEqual(narrowModal.x + narrowModal.width + 1);
    expect(narrowLater.x + narrowLater.width).toBeLessThanOrEqual(narrowModal.x + narrowModal.width + 1);
    expect(narrowSkip.x).toBeGreaterThanOrEqual(narrowModal.x - 1);
    expect(narrowBrew.y + narrowBrew.height).toBeLessThanOrEqual(narrowModal.y + narrowModal.height + 1);
  });
});
