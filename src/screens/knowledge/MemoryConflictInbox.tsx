import { effect, signal, Text, View, windowSize } from "nsh";
import { isPendingMemoryConflict, type MemoryConflictDecision, type MemoryConflictItem } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { InlineBanner, MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { computeConflictWordDiff, type ConflictDiffSpan } from "./memory-conflict-diff";

export type { MemoryConflictDecision, MemoryConflictItem };

export interface MemoryConflictInboxProps {
  readonly conflicts: readonly MemoryConflictItem[];
  readonly stageWidth?: number;
  readonly busyConflictId?: string | null;
  readonly onResolve: (conflictId: string, decision: MemoryConflictDecision) => void | Promise<void>;
  readonly testID?: string;
}

export function conflictReasonLabel(reason: string, zh: boolean): string {
  switch (reason) {
    case "touches_locked_rule": return zh ? "触碰已加锁铁律" : "Touches locked rule";
    case "contradicts_high_confidence_rule": return zh ? "高置信规则冲突" : "Rule contradiction";
    case "bulk_archive_over_threshold": return zh ? "批量归档超阈值" : "Bulk archive threshold";
    case "strict_approval_mode_enabled": return zh ? "严格审批模式" : "Strict approval";
    default: return zh ? "规则冲突" : "Rule conflict";
  }
}

/**
 * Section 2 of SharedMemoryPane: L3 Conflict Inbox.
 * Auto-hides completely when `conflicts.length === 0`.
 */
export function MemoryConflictInbox(props: MemoryConflictInboxProps) {
  const isZh = () => language() === "zh";
  const localBusyId = signal<string | null>(null);
  const errorNotice = signal<string | null>(null);
  let disposed = false;
  effect(() => () => { disposed = true; });

  const pendingConflicts = () => props.conflicts.filter(isPendingMemoryConflict);
  const isSideBySide = () => (props.stageWidth ?? windowSize().width) >= 720;
  const isBusyFor = (id: string) => props.busyConflictId === id || localBusyId() === id;
  const paneStyle = () => ({
    flex: 1, minWidth: 0, backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.control, padding: SPACE.md, gap: SPACE.xs,
  });

  const handleResolve = async (conflictId: string, decision: MemoryConflictDecision) => {
    if (isBusyFor(conflictId)) return;
    localBusyId.set(conflictId);
    errorNotice.set(null);
    try {
      await props.onResolve(conflictId, decision);
    } catch (err) {
      if (!disposed) errorNotice.set(actionError(err, "冲突处理失败，请重试。", "Failed to resolve conflict. Please try again."));
    } finally {
      if (!disposed && localBusyId() === conflictId) localBusyId.set(null);
    }
  };

  const renderDiffSpans = (spans: readonly ConflictDiffSpan[], testID: string) => (
    <View testID={testID} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline" }}>
      <Each of={spans} key={(_, idx) => String(idx)}>
        {(span) => (
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.sm,
              lineHeight: 20,
              color: span().kind === "removed" ? palette().destructive : span().kind === "added" ? palette().ok : palette().ink,
              backgroundColor: span().kind === "removed" ? palette().destructiveSurface : span().kind === "added" ? palette().okSurface : "transparent",
              fontWeight: span().kind === "same" ? "400" : "600",
              borderRadius: span().kind === "same" ? RADIUS.none : RADIUS.swatch,
              paddingHorizontal: span().kind === "same" ? SPACE.none : SPACE.xxs,
            }}
          >
            {span().text}
          </Text>
        )}
      </Each>
    </View>
  );

  return (
    <If when={pendingConflicts().length > 0}>
      <View
        testID={props.testID ?? "memory-conflict-inbox"}
        style={{ paddingBottom: SPACE.md, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.sm }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <UiIcon name="alert-triangle" size={14} color={palette().warn} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "需你确认的冲突" : "Conflicts Requiring Review"}
          </Text>
          <View testID="memory-conflict-count" style={{ paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xxs, borderRadius: RADIUS.pill, backgroundColor: palette().warnSurface }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().warn }}>
              {String(pendingConflicts().length)}
            </Text>
          </View>
        </View>

        <If when={Boolean(errorNotice())}>
          <InlineBanner testID="memory-conflict-error-banner" tone="warn" title={errorNotice() ?? ""} />
        </If>

        <View style={{ gap: SPACE.md }}>
          <Each of={pendingConflicts()} key={(item) => item.conflictId}>
            {(item) => {
              const diff = () => computeConflictWordDiff(
                item().existingText ?? item().existingContent ?? "",
                item().candidateText ?? item().candidateContent ?? "",
              );
              return (
              <View
                testID={`memory-conflict-card-${item().conflictId}`}
                style={{ borderLeftWidth: 2, borderLeftColor: palette().warn, paddingLeft: SPACE.md, paddingVertical: SPACE.xs, gap: SPACE.sm }}
              >
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
                  <MetaTag testID={`memory-conflict-reason-${item().conflictId}`} tone="warn">
                    {conflictReasonLabel(item().reason, isZh())}
                  </MetaTag>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                    {item().createdAt.slice(0, 16).replace("T", " ")}
                  </Text>
                </View>

                <View testID={`memory-conflict-compare-${item().conflictId}`} style={{ flexDirection: isSideBySide() ? "row" : "column", gap: SPACE.sm }}>
                  <View style={paneStyle()}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
                        {isZh() ? "现有铁律 / 记忆" : "Existing Rule / Memory"}
                      </Text>
                      <If when={Boolean(item().existingLocked)}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                          <UiIcon name="lock" size={12} color={palette().warn} />
                          <MetaTag testID={`memory-conflict-locked-${item().conflictId}`} tone="warn">
                            {isZh() ? "已加锁" : "Locked"}
                          </MetaTag>
                        </View>
                      </If>
                    </View>
                    <If when={Boolean(item().existingTitle)}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{item().existingTitle ?? ""}</Text>
                    </If>
                    {renderDiffSpans(diff().existingSpans, `memory-conflict-existing-diff-${item().conflictId}`)}
                  </View>

                  <View style={paneStyle()}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().primary }}>
                      {isZh() ? "新提取候选" : "New Candidate"}
                    </Text>
                    <If when={Boolean(item().candidateTitle)}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{item().candidateTitle ?? ""}</Text>
                    </If>
                    {renderDiffSpans(diff().candidateSpans, `memory-conflict-candidate-diff-${item().conflictId}`)}
                  </View>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
                  <V2Button testID={`memory-conflict-keep-${item().conflictId}`} variant="secondary" size="xs" disabled={isBusyFor(item().conflictId)} onPress={() => void handleResolve(item().conflictId, "keep_existing")}>
                    {isZh() ? "保留原规则" : "Keep Existing"}
                  </V2Button>
                  <V2Button testID={`memory-conflict-adopt-${item().conflictId}`} variant="primary" size="xs" disabled={isBusyFor(item().conflictId)} busy={isBusyFor(item().conflictId)} onPress={() => void handleResolve(item().conflictId, "adopt_new")}>
                    {isZh() ? "采纳新规则" : "Adopt New"}
                  </V2Button>
                  <V2Button testID={`memory-conflict-both-${item().conflictId}`} variant="ghost" size="xs" disabled={isBusyFor(item().conflictId)} onPress={() => void handleResolve(item().conflictId, "keep_both")}>
                    {isZh() ? "两者并存" : "Keep Both"}
                  </V2Button>
                </View>
              </View>
              );
            }}
          </Each>
        </View>
      </View>
    </If>
  );
}
