import { effect, signal, Text, View } from "nsh";
import type {
  KnowledgeProposal,
  KnowledgeProposalPreview,
  MemoryProposal,
  ProjectSpace,
  ResolveKnowledgeProposalOptions,
  ResolveProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { InlineBanner, InsetScrollArea, Segmented, V2Button } from "../../primitives";
import { editorialTitleStyle, palette, TYPOGRAPHY } from "../../theme";
import { ProposalCard } from "../knowledge/ProposalCard";
import { resolveProjectName } from "../knowledge/ProposalMetaSection";
import { KnowledgeProposalCard } from "./KnowledgeProposalCard";
import { shellStr } from "./strings";

export interface InspectorProposalsPanelProps {
  readonly modeKey?: string;
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => void;
  readonly knowledgeProposals?: readonly KnowledgeProposal[];
  readonly defaultPreviewProposalId?: string;
  readonly onPreviewKnowledgeProposal?: (
    id: string,
    projectCwd?: string,
  ) => Promise<KnowledgeProposalPreview>;
  readonly onResolveKnowledgeProposal?: (
    id: string,
    decision: "accept" | "reject",
    options?: ResolveKnowledgeProposalOptions,
  ) => Promise<boolean> | void;
  readonly proposalError?: string | null;
  readonly onClearProposalError?: () => void;
  readonly projects?: readonly ProjectSpace[];
  readonly activeProjectCwd?: string;
  readonly workspacePath?: string;
}

export function InspectorProposalsPanel(props: InspectorProposalsPanelProps) {
  const proposalFilter = signal<"all" | "knowledge" | "memory">("all");
  const expandedProposal = signal<string | null>(null);
  const editingProposalId = signal<string | null>(null);
  const proposalTitleDrafts = signal<Record<string, string>>({});
  const proposalBodyDrafts = signal<Record<string, string>>({});
  const proposalTargetCwds = signal<Record<string, string>>({});

  effect(() => {
    void props.modeKey;
    editingProposalId.set(null);
  });

  const pending = () => (props.memoryProposals ?? []).filter((p) => p.status === "pending");
  const pendingKnowledge = () =>
    (props.knowledgeProposals ?? []).filter((p) => p.status === "pending");
  const totalPending = () => pendingKnowledge().length + pending().length;
  const showKnowledgeList = () =>
    (proposalFilter() === "all" || proposalFilter() === "knowledge") &&
    pendingKnowledge().length > 0;
  const showMemoryList = () =>
    (proposalFilter() === "all" || proposalFilter() === "memory") &&
    pending().length > 0;
  const zh = () => language() === "zh";
  const activeProjects = () => (props.projects ?? []).filter((p) => !p.archived);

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
    if (lockedCwd) {
      return list.find((p) => p.cwd.trim() === lockedCwd) ?? null;
    }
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
    // Strict source-project lock: never write to activeProjectCwd when sourceProjectCwd is set.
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
    <InsetScrollArea
      testID="inspector-knowledge-panel"
      contentStyle={{ paddingHorizontal: 14, paddingVertical: 12, gap: 10 }}
    >
      {/* Minimalist Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: 8,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <Text style={{ ...editorialTitleStyle("lg"), color: palette().ink }}>
          {shellStr("inspector.kbProposalsTitle")}
        </Text>
        <Text
          testID="inspector-kb-proposals-count"
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            fontVariant: [...TYPOGRAPHY.tabularNums],
            color: totalPending() > 0 ? palette().accent : palette().inkSubtle,
          }}
        >
          {`${totalPending()}`}
        </Text>
      </View>

      {/* Lightweight Segmented Filter: All | Knowledge | Memory */}
      <Segmented<"all" | "knowledge" | "memory">
        testID="inspector-proposal-filter"
        size="sm"
        fullWidth
        label={shellStr("inspector.kbProposalsTitle")}
        value={proposalFilter()}
        onChange={(next) => proposalFilter.set(next)}
        options={[
          {
            value: "all",
            label: shellStr("inspector.kbFilterAll"),
            count: totalPending(),
            testID: "proposal-filter-all",
          },
          {
            value: "knowledge",
            label: shellStr("inspector.kbFilterKnowledge"),
            count: pendingKnowledge().length,
            testID: "proposal-filter-knowledge",
          },
          {
            value: "memory",
            label: shellStr("inspector.kbFilterMemory"),
            count: pending().length,
            testID: "proposal-filter-memory",
          },
        ]}
      />

      {/* Explicit Error Banner (never swallow resolve errors silently) */}
      <If when={Boolean(props.proposalError)}>
        <InlineBanner
          testID="inspector-proposal-error"
          tone="err"
          title={zh() ? "提案处理失败" : "Proposal Failed"}
          actions={
            props.onClearProposalError ? (
              <V2Button
                testID="inspector-proposal-error-dismiss"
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

      {/* Empty Inbox */}
      <If when={totalPending() === 0}>
        <View testID="inspector-kb-proposals-empty" style={{ paddingVertical: 24, alignItems: "center", gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {shellStr("inspector.kbProposalsEmpty")}
          </Text>
        </View>
      </If>

      {/* Paper Light Hairline-Separated Unified Proposals List (zero nested card boxes) */}
      <If when={totalPending() > 0}>
        <View testID="inspector-kb-proposals" style={{ gap: 0 }}>
          {/* Knowledge / Wiki Proposals */}
          <If when={showKnowledgeList()}>
            <View testID="inspector-wiki-proposals" style={{ gap: 0 }}>
              <Each of={pendingKnowledge()} key={(p) => p.id}>
                {(kp) => (
                  <KnowledgeProposalCard
                    proposal={kp()}
                    defaultPreviewOpen={props.defaultPreviewProposalId === kp().id}
                    onPreview={props.onPreviewKnowledgeProposal}
                    onResolve={props.onResolveKnowledgeProposal}
                  />
                )}
              </Each>
            </View>
          </If>

          {/* Memory Proposals */}
          <If when={showMemoryList()}>
            <View testID="inspector-memory-proposals" style={{ gap: 0 }}>
              <Each of={pending()} key={(p) => p.id}>
                {(prop) => (
                  <ProposalCard
                    variant="inspector"
                    proposal={prop()}
                    expanded={expandedProposal() === prop().id}
                    onToggleExpand={(open) => expandedProposal.set(open ? prop().id : null)}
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
          </If>

          {/* Filtered-Empty Hint */}
          <If when={!showKnowledgeList() && !showMemoryList()}>
            <View
              testID="inspector-kb-proposals-filtered-empty"
              style={{ paddingVertical: 20, alignItems: "center" }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {proposalFilter() === "knowledge"
                  ? shellStr("inspector.kbWikiEmpty")
                  : shellStr("inspector.kbMemoryEmpty")}
              </Text>
            </View>
          </If>
        </View>
      </If>
    </InsetScrollArea>
  );
}
