import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { AccountQuotaProviderItem, AccountQuotaSnapshot } from "../../client";
import { canonicalProviderId, providerTitle } from "../../client/model-options";
import { UiIcon } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { clampPct } from "./helpers";
import { settingsInsetStyle } from "./SettingsSectionCard";
import { settingsT } from "./strings";
import { iaT } from "./strings-ia";

/** Every subscription entry in a quota snapshot (multi-provider list, or the legacy top-level fields). */
export function quotaEntries(q: AccountQuotaSnapshot | null): AccountQuotaProviderItem[] {
  if (!q) return [];
  if (q.providers && q.providers.length > 0) return [...q.providers];
  if (!q.accountName) return [];
  return [
    {
      provider: q.provider,
      accountName: q.accountName,
      tier: q.tier,
      fiveHourRemainingPct: q.fiveHourRemainingPct,
      sevenDayRemainingPct: q.sevenDayRemainingPct,
    },
  ];
}

/** The quota entry that belongs to one provider card (matched on the canonical provider id). */
export function quotaForProvider(
  entries: readonly AccountQuotaProviderItem[],
  providerId: string,
): AccountQuotaProviderItem | null {
  const target = canonicalProviderId(providerId);
  return entries.find((e) => e.provider && canonicalProviderId(e.provider) === target) ?? null;
}

/** Entries whose provider has no card on the page (shown together so no quota is dropped). */
export function orphanQuotaEntries(
  entries: readonly AccountQuotaProviderItem[],
  providerIds: readonly string[],
): AccountQuotaProviderItem[] {
  const known = new Set(providerIds.map(canonicalProviderId));
  return entries.filter((e) => !e.provider || !known.has(canonicalProviderId(e.provider)));
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function QuotaMeter(props: { testID: string; label: string; pct: number; tone: "ink" | "ok" }) {
  const pct = () => clampPct(props.pct);
  const lowColor = () => (pct() <= 5 ? palette().destructive : pct() <= 15 ? palette().warn : null);
  return (
    <View style={{ flex: 1, minWidth: 140, gap: 4 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
        <Text style={{ fontSize: 11, color: palette().inkMuted }}>{`${props.label} ${iaT("quotaRemaining")}`}</Text>
        <Text
          testID={props.testID}
          style={{ fontSize: 12, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
        >
          {`${pct()}%`}
        </Text>
      </View>
      <View style={{ height: 4, borderRadius: RADIUS.pill, backgroundColor: palette().border, overflow: "hidden" }}>
        <View
          style={{
            height: 4,
            width: `${pct()}%`,
            borderRadius: RADIUS.pill,
            backgroundColor: lowColor() ?? (props.tone === "ok" ? palette().ok : palette().ink),
          }}
        />
      </View>
    </View>
  );
}

export interface ProviderQuotaStripProps {
  /** Suffix for testIDs, usually the provider id. */
  readonly id: string;
  readonly entry: AccountQuotaProviderItem;
  readonly updatedAt: number | null;
  /** Re-reads quota from the host; rejects when the refresh failed. */
  readonly onRefresh?: () => Promise<void>;
}

/** One borderless quota row inside a provider card: account, 5h / 7d meters, updated time, refresh. */
export function ProviderQuotaStrip(props: ProviderQuotaStripProps) {
  const refreshing = signal(false);
  const failed = signal(false);

  const refresh = async () => {
    if (!props.onRefresh || refreshing()) return;
    refreshing.set(true);
    failed.set(false);
    try {
      await props.onRefresh();
    } catch {
      failed.set(true);
    } finally {
      refreshing.set(false);
    }
  };

  const title = () => (props.entry.provider ? providerTitle(props.entry.provider) : props.entry.accountName);
  const meta = () =>
    [
      props.entry.accountName,
      props.entry.tier ? settingsT("subscriptionTier", { tier: props.entry.tier }) : "",
      props.updatedAt ? iaT("quotaUpdatedAt", { time: formatClock(props.updatedAt) }) : "",
    ].filter(Boolean).join(" · ");

  return (
    <View testID={`settings-provider-quota-${props.id}`} style={{ ...settingsInsetStyle(), gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{settingsT("sectionAccountQuota")}</Text>
          <Text
            testID={`settings-provider-quota-meta-${props.id}`}
            style={{ flexShrink: 1, fontSize: 11, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}
          >
            {meta() || title()}
          </Text>
        </View>
        <If when={props.onRefresh !== undefined}>
          <Button
            testID={`settings-provider-quota-refresh-${props.id}`}
            accessibilityLabel={iaT("quotaRefresh")}
            disabled={refreshing()}
            onPress={() => void refresh()}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: RADIUS.control,
            }}
            hoverStyle={{ backgroundColor: palette().surfaceHover }}
          >
            <UiIcon name="refresh-cw" size={12} color={refreshing() ? palette().inkSubtle : palette().inkMuted} strokeWidth={1.8} />
            <Text style={{ fontSize: 11, color: refreshing() ? palette().inkSubtle : palette().inkMuted }}>
              {refreshing() ? iaT("quotaRefreshing") : iaT("quotaRefresh")}
            </Text>
          </Button>
        </If>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <QuotaMeter
          testID={`settings-provider-quota-5h-${props.id}`}
          label={iaT("quotaFiveHour")}
          pct={props.entry.fiveHourRemainingPct}
          tone="ink"
        />
        <QuotaMeter
          testID={`settings-provider-quota-7d-${props.id}`}
          label={iaT("quotaSevenDay")}
          pct={props.entry.sevenDayRemainingPct}
          tone="ok"
        />
      </View>

      <If when={failed()}>
        <Text testID={`settings-provider-quota-error-${props.id}`} style={{ fontSize: 11, color: palette().destructive }}>
          {iaT("quotaRefreshFailed")}
        </Text>
      </If>
    </View>
  );
}
