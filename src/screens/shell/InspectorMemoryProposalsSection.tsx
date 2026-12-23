import { signal, Text, View } from "nsh";
import type {
  MemoryItem,
  MemoryProposal,
  ProjectSpace,
  ResolveProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { CardFrame, InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { ProposalCard } from "../knowledge/ProposalCard";
import { resolveProjectName } from "../knowledge/ProposalMetaSection";
import { shellStr } from "./strings";

export interface RecentAcceptedMemory {
  readonly id: string;
  readonly scope: "project" | "global";
  readonly title: string;
  readonly content: string;
  readonly updatedAt: number;
}

export function filterPendingMemoryProposals(
  memoryProposals: readonly MemoryProposal[] | undefined,
): readonly MemoryProposal[] {
  return (memoryProposals ?? []).filter((p) => !p.status || p.status === "pending");
}

/**
 * Merges persisted `memoryItems` (newest first) with recently accepted proposals so
 * accepting a memory proposal in the Links tab always produces immediate visible feedback.
 */
export function selectRecentAcceptedMemories(
  memoryItems: readonly MemoryItem[] | undefined,
  memoryProposals: readonly MemoryProposal[] | undefined,
  limit = 5,
): readonly RecentAcceptedMemory[] {
  const sortedItems = [...(memoryItems ?? [])].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const out: RecentAcceptedMemory[] = [];
  const seenKeys = new Set<string>();

  for (const item of sortedItems) {
    const key = `${item.scope}:${item.title.trim().toLowerCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push({
      id: item.id,
      scope: item.scope,
      title: item.title,
      content: item.content,
      updatedAt: item.updatedAt ?? 0,
    });
    if (out.length >= limit) return out;
  }

  for (const prop of memoryProposals ?? []) {
    if (prop.status !== "accepted") continue;
    const scope = prop.suggestedLayer ?? prop.suggestedScope;
    const normTitle = prop.title.trim().toLowerCase();
    const key = `${scope}:${normTitle}`;
    if (seenKeys.has(key) || out.some((m) => m.title.trim().toLowerCase() === normTitle)) continue;
    seenKeys.add(key);
    out.push({
      id: `accepted-${prop.id}`,
      scope,
      title: prop.title,
      content: prop.summary,
      updatedAt: Date.now(),
    });
    if (out.length >= limit) break;
  }

  return out;
}

export interface InspectorMemoryProposalsSectionProps {
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly memoryItems?: readonly MemoryItem[];
  readonly onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => void;
  readonly proposalError?: string | null;
  readonly onClearProposalError?: () => void;
  readonly projects?: readonly ProjectSpace[];
  readonly activeProjectCwd?: string;
  readonly workspacePath?: string;
  readonly testID?: string;
}

/**
 * Pinned top section of the Right Inspector "关联 / Links" tab:
 * 1. Pending Memory Proposals with count badge, inline edit, source-project lock,
 *    and 1-click accept-to-project / accept-to-global / dismiss via `ProposalCard`.
 * 2. Recent Accepted Memories immediately below for instant confirmation feedback.
 */
export function InspectorMemoryProposalsSection(props: InspectorMemoryProposalsSectionProps) {
  const zh = () => language() === "zh";
  const collapsedMap = signal<Record<string, boolean>>({});
  const editingProposalId = signal<string | null>(null);
  const proposalTitleDrafts = signal<Record<string, string>>({});
  const proposalBodyDrafts = signal<Record<string, string>>({});
  const proposalTargetCwds = signal<Record<string, string>>({});

  const pending = () => filterPendingMemoryProposals(props.memoryProposals);
  const recentAccepted = () =>
    selectRecentAcceptedMemories(props.memoryItems, props.memoryProposals, 5);
  const activeProjects = () => (props.projects ?? []).filter((p) => !p.archived);
  const hasContent = () =>
    pending().length > 0 || recentAccepted().length > 0 || Boolean(props.proposalError);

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

  const lockedSourceCwdFor = (proposal: MemoryProposal): string | undefined => {
    const src = proposal.sourceProjectCwd?.trim();
    return src ? src : undefined;
  };

  const targetProjectForProposal = (proposal: MemoryProposal): ProjectSpace | null => {
    const list = activeProjects();
    if (!list.length) return null;
    const lockedCwd = lockedSourceCwdFor(proposal);
    if (lockedCwd) return list.find((p) => p.cwd.trim() === lockedCwd) ?? null;
    const chosenCwd =
      proposalTargetCwds()[proposal.id]?.trim() || props.activeProjectCwd?.trim() || "";
    return list.find((p) => p.cwd === chosenCwd) ?? list[0] ?? null;
  };

  const resolveProposal = (
    proposal: MemoryProposal,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => {
    const editedTitle = proposalTitleDrafts()[proposal.id];
    const editedContent = proposalBodyDrafts()[proposal.id];
    const hasEdits =
      (editedTitle !== undefined && editedTitle.trim() !== proposal.title) ||
      (editedContent !== undefined && editedContent.trim() !== proposal.summary);
    const lockedCwd = lockedSourceCwdFor(proposal);
    const selectedProject = targetProjectForProposal(proposal);
    const resolvedProjectCwd =
      lockedCwd ??
      (proposalTargetCwds()[proposal.id]?.trim() ||
        selectedProject?.cwd?.trim() ||
        props.activeProjectCwd?.trim() ||
        props.workspacePath?.trim() ||
        undefined);
    const hasExtraMeta = Boolean(proposal.suggestedType || proposal.host);

    if (hasEdits || hasExtraMeta || (action === "accept_project" && resolvedProjectCwd)) {
      props.onResolveMemoryProposal?.(proposal.id, action, {
        projectCwd: action === "accept_project" ? resolvedProjectCwd : undefined,
        editedTitle: hasEdits ? (editedTitle?.trim() || proposal.title) : undefined,
        editedContent: hasEdits ? (editedContent?.trim() || proposal.summary) : undefined,
        suggestedType: proposal.suggestedType,
        host: proposal.host,
      });
    } else {
      props.onResolveMemoryProposal?.(proposal.id, action);
    }
    if (editingProposalId() === proposal.id) {
      editingProposalId.set(null);
    }
  };

  return (
    <If when={hasContent()}>
      <View testID={props.testID ?? "inspector-memory-proposals-root"} style={{ gap: 10 }}>
        <If when={Boolean(props.proposalError)}>
          <InlineBanner
            testID="inspector-links-proposal-error"
            tone="err"
            title={zh() ? "记忆提案处理失败" : "Memory Proposal Failed"}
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
                    busy={!props.onResolveMemoryProposal}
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

        <If when={recentAccepted().length > 0}>
          <CardFrame
            density="compact"
            testID="inspector-recent-accepted-memories"
            title={shellStr("inspector.recentAcceptedMemoriesTitle")}
            trailing={<MetaTag>{String(recentAccepted().length)}</MetaTag>}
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
                          fontSize: 11,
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
          </CardFrame>
        </If>
      </View>
    </If>
  );
}
