import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  UsageCategory,
  UsageCounterItem,
  UsageRecommendation,
  UsageStatsReport,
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
import { UsageHeatmapCard, type HeatmapDimension } from "./UsageHeatmapCard";

export interface UsageStatsSectionProps {
  readonly client: DroneClient;
  readonly onUsageReset?: () => void;
  readonly initialSelectedDate?: string | null;
}

export type RankingFilter = "all" | UsageCategory;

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
  if (category === "ui") {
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

export function UsageStatsSection(props: UsageStatsSectionProps) {
  const isZh = () => language() === "zh";
  const report = signal<UsageStatsReport | null>(null);
  const loading = signal(true);
  const resetting = signal(false);
  const unsupported = signal(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const heatmapDimension = signal<HeatmapDimension>("all");
  const rankingFilter = signal<RankingFilter>("all");
  const resetModalOpen = signal(false);
  const resetScope = signal<"all" | UsageCategory>("all");

  const loadStats = async () => {
    const fetchStats = props.client.settings.getUsageStats;
    if (typeof fetchStats !== "function") {
      unsupported.set(true);
      report.set(null);
      loading.set(false);
      return;
    }
    loading.set(true);
    try {
      const next = await fetchStats();
      unsupported.set(false);
      report.set(next);
    } catch {
      unsupported.set(true);
    } finally {
      loading.set(false);
    }
  };

  effect(() => {
    const _client = props.client;
    void loadStats();
  });

  const totals = () =>
    report()?.totals ?? {
      all: 0,
      skills: 0,
      mcp: 0,
      connectors: 0,
      plugins: 0,
      tools: 0,
      ui: 0,
    };

  const rankingOptions = (): SegmentedOption<RankingFilter>[] => {
    const rep = report();
    const allCount = rep
      ? rep.skills.length +
        rep.mcp.length +
        rep.connectors.length +
        rep.plugins.length +
        rep.tools.length +
        rep.ui.length
      : 0;
    return [
      { value: "all", label: settingsT("usageCatAll"), count: allCount, testID: "usage-cat-all" },
      { value: "skills", label: settingsT("usageCatSkills"), count: rep?.skills.length ?? 0, testID: "usage-cat-skills" },
      { value: "mcp", label: settingsT("usageCatMcp"), count: rep?.mcp.length ?? 0, testID: "usage-cat-mcp" },
      { value: "connectors", label: settingsT("usageCatConnectors"), count: rep?.connectors.length ?? 0, testID: "usage-cat-connectors" },
      { value: "plugins", label: settingsT("usageCatPlugins"), count: rep?.plugins.length ?? 0, testID: "usage-cat-plugins" },
      { value: "tools", label: settingsT("usageCatTools"), count: rep?.tools.length ?? 0, testID: "usage-cat-tools" },
      { value: "ui", label: settingsT("usageCatUi"), count: rep?.ui.length ?? 0, testID: "usage-cat-ui" },
    ];
  };

  const rankedItems = (): readonly RankedUsageEntry[] => {
    const rep = report();
    if (!rep) return [];
    const filter = rankingFilter();
    const collect = (cat: UsageCategory, items: readonly UsageCounterItem[]): RankedUsageEntry[] =>
      items.map((item) => ({ ...item, category: cat }));

    if (filter === "all") {
      return [
        ...collect("skills", rep.skills),
        ...collect("mcp", rep.mcp),
        ...collect("connectors", rep.connectors),
        ...collect("plugins", rep.plugins),
        ...collect("tools", rep.tools),
        ...collect("ui", rep.ui),
      ]
        .sort((a, b) => {
          if (b.count !== a.count) return b.count - a.count;
          if (b.lastUsedAt !== a.lastUsedAt) return b.lastUsedAt.localeCompare(a.lastUsedAt);
          return a.key.localeCompare(b.key);
        })
        .slice(0, 12);
    }
    return collect(filter, rep[filter]).slice(0, 12);
  };

  const maxRankedCount = (): number => {
    let max = 1;
    for (const item of rankedItems()) {
      if (item.count > max) max = item.count;
    }
    return max;
  };

  const recommendations = (): readonly UsageRecommendation[] => report()?.recommendations ?? [];

  const openResetModal = () => {
    const current = rankingFilter();
    resetScope.set(current === "all" ? "all" : current);
    resetModalOpen.set(true);
  };

  const confirmReset = async () => {
    const resetFn = props.client.settings.resetUsageStats;
    if (typeof resetFn !== "function") return;
    const targetCategory = resetScope();
    resetModalOpen.set(false);
    resetting.set(true);
    notice.set(null);
    try {
      const next = await resetFn({ category: targetCategory });
      report.set(next);
      props.onUsageReset?.();
      notice.set({ tone: "ok", text: settingsT("usageResetDoneNotice") });
    } catch (err) {
      notice.set({
        tone: "err",
        text: extractErrorMessage(err, "清空使用统计失败", "Failed to reset usage stats"),
      });
    } finally {
      resetting.set(false);
    }
  };

  const metricCards = () => {
    const t = totals();
    return [
      {
        id: "all" as HeatmapDimension,
        testID: "usage-total-all",
        label: settingsT("usageMetricAll"),
        value: t.all,
      },
      {
        id: "skills" as HeatmapDimension,
        testID: "usage-total-skills",
        label: settingsT("usageMetricSkills"),
        value: t.skills,
      },
      {
        id: "mcp_connectors" as HeatmapDimension,
        testID: "usage-total-mcp-conn",
        label: settingsT("usageMetricMcpConn"),
        value: t.mcp + t.connectors,
      },
      {
        id: "plugins_tools" as HeatmapDimension,
        testID: "usage-total-plugin-tool",
        label: settingsT("usageMetricPluginTool"),
        value: t.plugins + t.tools,
      },
      {
        id: "ui" as HeatmapDimension,
        testID: "usage-total-ui",
        label: settingsT("usageMetricUi"),
        value: t.ui,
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
        {/* 1. 53-Week Daily Usage Heatmap Card */}
        <UsageHeatmapCard
          heatmap={report()?.heatmap ?? []}
          dimension={heatmapDimension()}
          onDimensionChange={(next) => heatmapDimension.set(next)}
          initialSelectedDate={props.initialSelectedDate}
        />

        {/* 2. Compact 5-Dimension Overview Strip */}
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
          <Each of={metricCards()} key={(m) => m.id}>
            {(m, idx) => {
              const isSelected = () => heatmapDimension() === m().id;
              return (
                <Button
                  testID={`usage-metric-btn-${m().id}`}
                  onPress={() => heatmapDimension.set(m().id)}
                  style={{
                    flex: 1,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    gap: 3,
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
                    {String(m().value)}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>

        {/* 3. Full-Dimension Leaderboard */}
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

          <View testID="usage-bars-list" style={{ gap: 10 }}>
            <If when={rankedItems().length === 0}>
              <Text testID="usage-items-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
                {settingsT("usageItemsEmpty")}
              </Text>
            </If>

            <Each of={rankedItems()} key={(item) => `${item.category}:${item.key}`}>
              {(item) => {
                const pct = () => Math.max(4, Math.round((item().count / maxRankedCount()) * 100));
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
                      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            color: palette().ink,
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
                              numberOfLines: 1,
                            }}
                          >
                            {item().key}
                          </Text>
                        </If>
                      </View>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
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
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                    {formatUsageKeyLabel(rec().category, rec().key, isZh())}
                  </Text>
                  <MetaTag>{categoryBadgeLabel(rec().category)}</MetaTag>
                  <Text
                    style={{
                      flex: 1,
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
        <If when={rankingFilter() !== "all"}>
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
