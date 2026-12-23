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

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Formats a local `Date` as `YYYY-MM-DD`. */
export function formatLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Registers local `holiday-cn`-compatible overrides.
 * Accepts either a list of `HolidayOverrideEntry` or a raw `holiday-cn` JSON object `{ days: [...] }`.
 */
export function registerHolidayOverrides(
  input: readonly HolidayOverrideEntry[] | HolidayCnJsonPayload,
): void {
  const list = Array.isArray(input) ? input : ((input as HolidayCnJsonPayload).days ?? []);
  for (const item of list) {
    if (!item || typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      continue;
    }
    overrides.set(item.date, {
      date: item.date,
      name: String(item.name ?? "").trim(),
      isOffDay: Boolean(item.isOffDay),
    });
    infoCache.delete(item.date);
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
  infoCache.set(dateKey, result);
  return result;
}
