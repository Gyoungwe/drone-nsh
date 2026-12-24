import { expect, open, test } from "nsh/test";
import type { AuthorizeProviderOptions, DroneClient, DroneEvent, ProviderAuthInfo, RespondAuthPromptInput } from "../../client";
import { createMockFixtureDriver } from "../../../tests/mocks";
import { formatAuthErrorMessage, redactAuthSecrets } from "./auth-helpers";
import { createProviderActions } from "./provider-actions";
import { createOAuthInlineController } from "./provider-auth-flow";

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

test("I608 review: unsafe verificationUri CRLF is rejected, unsafe notice renders, and non-Antigravity hides mode switch + supports select prompt", async () => {
  const app = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "codex-select-and-unsafe-device-uri" } },
  });
  await app.waitFor("id:settings-auth-openai-codex");
  await app.press("id:settings-auth-openai-codex");
  await app.waitFor("id:settings-oauth-inline-openai-codex");
  await app.waitFor("id:settings-oauth-device-code");
  await app.waitFor("id:settings-oauth-unsafe-url-notice");
  await app.waitFor("id:settings-oauth-select-options");

  expect(app.texts().join("\n")).toContain("SAFE-4242");
  expect(app.shows("id:settings-oauth-open-verify-btn")).toBe(false);
  expect(app.shows("id:settings-oauth-mode-switch-btn")).toBe(false);

  await app.press("id:settings-oauth-option-ws-beta");
  await app.waitUntil(() =>
    app.texts().join("\n").includes("prompt:openai-codex|login-1|prompt-select-1|ws-beta"),
  );
});

test("I608 review: controller enforces strict URL validation, retired loginId isolation, stale submitPrompt guard, and provider switch cleanup", async () => {
  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const listeners = new Set<(ev: DroneEvent) => void>();
  const cancelledProviders: string[] = [];
  let resolvePrompt1!: () => void;
  let promptCallCount = 0;

  const client: DroneClient = {
    ...base,
    events: {
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    settings: {
      ...base.settings,
      async cancelAuthorize(provider?: string) {
        cancelledProviders.push(provider ?? "all");
        return { ok: true, cancelled: true };
      },
      async respondAuthPrompt(_input: RespondAuthPromptInput | string) {
        promptCallCount += 1;
        if (promptCallCount === 1) {
          await new Promise<void>((r) => {
            resolvePrompt1 = r;
          });
        }
        return { ok: true, via: "prompt" };
      },
    },
  };
  const emit = (ev: unknown) => {
    for (const fn of [...listeners]) fn(ev as DroneEvent);
  };

  const agy: ProviderAuthInfo = { provider: "antigravity", label: "Antigravity", authKind: "oauth", connected: false };
  const codex: ProviderAuthInfo = { provider: "openai-codex", label: "OpenAI Codex", authKind: "oauth", connected: false };
  const deepseek: ProviderAuthInfo = { provider: "deepseek", label: "DeepSeek", authKind: "api-key", connected: false };

  const ctrl = createOAuthInlineController({ client: () => client, onCancelled: () => {} });

  // 1) Unsafe auth_url & CRLF device verificationUri must be blocked with feedback
  ctrl.begin(agy);
  emit({ type: "auth_url", provider: "antigravity", loginId: "login-1", url: "javascript:alert(1)", manualCallbackSupported: true, mode: "loopback" });
  expect(ctrl.inlineAuth()?.authUrl).toBe(null);
  expect(ctrl.inlineAuth()?.unsafeUrlBlocked).toBe(true);
  emit({ type: "auth_url", provider: "antigravity", loginId: "login-1", url: "https://accounts.google.com/o/oauth2/v2/auth", manualCallbackSupported: true, mode: "loopback" });
  expect(ctrl.inlineAuth()?.authUrl).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(ctrl.inlineAuth()?.unsafeUrlBlocked).toBe(false);
  emit({ type: "auth_device_code", provider: "antigravity", loginId: "login-1", userCode: "CODE-1", verificationUri: "\r\nhttps://github.com/login/device\r\n" });
  expect(ctrl.inlineAuth()?.deviceCode).toEqual({ userCode: "CODE-1", verificationUri: "" });
  expect(ctrl.inlineAuth()?.unsafeUrlBlocked).toBe(true);

  // 2) Missing provider & missing loginId after latch must be dropped
  emit({ type: "auth_progress", provider: "", loginId: "login-1", message: "NO_PROVIDER" });
  emit({ type: "auth_progress", provider: "antigravity", message: "NO_LOGIN_ID" });
  expect(ctrl.inlineAuth()?.statusMessage).toBe(null);

  // 3) Cancel attempt 1 -> start attempt 2 -> trailing login-1 event MUST NOT latch onto attempt 2
  await ctrl.cancel();
  ctrl.begin(agy);
  emit({ type: "auth_progress", provider: "antigravity", loginId: "login-1", message: "STALE_FROM_CANCELLED" });
  expect(ctrl.inlineAuth()?.loginId).toBe(null);
  expect(ctrl.inlineAuth()?.statusMessage).toBe(null);
  emit({ type: "auth_progress", provider: "antigravity", loginId: "login-2", message: "FRESH_ATTEMPT_2" });
  expect(ctrl.inlineAuth()?.loginId).toBe("login-2");
  expect(ctrl.inlineAuth()?.statusMessage).toBe("FRESH_ATTEMPT_2");

  // 4) Stale auth_prompt_cleared cannot clear submittingPrompt during waiting submit, and older submitPrompt cannot wipe newer auth_prompt draft
  ctrl.promptDraft.set("http://localhost:51121/oauth-callback?code=abc");
  const p1 = ctrl.submitPrompt();
  expect(ctrl.inlineAuth()?.submittingPrompt).toBe(true);
  emit({ type: "auth_prompt_cleared", provider: "antigravity", loginId: "login-2", promptId: "unrelated-prompt" });
  expect(ctrl.inlineAuth()?.submittingPrompt).toBe(true);
  emit({ type: "auth_prompt", provider: "antigravity", loginId: "login-2", promptId: "prompt-2", message: "Step 2" });
  ctrl.promptDraft.set("draft-for-step-2");
  resolvePrompt1();
  await p1;
  expect(ctrl.promptDraft()).toBe("draft-for-step-2");
  expect(ctrl.inlineAuth()?.submittedWaiting).toBe(false);

  // 5) Switching OAuth -> OAuth cancels previous provider; switching OAuth -> api-key clears panel (no zombie) and cancels previous
  cancelledProviders.length = 0;
  ctrl.begin(codex);
  await new Promise((r) => setTimeout(r, 0));
  expect(cancelledProviders).toEqual(["antigravity"]);
  expect(ctrl.inlineAuth()?.provider.provider).toBe("openai-codex");

  cancelledProviders.length = 0;
  ctrl.begin(deepseek);
  await new Promise((r) => setTimeout(r, 0));
  expect(cancelledProviders).toEqual(["openai-codex"]);
  expect(ctrl.inlineAuth()).toBe(null);
});

test("I608 review: mode switch does not hijack newer provider login while cancelAuthorize is in flight, and pipe timeout / PKCE secrets are handled safely", async () => {
  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const authCalls: Array<{ provider: string; options?: AuthorizeProviderOptions }> = [];
  let resolveCancel!: () => void;

  const client: DroneClient = {
    ...base,
    settings: {
      ...base.settings,
      async authorizeProvider(provider, _kind, options) {
        authCalls.push({ provider, options });
        await new Promise<void>(() => {});
        return { provider, label: provider, authKind: "oauth", connected: false };
      },
      async cancelAuthorize() {
        await new Promise<void>((r) => {
          resolveCancel = r;
        });
        return { ok: true, cancelled: true };
      },
    },
  };

  const agy: ProviderAuthInfo = { provider: "antigravity", label: "Antigravity", authKind: "oauth", connected: false };
  const codex: ProviderAuthInfo = { provider: "openai-codex", label: "OpenAI Codex", authKind: "oauth", connected: false };
  const actions = createProviderActions({
    client: () => client,
    defaultModel: () => "",
    translationModel: () => "",
    enabledModelRefs: () => [],
    onProvidersChange: () => {},
    onModelsChange: () => {},
    onDefaultModelChange: () => {},
    onTranslationModelChange: () => {},
    expandProvider: () => {},
  });

  // Duplicate authorize on same provider is ignored while busy
  void actions.handleAuthorize(agy);
  void actions.handleAuthorize(agy);
  expect(authCalls.length).toBe(1);

  // Start mode switch on agy -> cancelAuthorize is pending -> user clicks login on codex
  actions.handleSwitchOAuthMode(true);
  void actions.handleAuthorize(codex);
  resolveCancel();
  await new Promise((r) => setTimeout(r, 10));

  expect(authCalls.map((c) => c.provider)).toEqual(["antigravity", "openai-codex"]);
  expect(actions.inlineAuth()?.provider.provider).toBe("openai-codex");

  // Error formatting & secret redaction regressions
  const timeoutMsg = formatAuthErrorMessage(new Error("Pipe invoke timeout: settings.authorizeProvider"), "fallback", "fallback");
  expect(timeoutMsg).not.toContain("Pipe");
  expect(timeoutMsg).not.toContain("authorizeProvider");
  expect(timeoutMsg).toContain("超时");

  const redacted = redactAuthSecrets("Failed code_verifier=pkce_secret_xyz https://alice:s3cr3t@example.com/cb 4%2F0A-encoded-secret-999");
  expect(redacted).not.toContain("pkce_secret_xyz");
  expect(redacted).not.toContain("s3cr3t");
  expect(redacted).not.toContain("4%2F0A-encoded-secret-999");
});
