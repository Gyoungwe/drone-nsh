import { effect, signal, Text, View } from "nsh";
import { Toggle, ToggleGroup } from "nsh/base";
import { normalizeScopePath } from "../../app/job-project-scope";
import type {
  MemoryItem,
  MemoryProposal,
  ProjectSpace,
  ResolveProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { CardFrame, InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { focusRingStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ProposalCard } from "../knowledge/ProposalCard";
import { resolveProjectName } from "../knowledge/ProposalMetaSection";
import {
  filterPendingMemoryProposalsForSession,
  isPendingMemoryProposalForSession,
  isSameNormalizedProjectPath,
  selectScopedRecentAcceptedMemories,
  type RecentAcceptedMemory,
  type RecentAcceptedMemoryItem,
  type RecentAcceptedScope,
} from "./memory-proposal-scope";
import { shellStr } from "./strings";

export {
  filterPendingMemoryProposalsForSession,
  selectScopedRecentAcceptedMemories,
  type RecentAcceptedMemory,
  type RecentAcceptedMemoryItem,
  type RecentAcceptedScope,
};

export interface InspectorMemoryProposalsSectionProps {
  readonly sessionId?: string | null;
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly memoryItems?: readonly MemoryItem[];
  readonly sessionAcceptedIds?: ReadonlySet<string> | readonly string[] | null;
  readonly recentAcceptedMemories?: readonly RecentAcceptedMemoryItem[] | null;
  readonly recentAcceptedScope?: RecentAcceptedScope;
  readonly onRecentAcceptedScopeChange?: (scope: RecentAcceptedScope) => void;
  readonly onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => Promise<boolean> | void;
  readonly proposalError?: string | null;
  readonly onClearProposalError?: () => void;
  readonly projects?: readonly ProjectSpace[];
  readonly activeProjectCwd?: string;
  readonly workspacePath?: string;
  readonly testID?: string;
}

/**
 * Pinned top section of the Right Inspector "关联 / Links" tab:
 * 1. Pending Memory Proposals strictly isolated to `props.sessionId` (fail-closed).
 * 2. Recent Accepted Memories defaulting to `本会话`, with a restrained pill toggle to `本项目`.
 */
export function InspectorMemoryProposalsSection(props: InspectorMemoryProposalsSectionProps) {
  const zh = () => language() === "zh";
  const collapsedMap = signal<Record<string, boolean>>({});
  const editingProposalId = signal<string | null>(null);
  const proposalTitleDrafts = signal<Record<string, string>>({});
  const proposalBodyDrafts = signal<Record<string, string>>({});
  const proposalTargetCwds = signal<Record<string, string>>({});
  const resolvingIds = signal<ReadonlySet<string>>(new Set());
  const localRecentState = signal<{ key: string; scope: RecentAcceptedScope }>({ key: "", scope: "session" });
  const scopeKey = () => `${props.sessionId?.trim() ?? ""}|${normalizeScopePath(props.activeProjectCwd)}`;
  let lastScopeKey = scopeKey();
  effect(() => {
    const nextKey = scopeKey();
    if (nextKey !== lastScopeKey) {
      lastScopeKey = nextKey;
      editingProposalId.set(null);
      collapsedMap.set({});
      proposalTitleDrafts.set({});
      proposalBodyDrafts.set({});
      proposalTargetCwds.set({});
      if (props.recentAcceptedScope && props.recentAcceptedScope !== "session") {
        props.onRecentAcceptedScopeChange?.("session");
      }
      if (props.proposalError) props.onClearProposalError?.();
    }
  });

  const hasProjectScope = () => Boolean(normalizeScopePath(props.activeProjectCwd));
  const recentScope = (): RecentAcceptedScope => {
    const st = localRecentState();
    const localVal = st.key === scopeKey() ? st.scope : "session";
    const chosen = props.recentAcceptedScope ?? localVal;
    return chosen === "project" && !hasProjectScope() ? "session" : chosen;
  };
  const setRecentScope = (next: RecentAcceptedScope) => {
    if (next === "project" && !hasProjectScope()) return;
    localRecentState.set({ key: scopeKey(), scope: next });
    props.onRecentAcceptedScopeChange?.(next);
  };

  const pending = () =>
    filterPendingMemoryProposalsForSession(props.memoryProposals, { sessionId: props.sessionId });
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
  const showRecentSection = () =>
    recentAccepted().length > 0 ||
    projectRecent().length > 0 ||
    recentScope() === "project";
  const hasContent = () =>
    pending().length > 0 || showRecentSection() || Boolean(props.proposalError);

  const toggleEditProposal = (proposal: MemoryProposal) => {
    if (editingProposalId() === proposal.id) {
      editingProposalId.set(null);
      return;
    }
    if (proposalTitleDrafts()[proposal.id] === undefined) {
      proposalTitleDrafts.set({ ...proposalTitleDrafts(), [proposal.id]: proposal.title });
    }
    if (proposalBodyDrafts()[proposal.id] === undefined) {
      proposalBodyDrafts.set({ ...proposalBodyDrafts(), [proposal.id]: proposal.summary });
    }
    editingProposalId.set(proposal.id);
  };

  const lockedSourceCwdFor = (proposal: MemoryProposal): string | undefined =>
    normalizeScopePath(proposal.sourceProjectCwd) || undefined;

  const targetProjectForProposal = (proposal: MemoryProposal): ProjectSpace | null => {
    const list = activeProjects();
    if (!list.length) return null;
    const lockedCwd = lockedSourceCwdFor(proposal);
    if (lockedCwd) return list.find((p) => isSameNormalizedProjectPath(p.cwd, lockedCwd)) ?? null;
    const chosenCwd =
      proposalTargetCwds()[proposal.id]?.trim() || props.activeProjectCwd?.trim() || "";
    if (chosenCwd) {
      return list.find((p) => isSameNormalizedProjectPath(p.cwd, chosenCwd)) ?? null;
    }
    return list[0] ?? null;
  };

  const resolveProposal = (
    proposal: MemoryProposal,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => {
    if (!props.onResolveMemoryProposal || resolvingIds().has(proposal.id)) return;
    if (!isPendingMemoryProposalForSession(proposal, props.sessionId)) return;
    const editedTitle = proposalTitleDrafts()[proposal.id];
    const editedContent = proposalBodyDrafts()[proposal.id];
    const hasEdits =
      (editedTitle !== undefined && editedTitle.trim() !== proposal.title) ||
      (editedContent !== undefined && editedContent.trim() !== proposal.summary);
    const lockedCwd = lockedSourceCwdFor(proposal);
    const selectedProject = targetProjectForProposal(proposal);
    const resolvedProjectCwd =
      lockedCwd ??
      (normalizeScopePath(proposalTargetCwds()[proposal.id]) ||
        normalizeScopePath(selectedProject?.cwd) ||
        normalizeScopePath(props.activeProjectCwd) ||
        normalizeScopePath(props.workspacePath) ||
        undefined);
    const idempotencyKey = `mem-prop:${proposal.id}:${action}`;
    const hasExtraMeta = Boolean(proposal.suggestedType || proposal.host);

    const nextBusy = new Set(resolvingIds());
    nextBusy.add(proposal.id);
    resolvingIds.set(nextBusy);

    const call =
      hasEdits || hasExtraMeta || (action === "accept_project" && resolvedProjectCwd)
        ? props.onResolveMemoryProposal(proposal.id, action, {
            projectCwd: action === "accept_project" ? resolvedProjectCwd : undefined,
            editedTitle: hasEdits ? (editedTitle?.trim() || proposal.title) : undefined,
            editedContent: hasEdits ? (editedContent?.trim() || proposal.summary) : undefined,
            suggestedType: proposal.suggestedType, host: proposal.host, idempotencyKey,
          })
        : props.onResolveMemoryProposal(proposal.id, action, { idempotencyKey });

    void Promise.resolve(call).finally(() => {
      const updated = new Set(resolvingIds());
      updated.delete(proposal.id);
      resolvingIds.set(updated);
    });
    if (editingProposalId() === proposal.id) editingProposalId.set(null);
  };

  const scopePillStyle = (active: boolean) => ({
    height: 20, paddingHorizontal: 7, borderRadius: RADIUS.pill, borderWidth: 1,
    borderColor: active ? palette().borderStrong : "transparent",
    backgroundColor: active ? palette().popover : "transparent",
    alignItems: "center" as const, justifyContent: "center" as const,
    ...motionTransition("colors", "micro"),
  });

  return (
    <If when={hasContent()}>
      <View testID={props.testID ?? "inspector-memory-proposals-root"} style={{ gap: 10 }}>
        <If when={Boolean(props.proposalError)}>
          <InlineBanner
            testID="inspector-links-proposal-error"
            tone="err"
            title={zh() ? "提案处理失败" : "Proposal Action Failed"}
            actions={
              props.onClearProposalError ? (
                <V2Button
                  testID="inspector-links-proposal-error-dismiss"
                  variant="ghost"
                  size="xs"
                  onPress={props.onClearProposalError}
                >
                  {zh() ? "关闭" : "Dismiss"}
                </V2Button>
              ) : undefined
            }
          >
            {props.proposalError ?? ""}
          </InlineBanner>
        </If>

        <If when={pending().length > 0}>
          <CardFrame
            density="compact"
            testID="inspector-memory-proposals-section"
            title={shellStr("inspector.memoryProposalsTitle")}
            trailing={
              <StatusChip testID="inspector-memory-proposals-badge" tone="warn">
                {String(pending().length)}
              </StatusChip>
            }
          >
            <View testID="inspector-memory-proposals-list" style={{ gap: 0 }}>
              <Each of={pending()} key={(p) => p.id}>
                {(prop) => (
                  <ProposalCard
                    variant="inspector"
                    proposal={prop()}
                    busy={!props.onResolveMemoryProposal || resolvingIds().has(prop().id)}
                    expanded={!collapsedMap()[prop().id]}
                    onToggleExpand={(open) =>
                      collapsedMap.set({ ...collapsedMap(), [prop().id]: !open })
                    }
                    editing={editingProposalId() === prop().id}
                    onToggleEdit={() => toggleEditProposal(prop())}
                    titleDraft={proposalTitleDrafts()[prop().id]}
                    bodyDraft={proposalBodyDrafts()[prop().id]}
                    onTitleDraftChange={(v) =>
                      proposalTitleDrafts.set({ ...proposalTitleDrafts(), [prop().id]: v })
                    }
                    onBodyDraftChange={(v) =>
                      proposalBodyDrafts.set({ ...proposalBodyDrafts(), [prop().id]: v })
                    }
                    activeProjects={activeProjects()}
                    targetProject={targetProjectForProposal(prop())}
                    lockedSourceProjectCwd={lockedSourceCwdFor(prop())}
                    lockedSourceProjectName={resolveProjectName(lockedSourceCwdFor(prop()), activeProjects())}
                    onSelectTargetProject={(proj) => {
                      if (!lockedSourceCwdFor(prop())) {
                        proposalTargetCwds.set({ ...proposalTargetCwds(), [prop().id]: proj.cwd });
                      }
                    }}
                    onResolve={(action) => resolveProposal(prop(), action)}
                  />
                )}
              </Each>
            </View>
          </CardFrame>
        </If>

        <If when={showRecentSection()}>
          <CardFrame density="compact" testID="inspector-recent-accepted-memories">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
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
                {shellStr("inspector.recentAcceptedMemoriesTitle")}
              </Text>
              <ToggleGroup
                axis="horizontal" testID="inspector-recent-scope-toggle"
                accessibilityLabel={zh() ? "近期采纳记忆范围" : "Recent accepted memory scope"}
                style={{
                  flexDirection: "row", alignItems: "center", flexShrink: 0,
                  backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.pill,
                  borderWidth: 1, borderColor: palette().border, padding: 2, gap: 2,
                }}
              >
                <Toggle
                  testID="inspector-recent-scope-session" pressed={recentScope() === "session"}
                  onChange={() => setRecentScope("session")} focusVisibleStyle={focusRingStyle({ offset: 1 })}
                  style={scopePillStyle(recentScope() === "session")}
                >
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: recentScope() === "session" ? "600" : "500", color: recentScope() === "session" ? palette().ink : palette().inkMuted }}>
                    {zh() ? "本会话" : "Session"}
                  </Text>
                </Toggle>
                <If when={hasProjectScope()}>
                  <Toggle
                    testID="inspector-recent-scope-project" pressed={recentScope() === "project"}
                    onChange={() => setRecentScope("project")} focusVisibleStyle={focusRingStyle({ offset: 1 })}
                    style={scopePillStyle(recentScope() === "project")}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: recentScope() === "project" ? "600" : "500", color: recentScope() === "project" ? palette().ink : palette().inkMuted }}>
                      {zh() ? "本项目" : "Project"}
                    </Text>
                  </Toggle>
                </If>
              </ToggleGroup>
            </View>

            <If
              when={recentAccepted().length > 0}
              else={
                <Text
                  testID="inspector-recent-accepted-empty"
                  style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().inkSubtle, paddingVertical: 4 }}
                >
                  {recentScope() === "project"
                    ? (zh() ? "本项目暂无近期采纳记忆" : "No recently accepted memories in this project.")
                    : (zh() ? "本会话暂无已采纳记忆" : "No accepted memories in this session yet.")}
                </Text>
              }
            >
              <View style={{ gap: 0 }}>
                <Each of={recentAccepted()} key={(m) => m.id}>
                  {(mem) => (
                    <View
                      testID={`inspector-recent-memory-${mem().id}`}
                      style={{
                        paddingVertical: 7,
                        borderBottomWidth: 1,
                        borderBottomColor: palette().border,
                        gap: 3,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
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
                          {mem().title}
                        </Text>
                        <MetaTag
                          testID={`inspector-recent-memory-scope-${mem().id}`}
                          tone={mem().scope === "global" ? "accent" : "default"}
                        >
                          {mem().scope === "global"
                            ? shellStr("inspector.memoryScopeGlobal")
                            : shellStr("inspector.memoryScopeProject")}
                        </MetaTag>
                      </View>
                      <If when={Boolean(mem().content)}>
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.dense,
                            lineHeight: 16,
                            color: palette().inkMuted,
                            numberOfLines: 2,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {mem().content}
                        </Text>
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
