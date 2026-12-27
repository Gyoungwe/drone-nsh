import { effect, signal, Text, View } from "nsh";
import { isPendingMemoryConflict, type MemoryConflictDecision, type MemoryConflictItem } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { CountBadge, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ConflictDiffSpans } from "../knowledge/ConflictDiffSpans";
import { computeConflictWordDiff } from "../knowledge/memory-conflict-diff";

export interface InspectorMemoryConflictCardProps {
  readonly conflicts?: readonly MemoryConflictItem[];
  readonly onResolve?: (conflictId: string, decision: MemoryConflictDecision) => Promise<boolean> | void;
  readonly testID?: string;
}

/**
 * Compact L3 conflict resolution card pinned at top of Right Inspector Links tab.
 * Renders ZERO height when `conflicts` has 0 pending items (zero idle visual noise).
 */
export function InspectorMemoryConflictCard(props: InspectorMemoryConflictCardProps) {
  const zh = () => language() === "zh";
  const busyIds = signal<ReadonlySet<string>>(new Set());
  const resolveErr = signal<string | null>(null);
  let disposed = false;
  effect(() => () => { disposed = true; });

  const isLockedRule = (c: MemoryConflictItem | undefined) =>
    Boolean(c && (c.kind === "locked_rule" || c.existingLocked || c.reason === "touches_locked_rule"));
  const pendingConflicts = () => (props.conflicts ?? []).filter(isPendingMemoryConflict);

  const resolve = async (conflictId: string, decision: MemoryConflictDecision) => {
    if (!props.onResolve || busyIds().has(conflictId)) return;
    resolveErr.set(null);
    const next = new Set(busyIds());
    next.add(conflictId);
    busyIds.set(next);
    try {
      const ok = await props.onResolve(conflictId, decision);
      if (!disposed && ok === false) {
        resolveErr.set(zh() ? "冲突处理失败，请重试。" : "Failed to resolve conflict. Try again.");
      }
    } catch (err) {
      if (!disposed) {
        resolveErr.set(err instanceof Error ? err.message : (zh() ? "冲突处理失败，请重试。" : "Failed to resolve conflict. Try again."));
      }
    } finally {
      if (!disposed) {
        const updated = new Set(busyIds());
        updated.delete(conflictId);
        busyIds.set(updated);
      }
    }
  };

  return (
    <If when={pendingConflicts().length > 0}>
      <View
        testID={props.testID ?? "inspector-memory-conflict-card"}
        style={{
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          borderLeftWidth: 3,
          borderLeftColor: palette().warn,
          backgroundColor: palette().warnSurface,
          paddingHorizontal: SPACE.mdOptical,
          paddingVertical: SPACE.sm,
          gap: SPACE.sm,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
            <UiIcon
              name={isLockedRule(pendingConflicts()[0]) ? "lock" : "alert-triangle"}
              size={13}
              color={palette().warn}
            />
            <Text
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {isLockedRule(pendingConflicts()[0])
                ? (zh() ? "触碰已加锁铁律" : "Locked Rule Conflict")
                : (zh() ? "规则冲突待确认" : "Memory Rule Conflict")}
            </Text>
          </View>
          <CountBadge testID="inspector-memory-conflict-badge" tone="warn" count={pendingConflicts().length} />
        </View>

        <View style={{ gap: SPACE.sm }}>
          <Each of={pendingConflicts()} key={(c) => c.conflictId}>
            {(item) => {
              const diff = () => computeConflictWordDiff(
                item().existingText ?? item().existingContent ?? "",
                item().candidateText ?? item().candidateContent ?? "",
              );
              return (
              <View
                testID={`inspector-conflict-${item().conflictId}`}
                style={{
                  paddingTop: SPACE.smOptical,
                  borderTopWidth: 1,
                  borderTopColor: palette().border,
                  gap: SPACE.smOptical,
                }}
              >
                <View style={{ gap: SPACE.xxs, minWidth: 0 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
                    {(() => {
                      const title = item().existingTitle?.trim();
                      if (isLockedRule(item())) {
                        return zh() ? (title ? `已加锁铁律：${title}` : "已加锁铁律") : (title ? `Locked rule: ${title}` : "Locked rule");
                      }
                      return zh() ? (title ? `现有规则：${title}` : "现有规则") : (title ? `Existing: ${title}` : "Existing");
                    })()}
                  </Text>
                  <ConflictDiffSpans
                    spans={diff().existingSpans}
                    testID={`inspector-conflict-existing-diff-${item().conflictId}`}
                    fontSize={TYPOGRAPHY.fontSize.xs}
                    lineHeight={16}
                    baseColor={palette().ink}
                  />
                </View>

                <View style={{ gap: SPACE.xxs, minWidth: 0 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn }}>
                    {(() => {
                      const title = item().candidateTitle?.trim();
                      return zh() ? (title ? `新提取候选：${title}` : "新提取候选") : (title ? `New candidate: ${title}` : "New candidate");
                    })()}
                  </Text>
                  <ConflictDiffSpans
                    spans={diff().candidateSpans}
                    testID={`inspector-conflict-candidate-diff-${item().conflictId}`}
                    fontSize={TYPOGRAPHY.fontSize.xs}
                    lineHeight={16}
                    baseColor={palette().inkMuted}
                  />
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, paddingTop: SPACE.xxs }}>
                  <V2Button
                    testID={`conflict-keep-${item().conflictId}`}
                    variant="secondary"
                    size="xs"
                    disabled={!props.onResolve || busyIds().has(item().conflictId)}
                    onPress={() => void resolve(item().conflictId, "keep_existing")}
                  >
                    {isLockedRule(item())
                      ? (zh() ? "保留铁律" : "Keep Locked")
                      : (zh() ? "保留原规则" : "Keep Existing")}
                  </V2Button>
                  <V2Button
                    testID={`conflict-adopt-${item().conflictId}`}
                    variant="ghost"
                    size="xs"
                    disabled={!props.onResolve || busyIds().has(item().conflictId)}
                    onPress={() => void resolve(item().conflictId, "adopt_new")}
                  >
                    {zh() ? "采纳新规则" : "Adopt New"}
                  </V2Button>
                </View>
              </View>
              );
            }}
          </Each>
          <If when={Boolean(resolveErr())}>
            <Text testID="inspector-conflict-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>
              {resolveErr() ?? ""}
            </Text>
          </If>
        </View>
      </View>
    </If>
  );
}
