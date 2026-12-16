import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  UsageCategory,
  UsageStatsQuery,
  UsageStatsRange,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import {
  EditorialModal,
  InlineBanner,
  Segmented,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { settingsT } from "./strings";
import { IdleCapabilityCleanupCard } from "./IdleCapabilityCleanupCard";
import { UsageBentoDonuts } from "./UsageBentoDonuts";
import { UsageBentoRankings } from "./UsageBentoRankings";
import { UsageBentoRow1 } from "./UsageBentoRow1";
import {
  UsageHeatmapCard,
  type CurrencyCode,
  type HeatmapDimension,
} from "./UsageHeatmapCard";

export interface UsageStatsSectionProps {
  readonly client: DroneClient;
  readonly contentWidth?: number;
  readonly onUsageReset?: () => void;
  readonly initialSelectedDate?: string | null;
  readonly onOpenProject?: (projectKey: string) => void;
  readonly onOpenExtension?: (key: string) => void;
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

export function UsageStatsSection(props: UsageStatsSectionProps) {
  const isZh = () => language() === "zh";
  const report = signal<UsageStatsReport | null>(null);
  const loading = signal(true);
  const resetting = signal(false);
  const unsupported = signal(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const range = signal<UsageStatsRange>("30d");
  const selectedDate = signal<string | null>(props.initialSelectedDate ?? null);
  const currency = signal<CurrencyCode>("USD");
  const expanded53w = signal(false);
  const heatmapDimension = signal<HeatmapDimension>("tokens");
  const resetModalOpen = signal(false);

  let usageRequestSeq = 0;
  const refresh = signal(0);
  let isMounted = true;

  effect(() => {
    const activeClient = props.client;
    refresh();
    const currentRange = range();
    const currentDate = selectedDate();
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

    const query: UsageStatsQuery = currentDate
      ? { range: currentRange, date: currentDate }
      : { range: currentRange };

    loading.set(true);
    void fetchStats(query).then(
      (next) => {
        if (!isMounted || seq !== usageRequestSeq) return;
        unsupported.set(false);
        report.set(next);
        loading.set(false);
      },
      () => {
        if (!isMounted || seq !== usageRequestSeq) return;
        // Older host without settings.getUsageStats: mark unsupported only if no report has ever loaded.
        // When previous data exists, retain it and clear pending state without wiping the dashboard.
        if (report() === null) {
          unsupported.set(true);
        }
        loading.set(false);
      },
    );

    return () => {
      isMounted = false;
    };
  });

  const confirmReset = async () => {
    if (resetting()) return;
    const resetFn = props.client.settings.resetUsageStats;
    if (typeof resetFn !== "function") return;
    const seq = ++usageRequestSeq;
    resetModalOpen.set(false);
    resetting.set(true);
    notice.set(null);
    try {
      const next = await resetFn({ category: "all" });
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

  const totalCapabilities = () => {
    const raw = report()?.totals?.all;
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  };

  return (
    <View testID="settings-tab-usage" style={{ gap: 14 }}>
      {/* Top Control Bar */}
      <View
        testID="usage-top-control-bar"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: palette().ink }}>
              {settingsT("usageInsightsTitle")}
            </Text>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("usageInsightsPrivacyHint")}
            </Text>
          </View>
          <If when={!unsupported()}>
            <Segmented<UsageStatsRange>
              testID="usage-range-segmented"
              size="sm"
              label={isZh() ? "时间范围" : "Time Range"}
              value={range()}
              options={[
                { value: "7d", label: isZh() ? "近 7 天" : "7d", testID: "usage-range-7d" },
                { value: "30d", label: isZh() ? "近 30 天" : "30d", testID: "usage-range-30d" },
                { value: "all", label: isZh() ? "全部" : "All", testID: "usage-range-all" },
              ]}
              onChange={(next) => range.set(next)}
            />
          </If>
        </View>

        {/* Middle: Active Date Drilldown Pill */}
        <If when={!unsupported() && selectedDate() !== null}>
          <View
            testID="usage-date-filter-pill"
            style={{
              ...surfaceProps("pillTrack"),
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingLeft: 10,
              paddingRight: 6,
              paddingVertical: 4,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: "600",
                color: palette().primary,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {isZh() ? `已按 ${selectedDate()} 筛选` : `Filtered by ${selectedDate()}`}
            </Text>
            <Button
              testID="usage-date-filter-clear"
              onPress={() => selectedDate.set(null)}
              style={{
                paddingHorizontal: 4,
                paddingVertical: 1,
                borderRadius: RADIUS.pill,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: palette().inkMuted }}>×</Text>
            </Button>
          </View>
        </If>

        {/* Right: Currency Toggle + Reset */}
        <If when={!unsupported()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Segmented<CurrencyCode>
              testID="usage-currency-toggle"
              size="sm"
              label={isZh() ? "显示币种" : "Currency"}
              value={currency()}
              options={[
                { value: "USD", label: "$ USD", testID: "usage-currency-usd" },
                { value: "CNY", label: "¥ CNY", testID: "usage-currency-cny" },
              ]}
              onChange={(next) => currency.set(next)}
            />
            <V2Button
              testID="usage-reset-btn"
              variant="ghost"
              size="xs"
              disabled={resetting() || loading() || totalCapabilities() === 0}
              onPress={() => resetModalOpen.set(true)}
            >
              {settingsT("usageResetBtn")}
            </V2Button>
          </View>
        </If>
      </View>

      <If when={notice() !== null}>
        <InlineBanner testID="settings-usage-notice" tone={notice()!.tone} title={notice()!.text} />
      </If>

      <If when={unsupported()}>
        <View
          testID="usage-unsupported-hint"
          style={{
            ...surfaceProps("card"),
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            padding: 18,
          }}
        >
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("usageUnavailableHint")}
          </Text>
        </View>
      </If>

      <If when={!unsupported()}>
        {/* Row 1: 2x3 KPI + 7d Dual-Axis Bar Chart + 12w Compact Heatmap */}
        <UsageBentoRow1
          report={report()}
          pending={loading() && report() !== null}
          currency={currency()}
          selectedDate={selectedDate()}
          onSelectDate={(next) => selectedDate.set(next)}
          expanded53w={expanded53w()}
          onToggleExpand53w={() => expanded53w.set(!expanded53w())}
          contentWidth={props.contentWidth}
        />

        {/* Optional Expanded 53-Week Full Heatmap with Year/Month/Day Switcher */}
        <If when={expanded53w()}>
          <UsageHeatmapCard
            heatmap={report()?.heatmap ?? []}
            dimension={heatmapDimension()}
            onDimensionChange={(next) => heatmapDimension.set(next)}
            selectedDate={selectedDate()}
            onSelectDate={(next) => selectedDate.set(next)}
            currency={currency()}
            availableWidth={props.contentWidth}
            onCollapse={() => expanded53w.set(false)}
          />
        </If>

        <IdleCapabilityCleanupCard client={props.client} candidates={report()?.cleanupCandidates ?? []}
          pending={loading()} onRefresh={() => refresh.update((value) => value + 1)} />
        {/* Row 2: Token Breakdown Donut + Timing Breakdown Donut */}
        <UsageBentoDonuts
          report={report()}
          pending={loading() && report() !== null}
          contentWidth={props.contentWidth}
        />

        {/* Row 3 (4-Column Rankings) + Row 4 (Model Cost w/ ProviderLogo & Idle Pruning) */}
        <UsageBentoRankings
          report={report()}
          pending={loading() && report() !== null}
          currency={currency()}
          contentWidth={props.contentWidth}
          formatKeyLabel={formatUsageKeyLabel}
          onOpenProject={props.onOpenProject}
          onOpenExtension={props.onOpenExtension}
        />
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
      />
    </View>
  );
}
