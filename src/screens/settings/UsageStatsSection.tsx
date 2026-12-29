import { effect, signal, Text, View } from "nsh";
import type {
  DroneClient,
  UsageStatsQuery,
  UsageStatsRange,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import {
  CloseButton,
  EditorialModal,
  InlineBanner,
  Segmented,
  SlidingTabPanel,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { formatUsageKeyLabel } from "./usage-format";
import { ShelfListHeader } from "./ShelfListHeader";
import { settingsT } from "./strings";
import { waveC3T } from "./strings-wave-c3";
import {
  governanceCount,
  ignoredRecommendations,
  ignoreRecommendation,
  UsageGovernancePanel,
} from "./UsageGovernancePanel";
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
  /** Open the capability governance proposals in the app's right inspector (refresh runs after actions). */
  readonly onOpenGovernance?: (onChanged: () => void) => void;
}

export { formatShortTimestamp, formatUsageKeyLabel } from "./usage-format";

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
  /** Inline fallback when no right inspector is attached (e.g. settings mounted standalone). */
  const governanceInline = signal(false);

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

  const pendingGovernance = () => governanceCount(report(), ignoredRecommendations());
  const openGovernance = () => {
    const bump = () => refresh.update((value) => value + 1);
    if (props.onOpenGovernance) props.onOpenGovernance(bump);
    else governanceInline.set(!governanceInline());
  };

  const totalCapabilities = () => {
    const raw = report()?.totals?.all;
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  };

  return (
    <View testID="settings-tab-usage" style={{ gap: SPACE.lg }}>
      {/* Top Control Bar */}
      <View testID="usage-top-control-bar" style={{ gap: SPACE.mdOptical }}>
        <ShelfListHeader
          variant="page"
          testID="usage-page-header"
          titleTestID="usage-page-title"
          title={settingsT("usageInsightsTitle")}
          subtitle={settingsT("usageInsightsPrivacyHint")}
        />

        <If when={!unsupported()}>
          <View
            testID="usage-controls-strip"
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: SPACE.sm,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: SPACE.sm }}>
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
              <If when={selectedDate() !== null}>
                <View
                  testID="usage-date-filter-pill"
                  style={{
                    ...surfaceProps("pillTrack"),
                    flexDirection: "row",
                    alignItems: "center",
                    gap: SPACE.smOptical,
                    paddingLeft: SPACE.mdOptical,
                    paddingRight: SPACE.smOptical,
                    paddingVertical: SPACE.xs,
                    borderRadius: RADIUS.pill,
                    borderWidth: 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      fontWeight: "600",
                      color: palette().primary,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {isZh() ? `已按 ${selectedDate()} 筛选` : `Filtered by ${selectedDate()}`}
                  </Text>
                  <CloseButton
                    testID="usage-date-filter-clear"
                    accessibilityLabel={isZh() ? "清除日期筛选" : "Clear date filter"}
                    onPress={() => selectedDate.set(null)}
                    borderRadius={RADIUS.pill}
                    color={palette().inkMuted}
                  />
                </View>
              </If>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: SPACE.sm }}>
              <If when={pendingGovernance() > 0}>
                <V2Button testID="usage-governance-entry" variant="secondary" size="xs" onPress={openGovernance}>
                  {waveC3T("govEntry", { count: pendingGovernance() })}
                </V2Button>
              </If>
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
                size="sm"
                icon="trash-2"
                disabled={resetting() || loading() || totalCapabilities() === 0}
                onPress={() => resetModalOpen.set(true)}
              >
                {settingsT("usageResetBtn")}
              </V2Button>
            </View>
          </View>
        </If>
      </View>

      <If when={notice() !== null}>
        <InlineBanner testID="settings-usage-notice" tone={notice()!.tone} title={notice()!.text} />
      </If>

      <If when={!unsupported() && governanceInline() && !props.onOpenGovernance}>
        <View
          testID="usage-governance-inline"
          style={{ ...surfaceProps("card"), borderRadius: RADIUS.panel, borderWidth: 1, padding: SPACE.lg, gap: SPACE.sm }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{waveC3T("govTitle")}</Text>
          <UsageGovernancePanel
            client={props.client}
            candidates={report()?.cleanupCandidates ?? []}
            recommendations={report()?.recommendations ?? []}
            pending={loading()}
            formatKeyLabel={formatUsageKeyLabel}
            ignored={ignoredRecommendations()}
            onIgnore={ignoreRecommendation}
            onRefresh={() => refresh.update((value) => value + 1)}
          />
        </View>
      </If>

      <If when={unsupported()}>
        <View
          testID="usage-unsupported-hint"
          style={{
            ...surfaceProps("card"),
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            padding: SPACE.lg,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {settingsT("usageUnavailableHint")}
          </Text>
        </View>
      </If>

      <If when={!unsupported()}>
        <SlidingTabPanel tabKey={range()} style={{ gap: SPACE.lg }}>
        {/* Row 1: 4 Subtracted Single-KPI Cards + 7d Dual-Axis Bar Chart + 12w Compact Heatmap */}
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

        {/* Row 2: Token Breakdown Donut + Timing Breakdown Donut */}
        <UsageBentoDonuts
          report={report()}
          pending={loading() && report() !== null}
          contentWidth={props.contentWidth}
        />

        {/* Row 3 (4-Column Rankings) + Row 4 (Model Cost w/ ProviderLogo) */}
        <UsageBentoRankings
          report={report()}
          pending={loading() && report() !== null}
          currency={currency()}
          contentWidth={props.contentWidth}
          formatKeyLabel={formatUsageKeyLabel}
          onOpenProject={props.onOpenProject}
          onOpenExtension={props.onOpenExtension}
        />
        </SlidingTabPanel>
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
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.sm }}>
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
