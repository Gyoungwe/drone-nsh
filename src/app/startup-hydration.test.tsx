import { expect, open, test } from "nsh/test";
import {
  extractAccountFromHint,
  extractLoggedInAccountLabel,
  resolveAccountDisplayName,
} from "./use-drone-app";

const HARNESS = "../../tests/harnesses/app/__startup_harness__.tsx";

test("sidebar sessions render immediately without waiting for hung statusBar.quota, and StatusBar shows cached OAuth email", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: {
      params: {
        quotaHang: true,
        providerAuthLabel: "OAuth · user@example.com",
      },
    },
  });
  const startedAt = Date.now();

  await app.waitFor("id:sidebar-session-open-sess-fast-boot", { timeout: 1000 });
  const elapsedMs = Date.now() - startedAt;
  expect(elapsedMs).toBeLessThan(1000);
  expect(app.shows("id:sidebar-session-open-sess-fast-boot")).toBe(true);
  expect(app.texts().join("\n")).toContain("快速启动研究会话");

  // While quota is still pending, StatusBar shows the real OAuth account email instead of "—"
  await app.waitUntil(() => app.texts().join("\n").includes("账号 user@example.com"), {
    timeout: 1000,
  });
  expect(app.texts().join("\n")).not.toContain("未登录");
});

test("delayed statusBar.quota with generic 'Antigravity' name falls back to provider email and keeps right StatusBar slots visible", async () => {
  const startedAt = Date.now();
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: {
      params: {
        quotaDelayMs: 500,
        quotaAccountName: "Antigravity",
        quotaFiveHourPct: 88,
        quotaSevenDayPct: 78,
        providerAccountHint: "OAuth · vennariinouye@gmail.com",
      },
    },
  });

  // Sessions appear well before the 500ms quota delay finishes
  await app.waitFor("id:sidebar-session-open-sess-fast-boot", { timeout: 350 });
  expect(Date.now() - startedAt).toBeLessThan(450);

  // Immediately shows email from providers while quota is still in flight
  await app.waitUntil(
    () => app.texts().join("\n").includes("账号 vennariinouye@gmail.com"),
    { timeout: 350 },
  );

  // After 500ms quota arrives, StatusBar upgrades to real email + percentages (never generic "Antigravity")
  await app.waitUntil(
    () => {
      const txt = app.texts().join("\n");
      return txt.includes("5h 88% · 7d 78%") && txt.includes("vennariinouye@gmail.com");
    },
    { timeout: 1500 },
  );
  expect(app.texts().join("\n")).not.toContain("Antigravity");

  // Right-side StatusBar slots remain visible within the 1280px window
  const quotaLayout = app.layout("id:statusbar-quota");
  const computeLayout = app.layout("id:statusbar-compute");
  const fastBrainLayout = app.layout("id:statusbar-fastbrain");
  const langLayout = app.layout("id:statusbar-lang");
  expect(quotaLayout).toBeDefined();
  expect(computeLayout).toBeDefined();
  expect(fastBrainLayout).toBeDefined();
  expect(langLayout).toBeDefined();
  expect(quotaLayout!.width).toBeGreaterThan(180);
  expect(langLayout!.x + langLayout!.width).toBeLessThanOrEqual(1280);
  expect(quotaLayout!.x + quotaLayout!.width).toBeLessThanOrEqual(computeLayout!.x);
});

test("StatusBar displays email returned directly by statusBar.quota and falls back cleanly when logged out", async () => {
  const directApp = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: {
      params: {
        quotaDelayMs: 50,
        quotaAccountName: "direct@example.com",
        quotaFiveHourPct: 91,
        quotaSevenDayPct: 84,
        providerConnected: false,
      },
    },
  });

  await directApp.waitUntil(
    () => {
      const txt = directApp.texts().join("\n");
      return txt.includes("5h 91% · 7d 84%") && txt.includes("direct@example.com");
    },
    { timeout: 1500 },
  );

  const loggedOutApp = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: {
      params: {
        quotaDelayMs: 20,
        quotaAccountName: "",
        providerConnected: false,
      },
    },
  });

  await loggedOutApp.waitFor("id:workbench-status-bar");
  await loggedOutApp.waitUntil(() => loggedOutApp.texts().join("\n").includes("未登录"), {
    timeout: 1000,
  });
});

test("account name extraction helpers parse OAuth labels and reject generic placeholders", () => {
  expect(extractAccountFromHint("OAuth · vennariinouye@gmail.com")).toBe("vennariinouye@gmail.com");
  expect(extractAccountFromHint("researcher@example.edu · Antigravity OAuth")).toBe(
    "researcher@example.edu",
  );
  expect(extractAccountFromHint("Gyoungwe · Pro 5h/7d")).toBe("Gyoungwe");
  expect(extractAccountFromHint("OAuth")).toBe("");
  expect(extractAccountFromHint("sk-••••9f2a")).toBe("");

  expect(
    extractLoggedInAccountLabel([
      {
        provider: "deepseek",
        label: "DeepSeek",
        authKind: "api-key",
        connected: true,
        accountHint: "sk-••••9f2a",
      },
      {
        provider: "google-antigravity",
        label: "Antigravity",
        authKind: "oauth",
        connected: true,
        authLabel: "OAuth · user@example.com",
      },
    ]),
  ).toBe("user@example.com");

  expect(
    resolveAccountDisplayName(
      { accountName: "Antigravity", fiveHourRemainingPct: 88, sevenDayRemainingPct: 78 },
      "vennariinouye@gmail.com",
    ),
  ).toBe("vennariinouye@gmail.com");

  expect(
    resolveAccountDisplayName(
      { accountName: "Gyoungwe", fiveHourRemainingPct: 78, sevenDayRemainingPct: 42 },
      "researcher@example.edu",
    ),
  ).toBe("Gyoungwe");

  expect(resolveAccountDisplayName(null, "vennariinouye@gmail.com")).toBe(
    "vennariinouye@gmail.com",
  );
  expect(resolveAccountDisplayName(null, "")).toBe("");
});
