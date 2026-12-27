import { Text, View, windowSize } from "nsh";
import { language } from "../../i18n";
import { MetaTag, UiIcon, V2Button } from "../../primitives";
import { isExpandedOrLarger, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export type MemoryConflictDecision = "keep_existing" | "adopt_new" | "keep_both";

export interface MemoryConflictItem {
  readonly conflictId: string;
  readonly reason:
    | "touches_locked_rule"
    | "contradicts_high_confidence_rule"
    | "bulk_archive_over_threshold"
    | "strict_approval_mode_enabled"
    | string;
  readonly createdAt: string;
  readonly existingId?: string;
  readonly existingTitle?: string;
  readonly existingContent: string;
  readonly existingLocked?: boolean;
  readonly candidateTitle?: string;
  readonly candidateContent: string;
  readonly projectCwd?: string;
}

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
  const isSideBySide = () => isExpandedOrLarger(props.stageWidth ?? windowSize().width);
  const paneStyle = () => ({
    flex: 1, minWidth: 0, backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.control, padding: SPACE.md, gap: SPACE.xs,
  });

  return (
    <If when={props.conflicts.length > 0}>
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
              {String(props.conflicts.length)}
            </Text>
          </View>
        </View>

        <View style={{ gap: SPACE.md }}>
          <Each of={props.conflicts} key={(item) => item.conflictId}>
            {(item) => (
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
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>{item().existingContent}</Text>
                  </View>

                  <View style={paneStyle()}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().primary }}>
                      {isZh() ? "新提取候选" : "New Candidate"}
                    </Text>
                    <If when={Boolean(item().candidateTitle)}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{item().candidateTitle ?? ""}</Text>
                    </If>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>{item().candidateContent}</Text>
                  </View>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
                  <V2Button testID={`memory-conflict-keep-${item().conflictId}`} variant="secondary" size="xs" disabled={props.busyConflictId === item().conflictId} onPress={() => void props.onResolve(item().conflictId, "keep_existing")}>
                    {isZh() ? "保留原规则" : "Keep Existing"}
                  </V2Button>
                  <V2Button testID={`memory-conflict-adopt-${item().conflictId}`} variant="primary" size="xs" disabled={props.busyConflictId === item().conflictId} busy={props.busyConflictId === item().conflictId} onPress={() => void props.onResolve(item().conflictId, "adopt_new")}>
                    {isZh() ? "采纳新规则" : "Adopt New"}
                  </V2Button>
                  <V2Button testID={`memory-conflict-both-${item().conflictId}`} variant="ghost" size="xs" disabled={props.busyConflictId === item().conflictId} onPress={() => void props.onResolve(item().conflictId, "keep_both")}>
                    {isZh() ? "两者并存" : "Keep Both"}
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
