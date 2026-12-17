import { describe, expect, open, test } from "nsh/test";
import type { HarnessConfigSnapshot } from "../../client";
import { setLanguage } from "../../i18n";
import { buildBuiltinInventory } from "./HarnessBuiltinInventory";
import { normalizeSettingsTab } from "./helpers";
import { orphanQuotaEntries, quotaEntries, quotaForProvider } from "./ProviderQuotaStrip";
import { buildSettingsNavItems } from "./SettingsNavRail";

const S332B = "../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx";
const HARNESS_EDITOR = "../../../tests/harnesses/screens/settings/__harness_editor_harness__.tsx";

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

function snapshotFixture(): HarnessConfigSnapshot {
  const builtin = {
    promptFragments: [{ id: "cite", title: "引用核查", content: "x", enabled: true }],
    domainAliases: { bioinformatics: ["scRNA-seq"], statistics: ["ANOVA", "FDR"] },
    deliveryStyle: { verbosity: "balanced" as const, language: "auto" as const, includeEvidenceSummary: false, customNote: "" },
    evaporation: {
      snipThreshold: 4000,
      pruneThreshold: 8000,
      summarizeThreshold: 12000,
      protectedHeadLines: 20,
      protectedTailLines: 40,
      budgetTokens: 32000,
      protectedTokens: 4000,
    },
  };
  return {
    effectiveHash: "abc",
    builtin,
    globalOverride: {},
    projectOverride: {},
    effective: {
      ...builtin,
      promptFragments: [...builtin.promptFragments, { id: "mine", title: "我的约定", content: "y", enabled: true }],
      domainAliases: { ...builtin.domainAliases, statistics: ["ANOVA", "FDR", "t-test"] },
      deliveryStyle: { ...builtin.deliveryStyle, verbosity: "detailed" },
      evaporation: { ...builtin.evaporation, budgetTokens: 64000 },
    },
    provenance: {
      promptFragments: { source: "global" },
      "domainAliases.statistics": { source: "project" },
      "deliveryStyle.verbosity": { source: "global" },
      "evaporation.budgetTokens": { source: "global", clamped: true },
    },
    diffs: [],
    projectTrusted: true,
    projectCwd: null,
    sealStatus: { global: "ok", project: "skipped" },
    validationWarnings: [],
    builtinDomainIds: ["bioinformatics", "statistics", "literature"],
    evaporationBounds: {} as HarnessConfigSnapshot["evaporationBounds"],
    history: [],
  };
}

describe("自定义 shows the built-in configuration", () => {
  test("inventory lists built-in items as active and marks overridden ones from provenance", () => {
    setLanguage("zh");
    const groups = buildBuiltinInventory(snapshotFixture());
    expect(groups.map((g) => g.id)).toEqual(["promptFragments", "domainAliases", "deliveryStyle", "evaporation", "redlines"]);
    const row = (g: string, id: string) => groups.find((x) => x.id === g)!.rows.find((r) => r.id === id)!;
    expect(row("promptFragments", "prompt-core").state).toBe("active");
    expect(row("promptFragments", "prompt-cite").state).toBe("active");
    expect(row("promptFragments", "prompt-mine").custom).toBe(true);
    expect(row("promptFragments", "prompt-mine").state).toBe("overridden");
    expect(row("domainAliases", "domain-bioinformatics").state).toBe("active");
    expect(row("domainAliases", "domain-literature").value).toBe("0 个关键词");
    expect(row("domainAliases", "domain-statistics").state).toBe("overridden");
    expect(row("domainAliases", "domain-statistics").value).toBe("3 个关键词");
    expect(row("deliveryStyle", "delivery-verbosity").state).toBe("overridden");
    expect(row("deliveryStyle", "delivery-language").state).toBe("active");
    expect(row("evaporation", "evap-budgetTokens").state).toBe("overridden");
    expect(row("evaporation", "evap-snipThreshold").state).toBe("active");
    expect(groups.find((g) => g.id === "redlines")!.rows.every((r) => r.state === "locked")).toBe(true);
  });

  test("opening 自定义 shows the built-in inventory with 内置 / 当前生效 badges and built-in node summaries", async () => {
    const app = await open(HARNESS_EDITOR, { width: 1400, height: 1000, platform: "macos" });
    await app.waitFor("id:harness-page-header");
    expect(app.shows("id:harness-page-header >> 自定义")).toBe(true);
    await app.waitFor("id:harness-builtin-inventory");
    await app.waitFor("id:harness-builtin-row-domain-bioinformatics");
    await app.waitFor("id:harness-builtin-badge-domain-bioinformatics");
    expect(app.shows("id:harness-builtin-state-domain-bioinformatics >> 当前生效")).toBe(true);
    await app.waitFor("id:harness-builtin-row-evap-budgetTokens");
    await app.waitFor("id:harness-builtin-row-redline-redlineBio");
    expect(app.shows("id:harness-builtin-state-redline-redlineBio >> 锁定")).toBe(true);
    expect(app.texts().join("\n")).toContain("当前内置与生效配置");
    // Canvas stages say where their content comes from instead of an empty "inherit".
    await app.waitFor("id:harness-node-origin-domainAliases");
    expect(app.texts().join("\n")).not.toContain("继承上层");
  });
});
