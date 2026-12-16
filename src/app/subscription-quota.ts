import type { AccountQuotaProviderItem, AccountQuotaSnapshot, StatusBarItem } from "../client/types";
import { resolveAccountDisplayName } from "./app-helpers";

export interface StoredSubscriptionQuota {
  readonly id: string;
  readonly providerId: string;
  readonly providerName: string;
  readonly accountName: string;
  readonly tier?: string;
  readonly fiveHourRemainingPct?: number;
  readonly sevenDayRemainingPct?: number;
}

function slugProvider(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "provider";
}

function toClampedPct(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.round(Math.max(0, Math.min(100, value)));
}

function normalizeEntry(
  item: Pick<AccountQuotaProviderItem, "provider" | "accountName" | "tier" | "fiveHourRemainingPct" | "sevenDayRemainingPct"> | null | undefined,
  index: number,
  fallbackProvider?: string,
): StoredSubscriptionQuota | null {
  if (!item || typeof item !== "object") return null;
  const providerId = (typeof item.provider === "string" ? item.provider : (fallbackProvider ?? "")).trim();
  const accountName = (typeof item.accountName === "string" ? item.accountName : "").trim();
  const fiveHourRemainingPct = toClampedPct(item.fiveHourRemainingPct);
  const sevenDayRemainingPct = toClampedPct(item.sevenDayRemainingPct);
  if (
    !providerId &&
    !accountName &&
    fiveHourRemainingPct === undefined &&
    sevenDayRemainingPct === undefined
  ) {
    return null;
  }
  const providerName = providerId || accountName || "Subscription";
  return {
    id: `${index}-${slugProvider(providerId || accountName || "account")}`,
    providerId,
    providerName,
    accountName,
    tier: item.tier,
    fiveHourRemainingPct,
    sevenDayRemainingPct,
  };
}

/**
 * Normalize stored subscription quotas across any number of providers (Anthropic/Claude, OpenAI/GPT,
 * Google/Gemini, etc.) using a single vendor-agnostic schema with zero hardcoded vendor branches.
 */
export function normalizeStoredSubscriptionQuotas(
  quota: AccountQuotaSnapshot | null,
): StoredSubscriptionQuota[] {
  if (!quota) return [];
  if (Array.isArray(quota.providers) && quota.providers.length > 0) {
    const fallbackProvider = quota.providers.length === 1 ? quota.provider : undefined;
    const normalized = quota.providers
      .map((entry, idx) => normalizeEntry(entry, idx, fallbackProvider))
      .filter((entry): entry is StoredSubscriptionQuota => entry !== null);
    if (normalized.length > 0) return normalized;
  }
  const topLevel = normalizeEntry(quota, 0);
  return topLevel ? [topLevel] : [];
}

/** Resolve warning/error tone when any remaining quota window is critically low. */
export function subscriptionQuotaTone(
  fiveHourPct?: number,
  sevenDayPct?: number,
): StatusBarItem["tone"] {
  const nums = [toClampedPct(fiveHourPct), toClampedPct(sevenDayPct)].filter(
    (n): n is number => n !== undefined,
  );
  if (nums.length === 0) return "neutral";
  const lowest = Math.min(...nums);
  if (lowest <= 5) return "err";
  if (lowest <= 15) return "warn";
  return "neutral";
}

/**
 * Build uniform StatusBarItem slots for all stored provider subscriptions:
 * `[ProviderLogo] 5h XX% · 7d YY%` (clicking opens Settings -> Models & Providers).
 */
export function buildSubscriptionStatusBarItems(options: {
  readonly quota: AccountQuotaSnapshot | null;
  readonly loggedInAccountLabel?: string | null;
  readonly isZh: boolean;
  readonly onOpenSettings: () => void;
}): StatusBarItem[] {
  const entries = normalizeStoredSubscriptionQuotas(options.quota);
  if (entries.length > 0) {
    const single = entries.length === 1;
    const seenSlugs = new Map<string, number>();
    return entries.map((entry, index) => {
      const pctParts: string[] = [];
      if (entry.fiveHourRemainingPct !== undefined) pctParts.push(`5h ${entry.fiveHourRemainingPct}%`);
      if (entry.sevenDayRemainingPct !== undefined) pctParts.push(`7d ${entry.sevenDayRemainingPct}%`);
      const hasNumbers = pctParts.length > 0;
      const resolvedAccount = single
        ? resolveAccountDisplayName(
            {
              accountName: entry.accountName,
              fiveHourRemainingPct: entry.fiveHourRemainingPct ?? 0,
              sevenDayRemainingPct: entry.sevenDayRemainingPct ?? 0,
            },
            options.loggedInAccountLabel ?? "",
          )
        : entry.accountName;
      const pctText = hasNumbers ? pctParts.join(" · ") : (resolvedAccount || entry.providerName);
      const slug = slugProvider(entry.providerId || resolvedAccount || String(index));
      const nextCount = (seenSlugs.get(slug) ?? 0) + 1;
      seenSlugs.set(slug, nextCount);
      const testID =
        index === 0
          ? "statusbar-quota"
          : nextCount === 1
            ? `statusbar-quota-${slug}`
            : `statusbar-quota-${slug}-${nextCount}`;
      return {
        id: single ? "quota" : `quota-${index}-${slug}`,
        align: "left",
        label: pctText,
        detail: single && hasNumbers && resolvedAccount ? resolvedAccount : undefined,
        tone: subscriptionQuotaTone(entry.fiveHourRemainingPct, entry.sevenDayRemainingPct),
        providerId: entry.providerId || undefined,
        providerName: entry.providerName,
        onPress: options.onOpenSettings,
        testID,
        maxWidth: single ? 300 : 185,
      };
    });
  }

  const fallbackAccount = options.loggedInAccountLabel?.trim();
  if (fallbackAccount) {
    return [
      {
        id: "quota",
        align: "left",
        label: options.isZh ? `账号 ${fallbackAccount}` : fallbackAccount,
        tone: "neutral",
        onPress: options.onOpenSettings,
        testID: "statusbar-quota",
        maxWidth: 260,
      },
    ];
  }

  return [
    {
      id: "quota",
      align: "left",
      label: options.isZh ? "未登录" : "Sign in",
      tone: "neutral",
      onPress: options.onOpenSettings,
      testID: "statusbar-quota",
      maxWidth: 160,
    },
  ];
}
