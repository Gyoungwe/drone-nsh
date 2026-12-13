import { signal, Text, View } from "nsh";
import type {
  UsageCategory,
  UsageCounterItem,
  UsageRecommendation,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import {
  CountBadge,
  EditorialModal,
  Segmented,
  V2Button,
  type SegmentedOption,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { settingsT } from "./strings";

export interface UsageInsightsPanelProps {
  readonly report: UsageStatsReport | null;
  readonly loading: boolean;
  readonly resetting: boolean;
  readonly unsupported?: boolean;
  readonly onReset: () => Promise<void>;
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

export function UsageInsightsPanel(props: UsageInsightsPanelProps) {
  const isZh = () => language() === "zh";
  const activeCategory = signal<UsageCategory>("skills");
  const resetModalOpen = signal(false);

  const report = () => props.report;

  const categoryOptions = (): SegmentedOption<UsageCategory>[] => {
    const rep = report();
    return [
      {
        value: "skills",
        label: settingsT("usageCatSkills"),
        count: rep?.skills.length ?? 0,
        testID: "usage-cat-skills",
      },
      {
        value: "tools",
        label: settingsT("usageCatTools"),
        count: rep?.tools.length ?? 0,
        testID: "usage-cat-tools",
      },
      {
        value: "ui",
        label: settingsT("usageCatUi"),
        count: rep?.ui.length ?? 0,
        testID: "usage-cat-ui",
      },
    ];
  };

  const activeItems = (): readonly UsageCounterItem[] => {
    const rep = report();
    if (!rep) return [];
    const cat = activeCategory();
    const list = cat === "skills" ? rep.skills : cat === "tools" ? rep.tools : rep.ui;
    return list.slice(0, 8);
  };

  const maxCount = (): number => {
    const items = activeItems();
    let max = 1;
    for (const item of items) {
      if (item.count > max) max = item.count;
    }
    return max;
  };

  const barColor = (): string => {
    const cat = activeCategory();
    if (cat === "skills") return palette().ink;
    if (cat === "tools") return palette().info;
    return palette().ok;
  };

  const recommendations = (): readonly UsageRecommendation[] => report()?.recommendations ?? [];

  const totalAll = () => {
    const t = report()?.totals;
    return t ? t.skills + t.tools + t.ui : 0;
  };

  const confirmReset = async () => {
    resetModalOpen.set(false);
    await props.onReset();
  };

  return (
    <View
      testID="settings-usage-insights-panel"
      style={{
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 16,
        gap: 14,
      }}
    >
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
            {settingsT("usageInsightsTitle")}
          </Text>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("usageInsightsPrivacyHint")}
          </Text>
        </View>
        <If when={!props.unsupported}>
          <V2Button
            testID="usage-reset-btn"
            variant="ghost"
            size="xs"
            disabled={props.resetting || props.loading || totalAll() === 0}
            onPress={() => resetModalOpen.set(true)}
          >
            {settingsT("usageResetBtn")}
          </V2Button>
        </If>
      </View>

      <If when={Boolean(props.unsupported)}>
        <Text testID="usage-unsupported-hint" style={{ fontSize: 12, color: palette().inkSubtle }}>
          {settingsT("usageUnavailableHint")}
        </Text>
      </If>

      <If when={!props.unsupported}>
        {/* 3-Metric Summary Strip */}
        <View
          testID="usage-metrics-strip"
          style={{
            flexDirection: "row",
            alignItems: "center",
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: palette().border,
            paddingVertical: 10,
          }}
        >
          <View style={{ flex: 1, gap: 2, paddingRight: 12 }}>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("usageMetricSkills")}
            </Text>
            <Text
              testID="usage-total-skills"
              style={{
                fontSize: 18,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {String(report()?.totals.skills ?? 0)}
            </Text>
          </View>

          <View
            style={{
              flex: 1,
              gap: 2,
              paddingHorizontal: 12,
              borderLeftWidth: 1,
              borderLeftColor: palette().border,
            }}
          >
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("usageMetricTools")}
            </Text>
            <Text
              testID="usage-total-tools"
              style={{
                fontSize: 18,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {String(report()?.totals.tools ?? 0)}
            </Text>
          </View>

          <View
            style={{
              flex: 1,
              gap: 2,
              paddingLeft: 12,
              borderLeftWidth: 1,
              borderLeftColor: palette().border,
            }}
          >
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("usageMetricUi")}
            </Text>
            <Text
              testID="usage-total-ui"
              style={{
                fontSize: 18,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {String(report()?.totals.ui ?? 0)}
            </Text>
          </View>
        </View>

        {/* Category Switcher */}
        <Segmented<UsageCategory>
          testID="usage-category-tabs"
          size="sm"
          label={settingsT("usageCatAria")}
          value={activeCategory()}
          options={categoryOptions()}
          onChange={(next) => activeCategory.set(next)}
        />

        {/* Proportion Bars */}
        <View testID="usage-bars-list" style={{ gap: 9 }}>
          <If when={activeItems().length === 0}>
            <Text testID="usage-items-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
              {settingsT("usageItemsEmpty")}
            </Text>
          </If>

          <Each of={activeItems()} key={(item) => `${activeCategory()}:${item.key}`}>
            {(item) => {
              const pct = () => Math.max(4, Math.round((item().count / maxCount()) * 100));
              const label = () => formatUsageKeyLabel(activeCategory(), item().key, isZh());
              const timeStr = () => formatShortTimestamp(item().lastUsedAt);
              return (
                <View testID={`usage-bar-row-${item().key}`} style={{ gap: 4 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "500",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {label()}
                      </Text>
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
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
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
                          fontSize: 11,
                          fontWeight: "600",
                          color: palette().ink,
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                          minWidth: 38,
                          textAlign: "right",
                        }}
                      >
                        {settingsT("skillUsageCount", { count: item().count })}
                      </Text>
                    </View>
                  </View>
                  <View
                    style={{
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: palette().surfaceSubtle,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        height: 4,
                        width: `${pct()}%`,
                        borderRadius: 2,
                        backgroundColor: barColor(),
                      }}
                    />
                  </View>
                </View>
              );
            }}
          </Each>
        </View>

        {/* Recommendations */}
        <View
          testID="usage-recommendations-section"
          style={{
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: 12,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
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
                    paddingTop: idx() === 0 ? 0 : 7,
                    borderTopWidth: idx() === 0 ? 0 : 1,
                    borderTopColor: palette().border,
                  }}
                >
                  <View
                    style={{
                      paddingHorizontal: 7,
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
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: palette().ink,
                    }}
                  >
                    {formatUsageKeyLabel(rec().category, rec().key, isZh())}
                  </Text>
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
              disabled={props.resetting}
              onPress={() => void confirmReset()}
            >
              {settingsT("usageResetConfirmAction")}
            </V2Button>
          </View>
        }
      />
    </View>
  );
}
