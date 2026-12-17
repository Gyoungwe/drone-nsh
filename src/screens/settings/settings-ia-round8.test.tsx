import { describe, expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import { normalizeSettingsTab } from "./helpers";
import { orphanQuotaEntries, quotaEntries, quotaForProvider } from "./ProviderQuotaStrip";
import { buildSettingsNavItems } from "./SettingsNavRail";

const S332B = "../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx";

describe("Settings six-domain layout (#544 round 8)", () => {
  test("rail lists 外观 · 模型 · 使用统计 · 互联与同步 · 自定义 · 关于 and maps legacy tab ids", () => {
    setLanguage("zh");
    const items = buildSettingsNavItems({ enabledModels: 3 });
    expect(items.map((i) => i.id)).toEqual(["appearance", "models", "usage", "sync", "harness", "about"]);
    expect(items.map((i) => i.label)).toEqual(["外观", "模型", "使用统计", "互联与同步", "自定义", "关于"]);
    expect(items.find((i) => i.id === "models")!.badge).toBe(3);
    expect(normalizeSettingsTab("fastbrain")).toBe("about");
    expect(normalizeSettingsTab("general")).toBe("appearance");
    expect(normalizeSettingsTab("customize")).toBe("harness");
    expect(normalizeSettingsTab("rules")).toBe("harness");
    expect(normalizeSettingsTab("providers")).toBe("models");
    setLanguage("en");
    expect(buildSettingsNavItems({ enabledModels: 0 }).map((i) => i.label)).toEqual([
      "Appearance",
      "Models",
      "Usage Stats",
      "Link & Sync",
      "Customize",
      "About",
    ]);
    setLanguage("zh");
  });

  test("each rail entry opens its own section; 外观 and 关于 split the old general page", async () => {
    const app = await open(S332B, { width: 1400, height: 900, platform: "macos" });
    await app.waitFor("id:settings-left-nav");
    await app.press("id:settings-nav-appearance");
    await app.waitFor("id:settings-section-appearance");
    await app.waitFor("id:settings-theme-preset-seg");
    await app.waitFor("id:settings-close-to-tray-switch");
    await app.waitFor("id:settings-quick-capture-switch");
    expect(app.shows("id:settings-updates-card")).toBe(false);

    await app.press("id:settings-nav-about");
    await app.waitFor("id:settings-tab-about");
    await app.waitFor("id:settings-updates-card");
    await app.waitFor("id:settings-fastbrain-card");
    expect(app.texts().join("\n")).toContain("决策模型版本与更新");
    expect(app.shows("id:settings-section-appearance")).toBe(false);

    await app.press("id:settings-nav-harness");
    await app.waitFor("id:harness-settings-section");
    await app.press("id:settings-nav-models");
    await app.waitFor("id:settings-tab-models");
    await app.waitFor("id:settings-models-defaults-card");
  });

  test("互联与同步 shows two stacked single-layer cards: 互联 above 同步", async () => {
    const app = await open(S332B, { width: 1400, height: 900, platform: "macos", host: { params: { initialTab: "sync" } } });
    await app.waitFor("id:settings-mobile-link-card");
    await app.waitFor("id:settings-webdav-card");
    const link = app.layout("id:settings-mobile-link-card")!;
    const sync = app.layout("id:settings-webdav-card")!;
    expect(sync.y).toBeGreaterThan(link.y + link.height - 1);
    expect(Math.abs(link.x - sync.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(link.width - sync.width)).toBeLessThanOrEqual(1);
    expect(app.shows("id:settings-mobile-link-card >> 互联")).toBe(true);
    expect(app.shows("id:settings-webdav-card >> 同步")).toBe(true);
    await app.waitFor("id:settings-webdav-url-input");
    await app.waitFor("id:settings-mobile-enabled-switch");
  });
});

describe("Models page: quota inside each provider card", () => {
  test("quota entries match provider cards by canonical id; unmatched ones are kept", () => {
    const snapshot = {
      accountName: "a",
      fiveHourRemainingPct: 1,
      sevenDayRemainingPct: 2,
      providers: [
        { provider: "anthropic", accountName: "a", fiveHourRemainingPct: 70, sevenDayRemainingPct: 40 },
        { provider: "google-antigravity", accountName: "b", fiveHourRemainingPct: 90, sevenDayRemainingPct: 60 },
        { provider: "openai", accountName: "c", fiveHourRemainingPct: 10, sevenDayRemainingPct: 5 },
      ],
    };
    const entries = quotaEntries(snapshot);
    expect(entries.length).toBe(3);
    expect(quotaForProvider(entries, "anthropic")!.fiveHourRemainingPct).toBe(70);
    expect(quotaForProvider(entries, "antigravity")!.accountName).toBe("b");
    expect(quotaForProvider(entries, "deepseek")).toBeNull();
    expect(orphanQuotaEntries(entries, ["anthropic", "antigravity"]).map((e) => e.provider)).toEqual(["openai"]);
    expect(quotaEntries(null)).toEqual([]);
    expect(quotaEntries({ accountName: "solo", provider: "anthropic", fiveHourRemainingPct: 5, sevenDayRemainingPct: 6 })[0]!.provider).toBe("anthropic");
  });

  test("refresh calls the quota RPC again, updates the card, and pushes the numbers to the status bar", async () => {
    const app = await open(S332B, { width: 1400, height: 1600, platform: "macos", host: { params: { quotaMode: "refresh" } } });
    await app.waitFor("id:settings-provider-quota-anthropic");
    await app.waitFor("id:settings-provider-quota-google");
    expect(app.shows("id:settings-provider-quota-anthropic >> 78%")).toBe(true);
    expect(app.texts()).toContain("quota-calls:1");
    // Quota rows stay visible while the provider card is collapsed.
    expect(app.shows("id:provider-models-list-anthropic")).toBe(false);

    await app.press("id:settings-provider-quota-refresh-anthropic");
    await app.waitUntil(() => app.texts().includes("quota-calls:2"));
    await app.waitUntil(() => app.shows("id:settings-provider-quota-anthropic >> 55%"));
    expect(app.shows("id:settings-provider-quota-anthropic >> 33%")).toBe(true);
    expect(app.shows("id:settings-provider-quota-google >> 91%")).toBe(true);
    expect(app.texts()).toContain("quota-push:55");
    expect(app.shows("id:settings-provider-quota-error-anthropic")).toBe(false);
  });

  test("a failed refresh shows a quiet inline note and keeps the last numbers", async () => {
    const app = await open(S332B, { width: 1400, height: 1600, platform: "macos", host: { params: { quotaMode: "refresh-fail" } } });
    await app.waitFor("id:settings-provider-quota-google");
    await app.press("id:settings-provider-quota-refresh-google");
    await app.waitFor("id:settings-provider-quota-error-google");
    expect(app.texts().join("\n")).toContain("额度刷新失败");
    expect(app.texts()).toContain("quota-calls:2");
    expect(app.shows("id:settings-provider-quota-google >> 91%")).toBe(true);
    expect(app.texts()).toContain("quota-push:none");
  });
});
