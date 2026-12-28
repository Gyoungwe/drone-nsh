import { describe, expect, open, test } from "nsh/test";
import {
  createComputerUseSettingsRpcApi,
  isComputerUseProgressEvent,
  type ComputerUsePermissionTarget,
} from "../../client";
import { clampProgressPct, isTestResultHealthy } from "./ComputerUseCardParts";

const HARNESS = "../../../tests/harnesses/screens/settings/__computer_use_card_harness__.tsx";

describe("ComputerUse client RPC & helpers", () => {
  test("all 6 RPC methods invoke exact backend names and reject invalid permission targets", async () => {
    const calls: Array<{ method: string; args: readonly unknown[] }> = [];
    const api = createComputerUseSettingsRpcApi(async (method, args) => {
      calls.push({ method, args });
      return {} as never;
    });

    await api.getComputerUseStatus();
    await api.setComputerUseEnabled(false);
    await api.installComputerUseBinary();
    await api.cancelComputerUseDownload();
    await api.openComputerUsePermissionSettings("accessibility", { requestPrompt: true });
    await api.openComputerUsePermissionSettings("screen-recording");
    await api.testComputerUse();

    expect(calls).toEqual([
      { method: "settings.getComputerUseStatus", args: [] },
      { method: "settings.setComputerUseEnabled", args: [false] },
      { method: "settings.installComputerUseBinary", args: [] },
      { method: "settings.cancelComputerUseDownload", args: [] },
      { method: "settings.openComputerUsePermissionSettings", args: ["accessibility", { requestPrompt: true }] },
      { method: "settings.openComputerUsePermissionSettings", args: ["screen-recording"] },
      { method: "settings.testComputerUse", args: [] },
    ]);

    for (const bad of ["accessibility; rm -rf /", "file:///etc/passwd", "camera", ""]) {
      expect(() =>
        api.openComputerUsePermissionSettings(bad as ComputerUsePermissionTarget, { requestPrompt: true }),
      ).toThrow();
    }

    expect(isComputerUseProgressEvent({ type: "computer_use_progress", status: {} as never })).toBe(true);
    expect(isComputerUseProgressEvent({ type: "connection_state", state: "connected" })).toBe(false);
    expect(clampProgressPct(-5)).toBe(0);
    expect(clampProgressPct(132)).toBe(100);
    expect(clampProgressPct(Number.NaN)).toBe(0);
    expect(
      isTestResultHealthy({
        ok: true,
        latencyMs: 30,
        permissions: { accessibility: "granted", screenRecording: "denied" },
        message: "ok",
      }),
    ).toBe(false);
    expect(
      isTestResultHealthy({
        ok: true,
        latencyMs: 30,
        permissions: { accessibility: "granted", screenRecording: "granted" },
        message: "ok",
      }),
    ).toBe(true);
  });
});

describe("ComputerUseSettingsCard UI", () => {
  test("new cold shell bundled + ready shows pine badge, connectivity receipt, and clears stale receipt on toggle", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "bundled-ready", language: "zh" } },
    });
    await app.waitFor("id:settings-section-computer-use");
    await app.waitFor("id:settings-computer-use-badge");
    const initial = app.texts().join("\n");
    expect(initial).toContain("内置就绪 v1.4.1");
    expect(initial).toContain("辅助功能（Accessibility）");
    expect(initial).toContain("已授权");

    await app.press("id:settings-computer-use-test");
    await app.waitFor("id:settings-computer-use-test-result");
    expect(app.texts().join("\n")).toContain("已连通 · 检测到 14 个运行中应用 · 48ms");

    // Toggling switch clears stale connectivity receipt immediately
    await app.press("id:settings-computer-use-switch");
    await app.wait(30);
    expect(app.texts().join("\n")).not.toContain("已连通");

    // Failing connectivity test shows amber failure message
    await app.press("id:harness-set-test-fail");
    await app.press("id:settings-computer-use-test");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("缺少辅助功能权限");
  });

  test("old cold shell missing -> download shows single percentage, disables grant buttons, and finishes managed ready", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "missing-download", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-badge");
    expect(app.texts().join("\n")).toContain("待下载");

    // Request install highlight -> highlights switch wrapper
    await app.press("id:harness-request-install-focus");
    await app.waitFor("id:settings-computer-use-switch-highlight");

    await app.press("id:settings-computer-use-switch");
    await app.waitFor("id:settings-computer-use-progress-track");
    expect(app.texts().join("\n")).toContain("install:1");

    await app.press("id:harness-emit-64");
    await app.waitFor("id:settings-computer-use-progress-pct");
    const dlTexts = app.texts();
    const pctOccurrences = dlTexts.filter((t) => t.includes("64%")).length;
    expect(pctOccurrences).toBe(1);

    // Grant button is disabled while downloading
    let grantRejected = false;
    try {
      await app.press("id:settings-computer-use-grant-accessibility");
    } catch {
      grantRejected = true;
    }
    expect(grantRejected).toBe(true);

    await app.press("id:harness-finish-install");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("已就绪 v1.4.1");
  });

  test("macOS permissions: unknown shows 无法确认 (not 未授权) and focus-return recovers to 已授权", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "macos-unknown", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-perm-accessibility-state");
    const texts = app.texts().join("\n");
    expect(texts).toContain("无法确认");
    expect(texts).not.toContain("未授权");

    await app.press("id:harness-grant-and-focus");
    await app.wait(40);
    const afterList = app.texts();
    expect(afterList.filter((t) => t === "已授权").length).toBe(2);
    expect(afterList.filter((t) => t === "无法确认").length).toBe(0);
  });

  test("macOS permissions: grant passes requestPrompt:true and window focus recheck turns green", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "macos-perms-focus", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-grant-screen-recording");
    expect(app.texts().join("\n")).toContain("未授权");

    await app.press("id:settings-computer-use-grant-screen-recording");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("grants:screen-recording:true");

    await app.press("id:harness-grant-and-focus");
    await app.wait(40);
    const afterFocus = app.texts().join("\n");
    expect(afterFocus).not.toContain("未授权");
    expect(afterFocus).toContain("status:2");
  });

  test("initial load failure displays error banner with retry button that recovers", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "load-fail-retry", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-load-retry");
    expect(app.texts().join("\n")).toContain("重试");

    await app.press("id:settings-computer-use-load-retry");
    await app.waitFor("id:settings-computer-use-badge");
    expect(app.texts().join("\n")).toContain("内置就绪 v1.4.1");
  });

  test("reqSeq discards stale out-of-order refresh after newer toggle", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "req-seq-race", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-badge");
    // Trigger slow status refresh #2
    await app.press("id:settings-computer-use-refresh-perms");
    await app.wait(10);
    // Toggle switch OFF while refresh #2 is still in flight -> advances reqSeq
    await app.press("id:settings-computer-use-switch");
    await app.wait(20);
    // Resolve stale refresh #2 (which had enabled: true) -> must be ignored
    await app.press("id:harness-resolve-stale-status");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("status:2");
  });

  test("Windows UI Automation shows ready dot and UIPI note, and mcp.json override shows info banner", async () => {
    const winApp = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "windows-uipi", language: "zh" } },
    });
    await winApp.waitFor("id:settings-computer-use-uipi-note");
    expect(winApp.texts().join("\n")).toContain("Windows UI Automation 就绪");
    expect(winApp.texts().join("\n")).toContain("受系统 UIPI 保护");

    const ovApp = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "mcp-override", language: "zh" } },
    });
    await ovApp.waitFor("id:settings-computer-use-mcp-override");
    expect(ovApp.texts().join("\n")).toContain("mcp.json");
  });

  test("R2 regression 1: install emits computer_use_progress before RPC resolves -> grant & switch stay unlocked", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "missing-download", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-badge");
    await app.press("id:settings-computer-use-switch");
    await app.waitFor("id:settings-computer-use-progress-track");
    // Emit progress(ready) BEFORE resolving install RPC
    await app.press("id:harness-finish-install");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("已就绪 v1.4.1");

    // Immediately click grant button & toggle switch OFF -> neither is locked by busy
    await app.press("id:settings-computer-use-grant-screen-recording");
    await app.press("id:settings-computer-use-switch");
    await app.wait(30);
    const texts = app.texts().join("\n");
    expect(texts).toContain("grants:screen-recording:true");
    expect(texts).toContain("toggle:1");
  });

  test("R2 regression 2: switch toggle emits progress before RPC resolves -> consecutive toggle succeeds", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "progress-before-rpc", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-switch");
    await app.press("id:settings-computer-use-switch");
    await app.wait(40);
    await app.press("id:settings-computer-use-switch");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("toggle:2");
  });

  test("R2 regression 3: cancel download releases busy and immediately allows retrying install", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "missing-download", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-switch");
    await app.press("id:settings-computer-use-switch");
    await app.waitFor("id:settings-computer-use-cancel");
    await app.press("id:settings-computer-use-cancel");
    await app.wait(30);
    // Immediately retry by toggling switch ON again
    await app.press("id:settings-computer-use-switch");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("install:2");
  });

  test("R2/R3 regression 4: connectivity test in flight + focus refresh -> testing releases and stale test perms do not clobber green", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "progress-before-rpc", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-test");
    await app.press("id:settings-computer-use-test");
    await app.wait(15);
    // Focus refresh updates permissions to granted while slow test is still in flight
    await app.press("id:harness-grant-and-focus");
    await app.wait(30);
    // Resolve slow test with stale denied permissions -> must NOT overwrite green permissions, AND testing releases cleanly
    await app.press("id:harness-resolve-slow-test");
    await app.wait(30);
    const afterStale = app.texts();
    expect(afterStale.filter((t) => t === "已授权").length).toBe(2);
    expect(afterStale.filter((t) => t === "未授权").length).toBe(0);
    expect(afterStale.join("\n")).not.toContain("旧探测结果");

    // Button is unlocked so a fresh connectivity test succeeds immediately
    await app.press("id:settings-computer-use-test");
    await app.waitFor("id:settings-computer-use-test-result");
    expect(app.texts().join("\n")).toContain("test:2");
  });
});
