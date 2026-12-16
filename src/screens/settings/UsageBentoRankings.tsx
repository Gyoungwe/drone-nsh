import { computed, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  UsageCategory,
  UsageCounterItem,
  UsageModelItem,
  UsageRecommendation,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import { CountBadge, MetaTag, ProviderLogo, StatusChip } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { settingsT } from "./strings";
import { CNY_PER_USD, formatCompactTokens, formatCurrency, type CurrencyCode } from "./UsageHeatmapCard";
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

function safePos(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

function barPct(val: number, max: number): number {
  if (!Number.isFinite(val) || !Number.isFinite(max) || val <= 0 || max <= 0) return 4;
  return Math.min(100, Math.max(4, Math.round((val / max) * 100)));
}

function cacheHitPct(total: number, cached: number): number {
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(cached) || cached <= 0) return 0;
  return Math.min(100, Math.round((cached / total) * 100));
}

function categoryBadge(cat: UsageCategory): string {
  switch (cat) {
    case "skills": return settingsT("usageCatSkills");
    case "mcp": return settingsT("usageCatMcp");
    case "connectors": return settingsT("usageCatConnectors");
    case "plugins": return settingsT("usageCatPlugins");
    case "tools": return settingsT("usageCatTools");
    case "ui": return settingsT("usageCatUi");
    default: return settingsT("usageCatAll");
  }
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
    <View testID={props.testID} style={{ ...surfaceProps("card"), flex: 1, minWidth: 0, borderRadius: RADIUS.panel, borderWidth: 1, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, numberOfLines: 1 }}>{props.title}</Text>
        <CountBadge count={props.items.length} />
      </View>

      <If when={props.items.length === 0}>
        <Text style={{ fontSize: 11, color: palette().inkSubtle, paddingVertical: 8 }}>{props.emptyText}</Text>
      </If>

      <View style={{ gap: 8 }}>
        <Each of={props.items} key={(it) => it.id}>
          {(it) => {
            const pct = () => barPct(it().weight, maxWeight());
            const rowBody = (
              <View style={{ gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {it().name}
                  </Text>
                  <UsageMetric
                    value={it().weight}
                    formatted={it().valueText}
                    fontSize={10}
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
              <Button testID={`${props.testID}-item-${it().id}`} onPress={it().onPress} style={{ borderRadius: RADIUS.tag }}>
                {rowBody}
              </Button>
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
  const width = () => props.contentWidth ?? 1200;
  const isWide = () => width() >= 1100;
  const isMedium = () => width() >= 680 && width() < 1100;
  const isRow4Wide = () => width() >= 1040;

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
  const recommendations = computed<readonly UsageRecommendation[]>(() => props.report?.recommendations ?? []);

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
    <View style={{ gap: 12 }}>
      <View testID="usage-bento-row3" style={{ gap: 12 }}>
        <If when={isWide()}>
          <View style={{ flexDirection: "row", alignItems: "stretch", gap: 12 }}>
            {renderProjects()}{renderSkills()}{renderTools()}{renderCommands()}
          </View>
        </If>
        <If when={isMedium()}>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "stretch", gap: 12 }}>{renderProjects()}{renderSkills()}</View>
            <View style={{ flexDirection: "row", alignItems: "stretch", gap: 12 }}>{renderTools()}{renderCommands()}</View>
          </View>
        </If>
        <If when={!isWide() && !isMedium()}>
          <View style={{ gap: 12 }}>{renderProjects()}{renderSkills()}{renderTools()}{renderCommands()}</View>
        </If>
      </View>

      <View testID="usage-bento-row4" style={{ flexDirection: isRow4Wide() ? "row" : "column", alignItems: "stretch", gap: 12 }}>
        <View
          testID="usage-models-list"
          style={{ ...surfaceProps("card"), flex: isRow4Wide() ? 1.3 : undefined, minWidth: 0, borderRadius: RADIUS.panel, borderWidth: 1, padding: 16, gap: 11 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "模型成本与缓存命中" : "Model Cost & Cache Hit"}
            </Text>
            <CountBadge count={models().length} />
          </View>

          <If when={models().length === 0}>
            <Text testID="usage-models-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>{settingsT("usageModelsEmpty")}</Text>
          </If>

          <Each of={models()} key={(m) => m.key}>
            {(m) => {
              const pct = () => barPct(m().totalTokens, maxModelTokens());
              const hit = () => cacheHitPct(m().totalTokens, m().cacheReadTokens);
              return (
                <View testID={`usage-model-row-${m().key}`} style={{ gap: 5 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <View testID={`usage-model-left-${m().key}`} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 }}>
                      <ProviderLogo providerId={m().key} name={m().key} size={16} />
                      <View style={{ flexShrink: 1, minWidth: 0, overflow: "hidden" }}>
                        <Text testID={`usage-model-name-${m().key}`} style={{ fontSize: 12, fontWeight: "600", fontFamily: "monospace", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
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
                    <View testID={`usage-model-metrics-${m().key}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 0 }}>
                      <Text style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {settingsT("usageModelRequests", { count: Math.floor(safePos(m().requests)).toLocaleString("en-US") })}
                      </Text>
                      <UsageMetric
                        value={props.currency === "CNY" ? safePos(m().costUsd) * CNY_PER_USD : safePos(m().costUsd)}
                        formatted={formatCurrency(m().costUsd, props.currency)}
                        fontSize={11}
                        color={palette().inkMuted}
                        pending={props.pending}
                        align="right"
                        minWidth={50}
                      />
                      <UsageMetric
                        value={safePos(m().totalTokens)}
                        formatted={`${formatCompactTokens(m().totalTokens)} token`}
                        fontSize={12}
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
        </View>

        <View
          testID="usage-recommendations-section"
          style={{ ...surfaceProps("card"), flex: isRow4Wide() ? 1 : undefined, minWidth: 0, borderRadius: RADIUS.panel, borderWidth: 1, padding: 16, gap: 10 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "闲置扩展瘦身建议" : settingsT("usageRecommendationsTitle")}
            </Text>
            <CountBadge count={recommendations().length} />
          </View>

          <If when={recommendations().length === 0}>
            <Text testID="usage-rec-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>{settingsT("usageRecEmpty")}</Text>
          </If>

          <Each of={recommendations()} key={(r) => `${r.kind}:${r.category}:${r.key}`}>
            {(rec, idx) => {
              const isPromote = () => rec().kind === "promote";
              return (
                <View
                  testID={`usage-rec-${rec().kind}-${rec().key}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: idx() === 0 ? 0 : 8, borderTopWidth: idx() === 0 ? 0 : 1, borderTopColor: palette().border }}
                >
                  <StatusChip tone={isPromote() ? "ok" : "warn"}>
                    {isPromote() ? settingsT("usageRecPromoteBadge") : settingsT("usageRecRetireBadge")}
                  </StatusChip>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {props.formatKeyLabel(rec().category, rec().key, isZh())}
                  </Text>
                  <MetaTag>{categoryBadge(rec().category)}</MetaTag>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: 11, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {rec().reason}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>
      </View>
    </View>
  );
}
