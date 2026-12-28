import { describe, expect, open, test } from "nsh/test";
import {
  extractComputerUseBannerAction,
  parseComputerUseBanner,
  stripComputerUseBannerMarkers,
} from "./computer-use-banner-parser";

const HARNESS = "../../../tests/harnesses/screens/conversation/__computer_use_banner_harness__.tsx";

describe("computer-use-banner-parser allowlist & stripping", () => {
  test("parses all 3 allowlisted enum actions and strips raw markers", () => {
    for (const action of ["accessibility", "screen-recording", "install"] as const) {
      const raw = `权限不足，请检查设置。[drone:computer-use-action=open-settings:${action}]`;
      const parsed = parseComputerUseBanner(raw);
      expect(parsed.action).toBe(action);
      expect(parsed.cleanedText).toBe("权限不足，请检查设置。");
      expect(parsed.cleanedText).not.toContain("[drone:computer-use-action=");
    }
  });

  test("rejects arbitrary or malformed markers without producing an action", () => {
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
  });

  test("extracts action from tool process steps when not present in assistant prose", () => {
    const action = extractComputerUseBannerAction("请前往系统设置授权。", [
      {
        id: "t1",
        kind: "tool",
        label: "desktop_screenshot",
        status: "error",
        detail: "sc_not_granted [drone:computer-use-action=open-settings:screen-recording]",
      },
    ]);
    expect(action).toBe("screen-recording");
    expect(stripComputerUseBannerMarkers("err [drone:computer-use-action=open-settings:install]")).toBe("err");
  });
});

describe("Conversation ComputerUseGuidanceBanner UI", () => {
  test("accessibility marker renders warn banner, strips raw tag, and navigates to appearance", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "accessibility", language: "zh" } },
    });
    await app.waitFor("id:msg-computer-use-banner-msg-cu-ax");
    const texts = app.texts().join("\n");
    expect(texts).toContain("需要「辅助功能」权限");
    expect(texts).toContain("前往设置授权");
    expect(texts).not.toContain("[drone:computer-use-action=");

    await app.press("id:conv-computer-use-guidance-cta");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("nav:appearance:accessibility");
  });

  test("install marker renders enable CTA and navigates to appearance", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "install", language: "zh" } },
    });
    await app.waitFor("id:msg-computer-use-banner-msg-cu-install");
    const texts = app.texts().join("\n");
    expect(texts).toContain("前往启用桌面操控");
    expect(texts).not.toContain("[drone:computer-use-action=");

    await app.press("id:conv-computer-use-guidance-cta");
    await app.wait(20);
    expect(app.texts().join("\n")).toContain("nav:appearance:install");
  });

  test("invalid marker does not render guidance banner", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 520,
      host: { params: { mode: "invalid", language: "zh" } },
    });
    await app.waitFor("id:msg-row-msg-cu-invalid");
    const texts = app.texts().join("\n");
    expect(texts).not.toContain("前往设置授权");
    expect(texts).not.toContain("前往启用桌面操控");
  });
});
