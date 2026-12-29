import { describe, expect, test } from "nsh/test";
import type {
  DroneClient,
  UiOverridesEffective,
  UiOverridesHistoryEntry,
  UiOverridesResetParams,
  UiOverridesRollbackParams,
  UiOverridesSaveParams,
  UiOverridesSnapshot,
  UiOverridesV1,
} from "../client";
import { formatHistorySummary } from "../screens/settings/WorkbenchHistoryFold";
import { buildDockPresetPlan, RESEARCH_DOCK_PRESETS } from "../screens/shell/dock-layout-presets";
import { buildInspectorTabItems } from "../screens/shell/inspector-tabs";
import { COMPACT_NAV_ROUTES, NAV_ROUTES } from "../screens/shell/nav-routes";
import {
  applySidebarNavOverrides,
  isSidebarRouteHideable,
  isSidebarRouteLocked,
  moveSidebarRouteInOrder,
} from "../screens/shell/sidebar-nav-overrides";
import {
  BOTANICAL_ACCENT_PALETTES,
  contrastRatio,
  droneFontSize,
  droneReadingLineHeight,
  droneTableDensity,
  palette,
  resetThemeStateForTests,
} from "../theme";
import {
  BOOT_GUARD_STORAGE_KEY,
  DEFAULT_UI_OVERRIDES,
  resetUiOverridesStoreForTests,
  sanitizeUiOverridesEffective,
  startBootHeartbeatGuard,
  uiOverridesStore,
  type BootGuardStorage,
} from "./ui-overrides-store";

function createMemoryBootStorage(): BootGuardStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeFakeClient(initial?: {
  global?: UiOverridesV1 | null;
  safeMode?: boolean;
  safeModeReason?: "cli_flag" | "env_var" | "none";
  history?: UiOverridesHistoryEntry[];
}): DroneClient & { readonly calls: string[] } {
  const calls: string[] = [];
  let globalData: UiOverridesV1 | null = initial?.global ?? null;
  const history: UiOverridesHistoryEntry[] = [...(initial?.history ?? [])];
  const historyPayloads = new Map<string, UiOverridesV1>();
  for (const h of history) {
    historyPayloads.set(h.id, {
      schemaVersion: 1,
      accentPalette: "pine",
      fontSize: 14,
      dock: { activePreset: "focus" },
      homeCards: [],
    });
  }

  const buildSnap = (): UiOverridesSnapshot => {
    const eff: UiOverridesEffective = sanitizeUiOverridesEffective(
      {
        ...DEFAULT_UI_OVERRIDES,
        ...(globalData?.themePreset ? { themePreset: globalData.themePreset } : {}),
        ...(globalData?.accentPalette ? { accentPalette: globalData.accentPalette } : {}),
        ...(globalData?.fontSize ? { fontSize: globalData.fontSize } : {}),
        ...(globalData?.readingLineHeight ? { readingLineHeight: globalData.readingLineHeight } : {}),
        ...(globalData?.tableDensity ? { tableDensity: globalData.tableDensity } : {}),
        sidebar: {
          hiddenRoutes: globalData?.sidebar?.hiddenRoutes ?? [],
          routeOrder: (globalData?.sidebar?.routeOrder as UiOverridesEffective["sidebar"]["routeOrder"]) ?? DEFAULT_UI_OVERRIDES.sidebar.routeOrder,
        },
        inspector: {
          hiddenTabs: globalData?.inspector?.hiddenTabs ?? [],
          overviewSectionOrder: globalData?.inspector?.overviewSectionOrder ?? DEFAULT_UI_OVERRIDES.inspector.overviewSectionOrder,
          defaultCollapsedSections: globalData?.inspector?.defaultCollapsedSections ?? [],
        },
        dock: {
          activePreset: globalData?.dock?.activePreset ?? "focus",
          customPresets: globalData?.dock?.customPresets ?? [],
        },
        homeCards: globalData?.homeCards ?? [],
      },
      Boolean(initial?.safeMode),
    );
    return {
      effective: eff,
      global: globalData,
      project: null,
      status: initial?.safeMode ? "safe_mode" : globalData ? "ok" : "default",
      history: history.slice(0, 20),
      clampWarnings: [],
      safeMode: Boolean(initial?.safeMode),
      projectTrusted: true,
      projectCwd: null,
    };
  };

  return {
    calls,
    driverKind: "mock",
    uiOverrides: {
      async get() {
        calls.push("get");
        return buildSnap();
      },
      async save(params: UiOverridesSaveParams) {
        calls.push(`save:${params.scope}`);
        const id = `snap-${history.length + 1}`;
        if (globalData) historyPayloads.set(id, globalData);
        history.unshift({
          id,
          scope: params.scope,
          timestamp: new Date(1700000000000 + history.length * 60_000).toISOString(),
          summary: params.summary ?? "save",
        });
        while (history.length > 20) history.pop();
        globalData = params.data;
        return buildSnap();
      },
      async reset(params: UiOverridesResetParams) {
        calls.push(`reset:${params.scope}`);
        globalData = null;
        return buildSnap();
      },
      async rollback(params: UiOverridesRollbackParams) {
        calls.push(`rollback:${params.snapshotId}`);
        globalData = historyPayloads.get(params.snapshotId) ?? null;
        return buildSnap();
      },
      async safeModeStatus() {
        calls.push("safeModeStatus");
        return { active: Boolean(initial?.safeMode), reason: initial?.safeModeReason ?? "none" };
      },
    },
  } as unknown as DroneClient & { readonly calls: string[] };
}

describe("Item #712 W1B: L1 customization store, palettes, presets, TCB locks & 10s boot crash guard", () => {
  test("all 4 botanical-mineral accent palettes clear WCAG AA contrast with zero cold SaaS blue", () => {
    expect(BOTANICAL_ACCENT_PALETTES).toHaveLength(4);
    const ids = BOTANICAL_ACCENT_PALETTES.map((p) => p.id);
    expect(ids).toEqual(["pine", "terracotta", "slate-sage", "ochre-ink"]);

    const coldBlues = new Set(["#2563EB", "#007AFF", "#3B82F6", "#1D4ED8"]);
    // Contrast against Warm Alabaster / Soft Light Glass matte paper canvas #FAF8F3
    for (const spec of BOTANICAL_ACCENT_PALETTES) {
      expect(coldBlues.has(spec.primary.toUpperCase())).toBe(false);
      expect(contrastRatio(spec.primary, "#FAF8F3")).toBeGreaterThanOrEqual(4.5);
    }
    // P1-1: internal English preset/palette IDs in history summaries translate to natural Chinese
    expect(formatHistorySummary("切换科研布局预设：pipeline-ops", true)).toBe("切换科研布局预设：生信分析");
    expect(formatHistorySummary("切换强调色板：terracotta", true)).toBe("切换强调色板：赭陶暖红");
    expect(formatHistorySummary("切换强调色板：slate-sage", true)).toBe("切换强调色板：鼠尾草绿");
  });

  test("all 4 research Dock presets build valid normalized layouts", () => {
    expect(RESEARCH_DOCK_PRESETS).toHaveLength(4);
    expect(RESEARCH_DOCK_PRESETS.map((p) => p.id)).toEqual([
      "paper-reading",
      "pipeline-ops",
      "focus",
      "lab-studio",
    ]);

    const writing = buildDockPresetPlan("paper-reading");
    expect(writing.terminalOpen).toBe(false);
    expect(writing.inspectorOpen).toBe(false);
    expect(writing.layout.center.type).toBe("split");

    const bio = buildDockPresetPlan("pipeline-ops");
    expect(bio.terminalOpen).toBe(true);
    expect(bio.inspectorOpen).toBe(true);
    expect(bio.layout.bottom?.open).toBe(true);

    const focus = buildDockPresetPlan("focus");
    expect(focus.terminalOpen).toBe(false);
    expect(focus.inspectorOpen).toBe(false);
    expect(focus.sidebarOpen).toBe(false);

    const lit = buildDockPresetPlan("lab-studio");
    expect(lit.inspectorOpen).toBe(true);
    expect(lit.terminalOpen).toBe(false);
  });

  test("TCB double-defense locks home, settings, and inspector overview even under tampered payloads", () => {
    expect(isSidebarRouteLocked("home")).toBe(true);
    expect(isSidebarRouteLocked("settings")).toBe(true);
    expect(isSidebarRouteHideable("home")).toBe(false);
    expect(isSidebarRouteHideable("settings")).toBe(false);
    expect(isSidebarRouteHideable("slides")).toBe(true);

    const tampered = sanitizeUiOverridesEffective(
      {
        ...DEFAULT_UI_OVERRIDES,
        sidebar: {
          hiddenRoutes: ["home", "settings", "slides", "squadron"] as unknown as UiOverridesEffective["sidebar"]["hiddenRoutes"],
          routeOrder: ["literature", "home"],
        },
        inspector: {
          hiddenTabs: ["overview", "swarm", "compute"] as unknown as UiOverridesEffective["inspector"]["hiddenTabs"],
          overviewSectionOrder: [],
          defaultCollapsedSections: [],
        },
      },
      false,
    );

    expect(tampered.sidebar.hiddenRoutes).toEqual(["slides", "squadron"]);
    expect(tampered.inspector.hiddenTabs).toEqual(["swarm", "compute"]);

    // Applying to compact nav routes keeps home and settings unconditionally, hides slides & squadron, reorders literature first
    const visibleCompact = applySidebarNavOverrides(
      COMPACT_NAV_ROUTES,
      {
        hiddenRoutes: ["home", "settings", "slides", "squadron"],
        routeOrder: ["literature", "home"],
      },
      false,
    );
    const ids = visibleCompact.map((r) => r.id);
    expect(ids).toContain("home");
    expect(ids).toContain("settings");
    expect(ids).not.toContain("slides");
    expect(ids).not.toContain("squadron");
    expect(ids[0]).toBe("literature");
    expect(ids[ids.length - 1]).toBe("settings");

    // Inspector tabs always preserve overview even if tampered
    const tabs = buildInspectorTabItems({
      panelWidth: 320,
      linkCount: 0,
      activeJobsCount: 0,
      hiddenTabs: ["overview", "swarm", "compute"],
      safeMode: false,
    });
    expect(tabs.map((t) => t.id)).toContain("overview");
    expect(tabs.map((t) => t.id)).not.toContain("swarm");
    expect(tabs.map((t) => t.id)).not.toContain("compute");

    // Safe mode completely bypasses hidden tabs and sidebar overrides
    const safeNav = applySidebarNavOverrides(
      NAV_ROUTES,
      { hiddenRoutes: ["slides", "projects"], routeOrder: ["resources", "home"] },
      true,
    );
    expect(safeNav.map((r) => r.id)).toEqual(NAV_ROUTES.map((r) => r.id));

    const safeTabs = buildInspectorTabItems({
      panelWidth: 320,
      linkCount: 0,
      activeJobsCount: 0,
      hiddenTabs: ["swarm", "links", "files", "compute", "ledger"],
      safeMode: true,
    });
    expect(safeTabs).toHaveLength(6);

    // Reordering helper moves route cleanly
    expect(moveSidebarRouteInOrder(["home", "projects", "knowledge"], "knowledge", -1)).toEqual([
      "home",
      "knowledge",
      "projects",
    ]);
  });

  test("10-second startup health heartbeat guard trips Safe Mode after 2 consecutive premature crashes", async () => {
    resetUiOverridesStoreForTests();
    resetThemeStateForTests("warm-alabaster");
    const storage = createMemoryBootStorage();

    // Boot 1: exits before 10s heartbeat commits
    const boot1 = startBootHeartbeatGuard({ storage, heartbeatMs: 60_000 });
    const r1 = await boot1.ready;
    expect(r1.trippedSafeMode).toBe(false);
    expect(r1.pendingBoots).toBe(1);
    boot1.dispose(); // simulated crash before heartbeat

    // Boot 2: exits before 10s heartbeat commits
    const boot2 = startBootHeartbeatGuard({ storage, heartbeatMs: 60_000 });
    const r2 = await boot2.ready;
    expect(r2.trippedSafeMode).toBe(false);
    expect(r2.pendingBoots).toBe(2);
    boot2.dispose(); // second crash before heartbeat

    // Boot 3: sees pendingBoots >= 2 -> automatically enters Safe Mode
    const boot3 = startBootHeartbeatGuard({ storage, heartbeatMs: 60_000 });
    const r3 = await boot3.ready;
    expect(r3.trippedSafeMode).toBe(true);
    expect(uiOverridesStore.safeMode()).toBe(true);
    expect(uiOverridesStore.safeModeReason()).toBe("boot_crash_guard");
    boot3.dispose();

    // Exiting Safe Mode clears boot guard counter
    await uiOverridesStore.exitSafeMode(undefined, undefined, storage);
    expect(uiOverridesStore.safeMode()).toBe(false);
    const parsedAfterExit = JSON.parse(storage.map.get(BOOT_GUARD_STORAGE_KEY) ?? "{}") as { pendingBoots?: number };
    expect(parsedAfterExit.pendingBoots).toBe(0);

    // Healthy boot that survives heartbeat resets counter to 0
    const bootHealthy = startBootHeartbeatGuard({ storage, heartbeatMs: 15 });
    await bootHealthy.ready;
    await new Promise((r) => setTimeout(r, 40));
    const parsedHealthy = JSON.parse(storage.map.get(BOOT_GUARD_STORAGE_KEY) ?? "{}") as { pendingBoots?: number };
    expect(parsedHealthy.pendingBoots).toBe(0);
    bootHealthy.dispose();
  });

  test("optimistic preview, apply, 20-version rollback, reset, and Safe Mode override suppression", async () => {
    resetUiOverridesStoreForTests();
    resetThemeStateForTests("warm-alabaster");
    const client = makeFakeClient();

    await uiOverridesStore.load(client);
    expect(uiOverridesStore.effective().accentPalette).toBe("pine");

    // Optimistic preview updates live theme immediately before save
    uiOverridesStore.preview({
      schemaVersion: 1,
      accentPalette: "ochre-ink",
      fontSize: 15,
      readingLineHeight: "relaxed",
      tableDensity: "compact",
    });
    expect(palette().primary).toBe("#8C5828");
    expect(droneFontSize()).toBe(15);
    expect(droneReadingLineHeight()).toBe("relaxed");
    expect(droneTableDensity()).toBe("compact");

    // Save 22 snapshots to verify 20-version history cap & rollback
    for (let i = 1; i <= 22; i += 1) {
      await uiOverridesStore.apply(client, {
        scope: "global",
        data: {
          schemaVersion: 1,
          themePreset: "warm-alabaster",
          accentPalette: i % 2 === 0 ? "terracotta" : "slate-sage",
          fontSize: i === 22 ? 16 : 14,
          dock: { activePreset: "pipeline-ops" },
          homeCards: [
            {
              id: `card-${i}`,
              title: `快捷分析 ${i}`,
              action: { kind: "prefill_prompt", prompt: "运行质控" },
            },
          ],
        },
        summary: `版本 #${i}`,
      });
    }

    const snap = uiOverridesStore.snapshot()!;
    expect(snap.history).toHaveLength(20);
    expect(uiOverridesStore.effective().accentPalette).toBe("terracotta");
    expect(uiOverridesStore.effective().homeCards).toHaveLength(1);
    expect(palette().primary).toBe("#A65438");

    // Entering Safe Mode completely suppresses custom accent, font, dock, and home cards
    uiOverridesStore.enterSafeMode("shift_key");
    expect(uiOverridesStore.safeMode()).toBe(true);
    expect(uiOverridesStore.effective().accentPalette).toBe("pine");
    expect(uiOverridesStore.effective().dock.activePreset).toBe("focus");
    expect(uiOverridesStore.effective().homeCards).toHaveLength(0);
    expect(droneFontSize()).toBe(14);

    // Exit Safe Mode and roll back to an earlier snapshot
    await uiOverridesStore.exitSafeMode(client);
    expect(uiOverridesStore.safeMode()).toBe(false);
    const rollbackTarget = uiOverridesStore.snapshot()!.history[0]!;
    await uiOverridesStore.rollback(client, rollbackTarget.scope, rollbackTarget.id);
    expect(client.calls).toContain(`rollback:${rollbackTarget.id}`);

    // One-click reset restores defaults
    await uiOverridesStore.reset(client, "global");
    expect(uiOverridesStore.effective().accentPalette).toBe("pine");
    expect(uiOverridesStore.effective().homeCards).toHaveLength(0);

    resetUiOverridesStoreForTests();
    resetThemeStateForTests("warm-alabaster");
  });
});
