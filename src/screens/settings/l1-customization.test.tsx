import { describe, expect, open, test } from "nsh/test";

const L1_HARNESS = "../../../tests/harnesses/screens/settings/__l1_customization_harness__.tsx";

describe("Item #712 W1B: L1 customization UI integration (Settings, Home Cards, Sidebar TCB Lock, Safe Mode)", () => {
  test("Settings WorkbenchCustomizeCard renders 4 botanical accents, 4 dock presets, locked home/settings, home cards, and history", async () => {
    const app = await open(L1_HARNESS, {
      width: 1200,
      height: 1500,
      platform: "macos",
      host: { params: { mode: "settings", theme: "warm-alabaster", accent: "ochre-ink" } },
    });

    await app.waitFor("id:workbench-customize-card");
    await app.waitFor("id:customize-accent-pine");
    await app.waitFor("id:customize-accent-terracotta");
    await app.waitFor("id:customize-accent-slate-sage");
    await app.waitFor("id:customize-accent-ochre-ink");

    await app.waitFor("id:customize-dock-preset-paper-reading");
    await app.waitFor("id:customize-dock-preset-pipeline-ops");
    await app.waitFor("id:customize-dock-preset-focus");
    await app.waitFor("id:customize-dock-preset-lab-studio");

    // TCB locked badges on home and settings
    await app.waitFor("id:customize-locked-badge-home");
    await app.waitFor("id:customize-locked-badge-settings");
    await app.waitFor("id:customize-inspector-tab-overview");

    // 3 preconfigured home shortcut cards shown in management list
    await app.waitFor("id:customize-home-card-row-rnaseq-qc");
    await app.waitFor("id:customize-home-card-row-citation-audit");
    await app.waitFor("id:customize-home-card-row-open-literature");

    // History snapshots and reset/safe-mode buttons
    await app.waitFor("id:customize-history-fold");
    await app.waitFor("id:customize-reset-default-btn");
    await app.waitFor("id:customize-safe-mode-restart-btn");
  });

  test("Home renders 0 custom shortcut cards cleanly (zero space) and 3 configured shortcut cards when enabled", async () => {
    // 0 cards -> grid must NOT mount
    const emptyApp = await open(L1_HARNESS, {
      width: 1200,
      height: 860,
      platform: "macos",
      host: { params: { mode: "home-empty", theme: "warm-alabaster" } },
    });
    await emptyApp.waitFor("id:home-launch-cards");
    expect(emptyApp.shows("id:home-custom-shortcut-grid")).toBe(false);

    // 3 cards -> grid mounts cleanly with all 3 cards
    const cardsApp = await open(L1_HARNESS, {
      width: 1200,
      height: 900,
      platform: "macos",
      host: { params: { mode: "home-cards", theme: "light-glass", accent: "terracotta" } },
    });
    await cardsApp.waitFor("id:home-launch-cards");
    await cardsApp.waitFor("id:home-custom-shortcut-grid");
    await cardsApp.waitFor("id:home-custom-card-rnaseq-qc");
    await cardsApp.waitFor("id:home-custom-card-citation-audit");
    await cardsApp.waitFor("id:home-custom-card-open-literature");
  });

  test("Safe Mode shows top warm-amber banner, hides custom home cards, and restores hidden sidebar routes", async () => {
    const app = await open(L1_HARNESS, {
      width: 1280,
      height: 860,
      platform: "macos",
      host: { params: { mode: "safe-mode", theme: "warm-alabaster", safeMode: true } },
    });

    await app.waitFor("id:safe-mode-banner");
    await app.waitFor("id:safe-mode-rollback-btn");
    await app.waitFor("id:safe-mode-resume-btn");

    // In Safe Mode, even though user hid `slides`, sidebar restores all canonical routes
    await app.waitFor("id:sidebar-nav-home");
    await app.waitFor("id:sidebar-nav-slides");
    // Custom home shortcut cards are suppressed in Safe Mode
    expect(app.shows("id:home-custom-shortcut-grid")).toBe(false);
  });
});
