import { expect, open, test } from "nsh/test";
import { canonicalProviderId, connectedModels, modelOptions, providerTitle } from "../client/model-options";
import type { ModelInfo, ProviderAuthInfo } from "../client";

test("P1-2: cold start syncs pre-checked models to Home selector even if an unrelated startup RPC fails, and never leaks unchecked models", async () => {
  const app = await open("../../tests/harnesses/screens/__v0401_harness__.tsx", {
    width: 1200,
    height: 832,
    platform: "macos",
    host: { params: { failListHosts: true } },
  });

  await app.waitFor("id:screen-home");
  await app.waitFor("id:composer-model-select");

  // Home selector must hydrate with the pre-checked DeepSeek V4.1 Flash (NOT disabled "暂无可用模型")
  await app.waitUntil(() => app.texts().join("\n").includes("DeepSeek V4.1 Flash"), { timeout: 4000 });
  const homeTexts = app.texts().join("\n");
  expect(homeTexts).not.toContain("暂无可用模型");
  expect(homeTexts).not.toContain("DeepSeek V4 Pro");

  // Open Settings -> Models & Providers: verify 2 enabled models, toggle off DeepSeek V4.1 Flash, return Home
  await app.press("id:statusbar-system-settings");
  await app.waitFor("id:settings-tab-models");
  await app.press("id:providers-toggle-all-collapse");
  await app.waitFor("id:settings-model-toggle-deepseek-flash");

  await app.press("id:settings-model-toggle-deepseek-flash");
  await app.press("id:sidebar-nav-home");
  await app.waitFor("id:screen-home");

  // Home immediately falls back to the remaining enabled model (Claude Sonnet 5.5) and never leaks unchecked models
  await app.waitUntil(() => app.texts().join("\n").includes("Claude Sonnet 5.5"), { timeout: 4000 });
  const afterToggleTexts = app.texts().join("\n");
  expect(afterToggleTexts).not.toContain("暂无可用模型");
  expect(afterToggleTexts).not.toContain("DeepSeek V4 Pro");

  // Uncheck the last remaining model -> Home shows disabled "暂无可用模型"
  await app.press("id:statusbar-system-settings");
  await app.waitFor("id:settings-model-toggle-aws-quick-cc/claude-sonnet-5-5");
  await app.press("id:settings-model-toggle-aws-quick-cc/claude-sonnet-5-5");
  await app.press("id:sidebar-nav-home");
  await app.waitFor("id:screen-home");
  await app.waitUntil(() => app.texts().join("\n").includes("暂无可用模型"), { timeout: 4000 });

  // Re-check DeepSeek V4 Pro -> Home immediately enables and selects it
  await app.press("id:statusbar-system-settings");
  await app.waitFor("id:settings-model-toggle-deepseek-pro");
  await app.press("id:settings-model-toggle-deepseek-pro");
  await app.press("id:sidebar-nav-home");
  await app.waitFor("id:screen-home");
  await app.waitUntil(() => app.texts().join("\n").includes("DeepSeek V4 Pro"), { timeout: 4000 });
  expect(app.texts().join("\n")).not.toContain("暂无可用模型");
});

test("P1-1: Antigravity google-antigravity alias matches models & Local Laya button renders across not-installed/downloading/ready states", async () => {
  // Unit verification of canonicalProviderId & connectedModels alias mapping
  expect(canonicalProviderId("google-antigravity")).toBe("antigravity");
  expect(canonicalProviderId("antigravity")).toBe("antigravity");
  expect(providerTitle("google-antigravity")).toBe("Antigravity");

  const providers: ProviderAuthInfo[] = [
    { provider: "google-antigravity", label: "Antigravity", authKind: "oauth", connected: true },
  ];
  const models: ModelInfo[] = [
    { provider: "antigravity", id: "gemini-3.1-pro", label: "Gemini 3.1 Pro", contextWindow: 1_000_000, enabled: true },
    { provider: "antigravity", id: "gemini-3.1-flash", label: "Gemini 3.1 Flash", contextWindow: 1_000_000, enabled: false },
  ];
  const connected = connectedModels(models, providers);
  expect(connected.length).toBe(2);
  expect(modelOptions(connected).map((o) => o.value)).toEqual(["antigravity/gemini-3.1-pro"]);

  // UI verification: Antigravity alias renders models under google-antigravity group AND Local Laya states render cleanly
  const app = await open("../../tests/harnesses/screens/__v0401_harness__.tsx", {
    width: 1200,
    height: 832,
    platform: "macos",
    host: { params: { antigravityAlias: true, initialLayaState: "not-installed" } },
  });

  await app.waitFor("id:screen-home");
  await app.press("id:statusbar-system-settings");
  await app.waitFor("id:settings-provider-group-google-antigravity");
  await app.press("id:provider-collapse-google-antigravity");
  await app.waitFor("id:settings-model-toggle-gemini-3.1-pro");

  // Switch to General & Task Assistance -> not-installed shows one-click install button
  await app.press("id:settings-nav-fastbrain");
  await app.waitFor("id:settings-local-laya-panel");
  await app.waitFor("id:laya-install-btn");

  // Click install -> transitions to downloading with progress bar & cancel button
  await app.press("id:laya-install-btn");
  await app.waitFor("id:laya-download-progress");
  await app.waitFor("id:laya-cancel-btn");

  // Click cancel -> returns to not-installed with install button visible again
  await app.press("id:laya-cancel-btn");
  await app.waitFor("id:laya-install-btn");
});

test("P1-1: Local Laya ready state renders test connection and uninstall buttons", async () => {
  const app = await open("../../tests/harnesses/screens/__v0401_harness__.tsx", {
    width: 1200,
    height: 832,
    platform: "macos",
    host: { params: { initialLayaState: "ready" } },
  });

  await app.waitFor("id:screen-home");
  await app.press("id:statusbar-system-settings");
  await app.waitFor("id:settings-nav-fastbrain");
  await app.press("id:settings-nav-fastbrain");
  await app.waitFor("id:settings-local-laya-panel");
  await app.waitFor("id:fastbrain-test-btn");
  await app.waitFor("id:laya-uninstall-btn");
});
