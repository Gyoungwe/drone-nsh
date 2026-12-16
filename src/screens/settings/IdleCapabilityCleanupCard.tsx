import { signal, Text, View } from "nsh";
import type { DroneClient, UsageCleanupCandidate } from "../../client";
import { CardFrame, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { waveC3T } from "./strings-wave-c3";

const MS_PER_DAY = 86_400_000;

export function formatCapabilityUsageBadge(
  usageCount?: number,
  lastUsedAt?: string | null,
  idleDays?: number | null,
): string {
  const safeCount =
    typeof usageCount === "number" && Number.isFinite(usageCount) && usageCount >= 0
      ? Math.floor(usageCount)
      : undefined;

  let days: number | undefined;
  if (typeof idleDays === "number" && Number.isFinite(idleDays) && idleDays >= 0) {
    days = Math.floor(idleDays);
  } else if (lastUsedAt) {
    const parsed = Date.parse(lastUsedAt);
    if (Number.isFinite(parsed)) {
      days = Math.max(0, Math.floor((Date.now() - parsed) / MS_PER_DAY));
    }
  }

  if (safeCount === 0) {
    return waveC3T("usageIdleZero");
  }
  if (safeCount !== undefined) {
    if (days === undefined) return waveC3T("usageCountOnly", { count: safeCount });
    if (days === 0) return waveC3T("usageCountToday", { count: safeCount });
    return waveC3T("usageCountDaysAgo", { count: safeCount, days });
  }
  if (days !== undefined) {
    return waveC3T("usageIdleDaysOnly", { days });
  }
  return "";
}

export interface IdleCapabilityCleanupCardProps {
  readonly client: DroneClient;
  readonly candidates: readonly UsageCleanupCandidate[];
  readonly pending: boolean;
  readonly onRefresh: () => void;
}

export function IdleCapabilityCleanupCard(props: IdleCapabilityCleanupCardProps) {
  const confirmKey = signal<string | null>(null);
  const busyKey = signal<string | null>(null);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const rowKey = (item: UsageCleanupCandidate) => `${item.kind}-${item.id}`;
  const isActionDisabled = () =>
    props.pending || busyKey() !== null || typeof props.client.settings.cleanupIdleCapability !== "function";

  const handleCleanup = async (item: UsageCleanupCandidate, action: "disable" | "remove") => {
    if (isActionDisabled()) return;
    const key = rowKey(item);
    if (action === "remove" && confirmKey() !== key) {
      confirmKey.set(key);
      notice.set(null);
      return;
    }

    busyKey.set(key);
    confirmKey.set(null);
    notice.set(null);
    try {
      const result = await props.client.settings.cleanupIdleCapability!({
        kind: item.kind,
        id: item.id,
        action,
      });
      if (!result.ok) {
        throw new Error(result.message || waveC3T("idleCleanupFailed"));
      }
      notice.set({
        tone: "ok",
        text:
          action === "disable"
            ? waveC3T("idleDisabledNotice", { name: item.name })
            : waveC3T("idleRemovedNotice", { name: item.name }),
      });
      props.onRefresh();
    } catch (err) {
      notice.set({
        tone: "err",
        text:
          (err instanceof Error && err.message.trim()) ||
          waveC3T("idleCleanupFailed"),
      });
    } finally {
      busyKey.set(null);
    }
  };

  return (
    <If when={props.candidates.length > 0 || notice() !== null}>
      <CardFrame testID="usage-idle-cleanup-card" density="compact">
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                {waveC3T("idleCleanupTitle")}
              </Text>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {waveC3T("idleCleanupSubtitle")}
              </Text>
            </View>
            <If when={props.candidates.length > 0}>
              <MetaTag tone="warn">
                {waveC3T("idleCleanupCountTag", { count: props.candidates.length })}
              </MetaTag>
            </If>
          </View>

          <If when={notice() !== null}>
            <InlineBanner
              testID="usage-idle-cleanup-notice"
              tone={notice()!.tone}
              title={notice()!.text}
            />
          </If>

          <If when={props.candidates.length > 0}>
            <View style={{ gap: 6 }}>
              <Each of={props.candidates} key={rowKey}>
                {(item) => {
                  const key = () => rowKey(item());
                  const confirming = () => confirmKey() === key();
                  const badgeText = () =>
                    formatCapabilityUsageBadge(
                      item().usageCount,
                      item().lastUsedAt,
                      item().idleDays,
                    );
                  return (
                    <View
                      testID={`idle-cleanup-row-${key()}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().canvas,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 180, flexWrap: "wrap" }}>
                        <MetaTag tone={item().kind === "mcp" ? "accent" : "default"}>
                          {item().kind === "skill" ? "Skill" : "MCP"}
                        </MetaTag>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                          {item().name}
                        </Text>
                        <If when={Boolean(badgeText())}>
                          <Text
                            style={{
                              fontSize: 11,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {badgeText()}
                          </Text>
                        </If>
                      </View>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <If when={item().kind === "mcp" && item().enabled !== false && !confirming()}>
                          <V2Button
                            testID={`idle-cleanup-disable-${key()}`}
                            variant="secondary"
                            size="xs"
                            disabled={isActionDisabled()}
                            onPress={() => void handleCleanup(item(), "disable")}
                          >
                            {waveC3T("idleDisableBtn")}
                          </V2Button>
                        </If>

                        <If when={confirming()}>
                          <V2Button
                            testID={`idle-cleanup-cancel-${key()}`}
                            variant="ghost"
                            size="xs"
                            disabled={busyKey() !== null}
                            onPress={() => confirmKey.set(null)}
                          >
                            {waveC3T("idleCancelBtn")}
                          </V2Button>
                        </If>

                        <V2Button
                          testID={
                            confirming()
                              ? `idle-cleanup-confirm-remove-${key()}`
                              : `idle-cleanup-remove-${key()}`
                          }
                          variant={confirming() ? "destructive" : "ghost"}
                          size="xs"
                          disabled={isActionDisabled()}
                          onPress={() => void handleCleanup(item(), "remove")}
                        >
                          {confirming()
                            ? waveC3T("idleConfirmRemoveBtn")
                            : waveC3T("idleRemoveBtn")}
                        </V2Button>
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>
      </CardFrame>
    </If>
  );
}
