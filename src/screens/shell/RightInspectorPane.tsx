import { Scroll, Text, View, type JSX } from "nsh";
import type {
  ContextUsageSnapshot,
  KnowledgeProposal,
  KnowledgeProposalPreview,
  MemoryItem,
  MemoryProposal,
  ProjectSpace,
  ResolveKnowledgeProposalOptions,
  ResolveProposalOptions,
  WorkspaceEntry,
} from "../../client/types";
import { language } from "../../i18n";
import { CardFrame, MetaTag, V2Button } from "../../primitives";
import { palette, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { InspectorProposalsPanel } from "./InspectorProposalsPanel";
import {
  InspectorContextCard,
  InspectorLegacyMemoryCard,
  InspectorTaskCard,
} from "./InspectorTaskAndContext";
import { createInspectorFileTree } from "./InspectorWorkspaceTree";
import { shellStr } from "./strings";

export type InspectorMode = "conversation" | "projects" | "knowledge" | "custom";

export interface ArtifactPreviewInfo {
  id: string;
  title: string;
  kind?: string;
  subtitle?: string;
}

export interface InspectorTodoItem {
  readonly id: string;
  readonly label: string;
  readonly done: boolean;
  readonly status?: "pending" | "in_progress" | "completed";
}

export interface RightInspectorPaneProps {
  /** Adaptive inspector mode ("conversation" | "projects" | "knowledge" | "custom"). */
  mode?: InspectorMode;
  /** Workspace file entries. */
  workspaceFiles: readonly WorkspaceEntry[];
  /** Callback when a workspace file row is clicked for preview. */
  onSelectFile?: (entry: WorkspaceEntry) => void;
  /** Optional lazy directory loader for expanding `kind === "dir"` rows. */
  onListSubdir?: (subPath: string) => Promise<WorkspaceEntry[]>;
  /** Real-time context window usage snapshot (with optional `breakdown` segments). */
  contextUsage?: ContextUsageSnapshot;
  /** Current session stage summary text (Card 1 auto-hides when idle and empty). */
  stageSummary?: string;
  /** Whether the active session is currently running. */
  isRunning?: boolean;
  /** Optional active task todos shown inside Conversation Card 1. */
  todos?: readonly InspectorTodoItem[];
  /** Active working directory path. */
  workspacePath?: string;
  /** Optional recent deliverables shown in Projects mode Card 2. */
  recentArtifacts?: readonly WorkspaceEntry[];
  /**
   * @deprecated Shared memory management moved to KnowledgeScreen in NSH-8b.
   * Retained only for backward compatibility with pre-Wave-5C `App.tsx` / `App.test.tsx`.
   */
  memoryItems?: readonly MemoryItem[];
  /**
   * @deprecated Shared memory management moved to KnowledgeScreen in NSH-8b.
   * Omitting this prop (or setting `showLegacyMemory={false}`) hides the legacy memory card.
   */
  onSaveMemory?: (item: {
    id?: string;
    scope: "project" | "global";
    title: string;
    content: string;
  }) => void;
  /** Explicitly toggle legacy shared memory card (default: hidden unless `onSaveMemory` is supplied). */
  showLegacyMemory?: boolean;
  /** Knowledge route: optional live diff text preview (card auto-hides when empty). */
  noteContext?: import("../knowledge/notes").NoteContext | null;
  knowledgeDiffText?: string | null;
  /** Knowledge route: memory sedimentation proposals. */
  memoryProposals?: readonly MemoryProposal[];
  /** Resolve a memory proposal (accept to project/global or dismiss, with optional inline edits). */
  onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => void;
  /** Knowledge route: Wiki / Knowledge sedimentation proposals. */
  knowledgeProposals?: readonly KnowledgeProposal[];
  /** Optional proposal ID whose diff preview should open automatically. */
  defaultPreviewProposalId?: string;
  /** Load full unified diff preview for a knowledge proposal. */
  onPreviewKnowledgeProposal?: (
    id: string,
    projectCwd?: string,
  ) => Promise<KnowledgeProposalPreview>;
  /** Accept or reject a knowledge proposal (passes proposalHash & projectCwd). */
  onResolveKnowledgeProposal?: (
    id: string,
    decision: "accept" | "reject",
    options?: ResolveKnowledgeProposalOptions,
  ) => Promise<boolean> | void;
  /** Optional error message when resolving a proposal fails. */
  proposalError?: string | null;
  /** Dismiss the proposal error banner. */
  onClearProposalError?: () => void;
  /** Available project spaces for explicit target-project selection when accepting a proposal. */
  projects?: readonly ProjectSpace[];
  /** Current active project cwd (default target for accepting proposals to project). */
  activeProjectCwd?: string;
  /** Optional active artifact preview metadata (replaces body with "产物名 + 返回"). */
  previewArtifact?: ArtifactPreviewInfo | null;
  /** Preview body slot (code preview or LazyArtifactWebView). */
  artifactPreviewSlot?: JSX.Element;
  /** Close artifact preview and return to default inspector content. */
  onCloseArtifactPreview?: () => void;
  /** Generic coplanar right-pane slot (for Wave 5C: Bot SOUL/MEMORY editor, HPC logs, Skill guide). */
  customSlot?: JSX.Element;
  /** Optional header title for `customSlot`. */
  customTitle?: string;
  /** Compact/sheet mode flag. */
  inSheet?: boolean;
  testID?: string;
}

/**
 * Quiet Paper Light coplanar right inspector rail (`296pt` desktop width, `1px` left hairline)
 * with paper-ink `1px` rounded cards (`12px` radius, crisp white surface on warm paper canvas):
 * - Artifact preview mode: top row shows "产物名 + ← 返回", body shows preview slot.
 * - Custom slot mode: renders `customTitle` + `customSlot` coplanar (Bot docs, HPC logs, Skill guide).
 * - Conversation mode: auto-hiding Task/Todo card + Workspace Files card + Context Usage & Breakdown card.
 * - Projects mode: Workspace Directory Tree card + Recent Deliverables card.
 * - Knowledge mode: Unified Wiki + Memory Proposal Inbox.
 */
export function RightInspectorPane(props: RightInspectorPaneProps) {
  const zh = () => language() === "zh";

  const fileTree = createInspectorFileTree({
    getWorkspacePath: () => props.workspacePath,
    onSelectFile: (entry) => props.onSelectFile?.(entry),
    onListSubdir: props.onListSubdir ? (subPath) => props.onListSubdir!(subPath) : undefined,
  });

  const projectArtifacts = (): readonly WorkspaceEntry[] => {
    const raw = props.recentArtifacts ?? [];
    if (raw.length <= 1) return raw;
    const seen = new Set<string>();
    return raw.filter((entry) => {
      if (seen.has(entry.path)) return false;
      seen.add(entry.path);
      return true;
    });
  };

  const hasCustomSlot = () => props.mode === "custom" || Boolean(props.customSlot);
  const isKnowledgeMode = () => !hasCustomSlot() && props.mode === "knowledge";
  const isProjectsMode = () => !hasCustomSlot() && props.mode === "projects";
  const isConversationMode = () =>
    !hasCustomSlot() && !isKnowledgeMode() && !isProjectsMode();

  return (
    <View
      testID={props.testID ?? "workbench-inspector"}
      style={{
        ...(props.inSheet ? { backgroundColor: "transparent" } : surfaceProps("chrome")),
        width: props.inSheet ? "100%" : PAGE.inspector,
        minHeight: props.inSheet ? 280 : 0,
        flex: props.inSheet ? 1 : undefined,
        borderLeftWidth: props.inSheet ? 0 : 1,
        borderLeftColor: palette().border,
      }}
    >
      {/* Priority 1: Full-pane Artifact / File Preview ("产物名 + 返回") */}
      <If when={Boolean(props.previewArtifact)}>
        <View testID="inspector-artifact-preview" style={{ flex: 1, backgroundColor: palette().surface }}>
          <View
            style={{
              minHeight: 40,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Text
                testID="inspector-artifact-title"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: "600",
                  color: palette().ink,
                  flexShrink: 1,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {props.previewArtifact?.title ?? ""}
              </Text>
              <If when={Boolean(props.previewArtifact?.kind)}>
                <MetaTag>{props.previewArtifact?.kind ?? ""}</MetaTag>
              </If>
            </View>
            <V2Button
              testID="inspector-artifact-close"
              variant="ghost"
              size="xs"
              accessibilityLabel={shellStr("inspector.previewClose")}
              onPress={() => props.onCloseArtifactPreview?.()}
            >
              {shellStr("inspector.back")}
            </V2Button>
          </View>
          <Scroll style={{ flex: 1 }} contentStyle={{ padding: 12, gap: 8 }}>
            <If when={Boolean(props.previewArtifact?.subtitle)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
                {props.previewArtifact?.subtitle ?? ""}
              </Text>
            </If>
            <If when={Boolean(props.artifactPreviewSlot)}>
              <View testID="inspector-artifact-slot">{props.artifactPreviewSlot}</View>
            </If>
          </Scroll>
        </View>
      </If>

      {/* Priority 2: Generic Coplanar Custom Slot (Bot SOUL/MEMORY, HPC Logs, Skill Guide) */}
      <If when={!props.previewArtifact && hasCustomSlot()}>
        <Scroll
          testID="inspector-custom-panel"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 14, paddingVertical: 12, gap: 10 }}
        >
          <If when={Boolean(props.customTitle)}>
            <CardFrame
              density="compact"
              testID="inspector-custom-card"
              title={props.customTitle ?? shellStr("inspector.title")}
            >
              <View>{props.customSlot}</View>
            </CardFrame>
          </If>
          <If when={!props.customTitle}>
            <View testID="inspector-custom-card">{props.customSlot}</View>
          </If>
        </Scroll>
      </If>

      {/* Priority 3: Projects Mode Inspector (Single Workspace Files Tree + Conditional Deliverables) */}
      <If when={!props.previewArtifact && isProjectsMode()}>
        <Scroll
          testID="inspector-projects-panel"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10 }}
        >
          <CardFrame
            density="compact"
            testID="inspector-files-panel"
            title={zh() ? "工作区文件" : "Workspace Files"}
            trailing={<MetaTag>{`${fileTree.visibleCount(props.workspaceFiles)}`}</MetaTag>}
          >
            <View style={{ gap: 6 }}>
              <If when={Boolean(props.workspacePath)}>
                <Text
                  testID="inspector-workspace-path"
                  style={{
                    fontSize: 10,
                    fontFamily: "monospace",
                    color: palette().inkSubtle,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {props.workspacePath ?? ""}
                </Text>
              </If>
              {fileTree.renderRows(
                props.workspaceFiles,
                shellStr("inspector.filesEmpty"),
                "inspector-file",
                true,
              )}
            </View>
          </CardFrame>

          <If when={projectArtifacts().length > 0}>
            <CardFrame
              density="compact"
              testID="inspector-projects-artifacts"
              title={shellStr("inspector.sectionProjectArtifacts")}
              trailing={<MetaTag>{`${projectArtifacts().length}`}</MetaTag>}
            >
              {fileTree.renderRows(
                projectArtifacts(),
                shellStr("inspector.artifactsEmpty"),
                "inspector-artifact-row",
                false,
              )}
            </CardFrame>
          </If>
        </Scroll>
      </If>

      {/* Priority 4: Knowledge Route Inspector — Unified Wiki + Memory Proposal Inbox */}
      <If when={!props.previewArtifact && isKnowledgeMode()}>
        <InspectorProposalsPanel
          modeKey={props.mode}
          memoryProposals={props.memoryProposals}
          onResolveMemoryProposal={props.onResolveMemoryProposal}
          knowledgeProposals={props.knowledgeProposals}
          defaultPreviewProposalId={props.defaultPreviewProposalId}
          onPreviewKnowledgeProposal={props.onPreviewKnowledgeProposal}
          onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
          proposalError={props.proposalError}
          onClearProposalError={props.onClearProposalError}
          projects={props.projects}
          activeProjectCwd={props.activeProjectCwd}
          workspacePath={props.workspacePath}
        />
      </If>

      {/* Priority 5: Conversation Default Inspector (Auto-Hiding Task + Files + Context Breakdown) */}
      <If when={!props.previewArtifact && isConversationMode()}>
        <Scroll
          testID="inspector-conversation-panel"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10 }}
        >
          <InspectorTaskCard
            isRunning={props.isRunning}
            stageSummary={props.stageSummary}
            todos={props.todos}
          />

          <CardFrame
            density="compact"
            testID="inspector-files-panel"
            title={shellStr("inspector.sectionFiles")}
            trailing={<MetaTag>{`${fileTree.visibleCount(props.workspaceFiles)}`}</MetaTag>}
          >
            {fileTree.renderRows(
              props.workspaceFiles,
              shellStr("inspector.filesEmpty"),
              "inspector-file",
              true,
            )}
          </CardFrame>

          <InspectorContextCard contextUsage={props.contextUsage} />

          <InspectorLegacyMemoryCard
            modeKey={props.mode}
            memoryItems={props.memoryItems}
            onSaveMemory={props.onSaveMemory}
            showLegacyMemory={props.showLegacyMemory}
          />
        </Scroll>
      </If>
    </View>
  );
}
