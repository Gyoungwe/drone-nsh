import { getDayDetail, getLunarDate, getSolarTerms } from "./vendor/chinese-days/index.js";

/**
 * Compatible with `holiday-cn` JSON day entries (`{ date, name, isOffDay }`),
 * allowing runtime / local JSON hot-patching for future years without a release.
 */
export interface HolidayOverrideEntry {
  /** Local calendar date in `YYYY-MM-DD` format. */
  readonly date: string;
  /** Display name, e.g. "春节" or "国庆节". */
  readonly name: string;
  /** `true` for statutory rest day ("休"), `false` for adjusted workday ("班"). */
  readonly isOffDay: boolean;
}

export interface HolidayCnJsonPayload {
  readonly year?: number;
  readonly days?: readonly HolidayOverrideEntry[];
}

export type CnDayBadgeKind = "rest" | "work" | null;

export interface CnDayInfo {
  readonly date: string;
  readonly badge: CnDayBadgeKind;
  readonly holidayName: string | null;
  readonly holidayNameEn: string | null;
  readonly solarTerm: string | null;
  readonly lunarLabel: string;
  readonly secondaryLabel: string;
}

const overrides = new Map<string, HolidayOverrideEntry>();
const infoCache = new Map<string, CnDayInfo>();
const MAX_INFO_CACHE = 2048;
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidDateKey(dateKey: string): boolean {
  if (!dateKey || PROTOTYPE_KEYS.has(dateKey)) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const check = new Date(y, mo - 1, d);
  return check.getFullYear() === y && check.getMonth() === mo - 1 && check.getDate() === d;
}

/** Formats a local `Date` as `YYYY-MM-DD`. */
export function formatLocalDateKey(date: Date): string {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Registers local `holiday-cn`-compatible overrides.
 * Accepts either a list of `HolidayOverrideEntry` or a raw `holiday-cn` JSON object `{ days: [...] }`.
 */
export function registerHolidayOverrides(
  input: readonly HolidayOverrideEntry[] | HolidayCnJsonPayload,
): void {
  if (!input || typeof input !== "object") return;
  const rawList: unknown = Array.isArray(input)
    ? input
    : Object.prototype.hasOwnProperty.call(input, "days")
      ? (input as HolidayCnJsonPayload).days
      : undefined;
  if (!Array.isArray(rawList)) return;
  for (const item of rawList) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    if (!Object.prototype.hasOwnProperty.call(item, "date")) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.date !== "string" || !isValidDateKey(rec.date)) continue;
    overrides.set(rec.date, {
      date: rec.date,
      name: typeof rec.name === "string" ? rec.name.trim() : "",
      isOffDay: Boolean(rec.isOffDay),
    });
    infoCache.delete(rec.date);
  }
}

/** Clears all registered runtime holiday overrides (primarily for testing). */
export function clearHolidayOverrides(): void {
  overrides.clear();
  infoCache.clear();
}

function normalizeDateKey(input: string | Date): string {
  return typeof input === "string" ? input.trim().slice(0, 10) : formatLocalDateKey(input);
}

/**
 * Resolves Chinese statutory holiday badge ("休" / "班"), holiday name,
 * 24 solar term, and lunar day label for a local date (`YYYY-MM-DD` or `Date`).
 */
export function getCnDayInfo(input: string | Date): CnDayInfo {
  const dateKey = normalizeDateKey(input);
  if (!isValidDateKey(dateKey)) {
    return {
      date: "",
      badge: null,
      holidayName: null,
      holidayNameEn: null,
      solarTerm: null,
      lunarLabel: "",
      secondaryLabel: "",
    };
  }
  const cached = infoCache.get(dateKey);
  if (cached) return cached;

  let badge: CnDayBadgeKind = null;
  let holidayName: string | null = null;
  let holidayNameEn: string | null = null;

  const override = overrides.get(dateKey);
  if (override) {
    badge = override.isOffDay ? "rest" : "work";
    holidayName = override.name || null;
    holidayNameEn = override.name || null;
  } else {
    try {
      const detail = getDayDetail(dateKey);
      if (detail && typeof detail.name === "string" && detail.name.includes(",")) {
        const parts = detail.name.split(",");
        holidayNameEn = parts[0]?.trim() || null;
        holidayName = parts[1]?.trim() || null;
        badge = detail.work ? "work" : "rest";
      }
    } catch {
      // Out-of-range years gracefully fall back to lunar/solar-term only.
    }
  }

  let solarTerm: string | null = null;
  try {
    const terms = getSolarTerms(dateKey);
    if (Array.isArray(terms) && terms[0]?.name) {
      solarTerm = terms[0].name;
    }
  } catch {
    solarTerm = null;
  }

  let lunarLabel = "";
  try {
    const lunar = getLunarDate(dateKey);
    if (lunar) {
      lunarLabel = lunar.lunarDay === 1 ? lunar.lunarMonCN : lunar.lunarDayCN;
    }
  } catch {
    lunarLabel = "";
  }

  const secondaryLabel = holidayName ?? solarTerm ?? lunarLabel;
  const result: CnDayInfo = {
    date: dateKey,
    badge,
    holidayName,
    holidayNameEn,
    solarTerm,
    lunarLabel,
    secondaryLabel,
  };
  if (infoCache.size >= MAX_INFO_CACHE) {
    const oldest = infoCache.keys().next().value;
    if (oldest !== undefined) infoCache.delete(oldest);
  }
  infoCache.set(dateKey, result);
  return result;
}
