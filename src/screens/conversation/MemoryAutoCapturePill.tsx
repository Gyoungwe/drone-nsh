import { effect, signal, Text, View } from "nsh";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../client/memory-lifecycle-client";
import { isConflictError, normalizeKnowledgeActivityEvent } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { UiIcon } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { stripRawConflictCode } from "../knowledge/knowledge-undo-helpers";
import {
  FadingUndonePill,
  K3InlineBadge,
  MemoryAutoCaptureDrawer,
  PillAction,
  pillRowStyle,
  SingleKnowledgePill,
  SingleMemoryPill,
  StandaloneK3JumpBar,
} from "./MemoryAutoCaptureDrawer";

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
  const triggerUndoneBanner = () => {
    expanded.set(false);
    hiddenBanner.set(false);
    fadingBanner.set(zh() ? "已撤销（原记录已恢复）" : "Undone (original record restored)");
    scheduleBannerFade(() => { hiddenBanner.set(true); fadingBanner.set(null); });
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

  const makeConflictMsg = (kind: "mem" | "know", err?: unknown, raw?: string) => {
    const cleaned = stripRawConflictCode(raw);
    if (cleaned) return cleaned;
    const fallback = kind === "mem"
      ? (zh() ? "记录已被手动修改，无法自动撤销" : "Modified externally; cannot auto-undo")
      : (zh() ? "目标笔记已被外部修改，无法自动回滚" : "Target note modified externally; cannot undo");
    if (err === undefined || isConflictError(err)) return fallback;
    return err instanceof Error ? err.message : String(err);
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
        else if (!firstError) firstError = makeConflictMsg("mem", undefined, res.error);
      } catch (err) {
        if (disposed) return false;
        if (!firstError) firstError = makeConflictMsg("mem", err);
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
      if (await undoMemoriesCore(targets) && !disposed && totalAuto() === 0) triggerUndoneBanner();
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
      } else knowConflictErr.set(makeConflictMsg("know", undefined, res.error));
    } catch (err) {
      if (!disposed) knowConflictErr.set(makeConflictMsg("know", err));
    } finally { if (!disposed) busy.set(false); }
  };

  const handleUndoAll = async () => {
    if (busy() || totalAuto() === 0) return;
    busy.set(true); memConflictErr.set(null); knowConflictErr.set(null);
    try {
      const knows = activeKnowledge().filter((e) => !fadingKnowIds().has(e.proposalId));
      let anySucceeded = await undoMemoriesCore(activeMemories());
      if (disposed) return;
      const nextUndoneKnow = new Set(undoneKnowIds());
      let knowErr: string | null = null;
      for (const evt of knows) {
        try {
          const res = parseOutcome(await props.onUndoKnowledge?.(evt.proposalId, evt.afterHash ?? undefined));
          if (disposed) return;
          if (res.ok) { anySucceeded = true; nextUndoneKnow.add(evt.proposalId); }
          else if (!knowErr) knowErr = makeConflictMsg("know", undefined, res.error);
        } catch (err) {
          if (disposed) return;
          if (!knowErr) knowErr = makeConflictMsg("know", err);
        }
      }
      if (nextUndoneKnow.size > undoneKnowIds().size) undoneKnowIds.set(nextUndoneKnow);
      if (knowErr) knowConflictErr.set(knowErr);
      if (anySucceeded && totalAuto() === 0) triggerUndoneBanner();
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

  return (
    <If when={showAnything()}>
      <View testID={props.testID ?? "memory-auto-capture-pill-group"} style={{ gap: SPACE.xs }}>
        <If when={showStandaloneK3()}>
          <StandaloneK3JumpBar count={k3Count()} zh={zh()} onPress={props.onReviewK3Changes} />
        </If>

        <If when={showFading()}>
          <FadingUndonePill banner={fadingBanner() ?? ""} k3Count={k3Count()} zh={zh()} onReviewK3={props.onReviewK3Changes} />
        </If>

        <If when={totalAuto() === 1 && activeMemories().length === 1}>
          <SingleMemoryPill
            entry={activeMemories()[0]!} zh={zh()} busy={busy()} locked={isLocked(activeMemories()[0]!)}
            locking={lockingIds().has(activeMemories()[0]!.activityId)} supersede={isSupersede(activeMemories()[0]!)}
            k3Count={k3Count()} onToggleLock={() => void handleToggleLock(activeMemories()[0]!)}
            onUndo={() => void handleUndoMemories([activeMemories()[0]!])} onReviewK3={props.onReviewK3Changes}
          />
        </If>

        <If when={totalAuto() === 1 && activeKnowledge().length === 1}>
          <SingleKnowledgePill
            evt={activeKnowledge()[0]!} label={knowLabel(activeKnowledge()[0]!)}
            fading={fadingKnowIds().has(activeKnowledge()[0]!.proposalId)} zh={zh()} busy={busy()}
            k3Count={k3Count()} onOpen={() => props.onOpenKnowledgeNote?.(activeKnowledge()[0]!.relPath)}
            onUndo={() => void handleUndoKnowledge(activeKnowledge()[0]!)} onReviewK3={props.onReviewK3Changes}
          />
        </If>

        <If when={totalAuto() >= 2}>
          <View style={{ gap: SPACE.xs }}>
            <View testID="memory-pill-multi" style={pillRowStyle(activeMemories().length > 0 ? palette().surfaceSubtle : palette().infoSurface)}>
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
              <MemoryAutoCaptureDrawer
                zh={zh()} busy={busy()} memories={activeMemories()} knowledge={activeKnowledge()}
                lockingIds={lockingIds()} fadingKnowIds={fadingKnowIds()} isLocked={isLocked} isSupersede={isSupersede}
                knowLabel={knowLabel} onToggleLock={(e) => void handleToggleLock(e)}
                onUndoMemory={(e) => void handleUndoMemories([e])} onOpenKnowledgeNote={props.onOpenKnowledgeNote}
                onUndoKnowledge={(evt) => void handleUndoKnowledge(evt)}
              />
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
