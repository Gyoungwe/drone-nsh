import { signal, Text, View } from "nsh";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../client/memory-lifecycle-client";
import { isConflictError } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { PressableRow, UiIcon } from "../../primitives";
import { accentSoft, CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export type PillUndoOutcome = boolean | { readonly ok: boolean; readonly conflict?: boolean; readonly error?: string } | void;

export interface MemoryAutoCapturePillProps {
  readonly activities?: readonly MemoryActivityEntry[];
  readonly knowledgeActivities?: readonly KnowledgeActivityEvent[];
  readonly onToggleLock?: (id: string, locked: boolean) => Promise<boolean> | void;
  readonly onUndoMemory?: (activityId: string, undoGroupId?: string) => Promise<PillUndoOutcome> | PillUndoOutcome;
  readonly onOpenKnowledgeNote?: (relPath: string) => void;
  readonly onUndoKnowledge?: (proposalId: string, afterHash?: string) => Promise<PillUndoOutcome> | PillUndoOutcome;
  readonly fadeOutMs?: number;
  readonly testID?: string;
}

function PillAction(props: {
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

/** 28px low-friction post-turn micro-pill for L1/L2 auto-captured memories & K1/K2 notes. */
export function MemoryAutoCapturePill(props: MemoryAutoCapturePillProps) {
  const zh = () => language() === "zh";
  const expanded = signal(false); const busy = signal(false);
  const lockedIds = signal<ReadonlySet<string>>(new Set()); const undoneMemIds = signal<ReadonlySet<string>>(new Set());
  const fadingMemBanner = signal<string | null>(null); const hiddenMemBanner = signal(false);
  const memConflictErr = signal<string | null>(null); const undoneKnowIds = signal<ReadonlySet<string>>(new Set());
  const fadingKnowId = signal<string | null>(null); const knowConflictErr = signal<string | null>(null);

  const activeMemories = () => (props.activities ?? []).filter((a) => !a.undoneAt && !undoneMemIds().has(a.activityId));
  const activeKnowledge = () => (props.knowledgeActivities ?? []).filter((e) => (e.action === "create" || e.action === "append") && !undoneKnowIds().has(e.proposalId));
  const parseOutcome = (raw: PillUndoOutcome) => (typeof raw === "boolean" ? { ok: raw } : raw && typeof raw === "object" ? raw : { ok: true });
  const scheduleFade = (fn: () => void) => { const ms = props.fadeOutMs ?? 3000; if (ms <= 0) fn(); else setTimeout(fn, ms); };
  const isLocked = (a: MemoryActivityEntry) => Boolean(a.locked || lockedIds().has(a.activityId));
  const isSupersede = (a: MemoryActivityEntry) => a.action === "supersede" || a.riskTier === "L2_AUTO_ARCHIVE";

  const handleToggleLock = (entry: MemoryActivityEntry) => {
    const nextLocked = !isLocked(entry);
    const next = new Set(lockedIds());
    if (nextLocked) next.add(entry.activityId); else next.delete(entry.activityId);
    lockedIds.set(next);
    void props.onToggleLock?.(entry.activityId, nextLocked);
  };

  const handleUndoMemories = async (targets: readonly MemoryActivityEntry[]) => {
    if (!targets.length || busy()) return;
    busy.set(true); memConflictErr.set(null);
    try {
      const first = targets[0]!;
      const res = parseOutcome(await props.onUndoMemory?.(first.activityId, targets.length > 1 ? first.undoGroupId : undefined));
      if (res.ok) {
        const next = new Set(undoneMemIds());
        for (const t of targets) next.add(t.activityId);
        undoneMemIds.set(next);
        if (activeMemories().length === 0) {
          hiddenMemBanner.set(false);
          fadingMemBanner.set(zh() ? "已撤销（原记录已恢复）" : "Undone (original record restored)");
          scheduleFade(() => { hiddenMemBanner.set(true); fadingMemBanner.set(null); });
        }
      } else {
        memConflictErr.set(res.error ?? (zh() ? "记录已被手动修改，无法自动撤销" : "Modified externally; cannot auto-undo"));
      }
    } catch (err) {
      memConflictErr.set(isConflictError(err) ? (zh() ? "记录已被手动修改，无法自动撤销" : "Modified externally; cannot auto-undo") : (err instanceof Error ? err.message : String(err)));
    } finally { busy.set(false); }
  };

  const handleUndoKnowledge = async (evt: KnowledgeActivityEvent) => {
    if (busy()) return;
    busy.set(true); knowConflictErr.set(null);
    try {
      const res = parseOutcome(await props.onUndoKnowledge?.(evt.proposalId, evt.afterHash));
      if (res.ok) {
        fadingKnowId.set(evt.proposalId);
        scheduleFade(() => {
          const next = new Set(undoneKnowIds()); next.add(evt.proposalId); undoneKnowIds.set(next);
          if (fadingKnowId() === evt.proposalId) fadingKnowId.set(null);
        });
      } else {
        knowConflictErr.set(res.error ?? (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo"));
      }
    } catch (err) {
      knowConflictErr.set(isConflictError(err) ? (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo") : (err instanceof Error ? err.message : String(err)));
    } finally { busy.set(false); }
  };

  const showMem = () => activeMemories().length > 0 || (Boolean(fadingMemBanner()) && !hiddenMemBanner());
  const pillStyle = (bg: string) => ({
    minHeight: CONTROL_HEIGHT.xs, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.xs,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: palette().border, backgroundColor: bg,
    flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, gap: SPACE.sm,
  });

  return (
    <If when={showMem() || activeKnowledge().length > 0}>
      <View testID={props.testID ?? "memory-auto-capture-pill-group"} style={{ gap: SPACE.xs }}>
        <If when={showMem()}>
          <View style={{ gap: SPACE.xs }}>
            <If when={Boolean(fadingMemBanner()) && activeMemories().length === 0}>
              <View testID="memory-pill-undone-notice" style={{ ...pillStyle(palette().surfaceSubtle), opacity: 0.72 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                  <UiIcon name="check" size={12} color={palette().inkSubtle} />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{fadingMemBanner() ?? ""}</Text>
                </View>
              </View>
            </If>
            <If when={activeMemories().length === 1}>
              <View testID="memory-pill-single" style={pillStyle(palette().surfaceSubtle)}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                  <UiIcon name="sparkles" size={12} color={palette().primary} />
                  <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {isSupersede(activeMemories()[0]!) ? (zh() ? `已更新偏好：${activeMemories()[0]!.summary}（旧版已归档）` : `Updated preference: ${activeMemories()[0]!.summary} (previous archived)`) : (zh() ? `已记住：${activeMemories()[0]!.summary}` : `Remembered: ${activeMemories()[0]!.summary}`)}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                  <If when={!isSupersede(activeMemories()[0]!)}>
                    <PillAction testID="memory-pill-lock" icon="lock" active={isLocked(activeMemories()[0]!)} label={isLocked(activeMemories()[0]!) ? (zh() ? "已加锁" : "Locked") : (zh() ? "加锁" : "Lock")} onPress={() => handleToggleLock(activeMemories()[0]!)} />
                  </If>
                  <PillAction testID="memory-pill-undo" icon="undo-2" disabled={busy()} label={zh() ? "撤销" : "Undo"} onPress={() => void handleUndoMemories([activeMemories()[0]!])} />
                </View>
              </View>
            </If>
            <If when={activeMemories().length >= 2}>
              <View style={{ gap: SPACE.xs }}>
                <View testID="memory-pill-multi" style={pillStyle(palette().surfaceSubtle)}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                    <UiIcon name="sparkles" size={12} color={palette().primary} />
                    <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {zh() ? `本轮已记住 ${activeMemories().length} 条新偏好` : `Remembered ${activeMemories().length} preferences this turn`}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                    <PillAction testID="memory-pill-expand" icon={expanded() ? "chevron-up" : "chevron-down"} label={expanded() ? (zh() ? "收起" : "Hide") : (zh() ? "展开查看" : "View")} onPress={() => expanded.set(!expanded())} />
                    <PillAction testID="memory-pill-undo-all" icon="undo-2" disabled={busy()} label={zh() ? "全部撤销" : "Undo all"} onPress={() => void handleUndoMemories(activeMemories())} />
                  </View>
                </View>
                <If when={expanded()}>
                  <View testID="memory-pill-expanded-list" style={{ paddingHorizontal: SPACE.md, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
                    <Each of={activeMemories()} key={(a) => a.activityId}>
                      {(entry) => (
                        <View testID={`memory-pill-item-${entry().activityId}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{entry().summary}</Text>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                            <PillAction testID={`memory-pill-item-lock-${entry().activityId}`} icon="lock" active={isLocked(entry())} label={zh() ? "加锁" : "Lock"} onPress={() => handleToggleLock(entry())} />
                            <PillAction testID={`memory-pill-item-undo-${entry().activityId}`} icon="undo-2" disabled={busy()} label={zh() ? "撤销" : "Undo"} onPress={() => void handleUndoMemories([entry()])} />
                          </View>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </View>
            </If>
            <If when={Boolean(memConflictErr())}>
              <Text testID="memory-pill-conflict-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive, paddingHorizontal: SPACE.mdOptical }}>{memConflictErr() ?? ""}</Text>
            </If>
          </View>
        </If>
        <Each of={activeKnowledge()} key={(e) => e.proposalId}>
          {(evt) => (
            <View testID={`knowledge-pill-${evt().proposalId}`} style={pillStyle(palette().infoSurface)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                <UiIcon name={fadingKnowId() === evt().proposalId ? "check" : "file-text"} size={12} color={palette().info} />
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: fadingKnowId() === evt().proposalId ? palette().inkSubtle : palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {fadingKnowId() === evt().proposalId ? (zh() ? "已撤销（原笔记状态已恢复）" : "Undone (note restored)") : evt().action === "append" ? (zh() ? `已向《${evt().title}》末尾追加` : `Appended to "${evt().title}"`) : (zh() ? `已沉淀新笔记：《${evt().title}》` : `Saved new note: "${evt().title}"`)}
                </Text>
              </View>
              <If when={fadingKnowId() !== evt().proposalId}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                  <PillAction testID={`knowledge-pill-open-${evt().proposalId}`} icon="external-link" label={evt().action === "append" ? (zh() ? "查看增量" : "View diff") : (zh() ? "打开" : "Open")} onPress={() => props.onOpenKnowledgeNote?.(evt().relPath)} />
                  <PillAction testID={`knowledge-pill-undo-${evt().proposalId}`} icon="undo-2" disabled={busy()} label={evt().action === "append" ? (zh() ? "一键回滚" : "Rollback") : (zh() ? "撤销删除" : "Undo delete")} onPress={() => void handleUndoKnowledge(evt())} />
                </View>
              </If>
            </View>
          )}
        </Each>
        <If when={Boolean(knowConflictErr())}>
          <Text testID="knowledge-pill-conflict-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive, paddingHorizontal: SPACE.mdOptical }}>{knowConflictErr() ?? ""}</Text>
        </If>
      </View>
    </If>
  );
}
