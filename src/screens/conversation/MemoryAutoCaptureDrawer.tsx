import { Text, View } from "nsh";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../client/memory-lifecycle-client";
import { motionTransition } from "../../motion";
import { PressableRow, UiIcon } from "../../primitives";
import { accentSoft, CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export function pillRowStyle(bg: string) {
  return {
    minHeight: CONTROL_HEIGHT.xs, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.xs,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: palette().border, backgroundColor: bg,
    flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, gap: SPACE.sm,
  };
}

export function PillAction(props: {
  readonly testID: string; readonly label: string; readonly active?: boolean; readonly disabled?: boolean;
  readonly icon?: "lock" | "undo-2" | "chevron-down" | "chevron-up" | "external-link"; readonly onPress: () => void;
}) {
  return (
    <PressableRow
      testID={props.testID} disabled={props.disabled} accessibilityLabel={props.label}
      onPress={props.onPress} focusVisibleStyle={focusRingStyle({ offset: 1 })}
      style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: props.active ? accentSoft() : "transparent", ...motionTransition("colors", "micro") }}
    >
      <If when={Boolean(props.icon)}><UiIcon name={props.icon!} size={12} color={props.active ? palette().primary : palette().inkMuted} /></If>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: props.active ? palette().primary : palette().inkMuted }}>{props.label}</Text>
    </PressableRow>
  );
}

export function K3InlineBadge(props: { readonly count: number; readonly zh: boolean; readonly onPress?: () => void }) {
  return (
    <PressableRow
      testID="turn-k3-review-jump-bar"
      accessibilityLabel={props.zh ? `前往知识库审阅 ${props.count} 处正文改写` : `Review ${props.count} pending knowledge rewrites`}
      onPress={() => props.onPress?.()} focusVisibleStyle={focusRingStyle({ offset: 1 })}
      style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.pill, backgroundColor: palette().warnSurface, ...motionTransition("colors", "micro") }}
    >
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().warn }}>
        {props.zh ? `待审 ${props.count}` : `Review ${props.count}`}
      </Text>
      <UiIcon name="chevron-right" size={12} color={palette().warn} />
    </PressableRow>
  );
}

export function StandaloneK3JumpBar(props: { readonly count: number; readonly zh: boolean; readonly onPress?: () => void }) {
  return (
    <PressableRow
      testID="turn-k3-review-jump-bar"
      accessibilityLabel={props.zh ? `前往知识库审阅 ${props.count} 处正文改写` : `Review ${props.count} pending knowledge rewrites`}
      onPress={() => props.onPress?.()} focusVisibleStyle={focusRingStyle({ offset: 1 })}
      style={{ ...pillRowStyle(palette().warnSurface), ...motionTransition("colors", "micro") }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
        <UiIcon name="file-text" size={12} color={palette().warn} />
        <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.zh ? `知识库有 ${props.count} 处正文改写待审` : `${props.count} knowledge note rewrite(s) pending review`}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn }}>{props.zh ? "前往知识库查看改动" : "Review Changes"}</Text>
        <UiIcon name="chevron-right" size={12} color={palette().warn} />
      </View>
    </PressableRow>
  );
}

export function FadingUndonePill(props: { readonly banner: string; readonly k3Count: number; readonly zh: boolean; readonly onReviewK3?: () => void }) {
  return (
    <View testID="memory-pill-undone-notice" style={{ ...pillRowStyle(palette().surfaceSubtle), opacity: 0.72 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
        <UiIcon name="check" size={12} color={palette().inkSubtle} />
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{props.banner}</Text>
      </View>
      <If when={props.k3Count > 0}><K3InlineBadge count={props.k3Count} zh={props.zh} onPress={props.onReviewK3} /></If>
    </View>
  );
}

export function SingleMemoryPill(props: {
  readonly entry: MemoryActivityEntry; readonly zh: boolean; readonly busy: boolean; readonly locked: boolean;
  readonly locking: boolean; readonly supersede: boolean; readonly k3Count: number;
  readonly onToggleLock: () => void; readonly onUndo: () => void; readonly onReviewK3?: () => void;
}) {
  return (
    <View testID="memory-pill-single" style={pillRowStyle(palette().surfaceSubtle)}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
        <UiIcon name="sparkles" size={12} color={palette().primary} />
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.supersede ? (props.zh ? `已更新偏好：${props.entry.summary}（旧版已归档）` : `Updated preference: ${props.entry.summary} (previous archived)`) : (props.zh ? `已记住：${props.entry.summary}` : `Remembered: ${props.entry.summary}`)}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
        <If when={!props.supersede}>
          <PillAction testID="memory-pill-lock" icon="lock" active={props.locked} disabled={props.locking} label={props.locked ? (props.zh ? "已加锁" : "Locked") : (props.zh ? "加锁" : "Lock")} onPress={props.onToggleLock} />
        </If>
        <PillAction testID="memory-pill-undo" icon="undo-2" disabled={props.busy} label={props.zh ? "撤销" : "Undo"} onPress={props.onUndo} />
        <If when={props.k3Count > 0}><K3InlineBadge count={props.k3Count} zh={props.zh} onPress={props.onReviewK3} /></If>
      </View>
    </View>
  );
}

export function SingleKnowledgePill(props: {
  readonly evt: KnowledgeActivityEvent; readonly label: string; readonly fading: boolean; readonly zh: boolean;
  readonly busy: boolean; readonly k3Count: number; readonly onOpen?: () => void; readonly onUndo: () => void; readonly onReviewK3?: () => void;
}) {
  return (
    <View testID={`knowledge-pill-${props.evt.proposalId}`} style={pillRowStyle(palette().infoSurface)}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
        <UiIcon name={props.fading ? "check" : "file-text"} size={12} color={palette().info} />
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: props.fading ? palette().inkSubtle : palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{props.label}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
        <If when={!props.fading}>
          <PillAction testID={`knowledge-pill-open-${props.evt.proposalId}`} icon="external-link" label={props.evt.action === "append" ? (props.zh ? "查看增量" : "View diff") : (props.zh ? "打开" : "Open")} onPress={() => props.onOpen?.()} />
          <PillAction testID={`knowledge-pill-undo-${props.evt.proposalId}`} icon="undo-2" disabled={props.busy} label={props.evt.action === "append" ? (props.zh ? "一键回滚" : "Rollback") : (props.zh ? "撤销删除" : "Undo delete")} onPress={props.onUndo} />
        </If>
        <If when={props.k3Count > 0}><K3InlineBadge count={props.k3Count} zh={props.zh} onPress={props.onReviewK3} /></If>
      </View>
    </View>
  );
}

export interface MemoryAutoCaptureDrawerProps {
  readonly zh: boolean;
  readonly busy: boolean;
  readonly memories: readonly MemoryActivityEntry[];
  readonly knowledge: readonly KnowledgeActivityEvent[];
  readonly lockingIds: ReadonlySet<string>;
  readonly fadingKnowIds: ReadonlySet<string>;
  readonly isLocked: (entry: MemoryActivityEntry) => boolean;
  readonly isSupersede: (entry: MemoryActivityEntry) => boolean;
  readonly knowLabel: (evt: KnowledgeActivityEvent) => string;
  readonly onToggleLock: (entry: MemoryActivityEntry) => void;
  readonly onUndoMemory: (entry: MemoryActivityEntry) => void;
  readonly onOpenKnowledgeNote?: (relPath: string) => void;
  readonly onUndoKnowledge: (evt: KnowledgeActivityEvent) => void;
}

/** Expandable inline drawer listing individual auto-captured memories and knowledge notes. */
export function MemoryAutoCaptureDrawer(props: MemoryAutoCaptureDrawerProps) {
  const rowStyle = () => ({
    flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const,
    gap: SPACE.sm, paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border,
  });

  return (
    <View testID="memory-pill-expanded-list" style={{ paddingHorizontal: SPACE.md, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
      <Each of={props.memories} key={(a) => a.activityId}>
        {(entry) => (
          <View testID={`memory-pill-item-${entry().activityId}`} style={rowStyle()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
              <UiIcon name="sparkles" size={12} color={palette().primary} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{entry().summary}</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
              <If when={!props.isSupersede(entry())}>
                <PillAction testID={`memory-pill-item-lock-${entry().activityId}`} icon="lock" active={props.isLocked(entry())} disabled={props.lockingIds.has(entry().activityId)} label={props.isLocked(entry()) ? (props.zh ? "已加锁" : "Locked") : (props.zh ? "加锁" : "Lock")} onPress={() => props.onToggleLock(entry())} />
              </If>
              <PillAction testID={`memory-pill-item-undo-${entry().activityId}`} icon="undo-2" disabled={props.busy} label={props.zh ? "撤销" : "Undo"} onPress={() => props.onUndoMemory(entry())} />
            </View>
          </View>
        )}
      </Each>
      <Each of={props.knowledge} key={(e) => e.proposalId}>
        {(evt) => (
          <View testID={`knowledge-pill-${evt().proposalId}`} style={rowStyle()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
              <UiIcon name={props.fadingKnowIds.has(evt().proposalId) ? "check" : "file-text"} size={12} color={palette().info} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: props.fadingKnowIds.has(evt().proposalId) ? palette().inkSubtle : palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{props.knowLabel(evt())}</Text>
            </View>
            <If when={!props.fadingKnowIds.has(evt().proposalId)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                <PillAction testID={`knowledge-pill-open-${evt().proposalId}`} icon="external-link" label={evt().action === "append" ? (props.zh ? "查看增量" : "View diff") : (props.zh ? "打开" : "Open")} onPress={() => props.onOpenKnowledgeNote?.(evt().relPath)} />
                <PillAction testID={`knowledge-pill-undo-${evt().proposalId}`} icon="undo-2" disabled={props.busy} label={evt().action === "append" ? (props.zh ? "一键回滚" : "Rollback") : (props.zh ? "撤销删除" : "Undo delete")} onPress={() => props.onUndoKnowledge(evt())} />
              </View>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}
