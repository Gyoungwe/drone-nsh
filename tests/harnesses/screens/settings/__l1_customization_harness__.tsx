import { host, mount, signal, View } from "nsh";
import { SafeModeBanner } from "../../../../src/app/SafeModeBanner";
import {
  DEFAULT_UI_OVERRIDES,
  resetUiOverridesStoreForTests,
  uiOverridesStore,
} from "../../../../src/app/ui-overrides-store";
import type {
  DroneClient,
  HomeShortcutCard,
  UiAccentPalette,
  UiOverridesHistoryEntry,
  UiOverridesSnapshot,
  UiOverridesV1,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { InsetScrollArea } from "../../../../src/primitives";
import { ToastHost } from "../../../../src/primitives/ToastHost";
import { HomeScreen } from "../../../../src/screens/home/HomeScreen";
import {
  WorkbenchHistoryPart,
  WorkbenchHomeCardsPart,
} from "../../../../src/screens/settings/WorkbenchCustomizeParts";
import { SettingsSectionCard } from "../../../../src/screens/settings/SettingsSectionCard";
import { V2Button } from "../../../../src/primitives";
import { SPACE } from "../../../../src/theme";
import { WorkbenchCustomizeCard } from "../../../../src/screens/settings/WorkbenchCustomizeCard";
import { WorkbenchShell, type ShellRoute } from "../../../../src/screens/shell";
import {
  applyDroneAccentPalette,
  applyDroneTheme,
  palette,
  setDroneThemePreset,
  type DroneThemePreset,
} from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();

const SAMPLE_HOME_CARDS: readonly HomeShortcutCard[] = [
  {
    id: "rnaseq-qc",
    title: "RNA-seq 质控核查",
    subtitle: "检查 FastQC、比对率与批次效应汇总",
    icon: "sliders",
    action: { kind: "prefill_prompt", prompt: "请对当前样本运行 RNA-seq 质控并汇总 FastQC 与比对率。" },
  },
  {
    id: "citation-audit",
    title: "论文引文核验",
    subtitle: "交叉核对 DOI、年份与主张依据",
    icon: "book-open",
    action: { kind: "run_skill", skillSlug: "citation-checker" },
  },
  {
    id: "open-literature",
    title: "打开文献书架",
    subtitle: "继续双语论文批注与精读",
    icon: "bookmark",
    action: { kind: "open_route", route: "literature" },
  },
];

const SAMPLE_HISTORY: readonly UiOverridesHistoryEntry[] = [
  { id: "snap-3", scope: "global", timestamp: "2026-12-30T00:35:00.000Z", summary: "切换科研布局预设：pipeline-ops" },
  { id: "snap-2", scope: "global", timestamp: "2026-12-30T00:22:00.000Z", summary: "切换强调色板：terracotta" },
  { id: "snap-1", scope: "global", timestamp: "2026-12-30T00:10:00.000Z", summary: "添加 3 张首页科研快捷卡" },
];

function createL1MockClient(opts: {
  initialGlobal?: UiOverridesV1 | null;
  safeMode?: boolean;
  history?: readonly UiOverridesHistoryEntry[];
}): DroneClient {
  const base = createMockFixtureDriver();
  let globalData: UiOverridesV1 | null = opts.initialGlobal ?? null;
  const history: UiOverridesHistoryEntry[] = [...(opts.history ?? SAMPLE_HISTORY)];

  const snapshot = (): UiOverridesSnapshot => ({
    effective: {
      ...DEFAULT_UI_OVERRIDES,
      ...(globalData?.themePreset ? { themePreset: globalData.themePreset } : {}),
      ...(globalData?.accentPalette ? { accentPalette: globalData.accentPalette } : {}),
      ...(globalData?.fontSize ? { fontSize: globalData.fontSize } : {}),
      ...(globalData?.readingLineHeight ? { readingLineHeight: globalData.readingLineHeight } : {}),
      ...(globalData?.tableDensity ? { tableDensity: globalData.tableDensity } : {}),
      sidebar: {
        hiddenRoutes: globalData?.sidebar?.hiddenRoutes ?? [],
        routeOrder: (globalData?.sidebar?.routeOrder as UiOverridesSnapshot["effective"]["sidebar"]["routeOrder"]) ?? DEFAULT_UI_OVERRIDES.sidebar.routeOrder,
      },
      inspector: {
        hiddenTabs: globalData?.inspector?.hiddenTabs ?? [],
        overviewSectionOrder: DEFAULT_UI_OVERRIDES.inspector.overviewSectionOrder,
        defaultCollapsedSections: [],
      },
      dock: {
        activePreset: globalData?.dock?.activePreset ?? "focus",
        customPresets: [],
      },
      homeCards: globalData?.homeCards ?? [],
    },
    global: globalData,
    project: null,
    status: opts.safeMode ? "safe_mode" : globalData ? "ok" : "default",
    history,
    clampWarnings: [],
    safeMode: Boolean(opts.safeMode),
    projectTrusted: true,
    projectCwd: "/research/lung-gut-atlas",
  });

  return Object.assign(base, {
    uiOverrides: {
      get: async () => snapshot(),
      save: async (params: { data: UiOverridesV1; summary?: string; scope: "global" | "project" }) => {
        globalData = params.data;
        history.unshift({
          id: `snap-${Date.now()}`,
          scope: params.scope,
          timestamp: new Date().toISOString(),
          summary: params.summary ?? "更新工作台定制",
        });
        return snapshot();
      },
      reset: async () => {
        globalData = null;
        return snapshot();
      },
      rollback: async () => {
        globalData = { schemaVersion: 1, accentPalette: "pine", fontSize: 14, dock: { activePreset: "focus" }, homeCards: [] };
        return snapshot();
      },
      safeModeStatus: async () => ({ active: Boolean(opts.safeMode), reason: opts.safeMode ? ("shift_key" as const) : ("none" as const) }),
    },
  });
}

function L1CustomizationHarness() {
  const params = (host.params ?? {}) as {
    mode?: "settings" | "settings-history" | "workbench" | "home-cards" | "home-empty" | "safe-mode";
    theme?: DroneThemePreset;
    accent?: UiAccentPalette;
    dockPreset?: "focus" | "paper-reading" | "pipeline-ops" | "lab-studio";
    safeMode?: boolean;
  };

  setLanguage("zh");
  resetUiOverridesStoreForTests();
  const theme: DroneThemePreset = params.theme ?? "warm-alabaster";
  setDroneThemePreset(theme, { persist: false });

  const initialCards = params.mode === "home-cards" || params.mode === "settings" || params.mode === "settings-history" ? SAMPLE_HOME_CARDS : [];
  const initialAccent: UiAccentPalette = params.accent ?? (theme === "light-glass" ? "terracotta" : "ochre-ink");
  const initialDock = params.dockPreset ?? "pipeline-ops";
  const inSafeMode = Boolean(params.safeMode || params.mode === "safe-mode");

  const client = createL1MockClient({
    safeMode: inSafeMode,
    initialGlobal: {
      schemaVersion: 1,
      themePreset: theme,
      accentPalette: initialAccent,
      fontSize: 14,
      readingLineHeight: "standard",
      tableDensity: "normal",
      sidebar: { hiddenRoutes: ["slides"], routeOrder: ["home", "literature", "knowledge", "projects", "squadron", "resources", "slides"] },
      inspector: { hiddenTabs: ["compute"] },
      dock: { activePreset: initialDock },
      homeCards: initialCards,
    },
  });

  if (inSafeMode) {
    uiOverridesStore.enterSafeMode("boot_crash_guard");
    void uiOverridesStore.load(client).then(() => {
      setDroneThemePreset(theme, { persist: false });
    });
  } else {
    void uiOverridesStore.load(client).then(() => {
      applyDroneAccentPalette(initialAccent);
      if (params.mode === "workbench") uiOverridesStore.requestDockPreset(initialDock);
    });
  }

  const route = signal<ShellRoute>(params.mode === "settings" ? "settings" : "home");

  if (params.mode === "settings-history") {
    return (
      <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas, padding: 20 }}>
        <View style={{ maxWidth: 920, width: "100%", alignSelf: "center" }}>
          <SettingsSectionCard
            testID="l1-history-preview-card"
            title="首页快捷卡与版本历史（20 版回滚）"
            subtitle="随时增删排序首页科研快捷卡，或一键回滚到最近 20 个已封印配置快照。"
          >
            <WorkbenchHomeCardsPart cards={SAMPLE_HOME_CARDS} onChangeCards={() => {}} />
            <WorkbenchHistoryPart history={SAMPLE_HISTORY} onRollback={() => {}} />
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: SPACE.sm, paddingTop: SPACE.xs }}>
              <V2Button testID="preview-reset-btn" variant="secondary" size="sm" onPress={() => {}}>
                一键恢复默认
              </V2Button>
              <V2Button testID="preview-safemode-btn" variant="ghost" size="sm" onPress={() => {}}>
                以安全模式重启
              </V2Button>
            </View>
          </SettingsSectionCard>
        </View>
      </View>
    );
  }

  if (params.mode === "settings") {
    return (
      <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
        <InsetScrollArea testID="l1-settings-scroll" contentStyle={{ padding: 20, maxWidth: 960, width: "100%", alignSelf: "center" }}>
          <WorkbenchCustomizeCard client={client} activeProjectCwd="/research/lung-gut-atlas" />
        </InsetScrollArea>
        <ToastHost />
      </View>
    );
  }

  if (params.mode === "home-cards" || params.mode === "home-empty") {
    return (
      <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
        <HomeScreen
          client={client}
          selectedBot="bee"
          onSelectBot={() => {}}
          models={[{ id: "claude-sonnet", label: "Claude Sonnet", provider: "anthropic", contextWindow: 200_000, enabled: true }]}
          selectedModelId="claude-sonnet"
          onSelectModel={() => {}}
          onSubmitPrompt={() => {}}
          recentSessions={[
            { id: "s1", title: "单细胞转录组差异基因与通路富集分析", cwd: "/research/lung-gut-atlas", botId: "bee", messageCount: 14, updatedAt: Date.now(), running: true },
          ]}
          pendingProposalsCount={2}
          onOpenSession={() => {}}
          onOpenKnowledge={() => route.set("knowledge")}
          onOpenLiterature={() => route.set("literature")}
          onNavigateRoute={(r) => route.set(r)}
          now={new Date(2026, 11, 30, 9, 30, 0)}
          stageWidth={960}
        />
        <ToastHost />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
      <SafeModeBanner client={client} activeProjectCwd="/research/lung-gut-atlas" />
      <WorkbenchShell
        route={route()}
        onRouteChange={(r) => route.set(r)}
        sessions={[
          { id: "s1", title: "单细胞转录组差异基因与通路富集分析", cwd: "/research/lung-gut-atlas", botId: "bee", messageCount: 14, updatedAt: Date.now(), running: true },
          { id: "s2", title: "Nature Biotechnology 引文一致性核查", cwd: "/research/lung-gut-atlas", botId: "dragonfly", messageCount: 6, updatedAt: Date.now() - 3600_000, running: false },
        ]}
        activeSessionId="s1"
        workspaceFiles={[
          { name: "counts_matrix.tsv", path: "/research/lung-gut-atlas/counts_matrix.tsv", kind: "file" },
          { name: "deseq2_pipeline.R", path: "/research/lung-gut-atlas/deseq2_pipeline.R", kind: "file" },
        ]}
        workspacePath="/research/lung-gut-atlas"
        onNewSession={() => {}}
        onSelectSession={() => route.set("conversation")}
        onArchiveSession={() => {}}
        defaultInspectorOpen={params.mode === "workbench"}
        client={client}
      >
        <HomeScreen
          client={client}
          selectedBot="bee"
          onSelectBot={() => {}}
          models={[{ id: "claude-sonnet", label: "Claude Sonnet", provider: "anthropic", contextWindow: 200_000, enabled: true }]}
          selectedModelId="claude-sonnet"
          onSelectModel={() => {}}
          onSubmitPrompt={() => {}}
          recentSessions={[
            { id: "s1", title: "单细胞转录组差异基因与通路富集分析", cwd: "/research/lung-gut-atlas", botId: "bee", messageCount: 14, updatedAt: Date.now(), running: true },
          ]}
          pendingProposalsCount={2}
          onOpenSession={() => route.set("conversation")}
          onOpenKnowledge={() => route.set("knowledge")}
          onOpenLiterature={() => route.set("literature")}
          onNavigateRoute={(r) => route.set(r)}
          now={new Date(2026, 11, 30, 9, 30, 0)}
          stageWidth={params.dockPreset === "lab-studio" ? 560 : 860}
        />
      </WorkbenchShell>
      <ToastHost />
    </View>
  );
}

mount(L1CustomizationHarness);
