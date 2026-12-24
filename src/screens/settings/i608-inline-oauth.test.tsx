import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/settings/__i561_auth_harness__.tsx";

test("I608: default waiting state allows direct callback URL paste and calls respondAuthPrompt without waiting for auth_prompt", async () => {
  const app = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-safe-url" } },
  });
  await app.waitFor("id:settings-auth-antigravity");
  await app.press("id:settings-auth-antigravity");
  await app.waitFor("id:settings-oauth-inline-antigravity");
  await app.waitFor("id:settings-oauth-callback-input");

  const callbackUrl = "http://localhost:51121/oauth-callback?code=4%2F0A-direct-cb&state=ok";
  await app.type("id:settings-oauth-callback-input", callbackUrl);
  await app.press("id:settings-oauth-submit-btn");
  await app.waitUntil(() =>
    app.texts().join("\n").includes(`prompt:antigravity|login-1||${callbackUrl}`),
  );
  await app.waitUntil(() =>
    app.texts().join("\n").includes("已提交授权信息，正在完成登录并刷新模型列表"),
  );
});

test("I608: handles auth_progress, auth_device_code, auth_prompt, auth_prompt_cleared, stale loginId filtering, and Antigravity manual mode switch", async () => {
  const app = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "inline-events-and-mode-switch" } },
  });
  await app.waitFor("id:settings-auth-antigravity");
  await app.press("id:settings-auth-antigravity");
  await app.waitFor("id:settings-oauth-inline-antigravity");
  await app.waitFor("id:settings-oauth-device-code");

  const initialText = app.texts().join("\n");
  expect(initialText).toContain("已在本地端口监听回调");
  expect(initialText).toContain("WXYZ-7890");
  expect(initialText).toContain("请输入浏览器返回的回调地址");
  expect(initialText).not.toContain("STALE_EVENT_SHOULD_NOT_SHOW");

  // Copy device code
  await app.press("id:settings-oauth-copy-code-btn");
  await app.waitUntil(() => (app.clipboard() ?? "") === "WXYZ-7890");

  // Submit prompt -> harness emits auth_prompt_cleared -> prompt label resets to default
  await app.type("id:settings-oauth-callback-input", "code-via-prompt-1");
  await app.press("id:settings-oauth-submit-btn");
  await app.waitUntil(() =>
    app.texts().join("\n").includes("prompt:antigravity|login-1|prompt-1|code-via-prompt-1"),
  );
  await app.waitUntil(() =>
    app.texts().join("\n").includes("如果浏览器未自动跳回，请把跳转后的完整回调地址或授权码粘到这里"),
  );

  // Switch Antigravity to manual callback mode: cancels first, then restarts with manualCallback: true
  await app.waitFor("id:settings-oauth-mode-switch-btn");
  expect(app.texts().join("\n")).toContain("切换到手动授权码模式");
  await app.press("id:settings-oauth-mode-switch-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("cancel:antigravity"));
  await app.waitUntil(() => app.texts().join("\n").includes("auth:antigravity:loopback|antigravity:manual"));
  await app.waitUntil(() => app.texts().join("\n").includes("手动模式已就绪，请粘贴回调授权码"));
  expect(app.texts().join("\n")).toContain("切回自动回调模式");
});

test("I608: respondAuthPrompt error shows inline err banner and allows immediate retry", async () => {
  const app = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "prompt-error-recovery" } },
  });
  await app.waitFor("id:settings-auth-antigravity");
  await app.press("id:settings-auth-antigravity");
  await app.waitFor("id:settings-oauth-callback-input");

  await app.type("id:settings-oauth-callback-input", "bad-code");
  await app.press("id:settings-oauth-submit-btn");
  await app.waitFor("id:settings-oauth-prompt-error");
  expect(app.texts().join("\n")).toContain("Invalid OAuth callback state");

  // Panel stays open for immediate correction & retry
  await app.type("id:settings-oauth-callback-input", " http://localhost:51121/oauth-callback?code=good");
  await app.press("id:settings-oauth-submit-btn");
  await app.waitUntil(() =>
    app.texts().join("\n").includes("prompt:antigravity|login-1||") &&
    app.texts().join("\n").includes("http://localhost:51121/oauth-callback?code=good"),
  );
  expect(app.shows("id:settings-oauth-prompt-error")).toBe(false);
});
