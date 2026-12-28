import { describe, expect, open, test } from "nsh/test";
import {
  extractComputerUseBannerAction,
  normalizeComputerUseAction,
  parseComputerUseBanner,
  stripComputerUseBannerMarkers,
} from "./computer-use-banner-parser";

const HARNESS = "../../../tests/harnesses/screens/conversation/__computer_use_banner_harness__.tsx";

describe("computer-use-banner-parser allowlist & structured priority", () => {
  test("parses all 3 allowlisted enum actions, strips raw markers and error code prefixes", () => {
    for (const action of ["accessibility", "screen-recording", "install"] as const) {
      expect(normalizeComputerUseAction(action)).toBe(action);
      const raw = `权限不足，请检查设置。[drone:computer-use-action=open-settings:${action}]`;
      const parsed = parseComputerUseBanner(raw);
      expect(parsed.action).toBe(action);
      expect(parsed.cleanedText).toBe("权限不足，请检查设置。");
      expect(parsed.cleanedText).not.toContain("[drone:computer-use-action=");
    }
    expect(stripComputerUseBannerMarkers("ax_not_granted: 缺少权限", true)).toBe("缺少权限");
  });

  test("rejects arbitrary or malformed markers and never infers from success snapshots or prose", () => {
    for (const bad of [
      "[drone:computer-use-action=open-settings:javascript:alert(1)]",
      "[drone:computer-use-action=open-settings:https://evil.test]",
      "[drone:computer-use-action=open-settings:unknown]",
      "[drone:computer-use-action=exec:rm -rf /]",
    ]) {
      const parsed = parseComputerUseBanner(bad);
      expect(parsed.action).toBeNull();
      expect(parsed.cleanedText).toBe(bad);
    }
    expect(normalizeComputerUseAction("javascript:alert(1)")).toBeNull();
    expect(
      extractComputerUseBannerAction("普通讨论辅助功能与 ax_not_granted", [
        { id: "s1", kind: "tool", label: "desktop_snapshot", status: "done", detail: "ax_not_granted" },
      ]),
    ).toBeNull();
  });

  test("prefers trusted structured step.computerUseAction over prose", () => {
    const action = extractComputerUseBannerAction("模型未复述任何标记。", [
      { id: "t1", kind: "tool", label: "desktop_screenshot", status: "error", computerUseAction: "screen-recording" },
    ]);
    expect(action).toBe("screen-recording");
  });
});

describe("Conversation ComputerUseGuidanceBanner UI (P0-3 structured event bridge)", () => {
  test("live tool_stage event with computerUseAction renders banner even when model prose has zero markers", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "live-event-no-prose", language: "zh" } },
    });
    await app.waitFor("id:msg-row-msg-live");
    expect(app.texts().join("\n")).not.toContain("前往设置授权");

    await app.press("id:harness-emit-live-tool-stage");
    await app.waitFor("id:msg-computer-use-banner-msg-live");
    const texts = app.texts().join("\n");
    expect(texts).toContain("需要「辅助功能」权限");
    expect(texts).toContain("前往设置授权");

    await app.press("id:conv-computer-use-guidance-cta");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("nav:appearance:accessibility");
  });

  test("structured install action renders enable CTA and navigates to appearance", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "install-structured", language: "zh" } },
    });
    await app.waitFor("id:msg-computer-use-banner-msg-install");
    expect(app.texts().join("\n")).toContain("前往启用桌面操控");

    await app.press("id:conv-computer-use-guidance-cta");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("nav:appearance:install");
  });

  test("history replay renders banner reliably without model prose markers", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "history-replay", language: "zh" } },
    });
    await app.waitFor("id:msg-computer-use-banner-msg-replay");
    expect(app.texts().join("\n")).toContain("需要「屏幕录制」权限");
    expect(app.texts().join("\n")).toContain("前往设置授权");
  });

  test("deduplicates repeated computerUseAction across multiple steps and prose in same message", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "dedup-steps", language: "zh" } },
    });
    await app.waitFor("id:msg-computer-use-banner-msg-dedup");
    const ctaCount = app.texts().filter((t) => t === "前往设置授权").length;
    expect(ctaCount).toBe(1);
    expect(app.texts().join("\n")).not.toContain("[drone:computer-use-action=");
  });

  test("successful snapshot or invalid marker renders zero guidance banner", async () => {
    const okApp = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "success-no-banner", language: "zh" } },
    });
    await okApp.waitFor("id:msg-row-msg-ok");
    expect(okApp.texts().join("\n")).not.toContain("前往设置授权");
    expect(okApp.texts().join("\n")).not.toContain("前往启用桌面操控");

    const badApp = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "invalid", language: "zh" } },
    });
    await badApp.waitFor("id:msg-row-msg-invalid");
    expect(badApp.texts().join("\n")).not.toContain("前往设置授权");
  });
});
