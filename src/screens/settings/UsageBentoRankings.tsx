import { computed, Text, View } from "nsh";
import type {
  UsageCategory,
  UsageCounterItem,
  UsageModelItem,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import { InlineCount, MetaTag, PressableRow, ProviderLogo, TrayCard } from "../../primitives";
import {
  palette,
  RADIUS,
  SPACE,
  STAGE_BREAKPOINTS,
  surfaceProps,
  TYPOGRAPHY,
  WINDOW_BREAKPOINTS,
} from "../../theme";
import { settingsT } from "./strings";
import { cacheHitPct, safePos } from "./usage-format";
import { formatCompactTokens, formatCurrency, type CurrencyCode } from "./UsageHeatmapCard";
import { convertCurrencyAmount } from "./usage-heatmap-model";
import { UsageMetric } from "./UsageMetric";

export interface UsageBentoRankingsProps {
  readonly report: UsageStatsReport | null;
  readonly pending?: boolean;
  readonly currency: CurrencyCode;
  readonly contentWidth?: number;
  readonly formatKeyLabel: (category: UsageCategory, key: string, zh: boolean) => string;
  readonly onOpenProject?: (projectKey: string) => void;
  readonly onOpenExtension?: (key: string) => void;
}

interface RankRowItem {
  readonly id: string;
  readonly name: string;
  readonly valueText: string;
  readonly weight: number;
  readonly onPress?: () => void;
}

function barPct(val: number, max: number): number {
  if (!Number.isFinite(val) || !Number.isFinite(max) || val <= 0 || max <= 0) return 4;
  return Math.min(100, Math.max(4, Math.round((val / max) * 100)));
}

function mergeFallbackCounters(a: readonly UsageCounterItem[], b: readonly UsageCounterItem[]): readonly UsageCounterItem[] {
  const map = new Map<string, UsageCounterItem>();
  for (const item of [...a, ...b]) {
    const prev = map.get(item.key);
    map.set(item.key, prev
      ? { key: item.key, count: prev.count + item.count, lastUsedAt: item.lastUsedAt > prev.lastUsedAt ? item.lastUsedAt : prev.lastUsedAt }
      : item);
  }
  return [...map.values()].sort((x, y) => y.count - x.count).slice(0, 8);
}

function RankColumnCard(props: {
  readonly testID: string;
  readonly title: string;
  readonly items: readonly RankRowItem[];
  readonly accentColor: string;
  readonly emptyText: string;
  readonly pending?: boolean;
}) {
  const maxWeight = computed(() => {
    let m = 1;
    for (const it of props.items) if (it.weight > m) m = it.weight;
    return m;
  });

  return (
    <View
      testID={props.testID}
      style={{
        ...surfaceProps("card"),
        flex: 1,
        minWidth: 0,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        padding: SPACE.lg,
        gap: SPACE.mdOptical,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1 }}>{props.title}</Text>
        <InlineCount testID={`${props.testID}-count`} count={props.items.length} />
      </View>

      <If when={props.items.length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, paddingVertical: SPACE.sm }}>{props.emptyText}</Text>
      </If>

      <View style={{ gap: SPACE.sm }}>
        <Each of={props.items} key={(it) => it.id}>
          {(it) => {
            const pct = () => barPct(it().weight, maxWeight());
            const rowBody = (
              <View style={{ gap: SPACE.xs }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {it().name}
                  </Text>
                  <UsageMetric
                    value={it().weight}
                    formatted={it().valueText}
                    fontSize={TYPOGRAPHY.fontSize.dense}
                    color={palette().inkMuted}
                    pending={props.pending}
                    align="right"
                  />
                </View>
                <View style={{ height: 3, borderRadius: RADIUS.pill, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
                  <View style={{ height: 3, width: `${pct()}%`, borderRadius: RADIUS.pill, backgroundColor: props.accentColor }} />
                </View>
              </View>
            );
            return it().onPress ? (
              <PressableRow
                testID={`${props.testID}-item-${it().id}`}
                accessibilityLabel={`${it().name} ${it().valueText}`}
                onPress={it().onPress}
                radius={RADIUS.tag}
                style={{ paddingHorizontal: SPACE.xxs, paddingVertical: SPACE.xxs }}
              >
                {rowBody}
              </PressableRow>
            ) : (
              <View testID={`${props.testID}-item-${it().id}`}>{rowBody}</View>
            );
          }}
        </Each>
      </View>
    </View>
  );
}

export function UsageBentoRankings(props: UsageBentoRankingsProps) {
  const isZh = () => language() === "zh";
  const width = () => props.contentWidth ?? WINDOW_BREAKPOINTS.largeMin;
  const isWide = () => width() >= STAGE_BREAKPOINTS.threeColumnMin;
  const isMedium = () => width() >= WINDOW_BREAKPOINTS.mediumMin && width() < STAGE_BREAKPOINTS.threeColumnMin;

  const projectRows = computed<readonly RankRowItem[]>(() =>
    (props.report?.rankings?.projects ?? []).slice(0, 8).map((p) => ({
      id: p.key,
      name: p.name || p.key,
      valueText: `×${Math.floor(safePos(p.sessions))} · ${formatCompactTokens(p.tokens)}`,
      weight: safePos(p.tokens) || safePos(p.sessions),
      onPress: props.onOpenProject ? () => props.onOpenProject?.(p.key) : undefined,
    })),
  );

  const skillRows = computed<readonly RankRowItem[]>(() => {
    const rep = props.report;
    const raw = rep?.rankings?.skills ?? mergeFallbackCounters(rep?.skills ?? [], rep?.mcp ?? []);
    return raw.slice(0, 8).map((s) => ({
      id: s.key,
      name: s.key,
      valueText: `×${Math.floor(safePos(s.count))}`,
      weight: safePos(s.count),
      onPress: props.onOpenExtension ? () => props.onOpenExtension?.(s.key) : undefined,
    }));
  });

  const toolRows = computed<readonly RankRowItem[]>(() => {
    const rep = props.report;
    const raw = rep?.rankings?.tools ?? rep?.tools ?? [];
    return raw.slice(0, 8).map((t) => ({
      id: t.key,
      name: t.key,
      valueText: `×${Math.floor(safePos(t.count))}`,
      weight: safePos(t.count),
    }));
  });

  const commandRows = computed<readonly RankRowItem[]>(() =>
    (props.report?.rankings?.commands ?? []).slice(0, 8).map((c) => ({
      id: c.name,
      name: c.name,
      valueText: `×${Math.floor(safePos(c.count))}`,
      weight: safePos(c.count),
    })),
  );

  const models = computed<readonly UsageModelItem[]>(() => (props.report?.models ?? []).slice(0, 10));
  const maxModelTokens = computed(() => {
    let m = 1;
    for (const item of models()) if (safePos(item.totalTokens) > m) m = item.totalTokens;
    return m;
  });

  const renderProjects = () => (
    <RankColumnCard testID="usage-rank-projects" title={isZh() ? "项目分布" : "Projects"} items={projectRows()} accentColor={palette().chartSeries[0]} emptyText={isZh() ? "暂无项目会话记录" : "No project sessions"} pending={props.pending} />
  );
  const renderSkills = () => (
    <RankColumnCard testID="usage-rank-skills" title={isZh() ? "技能与 MCP" : "Skills & MCP"} items={skillRows()} accentColor={palette().chartSeries[1]} emptyText={isZh() ? "暂无技能或 MCP 调用" : "No skill or MCP calls"} pending={props.pending} />
  );
  const renderTools = () => (
    <RankColumnCard testID="usage-rank-tools" title={isZh() ? "工具调用" : "Tool Calls"} items={toolRows()} accentColor={palette().chartSeries[2]} emptyText={isZh() ? "暂无工具调用记录" : "No tool calls yet"} pending={props.pending} />
  );
  const renderCommands = () => (
    <RankColumnCard testID="usage-rank-commands" title={isZh() ? "生信命令" : "Bio Commands"} items={commandRows()} accentColor={palette().chartSeries[3]} emptyText={isZh() ? "暂无命令行执行记录" : "No command runs yet"} pending={props.pending} />
  );

  return (
    <View style={{ gap: SPACE.md }}>
      <View testID="usage-bento-row3" style={{ gap: SPACE.md }}>
        <If when={isWide()}>
          <View style={{ flexDirection: "row", alignItems: "stretch", gap: SPACE.md }}>
            {renderProjects()}{renderSkills()}{renderTools()}{renderCommands()}
          </View>
        </If>
        <If when={isMedium()}>
          <View style={{ gap: SPACE.md }}>
            <View style={{ flexDirection: "row", alignItems: "stretch", gap: SPACE.md }}>{renderProjects()}{renderSkills()}</View>
            <View style={{ flexDirection: "row", alignItems: "stretch", gap: SPACE.md }}>{renderTools()}{renderCommands()}</View>
          </View>
        </If>
        <If when={!isWide() && !isMedium()}>
          <View style={{ gap: SPACE.md }}>{renderProjects()}{renderSkills()}{renderTools()}{renderCommands()}</View>
        </If>
      </View>

      <View testID="usage-bento-row4" style={{ alignItems: "stretch", gap: SPACE.md }}>
        <TrayCard
          testID="usage-models-list"
          title={isZh() ? "模型成本与缓存命中" : "Model Cost & Cache Hit"}
          trailing={<InlineCount testID="usage-models-count" count={models().length} />}
        >
          <If when={models().length === 0}>
            <Text testID="usage-models-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {settingsT("usageModelsEmpty")}
            </Text>
          </If>

          <Each of={models()} key={(m) => m.key}>
            {(m) => {
              const pct = () => barPct(m().totalTokens, maxModelTokens());
              const hit = () => cacheHitPct(m().totalTokens, m().cacheReadTokens);
              return (
                <View testID={`usage-model-row-${m().key}`} style={{ gap: SPACE.smOptical }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.mdOptical }}>
                    <View testID={`usage-model-left-${m().key}`} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
                      <ProviderLogo providerId={m().key} name={m().key} size={16} />
                      <View style={{ flexShrink: 1, minWidth: 0, overflow: "hidden" }}>
                        <Text testID={`usage-model-name-${m().key}`} style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontFamily: "monospace", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                          {m().key}
                        </Text>
                      </View>
                      <If when={hit() > 0}>
                        <View style={{ flexShrink: 0 }}>
                          <MetaTag testID={`usage-model-cache-${m().key}`} tone="accent">
                            {settingsT("usageModelCacheBadge", { pct: hit() })}
                          </MetaTag>
                        </View>
                      </If>
                    </View>
                    <View testID={`usage-model-metrics-${m().key}`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.mdOptical, flexShrink: 0 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {settingsT("usageModelRequests", { count: Math.floor(safePos(m().requests)).toLocaleString("en-US") })}
                      </Text>
                      <UsageMetric
                        value={convertCurrencyAmount(m().costUsd, props.currency)}
                        formatted={formatCurrency(m().costUsd, props.currency)}
                        fontSize={TYPOGRAPHY.fontSize.dense}
                        color={palette().inkMuted}
                        pending={props.pending}
                        align="right"
                        minWidth={50}
                      />
                      <UsageMetric
                        value={safePos(m().totalTokens)}
                        formatted={`${formatCompactTokens(m().totalTokens)} token`}
                        fontSize={TYPOGRAPHY.fontSize.xs}
                        color={palette().ink}
                        pending={props.pending}
                        align="right"
                        minWidth={70}
                      />
                    </View>
                  </View>
                  <View style={{ height: 3, borderRadius: RADIUS.pill, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
                    <View style={{ height: 3, width: `${pct()}%`, borderRadius: RADIUS.pill, backgroundColor: palette().primary }} />
                  </View>
                </View>
              );
            }}
          </Each>
        </TrayCard>
      </View>
    </View>
  );
}
