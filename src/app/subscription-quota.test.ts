import { expect, test } from "nsh/test";
import type { AccountQuotaSnapshot } from "../client/types";
import {
  buildSubscriptionStatusBarItems,
  normalizeStoredSubscriptionQuotas,
  subscriptionQuotaTone,
} from "./subscription-quota";

test("normalizeStoredSubscriptionQuotas handles single top-level subscription and multi-provider subscriptions uniformly", () => {
  const singleTopLevel: AccountQuotaSnapshot = {
    provider: "anthropic",
    accountName: "Gyoungwe",
    fiveHourRemainingPct: 78,
    sevenDayRemainingPct: 42,
  };
  const singleNormalized = normalizeStoredSubscriptionQuotas(singleTopLevel);
  expect(singleNormalized.length).toBe(1);
  expect(singleNormalized[0]!.providerId).toBe("anthropic");
  expect(singleNormalized[0]!.fiveHourRemainingPct).toBe(78);
  expect(singleNormalized[0]!.sevenDayRemainingPct).toBe(42);

  const multiProvider: AccountQuotaSnapshot = {
    provider: "anthropic",
    accountName: "Gyoungwe",
    fiveHourRemainingPct: 78,
    sevenDayRemainingPct: 42,
    providers: [
      { provider: "anthropic", accountName: "Gyoungwe", fiveHourRemainingPct: 78, sevenDayRemainingPct: 42 },
      { provider: "openai", accountName: "lab-gpt", fiveHourRemainingPct: 91, sevenDayRemainingPct: 64 },
      { provider: "google-antigravity", accountName: "team-gem", fiveHourRemainingPct: 12, sevenDayRemainingPct: 55 },
    ],
  };
  const multiNormalized = normalizeStoredSubscriptionQuotas(multiProvider);
  expect(multiNormalized.map((x) => x.providerId)).toEqual(["anthropic", "openai", "google-antigravity"]);
});

test("buildSubscriptionStatusBarItems renders vendor-agnostic providerId + 5h/7d slots for single and multi-provider subscriptions", () => {
  let clicked = 0;
  const openSettings = () => { clicked += 1; };

  // 1. Single provider
  const singleItems = buildSubscriptionStatusBarItems({
    quota: { provider: "anthropic", accountName: "Gyoungwe", fiveHourRemainingPct: 78, sevenDayRemainingPct: 42 },
    isZh: true,
    onOpenSettings: openSettings,
  });
  expect(singleItems.length).toBe(1);
  expect(singleItems[0]!.testID).toBe("statusbar-quota");
  expect(singleItems[0]!.providerId).toBe("anthropic");
  expect(singleItems[0]!.label).toBe("5h 78% · 7d 42%");
  expect(singleItems[0]!.detail).toBe("Gyoungwe");
  expect(singleItems[0]!.tone).toBe("neutral");
  singleItems[0]!.onPress?.();
  expect(clicked).toBe(1);

  // 2. Multi-provider (Anthropic + OpenAI GPT + Google Antigravity)
  const multiItems = buildSubscriptionStatusBarItems({
    quota: {
      provider: "anthropic",
      accountName: "Gyoungwe",
      fiveHourRemainingPct: 78,
      sevenDayRemainingPct: 42,
      providers: [
        { provider: "anthropic", accountName: "Gyoungwe", fiveHourRemainingPct: 78, sevenDayRemainingPct: 42 },
        { provider: "openai", accountName: "lab-gpt", fiveHourRemainingPct: 91, sevenDayRemainingPct: 64 },
        { provider: "google-antigravity", accountName: "team-gem", fiveHourRemainingPct: 4, sevenDayRemainingPct: 55 },
      ],
    },
    isZh: true,
    onOpenSettings: openSettings,
  });
  expect(multiItems.length).toBe(3);
  expect(multiItems.map((i) => i.providerId)).toEqual(["anthropic", "openai", "google-antigravity"]);
  expect(multiItems.map((i) => i.label)).toEqual([
    "5h 78% · 7d 42%",
    "5h 91% · 7d 64%",
    "5h 4% · 7d 55%",
  ]);
  expect(multiItems.map((i) => i.testID)).toEqual([
    "statusbar-quota",
    "statusbar-quota-openai",
    "statusbar-quota-google-antigravity",
  ]);
  expect(multiItems[2]!.tone).toBe("err");
  expect(subscriptionQuotaTone(15, 60)).toBe("warn");
  expect(subscriptionQuotaTone(50, 50)).toBe("neutral");

  // 3. Fallback when logged in without quota numbers, and when signed out
  const acctOnly = buildSubscriptionStatusBarItems({
    quota: null,
    loggedInAccountLabel: "Gyoungwe",
    isZh: true,
    onOpenSettings: openSettings,
  });
  expect(acctOnly[0]!.label).toBe("账号 Gyoungwe");

  const signedOut = buildSubscriptionStatusBarItems({
    quota: null,
    loggedInAccountLabel: null,
    isZh: false,
    onOpenSettings: openSettings,
  });
  expect(signedOut[0]!.label).toBe("Sign in");
});

test("buildSubscriptionStatusBarItems clamps out-of-bounds/NaN percentages, preserves partial windows, deduplicates testIDs, and filters empty provider rows", () => {
  const noop = () => {};

  // Out-of-bounds, fractional, and partial NaN windows
  const clamped = buildSubscriptionStatusBarItems({
    quota: {
      provider: "anthropic",
      accountName: "Gyoungwe",
      fiveHourRemainingPct: -15,
      sevenDayRemainingPct: 142.6,
      providers: [
        { provider: "anthropic", accountName: "Gyoungwe", fiveHourRemainingPct: -15, sevenDayRemainingPct: 142.6 },
        { provider: "openai", accountName: "lab-1", fiveHourRemainingPct: 12.4, sevenDayRemainingPct: Number.NaN },
        { provider: "openai", accountName: "lab-2", fiveHourRemainingPct: Number.POSITIVE_INFINITY, sevenDayRemainingPct: 63.7 },
        { accountName: "custom-acct", fiveHourRemainingPct: 50, sevenDayRemainingPct: 50 },
      ],
    },
    isZh: true,
    onOpenSettings: noop,
  });

  expect(clamped.map((i) => i.label)).toEqual([
    "5h 0% · 7d 100%",
    "5h 12%",
    "7d 64%",
    "5h 50% · 7d 50%",
  ]);
  expect(clamped.map((i) => i.tone)).toEqual(["err", "warn", "neutral", "neutral"]);
  expect(clamped.map((i) => i.testID)).toEqual([
    "statusbar-quota",
    "statusbar-quota-openai",
    "statusbar-quota-openai-2",
    "statusbar-quota-custom-acct",
  ]);
  // Multi-provider row without `provider` must NOT inherit top-level `quota.provider`
  expect(clamped[3]!.providerId).toBeUndefined();

  // All-empty / NaN provider rows fall back cleanly to loggedInAccountLabel or signed-out label
  const allEmpty = buildSubscriptionStatusBarItems({
    quota: {
      provider: "",
      accountName: "",
      fiveHourRemainingPct: Number.NaN,
      sevenDayRemainingPct: Number.NaN,
      providers: [
        { provider: "", accountName: "", fiveHourRemainingPct: Number.NaN, sevenDayRemainingPct: Number.NaN },
      ],
    },
    loggedInAccountLabel: "researcher@lab.edu",
    isZh: true,
    onOpenSettings: noop,
  });
  expect(allEmpty.length).toBe(1);
  expect(allEmpty[0]!.label).toBe("账号 researcher@lab.edu");
  expect(subscriptionQuotaTone(Number.NaN, undefined)).toBe("neutral");
  expect(subscriptionQuotaTone(-10, 80)).toBe("err");
});
