import { effect, signal, Text, View } from "nsh";
import type { DroneClient, UsageCleanupCandidate } from "../../client";
import { InlineBanner, MetaTag, TrayCard, V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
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

function formatCandidateSource(source?: string): string {
  const trimmed = source?.trim();
  if (!trimmed) return "";
  if (trimmed === "global") return waveC3T("idleSourceGlobal");
  if (trimmed === "project") return waveC3T("idleSourceProject");
  if (trimmed === "mcp.json") return waveC3T("idleSourceMcpConfig");
  return trimmed;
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
  let mounted = true;

  effect(() => {
    mounted = true;
    const currentConfirm = confirmKey();
    if (currentConfirm !== null) {
      const target = props.candidates.find((item) => rowKey(item) === currentConfirm);
      if (!target || target.removable === false) {
        confirmKey.set(null);
      }
    }
    return () => {
      mounted = false;
    };
  });

  const isActionDisabled = () =>
    props.pending || busyKey() !== null || typeof props.client.settings.cleanupIdleCapability !== "function";

  const handleCleanup = async (item: UsageCleanupCandidate, action: "disable" | "remove") => {
    if (isActionDisabled()) return;
    if (action === "remove" && item.removable === false) return;
    if (action === "disable" && (item.kind !== "mcp" || item.enabled === false)) return;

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
      if (!mounted) return;
      if (!result?.ok) {
        throw new Error(result?.message || waveC3T("idleCleanupFailed"));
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
      if (!mounted) return;
      notice.set({
        tone: "err",
        text:
          (err instanceof Error && err.message.trim()) ||
          waveC3T("idleCleanupFailed"),
      });
    } finally {
      if (mounted) busyKey.set(null);
    }
  };

  return (
    <If when={props.candidates.length > 0 || notice() !== null}>
      <TrayCard
        testID="usage-idle-cleanup-card"
        density="compact"
        header={
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap" }}>
            <View style={{ gap: SPACE.xxs, flexShrink: 1, minWidth: 0 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {waveC3T("idleCleanupTitle")}
              </Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>
                {waveC3T("idleCleanupSubtitle")}
              </Text>
            </View>
            <If when={props.candidates.length > 0}>
              <MetaTag tone="warn">
                {waveC3T("idleCleanupCountTag", { count: props.candidates.length })}
              </MetaTag>
            </If>
          </View>
        }
      >
        <View style={{ gap: SPACE.sm }}>
          <If when={notice() !== null}>
            <InlineBanner
              testID="usage-idle-cleanup-notice"
              tone={notice()!.tone}
              title={notice()!.text}
            />
          </If>

          <If when={props.candidates.length > 0}>
            <View style={{ gap: SPACE.sm }}>
              <Each of={props.candidates} key={rowKey}>
                {(item) => {
                  const key = () => rowKey(item());
                  const isFirst = () => props.candidates.length > 0 && rowKey(props.candidates[0]!) === key();
                  const confirming = () => confirmKey() === key();
                  const canRemove = () => item().removable !== false;
                  const sourceLabel = () => formatCandidateSource(item().source);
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
                        gap: SPACE.sm,
                        paddingTop: isFirst() ? SPACE.none : SPACE.sm,
                        borderTopWidth: isFirst() ? 0 : 1,
                        borderTopColor: palette().border,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 180, flexWrap: "wrap" }}>
                        <MetaTag tone={item().kind === "mcp" ? "accent" : "default"}>
                          {item().kind === "skill" ? "Skill" : "MCP"}
                        </MetaTag>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                          {item().name}
                        </Text>
                        <If when={Boolean(sourceLabel())}>
                          <MetaTag testID={`idle-cleanup-source-${key()}`}>
                            {sourceLabel()}
                          </MetaTag>
                        </If>
                        <If when={item().kind === "mcp" && item().enabled === false}>
                          <MetaTag testID={`idle-cleanup-disabled-tag-${key()}`}>
                            {waveC3T("idleDisabledTag")}
                          </MetaTag>
                        </If>
                        <If when={Boolean(badgeText())}>
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.dense,
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {badgeText()}
                          </Text>
                        </If>
                      </View>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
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

                        <If when={canRemove() && confirming()}>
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

                        <If when={canRemove()}>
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
                        </If>

                        <If when={!canRemove()}>
                          <MetaTag testID={`idle-cleanup-unremovable-${key()}`}>
                            {waveC3T("idleUnremovableHint")}
                          </MetaTag>
                        </If>
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>
      </TrayCard>
    </If>
  );
}
