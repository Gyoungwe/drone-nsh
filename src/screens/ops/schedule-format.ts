import { language } from "../../i18n";
import { pad2 } from "../../lib/format";

export interface SchedulePreset {
  readonly key: "daily" | "weekdays" | "mwf" | "friday" | "sunday" | "hourly" | "monthly";
  readonly labelZh: string;
  readonly labelEn: string;
  readonly build: (time: string) => string;
}

export const SCHEDULE_PRESETS: readonly SchedulePreset[] = [
  { key: "daily", labelZh: "每天", labelEn: "Daily", build: (t) => `每天 ${t}` },
  { key: "weekdays", labelZh: "工作日", labelEn: "Weekdays", build: (t) => `工作日 ${t}` },
  { key: "mwf", labelZh: "每周一三五", labelEn: "Mon/Wed/Fri", build: (t) => `每周一三五 ${t}` },
  { key: "friday", labelZh: "每周五", labelEn: "Fridays", build: (t) => `每周五 ${t}` },
  { key: "sunday", labelZh: "每周日", labelEn: "Sundays", build: (t) => `每周日 ${t}` },
  { key: "hourly", labelZh: "每小时", labelEn: "Hourly", build: () => "每小时" },
  { key: "monthly", labelZh: "每月 1 日", labelEn: "Monthly 1st", build: (t) => `每月 1 日 ${t}` },
];

const LEGACY_TO_CANONICAL_BOT_ID: Readonly<Record<string, string>> = {
  bee: "main",
  dragonfly: "literature",
  butterfly: "literature",
  beetle: "analysis",
  mantis: "review",
  ant: "knowledge",
};

/** Maps legacy insect avatar aliases (`mantis`, `dragonfly`, …) to authoritative backend `botId`s (`review`, `literature`, …). */
export function canonicalBotId(id: string): string {
  const key = id.trim().toLowerCase();
  return LEGACY_TO_CANONICAL_BOT_ID[key] ?? id.trim();
}

const WEEKDAY_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const WEEKDAY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function isIsoLike(raw: string): boolean {
  return /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(raw.trim());
}

/**
 * Formats an ISO 8601 `nextRunAt` into a local human-readable timestamp + relative countdown,
 * e.g. `明天 08:30 · 14 小时后`. Never exposes raw UTC ISO strings.
 */
export function formatScheduleNextRun(raw: string, now: Date = new Date()): string {
  const trimmed = raw.trim();
  if (!trimmed) return language() === "zh" ? "待排期" : "Pending";
  if (!isIsoLike(trimmed)) return trimmed;
  const target = new Date(trimmed);
  if (!Number.isFinite(target.getTime())) return trimmed;

  const zh = language() === "zh";
  const hhmm = `${pad2(target.getHours())}:${pad2(target.getMinutes())}`;
  const dayDiff = Math.round((startOfDay(target) - startOfDay(now)) / 86_400_000);

  let datePart: string;
  if (dayDiff === 0) {
    datePart = zh ? `今天 ${hhmm}` : `Today ${hhmm}`;
  } else if (dayDiff === 1) {
    datePart = zh ? `明天 ${hhmm}` : `Tomorrow ${hhmm}`;
  } else if (dayDiff > 1 && dayDiff <= 6) {
    datePart = zh
      ? `${WEEKDAY_ZH[target.getDay()]} ${hhmm}`
      : `${WEEKDAY_EN[target.getDay()]} ${hhmm}`;
  } else {
    datePart = zh
      ? `${target.getMonth() + 1}月${target.getDate()}日 ${hhmm}`
      : `${target.getMonth() + 1}/${target.getDate()} ${hhmm}`;
  }

  const diffMs = target.getTime() - now.getTime();
  let countdown = "";
  if (diffMs < -60_000) {
    countdown = zh ? "待刷新" : "overdue";
  } else if (diffMs <= 60_000) {
    countdown = zh ? "即将运行" : "due now";
  } else if (diffMs < 3_600_000) {
    const mins = Math.max(1, Math.round(diffMs / 60_000));
    countdown = zh ? `${mins} 分钟后` : `in ${mins}m`;
  } else if (diffMs < 48 * 3_600_000) {
    const hrs = Math.max(1, Math.round(diffMs / 3_600_000));
    countdown = zh ? `${hrs} 小时后` : `in ${hrs}h`;
  } else {
    const days = Math.max(2, Math.round(diffMs / 86_400_000));
    countdown = zh ? `${days} 天后` : `in ${days}d`;
  }

  return `${datePart} · ${countdown}`;
}

/**
 * Formats an ISO 8601 `lastRunAt` or run timestamp into local human-readable text.
 */
export function formatSchedulePastTime(raw: string | undefined, now: Date = new Date()): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (!isIsoLike(trimmed)) return trimmed;
  const target = new Date(trimmed);
  if (!Number.isFinite(target.getTime())) return trimmed;

  const zh = language() === "zh";
  const hhmm = `${pad2(target.getHours())}:${pad2(target.getMinutes())}`;
  const dayDiff = Math.round((startOfDay(now) - startOfDay(target)) / 86_400_000);
  const diffMs = now.getTime() - target.getTime();

  if (diffMs >= 0 && diffMs < 90_000) {
    return zh ? "刚刚" : "Just now";
  }
  if (dayDiff === 0) return zh ? `今天 ${hhmm}` : `Today ${hhmm}`;
  if (dayDiff === 1) return zh ? `昨天 ${hhmm}` : `Yesterday ${hhmm}`;
  return zh
    ? `${target.getMonth() + 1}月${target.getDate()}日 ${hhmm}`
    : `${target.getMonth() + 1}/${target.getDate()} ${hhmm}`;
}

/**
 * Validates a schedule rhythm expression on the client and returns a localized hint if invalid.
 */
export function validateRhythmInput(raw: string): string | null {
  const value = raw.trim();
  const zh = language() === "zh";
  if (!value) {
    return zh ? "请填写周期表达式或点击上方快捷频率。" : "Enter a rhythm or pick a preset above.";
  }

  const patterns = [
    /^(?:每天|每日|daily)\s+([01]?\d|2[0-3]):[0-5]\d$/i,
    /^(?:工作日|每个工作日|weekdays)\s+([01]?\d|2[0-3]):[0-5]\d$/i,
    /^每周\s*(?:[\s,，、/周星期]*[日天一二三四五六])+[\s,，、/周星期]*\s+([01]?\d|2[0-3]):[0-5]\d$/,
    /^weekly\s+(?:mon|tue|wed|thu|fri|sat|sun)(?:[,\s]+(?:mon|tue|wed|thu|fri|sat|sun))*\s+([01]?\d|2[0-3]):[0-5]\d$/i,
    /^(?:每小时|hourly)(?:\s+([01]?\d|2[0-3]):[0-5]\d)?$/i,
    /^(?:每隔?\s*(?:1|2|3|4|6|8|12|24)\s*小时|every\s+(?:1|2|3|4|6|8|12|24)\s*hours?)(?:\s+([01]?\d|2[0-3]):[0-5]\d)?$/i,
    /^(?:每月\s*([1-9]|[12]\d|3[01])\s*[日号]|monthly\s+([1-9]|[12]\d|3[01]))\s+([01]?\d|2[0-3]):[0-5]\d$/i,
  ];

  if (patterns.some((re) => re.test(value))) return null;
  return zh
    ? "格式示例：「每天 08:30」「每周一三五 09:00」「每小时」「每月 1 日 09:00」"
    : "Examples: \"每天 08:30\", \"每周一三五 09:00\", \"每小时\", \"monthly 1 09:00\"";
}

export function extractTimeFromRhythm(raw: string, fallback = "08:30"): string {
  const match = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(raw);
  return match ? `${match[1]!.padStart(2, "0")}:${match[2]!}` : fallback;
}
