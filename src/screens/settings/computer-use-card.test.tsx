import { describe, expect, open, test } from "nsh/test";
import {
  createComputerUseSettingsRpcApi,
  isComputerUseProgressEvent,
  type ComputerUsePermissionTarget,
} from "../../client";
import { clampProgressPct } from "./ComputerUseCardParts";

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
  });
});

describe("ComputerUseSettingsCard UI", () => {
  test("new cold shell bundled + ready shows pine badge and connectivity test receipt", async () => {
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

    // Failing connectivity test shows amber failure message
    await app.press("id:harness-set-test-fail");
    await app.press("id:settings-computer-use-test");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("缺少辅助功能权限");
  });

  test("old cold shell missing -> toggle switch downloads -> progress bar updates -> managed ready", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "missing-download", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-badge");
    expect(app.texts().join("\n")).toContain("待下载 2.5 MB");

    await app.press("id:settings-computer-use-switch");
    await app.waitFor("id:settings-computer-use-progress-track");
    expect(app.texts().join("\n")).toContain("install:1");

    await app.press("id:harness-emit-64");
    await app.waitFor("id:settings-computer-use-progress-pct");
    expect(app.texts().join("\n")).toContain("64%");
    expect(app.texts().join("\n")).toContain("下载中 64%");

    await app.press("id:harness-finish-install");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("已就绪 v1.4.1");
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

    // Simulate user granting permission in System Settings and returning focus to Drone
    await app.press("id:harness-grant-and-focus");
    await app.wait(40);
    const afterFocus = app.texts().join("\n");
    expect(afterFocus).not.toContain("未授权");
    expect(afterFocus).toContain("status:2");
  });

  test("Windows UI Automation shows ready dot and UIPI note", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "windows-uipi", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-uipi-note");
    const texts = app.texts().join("\n");
    expect(texts).toContain("Windows UI Automation 就绪");
    expect(texts).toContain("受系统 UIPI 保护");
  });

  test("overriddenByUserMcpJson renders info coexistence banner", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 680,
      host: { params: { mode: "mcp-override", language: "zh" } },
    });
    await app.waitFor("id:settings-computer-use-mcp-override");
    expect(app.texts().join("\n")).toContain("mcp.json");
  });
});
