import { signal, Text, View } from "nsh";
import type { MemoryConflictDecision, MemoryConflictItem } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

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

  const pendingConflicts = () =>
    (props.conflicts ?? []).filter((c) => !c.status || c.status === "pending");

  const resolve = (conflictId: string, decision: MemoryConflictDecision) => {
    if (!props.onResolve || busyIds().has(conflictId)) return;
    const next = new Set(busyIds());
    next.add(conflictId);
    busyIds.set(next);
    void Promise.resolve(props.onResolve(conflictId, decision)).finally(() => {
      const updated = new Set(busyIds());
      updated.delete(conflictId);
      busyIds.set(updated);
    });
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
              name={pendingConflicts()[0]?.kind === "locked_rule" ? "lock" : "alert-triangle"}
              size={13}
              color={palette().warn}
            />
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {pendingConflicts()[0]?.kind === "locked_rule"
                ? (zh() ? "触碰已加锁铁律" : "Locked Rule Conflict")
                : (zh() ? "规则冲突待确认" : "Memory Rule Conflict")}
            </Text>
          </View>
          <StatusChip testID="inspector-memory-conflict-badge" tone="warn">
            {String(pendingConflicts().length)}
          </StatusChip>
        </View>

        <View style={{ gap: SPACE.sm }}>
          <Each of={pendingConflicts()} key={(c) => c.conflictId}>
            {(item) => (
              <View
                testID={`inspector-conflict-${item().conflictId}`}
                style={{
                  paddingTop: SPACE.smOptical,
                  borderTopWidth: 1,
                  borderTopColor: palette().border,
                  gap: SPACE.smOptical,
                }}
              >
                <View style={{ gap: SPACE.xxs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
                    {item().kind === "locked_rule"
                      ? (zh() ? `已加锁铁律：${item().existingTitle ?? ""}` : `Locked rule: ${item().existingTitle ?? ""}`)
                      : (zh() ? `现有规则：${item().existingTitle ?? ""}` : `Existing: ${item().existingTitle ?? ""}`)}
                  </Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
                    {item().existingText ?? item().existingContent ?? ""}
                  </Text>
                </View>

                <View style={{ gap: SPACE.xxs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn }}>
                    {zh() ? `新提取候选：${item().candidateTitle ?? ""}` : `New candidate: ${item().candidateTitle ?? ""}`}
                  </Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                    {item().candidateText ?? item().candidateContent ?? ""}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, paddingTop: SPACE.xxs }}>
                  <V2Button
                    testID={`conflict-keep-${item().conflictId}`}
                    variant="secondary"
                    size="xs"
                    disabled={!props.onResolve || busyIds().has(item().conflictId)}
                    onPress={() => resolve(item().conflictId, "keep_existing")}
                  >
                    {item().kind === "locked_rule"
                      ? (zh() ? "保留铁律" : "Keep Locked")
                      : (zh() ? "保留原规则" : "Keep Existing")}
                  </V2Button>
                  <V2Button
                    testID={`conflict-adopt-${item().conflictId}`}
                    variant="ghost"
                    size="xs"
                    disabled={!props.onResolve || busyIds().has(item().conflictId)}
                    onPress={() => resolve(item().conflictId, "adopt_new")}
                  >
                    {zh() ? "采纳新规则" : "Adopt New"}
                  </V2Button>
                </View>
              </View>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}
