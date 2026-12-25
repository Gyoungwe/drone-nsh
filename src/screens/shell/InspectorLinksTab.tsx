import { Text, View } from "nsh";
import type {
  KnowledgeProposal,
  KnowledgeProposalPreview,
  MemoryItem,
  MemoryProposal,
  ProjectSpace,
  ResolveKnowledgeProposalOptions,
  ResolveProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { CardFrame, MetaTag, PressableRow, StatusChip } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  filterPendingMemoryProposalsForSession,
  InspectorMemoryProposalsSection,
  selectScopedRecentAcceptedMemories,
  type RecentAcceptedMemoryItem,
  type RecentAcceptedScope,
} from "./InspectorMemoryProposalsSection";
import { isSameNormalizedProjectPath } from "./memory-proposal-scope";
import { KnowledgeProposalCard } from "./KnowledgeProposalCard";

export interface InspectorLinkedNote {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly summary?: string;
  readonly backlinkCount?: number;
}

export interface InspectorLinkedPaper {
  readonly id: string;
  readonly title: string;
  readonly authors?: string;
  readonly year?: number;
  readonly doi?: string;
  readonly previewPath?: string;
  readonly annotationCount?: number;
}

export type InspectorLinkTarget =
  | { readonly kind: "note"; readonly id: string; readonly title: string; readonly path: string; readonly summary?: string }
  | { readonly kind: "memory"; readonly id: string; readonly title: string; readonly content: string; readonly scope: "project" | "global" }
  | { readonly kind: "paper"; readonly id: string; readonly title: string; readonly authors?: string; readonly year?: number; readonly doi?: string; readonly previewPath?: string }
  | { readonly kind: "knowledge-proposal"; readonly id: string; readonly title: string; readonly targetPath: string; readonly summary?: string }
  | { readonly kind: "memory-proposal"; readonly id: string; readonly title: string; readonly summary: string; readonly sourcePath?: string };

export interface InspectorLinksTabProps {
  readonly sessionId?: string | null;
  readonly linkedNotes?: readonly InspectorLinkedNote[];
  readonly matchedMemories?: readonly MemoryItem[];
  readonly linkedPapers?: readonly InspectorLinkedPaper[];
  readonly knowledgeProposals?: readonly KnowledgeProposal[];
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
  readonly onSelectLink?: (target: InspectorLinkTarget) => void;
  readonly testID?: string;
}

/** Filter matched memories to global + current project (zero cross-project leak). */
export function filterMatchedMemoriesForProject(
  items: readonly MemoryItem[] | undefined,
  activeProjectCwd?: string,
): readonly MemoryItem[] {
  const list = items ?? [];
  const cwd = activeProjectCwd?.trim() ?? "";
  return list.filter((m) => {
    if (m.scope === "global") return true;
    if (!cwd) return !m.projectCwd;
    return !m.projectCwd || isSameNormalizedProjectPath(m.projectCwd, cwd);
  });
}

export function countInspectorLinks(opts: Pick<
  InspectorLinksTabProps,
  "sessionId" | "linkedNotes" | "matchedMemories" | "linkedPapers" | "knowledgeProposals" | "memoryProposals" | "activeProjectCwd"
>): number {
  const pendingKnowledge = (opts.knowledgeProposals ?? []).filter((p) => !p.status || p.status === "pending").length;
  const pendingMemory = filterPendingMemoryProposalsForSession(opts.memoryProposals, {
    sessionId: opts.sessionId,
  }).length;
  return (
    (opts.linkedNotes?.length ?? 0) +
    filterMatchedMemoriesForProject(opts.matchedMemories, opts.activeProjectCwd).length +
    (opts.linkedPapers?.length ?? 0) +
    pendingKnowledge +
    pendingMemory
  );
}

export function linkTargetToPreview(target: InspectorLinkTarget, zh: boolean): {
  info: { id: string; title: string; kind: string; subtitle?: string };
  body: string;
} {
  switch (target.kind) {
    case "note":
      return {
        info: { id: target.id, title: target.title, kind: zh ? "笔记" : "Note", subtitle: target.path },
        body: target.summary || target.path,
      };
    case "memory":
      return {
        info: {
          id: target.id,
          title: target.title,
          kind: target.scope === "global" ? (zh ? "全局记忆" : "Global") : zh ? "项目记忆" : "Project",
        },
        body: target.content,
      };
    case "paper":
      return {
        info: {
          id: target.id,
          title: target.title,
          kind: zh ? "文献" : "Paper",
          subtitle: [target.authors, target.year ? String(target.year) : "", target.doi].filter(Boolean).join(" · "),
        },
        body: target.previewPath || target.doi || target.title,
      };
    case "knowledge-proposal":
      return {
        info: { id: target.id, title: target.title, kind: zh ? "知识提案" : "Wiki Proposal", subtitle: target.targetPath },
        body: target.summary || target.targetPath,
      };
    case "memory-proposal":
      return {
        info: { id: target.id, title: target.title, kind: zh ? "记忆提案" : "Memory Proposal", subtitle: target.sourcePath },
        body: target.summary,
      };
  }
}

function LinkRowButton(props: {
  readonly testID: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly badge?: string;
  readonly badgeTone?: "note" | "paper" | "neutral";
  readonly onPress: () => void;
}) {
  const badgeColors = () =>
    props.badgeTone === "note"
      ? palette().chips.note
      : props.badgeTone === "paper"
        ? palette().chips.paper
        : { bg: palette().surfaceSubtle, fg: palette().inkMuted };

  return (
    <PressableRow
      testID={props.testID}
      onPress={props.onPress}
      style={{
        ...surfaceProps("card"),
        borderWidth: 1,
        borderColor: palette().border,
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 4,
        alignItems: "stretch",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.title}
        </Text>
        <If when={Boolean(props.badge)}>
          <View style={{ borderRadius: RADIUS.tag, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: badgeColors().bg }}>
            <Text style={{ fontSize: 10, fontWeight: "600", color: badgeColors().fg }}>{props.badge ?? ""}</Text>
          </View>
        </If>
      </View>
      <If when={Boolean(props.subtitle)}>
        <Text style={{ fontSize: 11, lineHeight: 16, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {props.subtitle ?? ""}
        </Text>
      </If>
    </PressableRow>
  );
}

/**
 * Right Inspector "关联 / Links" tab:
 * Aggregates referenced knowledge notes, hit memories, cited literature,
 * and pending knowledge/memory proposals for zero-navigation side-by-side preview.
 */
export function InspectorLinksTab(props: InspectorLinksTabProps) {
  const zh = () => language() === "zh";
  const notes = () => props.linkedNotes ?? [];
  const memories = () => filterMatchedMemoriesForProject(props.matchedMemories, props.activeProjectCwd);
  const papers = () => props.linkedPapers ?? [];
  const pendingKnowledge = () => (props.knowledgeProposals ?? []).filter((p) => !p.status || p.status === "pending");
  const pendingMemory = () =>
    filterPendingMemoryProposalsForSession(props.memoryProposals, { sessionId: props.sessionId });
  const recentSession = () =>
    selectScopedRecentAcceptedMemories({
      sessionId: props.sessionId,
      activeProjectCwd: props.activeProjectCwd,
      scope: "session",
      memoryProposals: props.memoryProposals,
      memoryItems: props.memoryItems,
      sessionAcceptedIds: props.sessionAcceptedIds,
      serverRecentAccepted: props.recentAcceptedMemories,
      limit: 6,
    });
  const recentProject = () =>
    selectScopedRecentAcceptedMemories({
      sessionId: props.sessionId,
      activeProjectCwd: props.activeProjectCwd,
      scope: "project",
      memoryProposals: props.memoryProposals,
      memoryItems: props.memoryItems,
      sessionAcceptedIds: props.sessionAcceptedIds,
      serverRecentAccepted: props.recentAcceptedMemories,
      limit: 6,
    });
  const totalLinks = () =>
    notes().length +
    memories().length +
    papers().length +
    pendingKnowledge().length +
    pendingMemory().length +
    recentSession().length +
    recentProject().length +
    (props.proposalError ? 1 : 0);

  return (
    <View testID={props.testID ?? "inspector-links-tab"} style={{ gap: 10 }}>
      <InspectorMemoryProposalsSection
        sessionId={props.sessionId}
        memoryProposals={props.memoryProposals}
        memoryItems={props.memoryItems}
        sessionAcceptedIds={props.sessionAcceptedIds}
        recentAcceptedMemories={props.recentAcceptedMemories}
        recentAcceptedScope={props.recentAcceptedScope}
        onRecentAcceptedScopeChange={props.onRecentAcceptedScopeChange}
        onResolveMemoryProposal={props.onResolveMemoryProposal}
        proposalError={props.proposalError}
        onClearProposalError={props.onClearProposalError}
        projects={props.projects}
        activeProjectCwd={props.activeProjectCwd}
        workspacePath={props.workspacePath}
      />

      <If when={totalLinks() === 0}>
        <CardFrame density="compact" testID="inspector-links-empty" title={zh() ? "当前会话关联" : "Linked Context"}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkSubtle }}>
            {zh()
              ? "当前会话暂未命中知识笔记、记忆、文献或待审提案；引用资产后将在此自动聚合，点击即可同屏对照。"
              : "No linked notes, memories, papers, or pending proposals yet. Referenced items appear here for side-by-side preview."}
          </Text>
        </CardFrame>
      </If>

      <If when={notes().length > 0}>
        <CardFrame density="compact" testID="inspector-links-notes" title={zh() ? "引用知识笔记" : "Knowledge Notes"} trailing={<MetaTag>{String(notes().length)}</MetaTag>}>
          <View style={{ gap: 6 }}>
            <Each of={notes()} key={(n) => n.id}>
              {(note) => (
                <LinkRowButton
                  testID={`inspector-link-note-${note().id}`}
                  title={note().title}
                  subtitle={note().summary || note().path}
                  badge={note().backlinkCount !== undefined ? `${note().backlinkCount} ${zh() ? "双链" : "links"}` : zh() ? "笔记" : "Note"}
                  badgeTone="note"
                  onPress={() => props.onSelectLink?.({ kind: "note", id: note().id, title: note().title, path: note().path, summary: note().summary })}
                />
              )}
            </Each>
          </View>
        </CardFrame>
      </If>

      <If when={memories().length > 0}>
        <CardFrame density="compact" testID="inspector-links-memories" title={zh() ? "命中记忆" : "Matched Memories"} trailing={<MetaTag>{String(memories().length)}</MetaTag>}>
          <View style={{ gap: 6 }}>
            <Each of={memories()} key={(m) => m.id}>
              {(mem) => (
                <LinkRowButton
                  testID={`inspector-link-memory-${mem().id}`}
                  title={mem().title}
                  subtitle={mem().content}
                  badge={mem().scope === "global" ? (zh() ? "全局" : "Global") : zh() ? "项目" : "Project"}
                  badgeTone="neutral"
                  onPress={() => props.onSelectLink?.({ kind: "memory", id: mem().id, title: mem().title, content: mem().content, scope: mem().scope })}
                />
              )}
            </Each>
          </View>
        </CardFrame>
      </If>

      <If when={papers().length > 0}>
        <CardFrame density="compact" testID="inspector-links-papers" title={zh() ? "引用文献" : "Cited Literature"} trailing={<MetaTag>{String(papers().length)}</MetaTag>}>
          <View style={{ gap: 6 }}>
            <Each of={papers()} key={(p) => p.id}>
              {(paper) => (
                <LinkRowButton
                  testID={`inspector-link-paper-${paper().id}`}
                  title={paper().title}
                  subtitle={[paper().authors, paper().year ? String(paper().year) : "", paper().doi].filter(Boolean).join(" · ")}
                  badge={paper().annotationCount ? `${paper().annotationCount} ${zh() ? "标注" : "notes"}` : zh() ? "文献" : "Paper"}
                  badgeTone="paper"
                  onPress={() =>
                    props.onSelectLink?.({
                      kind: "paper",
                      id: paper().id,
                      title: paper().title,
                      authors: paper().authors,
                      year: paper().year,
                      doi: paper().doi,
                      previewPath: paper().previewPath,
                    })
                  }
                />
              )}
            </Each>
          </View>
        </CardFrame>
      </If>

      <If when={pendingKnowledge().length > 0}>
        <CardFrame
          density="compact"
          testID="inspector-links-proposals"
          title={zh() ? "待审知识提案" : "Pending Wiki Proposals"}
          trailing={<StatusChip tone="warn">{String(pendingKnowledge().length)}</StatusChip>}
        >
          <View style={{ gap: 6 }}>
            <Each of={pendingKnowledge()} key={(kp) => kp.id}>
              {(kp) => (
                <If
                  when={Boolean(props.onResolveKnowledgeProposal)}
                  else={
                    <LinkRowButton
                      testID={`inspector-link-kprop-${kp().id}`}
                      title={kp().title || kp().targetPath}
                      subtitle={kp().summary || kp().targetPath}
                      badge={zh() ? "知识提案" : "Wiki"}
                      badgeTone="note"
                      onPress={() =>
                        props.onSelectLink?.({
                          kind: "knowledge-proposal",
                          id: kp().id,
                          title: kp().title || kp().targetPath,
                          targetPath: kp().targetPath,
                          summary: kp().summary,
                        })
                      }
                    />
                  }
                >
                  <KnowledgeProposalCard
                    proposal={kp()}
                    onPreview={props.onPreviewKnowledgeProposal}
                    onResolve={props.onResolveKnowledgeProposal}
                  />
                </If>
              )}
            </Each>
          </View>
        </CardFrame>
      </If>
    </View>
  );
}
