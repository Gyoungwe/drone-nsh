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

function toFinitePct(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function normalizeEntry(
  item: Pick<AccountQuotaProviderItem, "provider" | "accountName" | "tier" | "fiveHourRemainingPct" | "sevenDayRemainingPct">,
  index: number,
  fallbackProvider?: string,
): StoredSubscriptionQuota {
  const providerId = (item.provider ?? fallbackProvider ?? "").trim();
  const accountName = (item.accountName ?? "").trim();
  const providerName = providerId || accountName || "Subscription";
  return {
    id: `${index}-${slugProvider(providerId || accountName || "account")}`,
    providerId,
    providerName,
    accountName,
    tier: item.tier,
    fiveHourRemainingPct: toFinitePct(item.fiveHourRemainingPct),
    sevenDayRemainingPct: toFinitePct(item.sevenDayRemainingPct),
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
    return quota.providers.map((entry, idx) => normalizeEntry(entry, idx, quota.provider));
  }
  const hasTopLevelData =
    Boolean(quota.provider?.trim()) ||
    Boolean(quota.accountName?.trim()) ||
    toFinitePct(quota.fiveHourRemainingPct) !== undefined ||
    toFinitePct(quota.sevenDayRemainingPct) !== undefined;
  if (!hasTopLevelData) return [];
  return [normalizeEntry(quota, 0)];
}

/** Resolve warning/error tone when any remaining quota window is critically low. */
export function subscriptionQuotaTone(
  fiveHourPct?: number,
  sevenDayPct?: number,
): StatusBarItem["tone"] {
  const nums = [fiveHourPct, sevenDayPct].filter((n): n is number => typeof n === "number" && Number.isFinite(n));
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
    return entries.map((entry, index) => {
      const hasNumbers = entry.fiveHourRemainingPct !== undefined && entry.sevenDayRemainingPct !== undefined;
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
      const pctText = hasNumbers
        ? `5h ${entry.fiveHourRemainingPct}% · 7d ${entry.sevenDayRemainingPct}%`
        : resolvedAccount || entry.providerName;
      const slug = slugProvider(entry.providerId || resolvedAccount || String(index));
      return {
        id: single ? "quota" : `quota-${index}-${slug}`,
        align: "left",
        label: pctText,
        detail: single && hasNumbers && resolvedAccount ? resolvedAccount : undefined,
        tone: subscriptionQuotaTone(entry.fiveHourRemainingPct, entry.sevenDayRemainingPct),
        providerId: entry.providerId || undefined,
        providerName: entry.providerName,
        onPress: options.onOpenSettings,
        testID: index === 0 ? "statusbar-quota" : `statusbar-quota-${slug}`,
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
