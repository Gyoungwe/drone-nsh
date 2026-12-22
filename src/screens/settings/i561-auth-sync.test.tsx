import { expect, open, test } from "nsh/test";
import { createDroneApp } from "../../app/use-drone-app";
import type { PipeTransport } from "../../client";
import { formatAuthErrorMessage, validateSafeAuthUrl } from "./auth-helpers";

const HARNESS = "../../../tests/harnesses/screens/settings/__i561_auth_harness__.tsx";

test("I561: validateSafeAuthUrl strictly allows https:// only and formatAuthErrorMessage maps Google/models.json errors", () => {
  expect(
    validateSafeAuthUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&state=1"),
  ).toBe("https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&state=1");
  expect(validateSafeAuthUrl("http://127.0.0.1:8080/callback")).toBe(null);
  expect(validateSafeAuthUrl("javascript:alert(1)")).toBe(null);
  expect(validateSafeAuthUrl("data:text/html,hi")).toBe(null);
  expect(validateSafeAuthUrl("https://user:pass@accounts.google.com/")).toBe(null);
  expect(validateSafeAuthUrl("https://accounts.google.com/a\nb")).toBe(null);
  expect(validateSafeAuthUrl("")).toBe(null);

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
});

test("I561: loopback OAuth waiting modal hides paste input by default, rejects unsafe URL, exposes safe https link, and syncs status bar on login", async () => {
  // 1) Unsafe javascript: URL is rejected and paste input is NOT rendered
  const badApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-bad-url" } },
  });
  await badApp.waitFor("id:settings-auth-antigravity");
  expect(badApp.texts().join("\n")).toContain("未登录");
  await badApp.press("id:settings-auth-antigravity");
  await badApp.waitFor("id:settings-oauth-modal");
  await badApp.waitFor("id:settings-oauth-waiting-row");
  await badApp.waitFor("id:settings-oauth-cancel-btn");
  expect(badApp.shows("id:settings-oauth-prompt-input")).toBe(false);
  expect(badApp.shows("id:settings-oauth-prompt-section")).toBe(false);
  expect(badApp.shows("id:settings-oauth-fallback-link-row")).toBe(false);
  expect(badApp.texts().join("\n")).toContain("正在浏览器中完成授权");

  // 2) Safe https:// URL reveals subtle open/copy helper row (still NO paste input)
  const safeApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-safe-url" } },
  });
  await safeApp.waitFor("id:settings-auth-antigravity");
  await safeApp.press("id:settings-auth-antigravity");
  await safeApp.waitFor("id:settings-oauth-fallback-link-row");
  expect(safeApp.shows("id:settings-oauth-prompt-input")).toBe(false);
  await safeApp.waitFor("id:settings-oauth-open-link-btn");
  await safeApp.press("id:settings-oauth-copy-link-btn");
  await safeApp.waitUntil(() => (safeApp.clipboard() ?? "").includes("https://accounts.google.com/o/oauth2/v2/auth"));

  // 3) Completing login auto-closes modal, updates status bar account + forces quota(true)
  const doneApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "loopback-complete" } },
  });
  await doneApp.waitFor("id:settings-auth-antigravity");
  await doneApp.press("id:settings-auth-antigravity");
  await doneApp.waitFor("id:settings-reauth-antigravity");
  expect(doneApp.shows("id:settings-oauth-modal")).toBe(false);
  await doneApp.waitUntil(() => doneApp.texts().join("\n").includes("account:alice.research@example.edu"));
  await doneApp.waitUntil(() => doneApp.texts().join("\n").includes("5h 96% · 7d 88%"));
  expect(doneApp.texts().join("\n")).toContain(":force");
});

test("I561: headless auth_prompt expands paste input on demand, and switch account shows clear hint + safe cancel", async () => {
  // 1) Switch account on connected card shows explicit hint with NO paste input
  const switchApp = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "switch-waiting" } },
  });
  await switchApp.waitFor("id:settings-reauth-antigravity");
  expect(switchApp.texts().join("\n")).toContain("切换账号");
  await switchApp.press("id:settings-reauth-antigravity");
  await switchApp.waitFor("id:settings-oauth-switch-hint");
  expect(switchApp.texts().join("\n")).toContain("将清除当前账号登录态并在浏览器中重新选择账号");
  expect(switchApp.shows("id:settings-oauth-prompt-input")).toBe(false);
  await switchApp.press("id:settings-oauth-cancel-btn");
  await switchApp.waitUntil(() => !switchApp.shows("id:settings-oauth-modal"));
  await switchApp.waitUntil(() => switchApp.texts().join("\n").includes("cancel:antigravity"));

  // 2) Explicit headless prompt event expands paste input on demand, validates, submits, cancels, logs out
  const app = await open(HARNESS, {
    width: 1200,
    height: 820,
    platform: "macos",
    host: { params: { mode: "headless-prompt-flow" } },
  });
  await app.waitFor("id:settings-reauth-antigravity");
  await app.press("id:settings-reauth-antigravity");
  await app.waitFor("id:settings-oauth-prompt-input");

  await app.press("id:settings-oauth-submit-btn");
  await app.waitFor("id:settings-oauth-prompt-error");

  await app.type("id:settings-oauth-prompt-input", "4/0A-sample-code");
  await app.press("id:settings-oauth-submit-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("prompt:prompt-headless-1:4/0A-sample-code"));
  await app.waitUntil(() => !app.shows("id:settings-oauth-prompt-input"));

  await app.press("id:settings-oauth-cancel-btn");
  await app.waitUntil(() => !app.shows("id:settings-oauth-modal"));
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
