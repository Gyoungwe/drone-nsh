import { effect, signal, Text, View } from "nsh";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../client/memory-lifecycle-client";
import { isConflictError, normalizeKnowledgeActivityEvent } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { PressableRow, UiIcon } from "../../primitives";
import { accentSoft, CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export type PillUndoOutcome = boolean | { readonly ok: boolean; readonly conflict?: boolean; readonly error?: string } | void;

export interface MemoryAutoCapturePillProps {
  readonly activities?: readonly MemoryActivityEntry[];
  readonly knowledgeActivities?: readonly KnowledgeActivityEvent[];
  readonly pendingK3Count?: number;
  readonly onToggleLock?: (id: string, locked: boolean) => Promise<boolean> | void;
  readonly onUndoMemory?: (activityId: string, undoGroupId?: string) => Promise<PillUndoOutcome> | PillUndoOutcome;
  readonly onOpenKnowledgeNote?: (relPath: string) => void;
  readonly onUndoKnowledge?: (proposalId: string, afterHash?: string) => Promise<PillUndoOutcome> | PillUndoOutcome;
  readonly onReviewK3Changes?: () => void;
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

function K3InlineBadge(props: { readonly count: number; readonly zh: boolean; readonly onPress?: () => void }) {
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

/** Strict single-line (28px) post-turn micro-pill for L1/L2 auto-captured memories, K1/K2 notes, and K3 badge. */
export function MemoryAutoCapturePill(props: MemoryAutoCapturePillProps) {
  const zh = () => language() === "zh";
  const expanded = signal(false); const busy = signal(false);
  const lockOverrides = signal<Readonly<Record<string, boolean>>>({});
  const lockingIds = signal<ReadonlySet<string>>(new Set());
  const undoneMemIds = signal<ReadonlySet<string>>(new Set());
  const fadingBanner = signal<string | null>(null); const hiddenBanner = signal(false);
  const memConflictErr = signal<string | null>(null);
  const undoneKnowIds = signal<ReadonlySet<string>>(new Set());
  const fadingKnowIds = signal<ReadonlySet<string>>(new Set());
  const knowConflictErr = signal<string | null>(null);

  let disposed = false;
  let bannerFadeTimer: ReturnType<typeof setTimeout> | null = null;
  const knowFadeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  effect(() => () => {
    disposed = true;
    if (bannerFadeTimer !== null) { clearTimeout(bannerFadeTimer); bannerFadeTimer = null; }
    for (const t of knowFadeTimers.values()) clearTimeout(t);
    knowFadeTimers.clear();
  });

  const activeMemories = () => (props.activities ?? []).filter((a) => !a.undoneAt && !undoneMemIds().has(a.activityId));
  const activeKnowledge = () =>
    (props.knowledgeActivities ?? [])
      .map(normalizeKnowledgeActivityEvent)
      .filter((e) => (e.action === "create" || e.action === "append") && !undoneKnowIds().has(e.proposalId));
  const totalAuto = () => activeMemories().length + activeKnowledge().length;
  const k3Count = () => Math.max(0, props.pendingK3Count ?? 0);

  const parseOutcome = (raw: PillUndoOutcome) => (typeof raw === "boolean" ? { ok: raw } : raw && typeof raw === "object" ? raw : { ok: true });
  const scheduleBannerFade = (fn: () => void) => {
    if (bannerFadeTimer !== null) { clearTimeout(bannerFadeTimer); bannerFadeTimer = null; }
    const ms = props.fadeOutMs ?? 3000;
    if (ms <= 0) { if (!disposed) fn(); return; }
    bannerFadeTimer = setTimeout(() => { bannerFadeTimer = null; if (!disposed) fn(); }, ms);
  };
  const scheduleKnowFade = (id: string, fn: () => void) => {
    const prev = knowFadeTimers.get(id);
    if (prev !== undefined) { clearTimeout(prev); knowFadeTimers.delete(id); }
    const ms = props.fadeOutMs ?? 3000;
    if (ms <= 0) { if (!disposed) fn(); return; }
    knowFadeTimers.set(id, setTimeout(() => { knowFadeTimers.delete(id); if (!disposed) fn(); }, ms));
  };
  const isLocked = (a: MemoryActivityEntry) => lockOverrides()[a.activityId] ?? Boolean(a.locked);
  const isSupersede = (a: MemoryActivityEntry) => a.action === "supersede" || a.riskTier === "L2_AUTO_ARCHIVE";

  const handleToggleLock = async (entry: MemoryActivityEntry) => {
    if (lockingIds().has(entry.activityId)) return;
    const prevLocked = isLocked(entry);
    const nextLocked = !prevLocked;
    const nextBusy = new Set(lockingIds()); nextBusy.add(entry.activityId); lockingIds.set(nextBusy);
    lockOverrides.set({ ...lockOverrides(), [entry.activityId]: nextLocked });
    try {
      const res = await props.onToggleLock?.(entry.targetId ?? entry.activityId, nextLocked);
      if (!disposed && res === false) lockOverrides.set({ ...lockOverrides(), [entry.activityId]: prevLocked });
    } catch {
      if (!disposed) lockOverrides.set({ ...lockOverrides(), [entry.activityId]: prevLocked });
    } finally {
      if (!disposed) { const done = new Set(lockingIds()); done.delete(entry.activityId); lockingIds.set(done); }
    }
  };

  const undoMemoriesCore = async (targets: readonly MemoryActivityEntry[]): Promise<boolean> => {
    if (!targets.length) return false;
    const sharedGroupId = targets.length > 1 && targets[0]!.undoGroupId && targets.every((t) => t.undoGroupId === targets[0]!.undoGroupId)
      ? targets[0]!.undoGroupId : undefined;
    const calls: Array<{ ids: readonly string[]; activityId: string; groupId?: string }> = sharedGroupId
      ? [{ ids: targets.map((t) => t.activityId), activityId: targets[0]!.activityId, groupId: sharedGroupId }]
      : targets.map((t) => ({ ids: [t.activityId], activityId: t.activityId }));
    const nextUndone = new Set(undoneMemIds());
    let firstError: string | null = null;
    let anySucceeded = false;
    for (const call of calls) {
      try {
        const res = parseOutcome(await props.onUndoMemory?.(call.activityId, call.groupId));
        if (disposed) return false;
        if (res.ok) { anySucceeded = true; for (const id of call.ids) nextUndone.add(id); }
        else if (!firstError) firstError = res.error ?? (zh() ? "记录已被手动修改，无法自动撤销" : "Modified externally; cannot auto-undo");
      } catch (err) {
        if (disposed) return false;
        if (!firstError) firstError = isConflictError(err) ? (zh() ? "记录已被手动修改，无法自动撤销" : "Modified externally; cannot auto-undo") : (err instanceof Error ? err.message : String(err));
      }
    }
    if (anySucceeded) undoneMemIds.set(nextUndone);
    if (firstError) memConflictErr.set(firstError);
    return anySucceeded;
  };

  const handleUndoMemories = async (targets: readonly MemoryActivityEntry[]) => {
    if (!targets.length || busy()) return;
    busy.set(true); memConflictErr.set(null);
    try {
      const anySucceeded = await undoMemoriesCore(targets);
      if (!disposed && anySucceeded && totalAuto() === 0) {
        expanded.set(false);
        hiddenBanner.set(false);
        fadingBanner.set(zh() ? "已撤销（原记录已恢复）" : "Undone (original record restored)");
        scheduleBannerFade(() => { hiddenBanner.set(true); fadingBanner.set(null); });
      }
    } finally { if (!disposed) busy.set(false); }
  };

  const handleUndoKnowledge = async (evt: KnowledgeActivityEvent) => {
    if (busy() || fadingKnowIds().has(evt.proposalId)) return;
    busy.set(true); knowConflictErr.set(null);
    try {
      const res = parseOutcome(await props.onUndoKnowledge?.(evt.proposalId, evt.afterHash ?? undefined));
      if (disposed) return;
      if (res.ok) {
        const nextFading = new Set(fadingKnowIds()); nextFading.add(evt.proposalId); fadingKnowIds.set(nextFading);
        scheduleKnowFade(evt.proposalId, () => {
          const next = new Set(undoneKnowIds()); next.add(evt.proposalId); undoneKnowIds.set(next);
          const cleared = new Set(fadingKnowIds()); cleared.delete(evt.proposalId); fadingKnowIds.set(cleared);
        });
      } else {
        knowConflictErr.set(res.error ?? (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo"));
      }
    } catch (err) {
      if (!disposed) {
        knowConflictErr.set(isConflictError(err) ? (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo") : (err instanceof Error ? err.message : String(err)));
      }
    } finally { if (!disposed) busy.set(false); }
  };

  const handleUndoAll = async () => {
    if (busy() || totalAuto() === 0) return;
    busy.set(true); memConflictErr.set(null); knowConflictErr.set(null);
    try {
      const mems = activeMemories();
      const knows = activeKnowledge().filter((e) => !fadingKnowIds().has(e.proposalId));
      let anySucceeded = await undoMemoriesCore(mems);
      if (disposed) return;
      const nextUndoneKnow = new Set(undoneKnowIds());
      let knowErr: string | null = null;
      for (const evt of knows) {
        try {
          const res = parseOutcome(await props.onUndoKnowledge?.(evt.proposalId, evt.afterHash ?? undefined));
          if (disposed) return;
          if (res.ok) { anySucceeded = true; nextUndoneKnow.add(evt.proposalId); }
          else if (!knowErr) knowErr = res.error ?? (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo");
        } catch (err) {
          if (disposed) return;
          if (!knowErr) knowErr = isConflictError(err) ? (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo") : (err instanceof Error ? err.message : String(err));
        }
      }
      if (nextUndoneKnow.size > undoneKnowIds().size) undoneKnowIds.set(nextUndoneKnow);
      if (knowErr) knowConflictErr.set(knowErr);
      if (anySucceeded && totalAuto() === 0) {
        expanded.set(false);
        hiddenBanner.set(false);
        fadingBanner.set(zh() ? "已撤销（原记录已恢复）" : "Undone (original record restored)");
        scheduleBannerFade(() => { hiddenBanner.set(true); fadingBanner.set(null); });
      }
    } finally { if (!disposed) busy.set(false); }
  };

  const multiSummary = () => {
    const m = activeMemories().length;
    const k = activeKnowledge().length;
    if (m > 0 && k > 0) return zh() ? `本轮自动沉淀：${m} 条记忆 · ${k} 篇知识` : `Auto-saved: ${m} memor${m > 1 ? "ies" : "y"} · ${k} note${k > 1 ? "s" : ""}`;
    if (m >= 2) return zh() ? `本轮已记住 ${m} 条新偏好` : `Remembered ${m} preferences this turn`;
    return zh() ? `本轮自动沉淀：${k} 篇知识` : `Auto-saved: ${k} notes`;
  };

  const knowLabel = (evt: KnowledgeActivityEvent) =>
    fadingKnowIds().has(evt.proposalId)
      ? (zh() ? "已撤销（原笔记状态已恢复）" : "Undone (note restored)")
      : evt.action === "append"
        ? (zh() ? `已向《${evt.title}》末尾追加` : `Appended to "${evt.title}"`)
        : (zh() ? `已沉淀新笔记：《${evt.title}》` : `Saved new note: "${evt.title}"`);

  const showFading = () => totalAuto() === 0 && Boolean(fadingBanner()) && !hiddenBanner();
  const showStandaloneK3 = () => totalAuto() === 0 && !showFading() && k3Count() > 0;
  const showAnything = () => totalAuto() > 0 || showFading() || showStandaloneK3();

  const pillStyle = (bg: string) => ({
    minHeight: CONTROL_HEIGHT.xs, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.xs,
    borderRadius: RADIUS.pill, borderWidth: 1, borderColor: palette().border, backgroundColor: bg,
    flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, gap: SPACE.sm,
  });

  return (
    <If when={showAnything()}>
      <View testID={props.testID ?? "memory-auto-capture-pill-group"} style={{ gap: SPACE.xs }}>
        <If when={showStandaloneK3()}>
          <PressableRow
            testID="turn-k3-review-jump-bar"
            accessibilityLabel={zh() ? `前往知识库审阅 ${k3Count()} 处正文改写` : `Review ${k3Count()} pending knowledge rewrites`}
            onPress={() => props.onReviewK3Changes?.()} focusVisibleStyle={focusRingStyle({ offset: 1 })}
            style={{ ...pillStyle(palette().warnSurface), ...motionTransition("colors", "micro") }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
              <UiIcon name="file-text" size={12} color={palette().warn} />
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                {zh() ? `知识库有 ${k3Count()} 处正文改写待审` : `${k3Count()} knowledge note rewrite(s) pending review`}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn }}>{zh() ? "前往知识库审阅 Diff" : "Review Diff"}</Text>
              <UiIcon name="chevron-right" size={12} color={palette().warn} />
            </View>
          </PressableRow>
        </If>

        <If when={showFading()}>
          <View testID="memory-pill-undone-notice" style={{ ...pillStyle(palette().surfaceSubtle), opacity: 0.72 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
              <UiIcon name="check" size={12} color={palette().inkSubtle} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{fadingBanner() ?? ""}</Text>
            </View>
            <If when={k3Count() > 0}><K3InlineBadge count={k3Count()} zh={zh()} onPress={props.onReviewK3Changes} /></If>
          </View>
        </If>

        <If when={totalAuto() === 1 && activeMemories().length === 1}>
          <View testID="memory-pill-single" style={pillStyle(palette().surfaceSubtle)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
              <UiIcon name="sparkles" size={12} color={palette().primary} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {isSupersede(activeMemories()[0]!) ? (zh() ? `已更新偏好：${activeMemories()[0]!.summary}（旧版已归档）` : `Updated preference: ${activeMemories()[0]!.summary} (previous archived)`) : (zh() ? `已记住：${activeMemories()[0]!.summary}` : `Remembered: ${activeMemories()[0]!.summary}`)}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
              <If when={!isSupersede(activeMemories()[0]!)}>
                <PillAction testID="memory-pill-lock" icon="lock" active={isLocked(activeMemories()[0]!)} disabled={lockingIds().has(activeMemories()[0]!.activityId)} label={isLocked(activeMemories()[0]!) ? (zh() ? "已加锁" : "Locked") : (zh() ? "加锁" : "Lock")} onPress={() => void handleToggleLock(activeMemories()[0]!)} />
              </If>
              <PillAction testID="memory-pill-undo" icon="undo-2" disabled={busy()} label={zh() ? "撤销" : "Undo"} onPress={() => void handleUndoMemories([activeMemories()[0]!])} />
              <If when={k3Count() > 0}><K3InlineBadge count={k3Count()} zh={zh()} onPress={props.onReviewK3Changes} /></If>
            </View>
          </View>
        </If>

        <If when={totalAuto() === 1 && activeKnowledge().length === 1}>
          <View testID={`knowledge-pill-${activeKnowledge()[0]!.proposalId}`} style={pillStyle(palette().infoSurface)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
              <UiIcon name={fadingKnowIds().has(activeKnowledge()[0]!.proposalId) ? "check" : "file-text"} size={12} color={palette().info} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: fadingKnowIds().has(activeKnowledge()[0]!.proposalId) ? palette().inkSubtle : palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {knowLabel(activeKnowledge()[0]!)}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
              <If when={!fadingKnowIds().has(activeKnowledge()[0]!.proposalId)}>
                <PillAction testID={`knowledge-pill-open-${activeKnowledge()[0]!.proposalId}`} icon="external-link" label={activeKnowledge()[0]!.action === "append" ? (zh() ? "查看增量" : "View diff") : (zh() ? "打开" : "Open")} onPress={() => props.onOpenKnowledgeNote?.(activeKnowledge()[0]!.relPath)} />
                <PillAction testID={`knowledge-pill-undo-${activeKnowledge()[0]!.proposalId}`} icon="undo-2" disabled={busy()} label={activeKnowledge()[0]!.action === "append" ? (zh() ? "一键回滚" : "Rollback") : (zh() ? "撤销删除" : "Undo delete")} onPress={() => void handleUndoKnowledge(activeKnowledge()[0]!)} />
              </If>
              <If when={k3Count() > 0}><K3InlineBadge count={k3Count()} zh={zh()} onPress={props.onReviewK3Changes} /></If>
            </View>
          </View>
        </If>

        <If when={totalAuto() >= 2}>
          <View style={{ gap: SPACE.xs }}>
            <View testID="memory-pill-multi" style={pillStyle(activeMemories().length > 0 ? palette().surfaceSubtle : palette().infoSurface)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                <UiIcon name={activeMemories().length > 0 ? "sparkles" : "file-text"} size={12} color={activeMemories().length > 0 ? palette().primary : palette().info} />
                <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {multiSummary()}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                <PillAction testID="memory-pill-expand" icon={expanded() ? "chevron-up" : "chevron-down"} label={expanded() ? (zh() ? "收起" : "Hide") : (zh() ? "展开" : "Expand")} onPress={() => expanded.set(!expanded())} />
                <PillAction testID="memory-pill-undo-all" icon="undo-2" disabled={busy()} label={zh() ? "全部撤销" : "Undo all"} onPress={() => void handleUndoAll()} />
                <If when={k3Count() > 0}><K3InlineBadge count={k3Count()} zh={zh()} onPress={props.onReviewK3Changes} /></If>
              </View>
            </View>

            <If when={expanded()}>
              <View testID="memory-pill-expanded-list" style={{ paddingHorizontal: SPACE.md, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
                <Each of={activeMemories()} key={(a) => a.activityId}>
                  {(entry) => (
                    <View testID={`memory-pill-item-${entry().activityId}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                        <UiIcon name="sparkles" size={12} color={palette().primary} />
                        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{entry().summary}</Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                        <If when={!isSupersede(entry())}>
                          <PillAction testID={`memory-pill-item-lock-${entry().activityId}`} icon="lock" active={isLocked(entry())} disabled={lockingIds().has(entry().activityId)} label={isLocked(entry()) ? (zh() ? "已加锁" : "Locked") : (zh() ? "加锁" : "Lock")} onPress={() => void handleToggleLock(entry())} />
                        </If>
                        <PillAction testID={`memory-pill-item-undo-${entry().activityId}`} icon="undo-2" disabled={busy()} label={zh() ? "撤销" : "Undo"} onPress={() => void handleUndoMemories([entry()])} />
                      </View>
                    </View>
                  )}
                </Each>
                <Each of={activeKnowledge()} key={(e) => e.proposalId}>
                  {(evt) => (
                    <View testID={`knowledge-pill-${evt().proposalId}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                        <UiIcon name={fadingKnowIds().has(evt().proposalId) ? "check" : "file-text"} size={12} color={palette().info} />
                        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: fadingKnowIds().has(evt().proposalId) ? palette().inkSubtle : palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{knowLabel(evt())}</Text>
                      </View>
                      <If when={!fadingKnowIds().has(evt().proposalId)}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                          <PillAction testID={`knowledge-pill-open-${evt().proposalId}`} icon="external-link" label={evt().action === "append" ? (zh() ? "查看增量" : "View diff") : (zh() ? "打开" : "Open")} onPress={() => props.onOpenKnowledgeNote?.(evt().relPath)} />
                          <PillAction testID={`knowledge-pill-undo-${evt().proposalId}`} icon="undo-2" disabled={busy()} label={evt().action === "append" ? (zh() ? "一键回滚" : "Rollback") : (zh() ? "撤销删除" : "Undo delete")} onPress={() => void handleUndoKnowledge(evt())} />
                        </View>
                      </If>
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
        <If when={Boolean(knowConflictErr())}>
          <Text testID="knowledge-pill-conflict-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive, paddingHorizontal: SPACE.mdOptical }}>{knowConflictErr() ?? ""}</Text>
        </If>
      </View>
    </If>
  );
}
