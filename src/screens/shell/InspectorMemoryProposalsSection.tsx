import { batch, effect, signal, Text, View } from "nsh";
import { Toggle, ToggleGroup } from "nsh/base";
import { normalizeScopePath } from "../../app/job-project-scope";
import { isConflictError, isPendingMemoryConflict, type MemoryActivityEntry, type MemoryConflictDecision, type MemoryConflictItem } from "../../client/memory-lifecycle-client";
import type { MemoryItem, MemoryProposal, ProjectSpace, ResolveProposalOptions } from "../../client/types";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { CardFrame, InlineBanner, MetaTag, PressableRow, StatusChip, UiIcon, V2Button } from "../../primitives";
import { accentSoft, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ProposalCard } from "../knowledge/ProposalCard";
import { resolveProjectName } from "../knowledge/ProposalMetaSection";
import { resolveMemoryUndoConflictMessage, stripRawConflictCode } from "../knowledge/knowledge-undo-helpers";
import { InspectorMemoryConflictCard } from "./InspectorMemoryConflictCard";
import {
  filterPendingMemoryProposalsForSession, isPendingMemoryProposalForSession, isSameNormalizedProjectPath,
  selectScopedRecentAcceptedMemories, type RecentAcceptedMemory, type RecentAcceptedMemoryItem, type RecentAcceptedScope,
} from "./memory-proposal-scope";
import { shellStr } from "./strings";

export { filterPendingMemoryProposalsForSession, selectScopedRecentAcceptedMemories, type RecentAcceptedMemory, type RecentAcceptedMemoryItem, type RecentAcceptedScope };

export interface InspectorMemoryProposalsSectionProps {
  readonly sessionId?: string | null;
  readonly memoryConflicts?: readonly MemoryConflictItem[];
  readonly onResolveMemoryConflict?: (conflictId: string, decision: MemoryConflictDecision) => Promise<boolean> | void;
  readonly recentActivities?: readonly MemoryActivityEntry[];
  readonly onToggleMemoryLock?: (id: string, locked: boolean) => Promise<boolean> | void;
  readonly onUndoMemoryActivity?: (activityId: string, undoGroupId?: string) => Promise<unknown> | void;
  readonly onOpenMemory?: (entry: MemoryActivityEntry) => void;
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly memoryItems?: readonly MemoryItem[];
  readonly sessionAcceptedIds?: ReadonlySet<string> | readonly string[] | null;
  readonly recentAcceptedMemories?: readonly RecentAcceptedMemoryItem[] | null;
  readonly recentAcceptedScope?: RecentAcceptedScope;
  readonly onRecentAcceptedScopeChange?: (scope: RecentAcceptedScope) => void;
  readonly onResolveMemoryProposal?: (id: string, action: "accept_project" | "accept_global" | "dismiss", options?: ResolveProposalOptions) => Promise<boolean> | void;
  readonly proposalError?: string | null;
  readonly onClearProposalError?: () => void;
  readonly projects?: readonly ProjectSpace[];
  readonly activeProjectCwd?: string;
  readonly workspacePath?: string;
  readonly testID?: string;
}

/** Slimmed Right Inspector memory section: L3 Conflict card + "最近自动记住" (<=3) + strict-mode compat. */
export function InspectorMemoryProposalsSection(props: InspectorMemoryProposalsSectionProps) {
  const zh = () => language() === "zh";
  const collapsedMap = signal<Record<string, boolean>>({});
  const editingId = signal<string | null>(null);
  const titleDrafts = signal<Record<string, string>>({});
  const bodyDrafts = signal<Record<string, string>>({});
  const targetCwds = signal<Record<string, string>>({});
  const resolvingIds = signal<ReadonlySet<string>>(new Set());
  const activityBusyIds = signal<ReadonlySet<string>>(new Set());
  const lockOverrides = signal<Readonly<Record<string, boolean>>>({});
  const activityError = signal<string | null>(null);
  const localRecent = signal<{ key: string; scope: RecentAcceptedScope }>({ key: "", scope: "session" });
  const scopeKey = () => `${props.sessionId?.trim() ?? ""}|${normalizeScopePath(props.activeProjectCwd)}`;
  let lastScopeKey = scopeKey();
  let disposed = false;
  effect(() => () => { disposed = true; });

  effect(() => {
    const nextKey = scopeKey();
    if (nextKey !== lastScopeKey) {
      lastScopeKey = nextKey;
      const shouldResetScope = Boolean(props.recentAcceptedScope && props.recentAcceptedScope !== "session");
      const shouldClearErr = Boolean(props.proposalError);
      queueMicrotask(() => {
        if (disposed) return;
        batch(() => {
          editingId.set(null); collapsedMap.set({}); titleDrafts.set({}); bodyDrafts.set({}); targetCwds.set({});
          lockOverrides.set({});
          activityError.set(null);
          if (shouldResetScope) props.onRecentAcceptedScopeChange?.("session");
          if (shouldClearErr) props.onClearProposalError?.();
        });
      });
    }
  });

  const hasProject = () => Boolean(normalizeScopePath(props.activeProjectCwd));
  const recentScope = (): RecentAcceptedScope => {
    const st = localRecent();
    const chosen = props.recentAcceptedScope ?? (st.key === scopeKey() ? st.scope : "session");
    return chosen === "project" && !hasProject() ? "session" : chosen;
  };
  const setRecentScope = (next: RecentAcceptedScope) => {
    if (next === "project" && !hasProject()) return;
    localRecent.set({ key: scopeKey(), scope: next });
    props.onRecentAcceptedScopeChange?.(next);
  };

  const pendingConflicts = () => (props.memoryConflicts ?? []).filter(isPendingMemoryConflict);
  const recentAuto = () => (props.recentActivities ?? []).filter((a) => !a.undoneAt).slice(0, 3);
  const isAutoLocked = (entry: MemoryActivityEntry) => lockOverrides()[entry.activityId] ?? Boolean(entry.locked);
  const handleAutoLock = async (entry: MemoryActivityEntry) => {
    if (!props.onToggleMemoryLock || activityBusyIds().has(entry.activityId)) return;
    activityError.set(null);
    const prevLocked = isAutoLocked(entry);
    const nextLocked = !prevLocked;
    const next = new Set(activityBusyIds()); next.add(entry.activityId); activityBusyIds.set(next);
    lockOverrides.set({ ...lockOverrides(), [entry.activityId]: nextLocked });
    try {
      const ok = await props.onToggleMemoryLock(entry.targetId ?? entry.activityId, nextLocked);
      if (!disposed && ok === false) {
        lockOverrides.set({ ...lockOverrides(), [entry.activityId]: prevLocked });
        activityError.set(zh() ? "更新加锁状态失败，请重试。" : "Failed to update lock state.");
      }
    } catch (err) {
      if (!disposed) {
        lockOverrides.set({ ...lockOverrides(), [entry.activityId]: prevLocked });
        activityError.set(err instanceof Error ? err.message : (zh() ? "更新加锁状态失败，请重试。" : "Failed to update lock state."));
      }
    } finally {
      if (!disposed) { const done = new Set(activityBusyIds()); done.delete(entry.activityId); activityBusyIds.set(done); }
    }
  };
  const handleAutoUndo = async (entry: MemoryActivityEntry) => {
    if (!props.onUndoMemoryActivity || activityBusyIds().has(entry.activityId)) return;
    activityError.set(null);
    const next = new Set(activityBusyIds()); next.add(entry.activityId); activityBusyIds.set(next);
    try {
      const raw = await props.onUndoMemoryActivity(entry.activityId, entry.undoGroupId);
      if (disposed) return;
      const failed = raw === false || (raw && typeof raw === "object" && "ok" in raw && (raw as { ok?: boolean }).ok === false);
      if (failed) {
        const obj = raw as { conflict?: boolean; error?: string };
        activityError.set(
          obj.conflict
            ? resolveMemoryUndoConflictMessage(zh(), obj.error)
            : (stripRawConflictCode(obj.error) || (zh() ? "撤销失败，请重试。" : "Undo failed.")),
        );
      }
    } catch (err) {
      if (!disposed) {
        activityError.set(
          isConflictError(err)
            ? resolveMemoryUndoConflictMessage(zh())
            : (stripRawConflictCode(err instanceof Error ? err.message : undefined) || (zh() ? "撤销失败，请重试。" : "Undo failed.")),
        );
      }
    } finally {
      if (!disposed) { const done = new Set(activityBusyIds()); done.delete(entry.activityId); activityBusyIds.set(done); }
    }
  };
  const pending = () => filterPendingMemoryProposalsForSession(props.memoryProposals, { sessionId: props.sessionId });
  const selectForScope = (scope: RecentAcceptedScope) =>
    selectScopedRecentAcceptedMemories({
      sessionId: props.sessionId, activeProjectCwd: props.activeProjectCwd, scope,
      memoryProposals: props.memoryProposals, memoryItems: props.memoryItems,
      sessionAcceptedIds: props.sessionAcceptedIds, serverRecentAccepted: props.recentAcceptedMemories, limit: 6,
    });
  const sessionRecent = () => selectForScope("session");
  const projectRecent = () => selectForScope("project");
  const recentAccepted = () => (recentScope() === "project" ? projectRecent() : sessionRecent());
  const activeProjects = () => (props.projects ?? []).filter((p) => !p.archived);
  const showLegacyRecent = () => recentAccepted().length > 0 || projectRecent().length > 0 || recentScope() === "project";
  const hasContent = () => pendingConflicts().length > 0 || recentAuto().length > 0 || pending().length > 0 || showLegacyRecent() || Boolean(props.proposalError);

  const toggleEdit = (p: MemoryProposal) => {
    if (editingId() === p.id) { editingId.set(null); return; }
    if (titleDrafts()[p.id] === undefined) titleDrafts.set({ ...titleDrafts(), [p.id]: p.title });
    if (bodyDrafts()[p.id] === undefined) bodyDrafts.set({ ...bodyDrafts(), [p.id]: p.summary });
    editingId.set(p.id);
  };
  const lockedCwdFor = (p: MemoryProposal) => normalizeScopePath(p.sourceProjectCwd) || undefined;
  const targetProjectFor = (p: MemoryProposal): ProjectSpace | null => {
    const list = activeProjects();
    if (!list.length) return null;
    const locked = lockedCwdFor(p);
    if (locked) return list.find((proj) => isSameNormalizedProjectPath(proj.cwd, locked)) ?? null;
    const chosen = targetCwds()[p.id]?.trim() || props.activeProjectCwd?.trim() || "";
    return (chosen ? list.find((proj) => isSameNormalizedProjectPath(proj.cwd, chosen)) : list[0]) ?? null;
  };
  const resolveProposal = (p: MemoryProposal, action: "accept_project" | "accept_global" | "dismiss") => {
    if (!props.onResolveMemoryProposal || resolvingIds().has(p.id) || !isPendingMemoryProposalForSession(p, props.sessionId)) return;
    const et = titleDrafts()[p.id]; const eb = bodyDrafts()[p.id];
    const edited = (et !== undefined && et.trim() !== p.title) || (eb !== undefined && eb.trim() !== p.summary);
    const resolvedCwd = lockedCwdFor(p) ?? (normalizeScopePath(targetCwds()[p.id]) || normalizeScopePath(targetProjectFor(p)?.cwd) || normalizeScopePath(props.activeProjectCwd) || normalizeScopePath(props.workspacePath) || undefined);
    const idempotencyKey = `mem-prop:${p.id}:${action}`;
    const nextBusy = new Set(resolvingIds()); nextBusy.add(p.id); resolvingIds.set(nextBusy);
    const opts: ResolveProposalOptions = edited || Boolean(p.suggestedType || p.host) || (action === "accept_project" && Boolean(resolvedCwd))
      ? { projectCwd: action === "accept_project" ? resolvedCwd : undefined, editedTitle: edited ? (et?.trim() || p.title) : undefined, editedContent: edited ? (eb?.trim() || p.summary) : undefined, suggestedType: p.suggestedType, host: p.host, idempotencyKey }
      : { idempotencyKey };
    void Promise.resolve(props.onResolveMemoryProposal(p.id, action, opts)).finally(() => { const u = new Set(resolvingIds()); u.delete(p.id); resolvingIds.set(u); });
    if (editingId() === p.id) editingId.set(null);
  };
  const pillStyle = (active: boolean) => ({
    height: 20, paddingHorizontal: SPACE.smOptical, borderRadius: RADIUS.pill, borderWidth: 1,
    borderColor: active ? palette().borderStrong : "transparent", backgroundColor: active ? palette().popover : "transparent",
    alignItems: "center" as const, justifyContent: "center" as const, ...motionTransition("colors", "micro"),
  });

  return (
    <If when={hasContent()}>
      <View testID={props.testID ?? "inspector-memory-proposals-root"} style={{ gap: SPACE.mdOptical }}>
        <If when={Boolean(props.proposalError)}>
          <InlineBanner testID="inspector-links-proposal-error" tone="err" title={zh() ? "提案处理失败" : "Proposal Action Failed"}
            actions={props.onClearProposalError ? <V2Button testID="inspector-links-proposal-error-dismiss" variant="ghost" size="xs" onPress={props.onClearProposalError}>{zh() ? "关闭" : "Dismiss"}</V2Button> : undefined}
          >{props.proposalError ?? ""}</InlineBanner>
        </If>

        <InspectorMemoryConflictCard conflicts={pendingConflicts()} onResolve={props.onResolveMemoryConflict} />

        <If when={recentAuto().length > 0}>
          <View testID="inspector-recent-auto-memories" style={{ gap: SPACE.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{zh() ? "最近自动记住" : "Recently Auto-Remembered"}</Text>
              <MetaTag>{String(recentAuto().length)}</MetaTag>
            </View>
            <View style={{ gap: 0 }}>
              <Each of={recentAuto()} key={(a) => a.activityId}>
                {(entry) => (
                  <View testID={`inspector-auto-memory-${entry().activityId}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                    <PressableRow testID={`inspector-auto-memory-open-${entry().activityId}`} accessibilityLabel={entry().summary} onPress={() => props.onOpenMemory?.(entry())} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={{ flex: 1, minWidth: 0, paddingVertical: SPACE.xxs }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>{entry().summary}</Text>
                    </PressableRow>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                      <PressableRow testID={`inspector-auto-memory-lock-${entry().activityId}`} disabled={activityBusyIds().has(entry().activityId)} accessibilityLabel={isAutoLocked(entry()) ? (zh() ? "解锁记忆" : "Unlock memory") : (zh() ? "加锁记忆" : "Lock memory")} hitSlop={4} onPress={() => void handleAutoLock(entry())} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={{ padding: SPACE.xs, borderRadius: RADIUS.tag, backgroundColor: isAutoLocked(entry()) ? accentSoft() : "transparent" }}>
                        <UiIcon name="lock" size={12} color={isAutoLocked(entry()) ? palette().primary : palette().inkMuted} />
                      </PressableRow>
                      <PressableRow testID={`inspector-auto-memory-undo-${entry().activityId}`} disabled={activityBusyIds().has(entry().activityId)} accessibilityLabel={zh() ? "撤销该自动记忆" : "Undo auto memory"} hitSlop={4} onPress={() => void handleAutoUndo(entry())} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={{ padding: SPACE.xs, borderRadius: RADIUS.tag }}>
                        <UiIcon name="undo-2" size={12} color={palette().inkMuted} />
                      </PressableRow>
                    </View>
                  </View>
                )}
              </Each>
            </View>
            <If when={Boolean(activityError())}>
              <Text testID="inspector-auto-memory-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>{activityError() ?? ""}</Text>
            </If>
          </View>
        </If>

        <If when={pending().length > 0}>
          <CardFrame density="compact" testID="inspector-memory-proposals-section" title={shellStr("inspector.memoryProposalsTitle")} trailing={<StatusChip testID="inspector-memory-proposals-badge" tone="warn">{String(pending().length)}</StatusChip>}>
            <View testID="inspector-memory-proposals-list" style={{ gap: 0 }}>
              <Each of={pending()} key={(p) => p.id}>
                {(prop) => (
                  <ProposalCard
                    variant="inspector" proposal={prop()} busy={!props.onResolveMemoryProposal || resolvingIds().has(prop().id)}
                    expanded={!collapsedMap()[prop().id]} onToggleExpand={(open) => collapsedMap.set({ ...collapsedMap(), [prop().id]: !open })}
                    editing={editingId() === prop().id} onToggleEdit={() => toggleEdit(prop())}
                    titleDraft={titleDrafts()[prop().id]} bodyDraft={bodyDrafts()[prop().id]}
                    onTitleDraftChange={(v) => titleDrafts.set({ ...titleDrafts(), [prop().id]: v })}
                    onBodyDraftChange={(v) => bodyDrafts.set({ ...bodyDrafts(), [prop().id]: v })}
                    activeProjects={activeProjects()} targetProject={targetProjectFor(prop())}
                    lockedSourceProjectCwd={lockedCwdFor(prop())} lockedSourceProjectName={resolveProjectName(lockedCwdFor(prop()), activeProjects())}
                    onSelectTargetProject={(proj) => { if (!lockedCwdFor(prop())) targetCwds.set({ ...targetCwds(), [prop().id]: proj.cwd }); }}
                    onResolve={(action) => resolveProposal(prop(), action)}
                  />
                )}
              </Each>
            </View>
          </CardFrame>
        </If>

        <If when={showLegacyRecent()}>
          <CardFrame density="compact" testID="inspector-recent-accepted-memories">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{shellStr("inspector.recentAcceptedMemoriesTitle")}</Text>
              <ToggleGroup axis="horizontal" testID="inspector-recent-scope-toggle" accessibilityLabel={zh() ? "近期采纳记忆范围" : "Recent accepted memory scope"} style={{ flexDirection: "row", alignItems: "center", flexShrink: 0, backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: palette().border, padding: SPACE.xxs, gap: SPACE.xxs }}>
                <Toggle testID="inspector-recent-scope-session" pressed={recentScope() === "session"} onChange={() => setRecentScope("session")} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={pillStyle(recentScope() === "session")}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: recentScope() === "session" ? "600" : "500", color: recentScope() === "session" ? palette().ink : palette().inkMuted }}>{zh() ? "本会话" : "Session"}</Text>
                </Toggle>
                <If when={hasProject()}>
                  <Toggle testID="inspector-recent-scope-project" pressed={recentScope() === "project"} onChange={() => setRecentScope("project")} focusVisibleStyle={focusRingStyle({ offset: 1 })} style={pillStyle(recentScope() === "project")}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: recentScope() === "project" ? "600" : "500", color: recentScope() === "project" ? palette().ink : palette().inkMuted }}>{zh() ? "本项目" : "Project"}</Text>
                  </Toggle>
                </If>
              </ToggleGroup>
            </View>
            <If when={recentAccepted().length > 0} else={
              <Text testID="inspector-recent-accepted-empty" style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().inkSubtle, paddingVertical: SPACE.xs }}>
                {recentScope() === "project" ? (zh() ? "本项目暂无近期采纳记忆" : "No recently accepted memories in this project.") : (zh() ? "本会话暂无已采纳记忆" : "No accepted memories in this session yet.")}
              </Text>
            }>
              <View style={{ gap: 0 }}>
                <Each of={recentAccepted()} key={(m) => m.id}>
                  {(mem) => (
                    <View testID={`inspector-recent-memory-${mem().id}`} style={{ paddingVertical: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.xs }}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
                        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{mem().title}</Text>
                        <MetaTag testID={`inspector-recent-memory-scope-${mem().id}`} tone={mem().scope === "global" ? "accent" : "default"}>
                          {mem().scope === "global" ? shellStr("inspector.memoryScopeGlobal") : shellStr("inspector.memoryScopeProject")}
                        </MetaTag>
                      </View>
                      <If when={Boolean(mem().content)}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>{mem().content}</Text>
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </CardFrame>
        </If>
      </View>
    </If>
  );
}
