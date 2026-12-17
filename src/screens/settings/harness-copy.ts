import { language } from "../../i18n";
import type { HarnessEvaporationKey } from "../../client";
import { harnessT, languageLabel, verbosityLabel } from "./harness-strings";

const zh = () => language() === "zh";

/** Long-context fields in reading order, each with a research-friendly label. */
export const EVAPORATION_FIELD_ORDER: readonly HarnessEvaporationKey[] = [
  "budgetTokens",
  "protectedTokens",
  "summarizeThreshold",
  "pruneThreshold",
  "snipThreshold",
  "protectedHeadLines",
  "protectedTailLines",
];

const EVAP_ZH: Record<HarnessEvaporationKey, string> = {
  budgetTokens: "单次对话上下文预算",
  protectedTokens: "近期对话保护预算",
  summarizeThreshold: "自动摘要压缩阈值",
  pruneThreshold: "旧上下文精简阈值",
  snipThreshold: "工具输出截断阈值",
  protectedHeadLines: "输出头部保留行数",
  protectedTailLines: "输出尾部保留行数",
};

const EVAP_EN: Record<HarnessEvaporationKey, string> = {
  budgetTokens: "Context budget per chat",
  protectedTokens: "Recent-turn protection budget",
  summarizeThreshold: "Auto-summary threshold",
  pruneThreshold: "Old-context trim threshold",
  snipThreshold: "Tool output cut-off",
  protectedHeadLines: "Output head lines kept",
  protectedTailLines: "Output tail lines kept",
};

export function evaporationFieldLabel(key: HarnessEvaporationKey): string {
  return zh() ? EVAP_ZH[key] : EVAP_EN[key];
}

const DOMAIN_ZH: Record<string, string> = {
  bioinformatics: "生物信息",
  statistics: "统计分析",
  literature: "文献检索",
  chemistry: "化学",
  imaging: "图像分析",
  clinical: "临床研究",
};

const DOMAIN_EN: Record<string, string> = {
  bioinformatics: "Bioinformatics",
  statistics: "Statistics",
  literature: "Literature",
  chemistry: "Chemistry",
  imaging: "Imaging",
  clinical: "Clinical",
};

export function domainLabel(id: string): string {
  return (zh() ? DOMAIN_ZH[id] : DOMAIN_EN[id]) ?? id;
}

/** What the always-on built-in research guidelines guarantee, in plain words. */
export function builtinPrinciples(): readonly string[] {
  return zh()
    ? [
        "事实溯源与引用核查：结论须能追溯到原始文献或数据，引用会被核对。",
        "不编造实验数据与统计值：缺数据时如实说明，不臆造数值、p 值或结果。",
        "遵守项目边界与安全确认：只在授权项目内读写，高风险操作先征得你的确认。",
      ]
    : [
        "Trace facts and check citations: conclusions must trace back to sources or data.",
        "Never invent experimental data or statistics; missing data is stated plainly.",
        "Respect project boundaries; risky actions wait for your confirmation.",
      ];
}

export interface RedlineItem {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

/** The five kernel-locked protections, each with what it actually protects. */
export function redlineItems(): readonly RedlineItem[] {
  return zh()
    ? [
        { id: "permissions", title: "权限边界", body: "助手只能访问你授权的文件夹与工具，越权读写会被直接拦截。" },
        { id: "trust", title: "项目信任校验", body: "只有你明确信任的项目，其项目规则才会生效。" },
        { id: "seal", title: "配置完整性保护", body: "在应用之外被改动的配置会被识别并暂停使用，防止被悄悄篡改。" },
        { id: "review", title: "高危操作强制审查", body: "删除数据、提交计算作业等高风险操作必须经你确认后才执行。" },
        { id: "bio", title: "生物安全红线", body: "涉及危险病原体增强、毒素合成等内容一律拒绝，任何规则都无法放开。" },
      ]
    : [
        { id: "permissions", title: "Permission bounds", body: "Only folders and tools you granted are reachable; anything else is blocked." },
        { id: "trust", title: "Project trust check", body: "Project rules apply only to projects you explicitly trust." },
        { id: "seal", title: "Settings integrity", body: "Settings changed outside the app are detected and paused." },
        { id: "review", title: "Mandatory review of risky actions", body: "Deleting data or submitting jobs always waits for your confirmation." },
        { id: "bio", title: "Biosafety lines", body: "Pathogen enhancement or toxin synthesis requests are always refused." },
      ];
}

const DELIVERY_FIELD_KEY = {
  verbosity: "verbosityLabel",
  language: "languageLabel",
  includeEvidenceSummary: "evidenceLabel",
  customNote: "customNoteLabel",
} as const;

/** Human label of an effective-config path, e.g. `deliveryStyle.verbosity` → 回复风格 · 回复详略. */
export function diffPathLabel(path: string): string {
  const [head, rest] = [path.split(".")[0] ?? path, path.split(".").slice(1).join(".")];
  if (head === "promptFragments") return harnessT("modPrompt");
  if (head === "domainAliases") return rest ? `${harnessT("modAliases")} · ${domainLabel(rest)}` : harnessT("modAliases");
  if (head === "deliveryStyle") {
    const key = DELIVERY_FIELD_KEY[rest as keyof typeof DELIVERY_FIELD_KEY];
    return key ? `${harnessT("modDelivery")} · ${harnessT(key)}` : harnessT("modDelivery");
  }
  if (head === "evaporation") {
    const label = rest in EVAP_ZH ? evaporationFieldLabel(rest as HarnessEvaporationKey) : rest;
    return `${harnessT("modEvaporation")} · ${label}`;
  }
  return path;
}

/** Replace raw config paths inside free text (e.g. backend warnings) with their human labels. */
export function humanizePaths(text: string): string {
  return text.replace(/\b(promptFragments|domainAliases|deliveryStyle|evaporation)(\.[A-Za-z0-9_-]+)?\b/g, (m) => diffPathLabel(m));
}

function clip(text: string, max = 60): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Human rendering of a diff value: rule titles, keyword lists, style labels, on/off. */
export function diffValueLabel(path: string, value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? harnessT("on") : harnessT("off");
  if (typeof value === "number") return value.toLocaleString("en-US");
  if (path === "deliveryStyle.verbosity") return verbosityLabel(String(value));
  if (path === "deliveryStyle.language") return languageLabel(String(value));
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    const parts = value.map((item) =>
      typeof item === "object" && item !== null
        ? String((item as { title?: unknown; id?: unknown }).title || (item as { id?: unknown }).id || "")
        : String(item),
    );
    return clip(parts.join(zh() ? "、" : ", "));
  }
  if (typeof value === "string") return clip(value);
  return "—";
}

/** Compact token figure for a node summary: 48000 → 48k. */
export function compactNumber(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}k`.replace(".0k", "k") : String(n);
}
