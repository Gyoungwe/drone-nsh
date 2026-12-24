import { expect, open, test } from "nsh/test";
import { createDroneApp } from "../../app/use-drone-app";
import type { DroneClient, DroneEvent, PipeTransport } from "../../client";
import { createMockFixtureDriver } from "../../../tests/mocks";
import {
  formatAuthErrorMessage,
  openSafeAuthUrl,
  redactAuthSecrets,
  validateSafeAuthUrl,
} from "./auth-helpers";

const HARNESS = "../../../tests/harnesses/screens/settings/__i561_auth_harness__.tsx";

test("I561: validateSafeAuthUrl strictly allows https:// only, rejects leading/trailing control/whitespace & userinfo, openSafeAuthUrl handles sync throw/{opened:false}, and formatAuthErrorMessage redacts secrets", async () => {
  expect(
    validateSafeAuthUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&login_hint=alice@example.edu&state=1"),
  ).toBe("https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&login_hint=alice@example.edu&state=1");

  // Leading/trailing control characters and whitespace MUST NOT be trimmed away
  for (const unsafe of [
    "\r\nhttps://accounts.google.com/o/oauth2/v2/auth",
    "https://accounts.google.com/o/oauth2/v2/auth\r\n",
    "\thttps://accounts.google.com/o/oauth2/v2/auth",
    " https://accounts.google.com/o/oauth2/v2/auth",
    "https://accounts.google.com/o/oauth2/v2/auth ",
    "\u2028https://accounts.google.com/o/oauth2/v2/auth",
    "\ufeffhttps://accounts.google.com/o/oauth2/v2/auth",
    "https://accounts.google.com/a b",
    "https://accounts.google.com/a\nb",
    "http://127.0.0.1:8080/callback",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "data:text/html,hi",
    "https:accounts.google.com/auth",
    "https:///path",
    "https://user:pass@accounts.google.com/",
    "https://@accounts.google.com/",
    "https://:@accounts.google.com/",
    "https://evil.com\\@accounts.google.com/",
    "",
  ]) {
    expect(validateSafeAuthUrl(unsafe)).toBe(null);
  }

  // openSafeAuthUrl guards unsafe URLs, sync throw, rejected promise, and { opened: false }
  let called = 0;
  expect(
    await openSafeAuthUrl("\r\nhttps://accounts.google.com/auth", () => {
      called += 1;
      return { opened: true };
    }),
  ).toBe(false);
  expect(called).toBe(0);
  expect(
    await openSafeAuthUrl("https://accounts.google.com/auth", () => {
      throw new Error("sync failure");
    }),
  ).toBe(false);
  expect(
    await openSafeAuthUrl("https://accounts.google.com/auth", () => Promise.reject(new Error("async failure"))),
  ).toBe(false);
  expect(
    await openSafeAuthUrl("https://accounts.google.com/auth", () => ({ opened: false })),
  ).toBe(false);
  expect(
    await openSafeAuthUrl("https://accounts.google.com/auth", () => ({ opened: true })),
  ).toBe(true);

  const googleMsg = formatAuthErrorMessage(
    new Error("Account verification is required (SUBSCRIPTION_REQUIRED)"),
    "fallback",
    "fallback",
  );
  expect(googleMsg).toContain("Google");

  const modelsMsg = formatAuthErrorMessage(
    new Error("Failed to parse models.json"),
    "fallback",
    "fallback",
  );
  expect(modelsMsg).toContain("models.json");

  // Token / secret redaction in error banners
  const leaky =
    "OAuth exchange failed: Authorization: Bearer ya29.a0AfH6SMB_secret_token_value_123 " +
    "refresh_token=1//0gSecretRefresh&client_secret=GOCSPX-secret999&code=4/0A-secret-code-123456 " +
    "sk-live-secretkey1234567890";
  const redacted = formatAuthErrorMessage(new Error(leaky), "fallback", "fallback");
  expect(redacted).not.toContain("ya29.a0AfH6SMB_secret_token_value_123");
  expect(redacted).not.toContain("1//0gSecretRefresh");
  expect(redacted).not.toContain("GOCSPX-secret999");
  expect(redacted).not.toContain("4/0A-secret-code-123456");
  expect(redacted).not.toContain("sk-live-secretkey1234567890");
  expect(redactAuthSecrets("Bearer secretToken12345")).toBe("Bearer [REDACTED]");
  expect(redactAuthSecrets("Bearer ab123")).toBe("Bearer [REDACTED]");
  expect(redactAuthSecrets("token=ya29.a1")).not.toContain("ya29.a1");
  expect(redactAuthSecrets("Google rejected ya29.x9")).toBe("Google rejected [REDACTED]");

  const quoted = redactAuthSecrets(
    `client_secret="sample value" access_token='foo bar' refresh_token="ref one two" code="4/0A part two"`,
  );
  expect(quoted).not.toContain("sample");
  expect(quoted).not.toContain("value");
  expect(quoted).not.toContain("foo");
  expect(quoted).not.toContain("bar");
  expect(quoted).not.toContain("ref one two");
  expect(quoted).not.toContain("part two");
  expect(quoted).toBe(
    `client_secret="[REDACTED]" access_token='[REDACTED]' refresh_token="[REDACTED]" code="[REDACTED]"`,
  );
});

test("I561/I608: inline OAuth panel renders callback input immediately, rejects unsafe URL, exposes safe https link, and syncs status bar on login", async () => {
  // 1) Unsafe javascript: URL is rejected, NO modal is rendered, and callback input IS immediately visible inline
  const badApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-bad-url" } },
  });
  await badApp.waitFor("id:settings-auth-antigravity");
  expect(badApp.texts().join("\n")).toContain("未登录");
  await badApp.press("id:settings-auth-antigravity");
  await badApp.waitFor("id:settings-oauth-inline-antigravity");
  await badApp.waitFor("id:settings-oauth-status-row");
  await badApp.waitFor("id:settings-oauth-callback-input");
  await badApp.waitFor("id:settings-oauth-cancel-btn");
  expect(badApp.shows("id:settings-oauth-modal")).toBe(false);
  expect(badApp.shows("id:settings-oauth-link-row")).toBe(false);
  expect(badApp.texts().join("\n")).toContain("正在等待浏览器授权");

  // 2) Safe https:// URL reveals open/copy actions alongside the always-visible callback input
  const safeApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-safe-url" } },
  });
  await safeApp.waitFor("id:settings-auth-antigravity");
  await safeApp.press("id:settings-auth-antigravity");
  await safeApp.waitFor("id:settings-oauth-link-row");
  await safeApp.waitFor("id:settings-oauth-callback-input");
  await safeApp.waitFor("id:settings-oauth-open-link-btn");
  await safeApp.press("id:settings-oauth-copy-link-btn");
  await safeApp.waitUntil(() => (safeApp.clipboard() ?? "").includes("https://accounts.google.com/o/oauth2/v2/auth"));

  // 3) Completing login auto-closes inline panel, updates status bar account + forces quota(true)
  const doneApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-complete" } },
  });
  await doneApp.waitFor("id:settings-auth-antigravity");
  await doneApp.press("id:settings-auth-antigravity");
  await doneApp.waitFor("id:settings-reauth-antigravity");
  expect(doneApp.shows("id:settings-oauth-inline-antigravity")).toBe(false);
  await doneApp.waitUntil(() => doneApp.texts().join("\n").includes("account:alice.research@example.edu"));
  await doneApp.waitUntil(() => doneApp.texts().join("\n").includes("5h 96% · 7d 88%"));
  expect(doneApp.texts().join("\n")).toContain(":force");
});

test("I561/I608: switch account shows clear inline hint + callback input + safe cancel, and auth_prompt validates & submits inline", async () => {
  // 1) Switch account on connected card shows explicit hint + always-visible callback input inline
  const switchApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "switch-waiting" } },
  });
  await switchApp.waitFor("id:settings-reauth-antigravity");
  expect(switchApp.texts().join("\n")).toContain("切换账号");
  await switchApp.press("id:settings-reauth-antigravity");
  await switchApp.waitFor("id:settings-oauth-inline-antigravity");
  await switchApp.waitFor("id:settings-oauth-switch-hint");
  expect(switchApp.texts().join("\n")).toContain("将清除当前账号登录态并在浏览器中重新选择账号");
  await switchApp.waitFor("id:settings-oauth-callback-input");
  await switchApp.press("id:settings-oauth-cancel-btn");
  await switchApp.waitUntil(() => !switchApp.shows("id:settings-oauth-inline-antigravity"));
  await switchApp.waitUntil(() => switchApp.texts().join("\n").includes("cancel:antigravity"));

  // 2) Explicit auth_prompt validates empty input, submits structured payload, cancels, logs out
  const app = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "headless-prompt-flow" } },
  });
  await app.waitFor("id:settings-reauth-antigravity");
  await app.press("id:settings-reauth-antigravity");
  await app.waitFor("id:settings-oauth-callback-input");

  await app.press("id:settings-oauth-submit-btn");
  await app.waitFor("id:settings-oauth-prompt-error");

  await app.type("id:settings-oauth-callback-input", "4/0A-sample-code");
  await app.press("id:settings-oauth-submit-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("prompt:antigravity|login-1|prompt-headless-1|4/0A-sample-code"));

  await app.press("id:settings-oauth-cancel-btn");
  await app.waitUntil(() => !app.shows("id:settings-oauth-inline-antigravity"));
  await app.waitUntil(() => app.texts().join("\n").includes("cancel:antigravity"));

  await app.press("id:settings-logout-antigravity");
  await app.waitFor("id:settings-logout-modal");
  await app.press("确认登出");
  await app.waitFor("id:settings-auth-antigravity");
  await app.waitUntil(() => app.texts().join("\n").includes("未登录"));
});

test("I561: Google verification and models.json errors show clear InlineBanner notices", async () => {
  const gApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "error-google" } },
  });
  await gApp.waitFor("id:settings-auth-antigravity");
  await gApp.press("id:settings-auth-antigravity");
  await gApp.waitFor("id:settings-models-notice");
  expect(gApp.texts().join("\n")).toContain("Google 账号需要完成验证");

  const mApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "error-models" } },
  });
  await mApp.waitFor("id:settings-auth-antigravity");
  await mApp.press("id:settings-auth-antigravity");
  await mApp.waitFor("id:settings-models-notice");
  expect(mApp.texts().join("\n")).toContain("models.json");
});

test("I561: auth_changed event refreshes models, updates account label, calls quota(true), prevents stale race, and clears on logout", async () => {
  let pushLine: ((line: string) => void) | undefined;
  let seq = 0;
  let connected = false;
  let email = "";
  const quotaCalls: Array<{ id: string; args: unknown[] }> = [];

  const pipeFactory = (): PipeTransport => ({
    listen(onLine) {
      pushLine = onLine;
    },
    write(raw) {
      const frame = JSON.parse(raw) as { type: string; id?: string; method?: string; args?: unknown[] };
      if (frame.type === "hello") {
        queueMicrotask(() =>
          pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 999 })),
        );
        return;
      }
      if (frame.type !== "invoke" || !frame.id) return;
      const frameId = frame.id;
      if (frame.method === "statusBar.quota") {
        quotaCalls.push({ id: frameId, args: frame.args ?? [] });
        return;
      }
      const data =
        frame.method === "settings.listProviders"
          ? [
              {
                provider: "antigravity",
                label: "Antigravity",
                authKind: "oauth",
                connected,
                ...(email ? { accountHint: `${email} · Antigravity OAuth` } : {}),
              },
            ]
          : frame.method === "settings.get"
            ? { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" }
            : frame.method === "settings.getFastBrain"
              ? null
              : [];
      queueMicrotask(() =>
        pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data })),
      );
    },
    close() {},
  });

  const app = createDroneApp({ kind: "rust-pipe", pipeFactory });
  try {
    for (let i = 0; i < 40 && (app.connectionState() !== "connected" || quotaCalls.length === 0); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const initialQuotaId = quotaCalls[0]!.id;
    expect(quotaCalls[0]!.args).toEqual([]);

    // User logs in -> backend emits auth_changed (login)
    connected = true;
    email = "new.account@example.edu";
    pushLine?.(
      JSON.stringify({
        type: "event",
        seq: ++seq,
        event: { type: "auth_changed", provider: "antigravity", action: "login" },
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(app.loggedInAccountLabel()).toBe("new.account@example.edu");
    expect(quotaCalls.length).toBe(2);
    expect(quotaCalls[1]!.args).toEqual([true]);

    // New quota resolves first (95%)
    pushLine?.(
      JSON.stringify({
        type: "result",
        id: quotaCalls[1]!.id,
        ok: true,
        data: {
          provider: "antigravity",
          accountName: "new.account@example.edu",
          fiveHourRemainingPct: 95,
          sevenDayRemainingPct: 87,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(app.accountQuota()?.accountName).toBe("new.account@example.edu");

    // Stale initial quota resolves late (10%) -> MUST NOT overwrite newer account quota
    pushLine?.(
      JSON.stringify({
        type: "result",
        id: initialQuotaId,
        ok: true,
        data: {
          provider: "antigravity",
          accountName: "stale.account@example.edu",
          fiveHourRemainingPct: 10,
          sevenDayRemainingPct: 5,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(app.accountQuota()?.accountName).toBe("new.account@example.edu");
    expect(app.accountQuota()?.fiveHourRemainingPct).toBe(95);

    // User logs out -> backend emits auth_changed (logout)
    connected = false;
    email = "";
    pushLine?.(
      JSON.stringify({
        type: "event",
        seq: ++seq,
        event: { type: "auth_changed", provider: "antigravity", action: "logout" },
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(app.loggedInAccountLabel()).toBe("");
    expect(app.accountQuota()).toBe(null);
    expect(quotaCalls[2]!.args).toEqual([true]);

    // Even if backend returns stale quota after logout, accountQuota stays null
    pushLine?.(
      JSON.stringify({
        type: "result",
        id: quotaCalls[2]!.id,
        ok: true,
        data: {
          provider: "antigravity",
          accountName: "new.account@example.edu",
          fiveHourRemainingPct: 95,
          sevenDayRemainingPct: 87,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(app.accountQuota()).toBe(null);
  } finally {
    app.dispose();
  }
});

test("I561: stale startup hydration cannot overwrite newer loggedInAccountLabel, and listModels failure on logout still clears account & quota", async () => {
  let pushLine: ((line: string) => void) | undefined;
  let seq = 0;
  let connected = true;
  let email = "new.user@example.edu";
  let failListModels = false;
  let heldInitialProvidersId: string | null = null;
  let providersCallCount = 0;

  const pipeFactory = (): PipeTransport => ({
    listen(onLine) {
      pushLine = onLine;
    },
    write(raw) {
      const frame = JSON.parse(raw) as { type: string; id?: string; method?: string };
      if (frame.type === "hello") {
        queueMicrotask(() =>
          pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 999 })),
        );
        return;
      }
      if (frame.type !== "invoke" || !frame.id) return;
      const frameId = frame.id;
      if (frame.method === "settings.listProviders") {
        providersCallCount += 1;
        if (providersCallCount === 1) {
          heldInitialProvidersId = frameId;
          return;
        }
        queueMicrotask(() =>
          pushLine?.(
            JSON.stringify({
              type: "result",
              id: frameId,
              ok: true,
              data: [
                {
                  provider: "antigravity",
                  label: "Antigravity",
                  authKind: "oauth",
                  connected,
                  ...(email ? { accountHint: `${email} · Antigravity OAuth` } : {}),
                },
              ],
            }),
          ),
        );
        return;
      }
      if (frame.method === "settings.listModels" && failListModels) {
        queueMicrotask(() =>
          pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: false, error: "Failed to parse models.json" })),
        );
        return;
      }
      const data =
        frame.method === "statusBar.quota"
          ? {
              provider: "antigravity",
              accountName: email || "stale@example.edu",
              fiveHourRemainingPct: 90,
              sevenDayRemainingPct: 80,
            }
          : frame.method === "settings.get"
            ? { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" }
            : frame.method === "settings.getFastBrain"
              ? null
              : [];
      queueMicrotask(() => pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data })));
    },
    close() {},
  });

  const app = createDroneApp({ kind: "rust-pipe", pipeFactory });
  try {
    for (let i = 0; i < 40 && (app.connectionState() !== "connected" || !heldInitialProvidersId); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(heldInitialProvidersId).not.toBe(null);

    // Newer login updates label via Settings callback before startup hydration finishes
    app.setLoggedInAccountLabel("new.user@example.edu");
    expect(app.loggedInAccountLabel()).toBe("new.user@example.edu");

    // Stale startup listProviders resolves late with empty logged-out state -> MUST NOT overwrite
    pushLine?.(
      JSON.stringify({
        type: "result",
        id: heldInitialProvidersId,
        ok: true,
        data: [{ provider: "antigravity", label: "Antigravity", authKind: "oauth", connected: false }],
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(app.loggedInAccountLabel()).toBe("new.user@example.edu");

    // Now logout occurs while listModels() fails (e.g. corrupt models.json) -> account & quota MUST still clear
    connected = false;
    email = "";
    failListModels = true;
    pushLine?.(
      JSON.stringify({
        type: "event",
        seq: ++seq,
        event: { type: "auth_changed", provider: "antigravity", action: "logout" },
      }),
    );
    await new Promise((r) => setTimeout(r, 25));
    expect(app.loggedInAccountLabel()).toBe("");
    expect(app.accountQuota()).toBe(null);
  } finally {
    app.dispose();
  }
});

test("I561: synchronous throw in listModels() never blocks logout from clearing loggedInAccountLabel and accountQuota", async () => {
  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const listeners = new Set<(event: DroneEvent) => void>();
  let connected = true;

  const client: DroneClient = {
    ...base,
    events: {
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    statusBar: {
      async listItems() {
        return [];
      },
      async quota() {
        return {
          provider: "antigravity",
          accountName: "alice@example.edu",
          fiveHourRemainingPct: 90,
          sevenDayRemainingPct: 80,
        };
      },
    },
    settings: {
      ...base.settings,
      listModels() {
        throw new Error("sync listModels failure");
      },
      async listProviders() {
        return [
          {
            provider: "antigravity",
            label: "Antigravity",
            authKind: "oauth",
            connected,
            ...(connected ? { accountHint: "alice@example.edu · Antigravity OAuth" } : {}),
          },
        ];
      },
      async get() {
        return { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" };
      },
    },
  };

  const app = createDroneApp({ kind: "custom", client });
  try {
    await new Promise((r) => setTimeout(r, 30));
    app.setLoggedInAccountLabel("alice@example.edu");
    app.setAccountQuota({
      provider: "antigravity",
      accountName: "alice@example.edu",
      fiveHourRemainingPct: 90,
      sevenDayRemainingPct: 80,
    });

    connected = false;
    for (const fn of [...listeners]) {
      fn({ type: "auth_changed", provider: "antigravity", action: "logout" });
    }
    await new Promise((r) => setTimeout(r, 30));
    expect(app.loggedInAccountLabel()).toBe("");
    expect(app.accountQuota()).toBe(null);
  } finally {
    app.dispose();
  }
});
