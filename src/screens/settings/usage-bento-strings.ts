import { language } from "../../i18n";

const STRINGS = {
  kpiTokensLabel: ["Token 消耗", "Tokens"],
  kpiCostLabel: ["预估费用", "Est. Cost"],
  kpiCacheLabel: ["缓存命中", "Cache Hit"],
  kpiSessionsLabel: ["会话与执行", "Sessions"],
  deltaSevenDays: ["近 7 天 {value}", "7d {value}"],
  deltaNoChange: ["近 7 天 0%", "7d 0%"],
  deltaCacheRead: ["读取 {value}", "Read {value}"],
  deltaCacheIdle: ["暂未命中", "No cache"],
  deltaActive: ["活跃 {value}", "Active {value}"],
  footerTokens: ["输入 {inVal} · 输出 {outVal}", "In {inVal} · Out {outVal}"],
  footerCost: ["已计价 {priced}/{total} 会话", "Priced {priced}/{total} sessions"],
  footerCache: ["Prompt Cache · {read}", "Prompt Cache · {read}"],
  footerTools: ["工具 {count}", "Tools {count}"],
  footerActive: ["活跃 {duration}", "Active {duration}"],
  auditTitleTokens: ["Token 细分审计", "Token Audit Breakdown"],
  auditTitleCost: ["费用与模型拆分", "Cost & Pricing Breakdown"],
  auditTitleCache: ["缓存与请求明细", "Prompt Cache Breakdown"],
  auditTitleSessions: ["会话与工具执行明细", "Sessions & Execution Breakdown"],
  auditHideDetails: ["收起明细", "Hide Details"],
  auditInputTokens: ["输入 Token", "Input Tokens"],
  auditOutputTokens: ["输出 Token", "Output Tokens"],
  auditCacheReadTokens: ["缓存读取", "Cache Read"],
  auditUncachedInput: ["未命中输入", "Uncached Input"],
  auditDailyAvgTokens: ["日均 Token", "Daily Avg Tokens"],
  auditPerSessionTokens: ["单会话均值", "Avg / Session"],
  auditModelRequests: ["模型调用", "Model Requests"],
  auditPricedSessions: ["已计价会话", "Priced Sessions"],
  auditDailyAvgCost: ["日均费用", "Daily Avg Cost"],
  auditPerSessionCost: ["单会话均耗", "Avg / Priced Session"],
  auditAltCurrency: ["折算参考（{code}）", "Converted ({code})"],
  auditCacheHitRate: ["缓存命中率", "Cache Hit Rate"],
  auditOutputSpeed: ["平均输出速度", "Avg Output Speed"],
  auditTotalSessions: ["全部会话", "Total Sessions"],
  auditArchivedSessions: ["已归档会话", "Archived Sessions"],
  auditTotalTurns: ["对话轮次", "Conversation Turns"],
  auditToolCalls: ["工具调用", "Tool Calls"],
  auditToolExecTime: ["工具执行耗时", "Tool Exec Time"],
  auditToolErrors: ["工具报错", "Tool Errors"],
  auditActiveTime: ["活跃时长", "Active Time"],
  sparklineTokensAria: ["近 14 天 Token 消耗点阵趋势", "14-day token usage dot-matrix trend"],
  sparklineCostAria: ["近 14 天预估费用点阵趋势", "14-day estimated cost dot-matrix trend"],
  sparklineCacheAria: ["近 14 天模型请求频次点阵趋势", "14-day model request cadence dot-matrix trend"],
  sparklineSessionsAria: ["近 14 天会话活跃度点阵趋势", "14-day session activity dot-matrix trend"],
  chart7dTitle: ["近 7 天用量与费用", "Last 7 Days · Tokens & Cost"],
  chart7dCostLegend: ["费用", "Cost"],
  chart7dPricingNote: ["仅含支持计价映射的模型", "Includes only models with pricing mappings"],
  heatmap12wTitle: ["近 12 周活跃度", "12-Week Activity"],
  heatmap12wAria: ["热力图维度", "Heatmap metric"],
  heatmap12wSessions: ["会话", "Sessions"],
  heatmap12wTools: ["工具", "Tools"],
  heatmapLess: ["少", "Less"],
  heatmapMore: ["多", "More"],
  heatmapExpand53w: ["展开全年 53 周", "Expand 53 Weeks"],
  heatmapHide53w: ["收起全年 53 周", "Hide 53 Weeks"],
} as const satisfies Record<string, readonly [zh: string, en: string]>;

export type UsageBentoStringKey = keyof typeof STRINGS;

export function usageBentoTFor(
  zh: boolean,
  key: UsageBentoStringKey,
  vars?: Record<string, string | number>,
): string {
  let text: string = zh ? STRINGS[key][0] : STRINGS[key][1];
  if (!vars) return text;
  for (const [k, v] of Object.entries(vars)) {
    text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

export function usageBentoT(
  key: UsageBentoStringKey,
  vars?: Record<string, string | number>,
): string {
  return usageBentoTFor(language() === "zh", key, vars);
}
