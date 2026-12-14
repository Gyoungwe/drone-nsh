import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  UsageCategory,
  UsageCounterItem,
  UsageModelItem,
  UsageRecommendation,
  UsageStatsReport,
  UsageTokenTotals,
} from "../../client";
import { language } from "../../i18n";
import {
  CountBadge,
  EditorialModal,
  InlineBanner,
  MetaTag,
  Segmented,
  V2Button,
  type SegmentedOption,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { settingsT } from "./strings";
import {
  formatCompactTokens,
  formatUsd,
  UsageHeatmapCard,
  type HeatmapDimension,
} from "./UsageHeatmapCard";

export interface UsageStatsSectionProps {
  readonly client: DroneClient;
  readonly contentWidth?: number;
  readonly onUsageReset?: () => void;
  readonly initialSelectedDate?: string | null;
}

export type RankingFilter = "models" | "all" | UsageCategory;

interface RankedUsageEntry extends UsageCounterItem {
  readonly category: UsageCategory;
}

const UI_KEY_LABELS: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  "screen:chat": ["对话工作台", "Chat Workbench"],
  "screen:projects": ["项目空间", "Projects"],
  "screen:knowledge": ["知识与记忆", "Knowledge & Memory"],
  "screen:literature": ["文献阅读", "Literature"],
  "screen:squadron": ["编队与日程", "Squadron & Schedule"],
  "screen:settings": ["扩展与设置", "Extensions & Settings"],
  "tab:knowledge:vault": ["知识库笔记", "Knowledge Vault"],
  "tab:knowledge:memory": ["共享记忆", "Shared Memory"],
  "tab:squadron:bots": ["助手编队", "Assistant Squadron"],
  "tab:squadron:schedules": ["定时日程", "Schedules"],
  "tab:squadron:compute": ["远程算力", "Compute"],
  "tab:settings:models": ["设置 · 模型与提供商", "Settings · Models"],
  "tab:settings:skills": ["设置 · 技能与扩展", "Settings · Skills"],
  "tab:settings:integrations": ["设置 · ACP 与 MCP", "Settings · ACP & MCP"],
  "tab:settings:usage": ["设置 · 使用统计", "Settings · Usage Stats"],
  "tab:settings:general": ["设置 · 通用与任务辅助", "Settings · General"],
  "tab:settings:mobile": ["设置 · 互联与同步", "Settings · Link & Sync"],
};

export function formatUsageKeyLabel(category: UsageCategory, key: string, zh: boolean): string {
  if (category === "ui" && Object.hasOwn(UI_KEY_LABELS, key)) {
    const mapped = UI_KEY_LABELS[key];
    if (mapped) return zh ? mapped[0] : mapped[1];
  }
  return key;
}

export function formatShortTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  const d = new Date(parsed);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

function categoryBadgeLabel(cat: UsageCategory): string {
  switch (cat) {
    case "skills":
      return settingsT("usageCatSkills");
    case "mcp":
      return settingsT("usageCatMcp");
    case "connectors":
      return settingsT("usageCatConnectors");
    case "plugins":
      return settingsT("usageCatPlugins");
    case "tools":
      return settingsT("usageCatTools");
    case "ui":
      return settingsT("usageCatUi");
    default:
      return settingsT("usageCatAll");
  }
}

function categoryBarColor(cat: UsageCategory): string {
  switch (cat) {
    case "skills":
      return "#4349CC";
    case "mcp":
      return "#6972E2";
    case "connectors":
      return "#0284C7";
    case "plugins":
      return "#7C3AED";
    case "tools":
      return "#059669";
    case "ui":
      return "#525252";
  }
}

function safeNonNegInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function safeBarPct(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || value <= 0 || max <= 0) return 4;
  return Math.min(100, Math.max(4, Math.round((value / max) * 100)));
}

function cacheHitPct(totalTokens: number, cacheReadTokens: number): number {
  if (!Number.isFinite(totalTokens) || totalTokens <= 0 || !Number.isFinite(cacheReadTokens) || cacheReadTokens <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((cacheReadTokens / totalTokens) * 100));
}

const EMPTY_TOKEN_TOTALS: UsageTokenTotals = {
  totalTokens: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  requests: 0,
  costUsd: 0,
};

export function UsageStatsSection(props: UsageStatsSectionProps) {
  const isZh = () => language() === "zh";
  const report = signal<UsageStatsReport | null>(null);
  const loading = signal(true);
  const resetting = signal(false);
  const unsupported = signal(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const heatmapDimension = signal<HeatmapDimension>("tokens");
  const rankingFilter = signal<RankingFilter>("models");
  const resetModalOpen = signal(false);
  const resetScope = signal<"all" | UsageCategory>("all");

  // Monotonic sequence & mounted guard to prevent stale getUsageStats responses from overwriting resetUsageStats or unmounted state.
  let usageRequestSeq = 0;
  let isMounted = true;

  effect(() => {
    const activeClient = props.client;
    isMounted = true;
    const seq = ++usageRequestSeq;
    const fetchStats = activeClient.settings.getUsageStats;
    if (typeof fetchStats !== "function") {
      unsupported.set(true);
      report.set(null);
      loading.set(false);
      return () => {
        isMounted = false;
      };
    }

    loading.set(true);
    void fetchStats().then(
      (next) => {
        if (!isMounted || seq !== usageRequestSeq) return;
        unsupported.set(false);
        report.set(next);
        loading.set(false);
      },
      () => {
        if (!isMounted || seq !== usageRequestSeq) return;
        // Older host without settings.getUsageStats: mark unsupported once and never retry-loop
        unsupported.set(true);
        loading.set(false);
      },
    );

    return () => {
      isMounted = false;
    };
  });

  const totals = () => {
    const t = report()?.totals;
    return {
      all: safeNonNegInt(t?.all),
      skills: safeNonNegInt(t?.skills),
      mcp: safeNonNegInt(t?.mcp),
      connectors: safeNonNegInt(t?.connectors),
      plugins: safeNonNegInt(t?.plugins),
      tools: safeNonNegInt(t?.tools),
      ui: safeNonNegInt(t?.ui),
    };
  };

  const tokenTotals = (): UsageTokenTotals => report()?.tokenTotals ?? EMPTY_TOKEN_TOTALS;
  const modelItems = (): readonly UsageModelItem[] => (report()?.models ?? []).slice(0, 12);

  const maxModelTokens = (): number => {
    let max = 1;
    for (const m of modelItems()) {
      if (Number.isFinite(m.totalTokens) && m.totalTokens > max) max = m.totalTokens;
    }
    return max;
  };

  const categoryItems = (rep: UsageStatsReport | null, cat: UsageCategory): readonly UsageCounterItem[] =>
    rep?.[cat] ?? [];

  const rankingOptions = (): SegmentedOption<RankingFilter>[] => {
    const rep = report();
    const skillsLen = categoryItems(rep, "skills").length;
    const mcpLen = categoryItems(rep, "mcp").length;
    const connectorsLen = categoryItems(rep, "connectors").length;
    const pluginsLen = categoryItems(rep, "plugins").length;
    const toolsLen = categoryItems(rep, "tools").length;
    const uiLen = categoryItems(rep, "ui").length;
    const allCount = skillsLen + mcpLen + connectorsLen + pluginsLen + toolsLen + uiLen;
    return [
      { value: "models", label: settingsT("usageCatModels"), count: rep?.models?.length ?? 0, testID: "usage-cat-models" },
      { value: "all", label: settingsT("usageCatAll"), count: allCount, testID: "usage-cat-all" },
      { value: "skills", label: settingsT("usageCatSkills"), count: skillsLen, testID: "usage-cat-skills" },
      { value: "mcp", label: settingsT("usageCatMcp"), count: mcpLen, testID: "usage-cat-mcp" },
      { value: "connectors", label: settingsT("usageCatConnectors"), count: connectorsLen, testID: "usage-cat-connectors" },
      { value: "plugins", label: settingsT("usageCatPlugins"), count: pluginsLen, testID: "usage-cat-plugins" },
      { value: "tools", label: settingsT("usageCatTools"), count: toolsLen, testID: "usage-cat-tools" },
      { value: "ui", label: settingsT("usageCatUi"), count: uiLen, testID: "usage-cat-ui" },
    ];
  };

  const rankedItems = (): readonly RankedUsageEntry[] => {
    const rep = report();
    if (!rep) return [];
    const filter = rankingFilter();
    if (filter === "models") return [];
    const collect = (cat: UsageCategory, items: readonly UsageCounterItem[]): RankedUsageEntry[] =>
      items.map((item) => ({ ...item, category: cat }));

    if (filter === "all") {
      return [
        ...collect("skills", categoryItems(rep, "skills")),
        ...collect("mcp", categoryItems(rep, "mcp")),
        ...collect("connectors", categoryItems(rep, "connectors")),
        ...collect("plugins", categoryItems(rep, "plugins")),
        ...collect("tools", categoryItems(rep, "tools")),
        ...collect("ui", categoryItems(rep, "ui")),
      ]
        .sort((a, b) => {
          if (b.count !== a.count) return b.count - a.count;
          if (b.lastUsedAt !== a.lastUsedAt) return b.lastUsedAt.localeCompare(a.lastUsedAt);
          return a.key.localeCompare(b.key);
        })
        .slice(0, 12);
    }
    return collect(filter, categoryItems(rep, filter)).slice(0, 12);
  };

  const maxRankedCount = (): number => {
    let max = 1;
    for (const item of rankedItems()) {
      if (Number.isFinite(item.count) && item.count > max) max = item.count;
    }
    return max;
  };

  const recommendations = (): readonly UsageRecommendation[] => report()?.recommendations ?? [];

  const isSpecificCapabilityFilter = (): boolean => {
    const f = rankingFilter();
    return f !== "all" && f !== "models";
  };

  const openResetModal = () => {
    const current = rankingFilter();
    resetScope.set(current === "all" || current === "models" ? "all" : current);
    resetModalOpen.set(true);
  };

  const confirmReset = async () => {
    if (resetting()) return;
    const resetFn = props.client.settings.resetUsageStats;
    if (typeof resetFn !== "function") return;
    const targetCategory = resetScope();
    const seq = ++usageRequestSeq;
    resetModalOpen.set(false);
    resetting.set(true);
    notice.set(null);
    try {
      const next = await resetFn({ category: targetCategory });
      if (!isMounted || seq !== usageRequestSeq) return;
      report.set(next);
      props.onUsageReset?.();
      notice.set({ tone: "ok", text: settingsT("usageResetDoneNotice") });
    } catch (err) {
      if (!isMounted || seq !== usageRequestSeq) return;
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "清空使用统计失败", "Failed to reset usage stats"),
      });
    } finally {
      if (isMounted && seq === usageRequestSeq) {
        resetting.set(false);
      }
    }
  };

  const overviewCards = () => {
    const tt = tokenTotals();
    const cap = totals();
    const hitPct = cacheHitPct(tt.totalTokens, tt.cacheReadTokens);
    return [
      {
        dim: "tokens" as HeatmapDimension,
        testID: "usage-total-tokens",
        label: settingsT("usageMetricTokens"),
        value: formatCompactTokens(tt.totalTokens),
        subline: settingsT("usageMetricCacheHint", {
          pct: hitPct,
          input: formatCompactTokens(tt.inputTokens),
          output: formatCompactTokens(tt.outputTokens),
        }),
      },
      {
        dim: "requests" as HeatmapDimension,
        testID: "usage-total-requests",
        label: settingsT("usageMetricRequests"),
        value: safeNonNegInt(tt.requests).toLocaleString("en-US"),
        subline: "",
      },
      {
        dim: "cost" as HeatmapDimension,
        testID: "usage-total-cost",
        label: settingsT("usageMetricCost"),
        value: formatUsd(tt.costUsd),
        subline: "",
      },
      {
        dim: "skills" as HeatmapDimension,
        testID: "usage-total-all",
        label: settingsT("usageMetricCapabilities"),
        value: String(cap.all),
        subline: settingsT("usageHeatmapDaySummary", {
          skills: cap.skills,
          mcpConn: cap.mcp + cap.connectors,
          pluginTool: cap.plugins + cap.tools,
          ui: cap.ui,
        }),
      },
    ];
  };

  return (
    <View testID="settings-tab-usage" style={{ gap: 16 }}>
      {/* Top Header Bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: palette().ink }}>
            {settingsT("usageInsightsTitle")}
          </Text>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("usageInsightsPrivacyHint")}
          </Text>
        </View>
        <If when={!unsupported()}>
          <V2Button
            testID="usage-reset-btn"
            variant="ghost"
            size="xs"
            disabled={resetting() || loading() || totals().all === 0}
            onPress={openResetModal}
          >
            {settingsT("usageResetBtn")}
          </V2Button>
        </If>
      </View>

      <If when={notice() !== null}>
        <InlineBanner
          testID="settings-usage-notice"
          tone={notice()!.tone}
          title={notice()!.text}
        />
      </If>

      <If when={unsupported()}>
        <View
          testID="usage-unsupported-hint"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 18,
          }}
        >
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("usageUnavailableHint")}
          </Text>
        </View>
      </If>

      <If when={!unsupported()}>
        {/* 1. Unified 53-Week Daily Usage Heatmap Card (Token / Requests / Cost + Skills / MCP / Plugins / UI) */}
        <UsageHeatmapCard
          heatmap={report()?.heatmap ?? []}
          dimension={heatmapDimension()}
          onDimensionChange={(next) => heatmapDimension.set(next)}
          initialSelectedDate={props.initialSelectedDate}
          availableWidth={props.contentWidth}
        />

        {/* 2. 4-Metric Overview Strip (Tokens, Requests, Cost, Capabilities) */}
        <View
          testID="usage-metrics-strip"
          style={{
            flexDirection: "row",
            alignItems: "stretch",
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            overflow: "hidden",
          }}
        >
          <Each of={overviewCards()} key={(m) => m.testID}>
            {(m, idx) => {
              const isSelected = () =>
                m().dim === "skills"
                  ? heatmapDimension() === "skills" ||
                    heatmapDimension() === "mcp_connectors" ||
                    heatmapDimension() === "plugins_tools" ||
                    heatmapDimension() === "ui"
                  : heatmapDimension() === m().dim;
              return (
                <Button
                  testID={`usage-metric-btn-${m().dim}`}
                  onPress={() => heatmapDimension.set(m().dim)}
                  style={{
                    flex: m().subline ? 1.45 : 0.8,
                    paddingHorizontal: 12,
                    paddingVertical: 12,
                    gap: 4,
                    borderLeftWidth: idx() === 0 ? 0 : 1,
                    borderLeftColor: palette().border,
                    backgroundColor: isSelected() ? "#F5F6FF" : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: isSelected() ? "600" : "400",
                      color: isSelected() ? "#4349CC" : palette().inkSubtle,
                      numberOfLines: 1,
                    }}
                  >
                    {m().label}
                  </Text>
                  <Text
                    testID={m().testID}
                    style={{
                      fontSize: 20,
                      fontWeight: "700",
                      color: isSelected() ? "#312E81" : palette().ink,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {m().value}
                  </Text>
                  <If when={Boolean(m().subline)}>
                    <Text
                      testID={`${m().testID}-subline`}
                      style={{
                        fontSize: 10,
                        lineHeight: 14,
                        color: palette().inkSubtle,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {m().subline}
                    </Text>
                  </If>
                </Button>
              );
            }}
          </Each>
        </View>

        {/* 3. Models & 6-Category Leaderboard */}
        <View
          testID="usage-ranking-card"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 18,
            gap: 14,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("usageRankingTitle")}
            </Text>
            <Segmented<RankingFilter>
              testID="usage-category-tabs"
              size="sm"
              label={settingsT("usageCatAria")}
              value={rankingFilter()}
              options={rankingOptions()}
              onChange={(next) => rankingFilter.set(next)}
            />
          </View>

          {/* View A: Model Usage Leaderboard */}
          <If when={rankingFilter() === "models"}>
            <View testID="usage-models-list" style={{ gap: 11 }}>
              <If when={modelItems().length === 0}>
                <Text testID="usage-models-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
                  {settingsT("usageModelsEmpty")}
                </Text>
              </If>

              <Each of={modelItems()} key={(m) => m.key}>
                {(m) => {
                  const pct = () => safeBarPct(m().totalTokens, maxModelTokens());
                  const hitPct = () => cacheHitPct(m().totalTokens, m().cacheReadTokens);
                  const timeStr = () => formatShortTimestamp(m().lastUsedAt);
                  return (
                    <View testID={`usage-model-row-${m().key}`} style={{ gap: 5 }}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <View
                          testID={`usage-model-left-${m().key}`}
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 7,
                            minWidth: 0,
                            overflow: "hidden",
                          }}
                        >
                          <Text
                            testID={`usage-model-name-${m().key}`}
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              fontFamily: "monospace",
                              color: palette().ink,
                              flexShrink: 1,
                              minWidth: 0,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {m().key}
                          </Text>
                          <If when={hitPct() > 0}>
                            <MetaTag testID={`usage-model-cache-${m().key}`} tone="accent">
                              {settingsT("usageModelCacheBadge", { pct: hitPct() })}
                            </MetaTag>
                          </If>
                        </View>

                        <View
                          testID={`usage-model-metrics-${m().key}`}
                          style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 0 }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {settingsT("usageModelRequests", {
                              count: safeNonNegInt(m().requests).toLocaleString("en-US"),
                            })}
                          </Text>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "600",
                              color: "#4349CC",
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              minWidth: 50,
                              textAlign: "right",
                            }}
                          >
                            {formatUsd(m().costUsd)}
                          </Text>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              color: palette().ink,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              minWidth: 74,
                              textAlign: "right",
                            }}
                          >
                            {`${formatCompactTokens(m().totalTokens)} token`}
                          </Text>
                          <If when={Boolean(timeStr())}>
                            <Text
                              style={{
                                fontSize: 10,
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {timeStr()}
                            </Text>
                          </If>
                        </View>
                      </View>

                      <View
                        style={{
                          height: 5,
                          borderRadius: 3,
                          backgroundColor: "#EFF1F6",
                          overflow: "hidden",
                        }}
                      >
                        <View
                          style={{
                            height: 5,
                            width: `${pct()}%`,
                            borderRadius: 3,
                            backgroundColor: "#4349CC",
                          }}
                        />
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>

          {/* View B: 6-Category Capability Leaderboard */}
          <If when={rankingFilter() !== "models"}>
            <View testID="usage-bars-list" style={{ gap: 10 }}>
              <If when={rankedItems().length === 0}>
                <Text testID="usage-items-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
                  {settingsT("usageItemsEmpty")}
                </Text>
              </If>

              <Each of={rankedItems()} key={(item) => `${item.category}:${item.key}`}>
                {(item) => {
                  const pct = () => safeBarPct(item().count, maxRankedCount());
                  const label = () => formatUsageKeyLabel(item().category, item().key, isZh());
                  const timeStr = () => formatShortTimestamp(item().lastUsedAt);
                  return (
                    <View testID={`usage-bar-row-${item().key}`} style={{ gap: 5 }}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 7,
                            minWidth: 0,
                            overflow: "hidden",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              color: palette().ink,
                              flexShrink: 1,
                              minWidth: 0,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {label()}
                          </Text>
                          <MetaTag>{categoryBadgeLabel(item().category)}</MetaTag>
                          <If when={label() !== item().key}>
                            <Text
                              style={{
                                fontSize: 10,
                                fontFamily: "monospace",
                                color: palette().inkSubtle,
                                flexShrink: 1,
                                minWidth: 0,
                                numberOfLines: 1,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {item().key}
                            </Text>
                          </If>
                        </View>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 0 }}>
                          <If when={Boolean(timeStr())}>
                            <Text
                              style={{
                                fontSize: 10,
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {timeStr()}
                            </Text>
                          </If>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "600",
                              color: palette().ink,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              minWidth: 42,
                              textAlign: "right",
                            }}
                          >
                            {settingsT("skillUsageCount", { count: item().count })}
                          </Text>
                        </View>
                      </View>

                      <View
                        style={{
                          height: 5,
                          borderRadius: 3,
                          backgroundColor: "#EFF1F6",
                          overflow: "hidden",
                        }}
                      >
                        <View
                          style={{
                            height: 5,
                            width: `${pct()}%`,
                            borderRadius: 3,
                            backgroundColor: categoryBarColor(item().category),
                          }}
                        />
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>

        {/* 4. Automatic Optimization & Pruning Suggestions */}
        <View
          testID="usage-recommendations-section"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 18,
            gap: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("usageRecommendationsTitle")}
            </Text>
            <CountBadge count={recommendations().length} />
          </View>

          <If when={recommendations().length === 0}>
            <Text testID="usage-rec-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
              {settingsT("usageRecEmpty")}
            </Text>
          </If>

          <Each of={recommendations()} key={(r) => `${r.kind}:${r.category}:${r.key}`}>
            {(rec, idx) => {
              const isPromote = () => rec().kind === "promote";
              return (
                <View
                  testID={`usage-rec-${rec().kind}-${rec().key}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingTop: idx() === 0 ? 0 : 8,
                    borderTopWidth: idx() === 0 ? 0 : 1,
                    borderTopColor: palette().border,
                  }}
                >
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      borderRadius: RADIUS.pill,
                      backgroundColor: isPromote() ? palette().okSurface : palette().warnSurface,
                      flexShrink: 0,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: "600",
                        color: isPromote() ? palette().ok : palette().warn,
                      }}
                    >
                      {isPromote()
                        ? settingsT("usageRecPromoteBadge")
                        : settingsT("usageRecRetireBadge")}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: palette().ink,
                      flexShrink: 1,
                      minWidth: 0,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {formatUsageKeyLabel(rec().category, rec().key, isZh())}
                  </Text>
                  <MetaTag>{categoryBadgeLabel(rec().category)}</MetaTag>
                  <Text
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 11,
                      color: palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {rec().reason}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>
      </If>

      {/* Secondary Confirmation Modal for Reset */}
      <EditorialModal
        open={resetModalOpen()}
        onClose={() => resetModalOpen.set(false)}
        title={settingsT("usageResetConfirmTitle")}
        subtitle={settingsT("usageResetConfirmDesc")}
        tone="danger"
        size="sm"
        testID="usage-reset-confirm-modal"
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
            <V2Button
              testID="usage-reset-cancel-btn"
              variant="ghost"
              size="sm"
              onPress={() => resetModalOpen.set(false)}
            >
              {settingsT("cancelButton")}
            </V2Button>
            <V2Button
              testID="usage-reset-confirm-btn"
              variant="destructive"
              size="sm"
              disabled={resetting()}
              onPress={() => void confirmReset()}
            >
              {settingsT("usageResetConfirmAction")}
            </V2Button>
          </View>
        }
      >
        <If when={isSpecificCapabilityFilter()}>
          <Segmented<"all" | UsageCategory>
            testID="usage-reset-scope-seg"
            size="sm"
            label={settingsT("usageResetBtn")}
            value={resetScope()}
            options={[
              {
                value: "all",
                label: settingsT("usageResetScopeAll"),
                testID: "usage-reset-scope-all",
              },
              {
                value: rankingFilter() as UsageCategory,
                label: settingsT("usageResetScopeCurrent", {
                  category: categoryBadgeLabel(rankingFilter() as UsageCategory),
                }),
                testID: "usage-reset-scope-current",
              },
            ]}
            onChange={(next) => resetScope.set(next)}
          />
        </If>
      </EditorialModal>
    </View>
  );
}
