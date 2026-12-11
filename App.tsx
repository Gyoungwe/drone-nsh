import { mount, Scroll, signal, Text, View } from "nsh";
import { createMockFixtureDriver, type DroneEvent } from "./src/client";
import { language, setLanguage, t } from "./src/i18n";
import {
  HorizonStreamBar,
  MeadowLine,
  RollingNumber,
  SlidingIndicator,
} from "./src/motion";
import {
  ActionChip,
  ContextMenu,
  CountBadge,
  EditorialModal,
  EditorialSheet,
  FilterPillGroup,
  Fold,
  InlineBanner,
  MetaTag,
  PopoverCard,
  Segmented,
  Select,
  StatusChip,
  Switch,
  UnderlineTabs,
  V2Button,
} from "./src/primitives";
import {
  applyDroneTheme,
  INSECT_COLORS,
  palette,
  RADIUS,
  resolvedColorScheme,
  setThemeMode,
  themeMode,
  type ThemeMode,
} from "./src/theme";

applyDroneTheme();

type ShowcaseTab = "primitives" | "motion" | "stream";

function App() {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 15 });
  const activeTab = signal<ShowcaseTab>("primitives");
  const modalOpen = signal(false);
  const sheetOpen = signal(false);
  const autoCompact = signal(true);
  const selectedModel = signal("claude-opus-4-6");
  const activeFilters = signal<string[]>(["scRNA-seq"]);
  const tokenCount = signal(42_680);
  const indicatorIndex = signal(0);
  const streamText = signal("等待触发单细胞多组学流式演示…");
  const streamPhase = signal<"idle" | "running" | "done">("idle");
  const streamProgress = signal(0);

  client.events.subscribe((ev: DroneEvent) => {
    if (ev.type === "stream_delta") {
      streamText.update((prev) => (streamPhase() === "running" ? prev + ev.delta : ev.delta));
      if (ev.done) {
        streamPhase.set("done");
        streamProgress.set(1);
      }
    } else if (ev.type === "tool_stage") {
      streamPhase.set(ev.phase === "done" ? "done" : "running");
      if (ev.progress !== undefined) streamProgress.set(ev.progress);
    }
  });

  const toggleFilter = (id: string) => {
    activeFilters.update((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    );
  };

  const triggerBioStream = () => {
    streamText.set("");
    streamPhase.set("running");
    streamProgress.set(0.25);
    tokenCount.update((n) => n + 540);
    void client.sessions.send("sess-lung-gut-01", "肺肠轴 IL17A+ 亚群拟批量验证");
  };

  return (
    <View
      testID="drone-foundation-root"
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        padding: 20,
        gap: 16,
      }}
    >
      {/* Editorial Top Header */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          paddingBottom: 12,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={{ fontSize: 20, fontWeight: "600", color: palette().ink }}>
              {t("showcase.title")}
            </Text>
            <StatusChip tone={streamPhase() === "running" ? "working" : "ok"} testID="header-status">
              {streamPhase() === "running" ? t("chat.streaming") : t("common.connected")}
            </StatusChip>
          </View>
          <Text style={{ fontSize: 12, color: palette().inkMuted }}>{t("showcase.subtitle")}</Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Segmented<ThemeMode>
            label={t("settings.theme")}
            size="sm"
            testID="theme-switcher"
            value={themeMode()}
            onChange={(mode) => setThemeMode(mode)}
            options={[
              { value: "light", label: t("settings.theme.light") },
              { value: "dark", label: t("settings.theme.dark") },
              { value: "system", label: t("settings.theme.system") },
            ]}
          />
          <Segmented<"zh" | "en">
            label={t("settings.language")}
            size="sm"
            testID="lang-switcher"
            value={language()}
            onChange={(lang) => setLanguage(lang)}
            options={[
              { value: "zh", label: "中文" },
              { value: "en", label: "EN" },
            ]}
          />
        </View>
      </View>

      {/* Page-level 1px Underline Navigation */}
      <UnderlineTabs<ShowcaseTab>
        ariaLabel="Foundation sections"
        testID="showcase-tabs"
        value={activeTab()}
        onChange={(next) => activeTab.set(next)}
        tabs={[
          { id: "primitives", label: t("showcase.tab.primitives"), count: 12 },
          { id: "motion", label: t("showcase.tab.motion"), count: 4 },
          { id: "stream", label: t("showcase.tab.stream") },
        ]}
      />

      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 16, paddingBottom: 24 }}>
          {/* TAB 1: 12 Shared V2 Primitives */}
          <If when={activeTab() === "primitives"}>
            <View testID="panel-primitives" style={{ gap: 16 }}>
              <InlineBanner
                tone="info"
                title={`Quiet Monochrome v2 (${resolvedColorScheme()})`}
                testID="demo-banner"
              >
                {t("app.tagline")}
              </InlineBanner>

              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <V2Button
                  variant="primary"
                  size="md"
                  testID="btn-open-modal"
                  onPress={() => modalOpen.set(true)}
                >
                  {t("showcase.openModal")}
                </V2Button>
                <V2Button
                  variant="secondary"
                  size="md"
                  testID="btn-open-sheet"
                  onPress={() => sheetOpen.set(true)}
                >
                  {t("showcase.openSheet")}
                </V2Button>
                <V2Button variant="ghost" size="sm">
                  {t("common.cancel")}
                </V2Button>
                <V2Button variant="destructive" size="sm">
                  {t("chat.permission.deny")}
                </V2Button>
                <V2Button variant="link" size="sm">
                  {t("literature.preview")}
                </V2Button>
                <V2Button variant="secondary" size="touch" testID="btn-touch">
                  44pt Touch
                </V2Button>
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                <Switch
                  checked={autoCompact()}
                  onCheckedChange={(v) => autoCompact.set(v)}
                  label={t("chat.contextUsage")}
                  testID="demo-switch"
                />
                <Select
                  label="Model"
                  size="sm"
                  value={selectedModel()}
                  onChange={(v) => selectedModel.set(v)}
                  testID="demo-select"
                  options={[
                    { value: "claude-opus-4-6", label: "Claude Opus 4.6" },
                    { value: "gemini-3.5-pro", label: "Gemini 3.5 Pro" },
                    { value: "deepseek-r1", label: "DeepSeek R1" },
                  ]}
                />
                <PopoverCard
                  testID="demo-popover"
                  trigger={<ActionChip label="Popover" caret={true} />}
                >
                  <Text style={{ fontSize: 12, color: palette().ink }}>
                    Top-Layer anchored popover (10px radius)
                  </Text>
                </PopoverCard>
                <ContextMenu
                  testID="demo-context-menu"
                  trigger={<ActionChip label="ContextMenu" />}
                  groups={[
                    [
                      { id: "copy", label: t("chat.copy"), onSelect: () => undefined },
                      { id: "retry", label: t("chat.retry"), onSelect: () => undefined },
                    ],
                  ]}
                />
              </View>

              <FilterPillGroup
                ariaLabel="Bioinformatics tags"
                testID="demo-filter-pills"
                mode="multi"
                onToggle={toggleFilter}
                items={[
                  { id: "scRNA-seq", label: "scRNA-seq", count: 12, active: activeFilters().includes("scRNA-seq") },
                  { id: "scVI", label: "scVI", count: 4, active: activeFilters().includes("scVI") },
                  { id: "Slurm", label: "Slurm", count: 2, active: activeFilters().includes("Slurm") },
                ]}
              />

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <MetaTag>n_latent=30</MetaTag>
                <MetaTag tone="accent">iLISI 2.34</MetaTag>
                <MetaTag tone="warn">FDR 0.01</MetaTag>
                <CountBadge count={18} />
                <CountBadge count={2} tone="warn" />
                <StatusChip tone="ok">{t("literature.verified")}</StatusChip>
                <StatusChip tone="warn">{t("ops.status.blocked")}</StatusChip>
              </View>

              <Fold summary="5 昆虫编队色板 / Insect Squadron" defaultOpen={true} testID="demo-fold">
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Each of={Object.entries(INSECT_COLORS)} key={([id]) => id}>
                    {(entry) => (
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: RADIUS.tag,
                          borderWidth: 1,
                          borderColor: palette().border,
                          backgroundColor: palette().surface,
                        }}
                      >
                        <View
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: RADIUS.pill,
                            backgroundColor: entry()[1].fill,
                            borderWidth: 1,
                            borderColor: entry()[1].stroke,
                          }}
                        />
                        <Text style={{ fontSize: 11, color: palette().ink }}>
                          {language() === "zh" ? entry()[1].labelZh : entry()[1].labelEn}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </Fold>
            </View>
          </If>

          {/* TAB 2: 120fps UI-Thread Motion Primitives */}
          <If when={activeTab() === "motion"}>
            <View testID="panel-motion" style={{ gap: 18 }}>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                  HorizonStreamBar (2px luminous stream)
                </Text>
                <HorizonStreamBar active={true} testID="demo-stream-indeterminate" />
                <HorizonStreamBar active={true} progress={0.68} testID="demo-stream-determinate" />
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <RollingNumber
                  value={tokenCount()}
                  suffix=" tok"
                  fontSize={16}
                  color={palette().ink}
                  testID="demo-rolling-number"
                />
                <V2Button
                  variant="secondary"
                  size="sm"
                  testID="btn-inc-tokens"
                  onPress={() => tokenCount.update((n) => n + 1280)}
                >
                  {t("showcase.incrementTokens")}
                </V2Button>
              </View>

              <View style={{ gap: 8 }}>
                <View style={{ position: "relative", flexDirection: "row", gap: 16, paddingBottom: 6 }}>
                  <V2Button variant="ghost" size="xs" onPress={() => indicatorIndex.set(0)}>
                    Editorial
                  </V2Button>
                  <V2Button variant="ghost" size="xs" onPress={() => indicatorIndex.set(1)}>
                    Growth
                  </V2Button>
                  <SlidingIndicator
                    x={indicatorIndex() * 82}
                    width={64}
                    color={palette().ink}
                    testID="demo-sliding-indicator"
                  />
                </View>
              </View>

              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  MeadowLine (static 1px botanical horizon, opacity 0.55)
                </Text>
                <MeadowLine height={64} opacity={0.55} testID="demo-meadow-line" />
              </View>
            </View>
          </If>

          {/* TAB 3: Live MockFixtureDriver Stream */}
          <If when={activeTab() === "stream"}>
            <View
              testID="panel-stream"
              style={{
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                padding: 16,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>
                  MockFixtureDriver · 肺肠轴多组学流式卡片
                </Text>
                <V2Button
                  variant="primary"
                  size="sm"
                  testID="btn-trigger-stream"
                  onPress={triggerBioStream}
                >
                  {t("showcase.triggerStream")}
                </V2Button>
              </View>
              <HorizonStreamBar
                active={streamPhase() === "running"}
                progress={streamPhase() === "done" ? 1 : undefined}
              />
              <Text testID="stream-output" style={{ fontSize: 13, color: palette().ink }}>
                {streamText()}
              </Text>
            </View>
          </If>
        </View>
      </Scroll>

      {/* Top-Layer Modal & Sheet */}
      <EditorialModal
        open={modalOpen()}
        title={t("chat.permission.title")}
        subtitle="sbatch_submit · scvi_lung_gut_v3.sbatch"
        badgeText="High Risk"
        testID="demo-modal"
        onClose={() => modalOpen.set(false)}
        actions={[
          { id: "cancel", label: t("common.cancel"), variant: "ghost", onPress: () => modalOpen.set(false) },
          { id: "ok", label: t("chat.permission.once"), variant: "primary", onPress: () => modalOpen.set(false) },
        ]}
      >
        <Text style={{ fontSize: 13, color: palette().inkMuted }}>
          提交 4×A100 GPU 作业至 Slurm 集群队列，预计耗时 38 分钟。
        </Text>
      </EditorialModal>

      <EditorialSheet
        open={sheetOpen()}
        title={t("settings.title")}
        side="right"
        testID="demo-sheet"
        onClose={() => sheetOpen.set(false)}
      >
        <View style={{ gap: 12 }}>
          <Text style={{ fontSize: 13, color: palette().inkMuted }}>
            {t("settings.appearance")} · {resolvedColorScheme()} / {language()}
          </Text>
          <V2Button variant="secondary" size="sm" onPress={() => sheetOpen.set(false)}>
            {t("settings.close")}
          </V2Button>
        </View>
      </EditorialSheet>
    </View>
  );
}

mount(App);
