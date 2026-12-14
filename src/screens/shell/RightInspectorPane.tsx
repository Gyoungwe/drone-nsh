import { fieldStyle } from "../../primitives/fields";
import { PAGE } from "../../theme/page";
import { CardFrame } from "../../primitives/Frames";
import { effect, Scroll, signal, Text, View, type JSX } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  ContextBreakdownSegment,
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
import { DEFAULT_CONTEXT_WINDOW, formatContextLimit } from "../../client/model-options";
import { language } from "../../i18n";
import { HorizonStreamBar, RollingNumber } from "../../motion";
import { InlineBanner, MetaTag, Segmented, StatusChip, V2Button } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { filterVisibleEntries } from "./hidden-files";
import { KnowledgeProposalCard } from "./KnowledgeProposalCard";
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

function resolveTodoStatus(
  item: InspectorTodoItem,
): "pending" | "in_progress" | "completed" {
  if (
    item.status === "completed" ||
    item.status === "in_progress" ||
    item.status === "pending"
  ) {
    return item.status;
  }
  return item.done ? "completed" : "pending";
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



const BREAKDOWN_COLORS: Record<ContextBreakdownSegment["key"], string> = {
  system: INSECT_COLORS.beetle.stroke,
  tools: INSECT_COLORS.dragonfly.stroke,
  skills: "#5B3A6B",
  history: INSECT_COLORS.bee.stroke,
  files: INSECT_COLORS.mantis.stroke,
  memory: INSECT_COLORS.ant.stroke,
};

function formatBytes(size?: number): string {
  if (size === undefined) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Quiet Paper Light coplanar right inspector rail (`296pt` desktop width, `1px` left hairline)
 * with paper-ink `1px` rounded cards (`12px` radius, crisp white surface on warm paper canvas):
 * - Artifact preview mode: top row shows "产物名 + ← 返回", body shows preview slot.
 * - Custom slot mode: renders `customTitle` + `customSlot` coplanar (Bot docs, HPC logs, Skill guide).
 * - Conversation mode: auto-hiding Task/Todo card + Workspace Files card + Context Usage & Breakdown card.
 * - Projects mode: Workspace Directory Tree card + Recent Deliverables card.
 * - Knowledge mode: Memory Sedimentation Proposals card (with inline title/body refinement) + auto-hiding Diff card.
 */
export function RightInspectorPane(props: RightInspectorPaneProps) {
  const memoryScope = signal<"project" | "global">("project");
  const editingMemoryId = signal<string | null>(null);
  const addingMemory = signal(false);
  const memTitleDraft = signal("");
  const memBodyDraft = signal("");

  // Inline proposal refinement & target project drafts (keyed by proposal id)
  const proposalFilter = signal<"all" | "knowledge" | "memory">("all");
  const expandedProposal = signal<string | null>(null);
  const pending = () => (props.memoryProposals ?? []).filter(p => p.status === "pending");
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
  const editingProposalId = signal<string | null>(null);
  const proposalTitleDrafts = signal<Record<string, string>>({});
  const proposalBodyDrafts = signal<Record<string, string>>({});
  const proposalTargetCwds = signal<Record<string, string>>({});
  const pickingTargetForId = signal<string | null>(null);

  // Lazy directory tree expansion cache (auto-cleared on workspacePath switch with monotonic epoch guard)
  const expandedDirs = signal<Record<string, boolean>>({});
  const expandedBreakdownKeys = signal<Record<string, boolean>>({});
  const dirChildren = signal<Record<string, readonly WorkspaceEntry[]>>({});
  const loadingDirs = signal<Record<string, boolean>>({});
  const showHiddenFiles = signal(false);
  let treeEpoch = 0;

  effect(() => {
    void props.workspacePath;
    treeEpoch += 1;
    expandedDirs.set({});
    dirChildren.set({});
    loadingDirs.set({});
    showHiddenFiles.set(false);
  });

  effect(() => {
    void props.mode;
    addingMemory.set(false);
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
    editingProposalId.set(null);
  });

  const usage = (): ContextUsageSnapshot =>
    props.contextUsage ?? { usedTokens: 0, maxTokens: DEFAULT_CONTEXT_WINDOW, ratio: 0 };

  const quotaPercent = () => Math.min(100, Math.max(0, Math.round(usage().ratio * 100)));
  const breakdownSegments = (): readonly ContextBreakdownSegment[] => usage().breakdown ?? [];

  const todoCount = () => props.todos?.length ?? 0;
  const completedTodoCount = () =>
    (props.todos ?? []).filter((item) => resolveTodoStatus(item) === "completed").length;

  const hasActiveTaskOrTodo = () =>
    Boolean(props.isRunning) ||
    Boolean(props.stageSummary && props.stageSummary.trim().length > 0) ||
    todoCount() > 0;

  const showLegacyMemoryCard = () =>
    Boolean(props.onSaveMemory) && props.showLegacyMemory !== false;

  const filteredMemory = () =>
    (props.memoryItems ?? []).filter((m) => m.scope === memoryScope());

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

  const toggleBreakdownKey = (key: string) => {
    const current = expandedBreakdownKeys();
    expandedBreakdownKeys.set({ ...current, [key]: !current[key] });
  };

  const toggleDir = (entry: WorkspaceEntry) => {
    const path = entry.path;
    const isExpanded = Boolean(expandedDirs()[path]);
    expandedDirs.set({ ...expandedDirs(), [path]: !isExpanded });
    if (isExpanded) return;
    if (dirChildren()[path] !== undefined || loadingDirs()[path] || !props.onListSubdir) return;
    const cwdSnap = props.workspacePath;
    const epoch = treeEpoch;
    loadingDirs.set({ ...loadingDirs(), [path]: true });
    void props
      .onListSubdir(path)
      .then((children) => {
        if (epoch !== treeEpoch || props.workspacePath !== cwdSnap) return;
        dirChildren.set({ ...dirChildren(), [path]: children });
      })
      .catch(() => {
        // Leave dirChildren[path] unset so transient failures can retry on next expand.
      })
      .finally(() => {
        if (epoch !== treeEpoch || props.workspacePath !== cwdSnap) return;
        const nextLoading = { ...loadingDirs() };
        delete nextLoading[path];
        loadingDirs.set(nextLoading);
      });
  };

  interface FlattenedTreeRow {
    readonly key: string;
    readonly entry: WorkspaceEntry;
    readonly depth: number;
    readonly expanded: boolean;
    readonly loading: boolean;
  }

  interface FlattenedTreeResult {
    readonly rows: FlattenedTreeRow[];
    readonly hiddenCount: number;
  }

  const flattenTree = (
    entries: readonly WorkspaceEntry[],
    expandable: boolean,
  ): FlattenedTreeResult => {
    const rows: FlattenedTreeRow[] = [];
    const visited = new Set<string>();
    const expandedMap = expandedDirs();
    const childrenMap = dirChildren();
    const loadingMap = loadingDirs();
    const includeHidden = showHiddenFiles();
    let hiddenCount = 0;

    const walk = (list: readonly WorkspaceEntry[], depth: number) => {
      const filtered = filterVisibleEntries(list, includeHidden);
      hiddenCount += filtered.hiddenCount;
      for (const entry of filtered.visible) {
        if (visited.has(entry.path)) continue;
        visited.add(entry.path);
        const isDir = entry.kind === "dir";
        const isExpanded = expandable && isDir && Boolean(expandedMap[entry.path]);
        rows.push({
          key: entry.path,
          entry,
          depth,
          expanded: isExpanded,
          loading: Boolean(loadingMap[entry.path]),
        });
        if (isExpanded) {
          const children = childrenMap[entry.path];
          if (children && children.length > 0) {
            walk(children, depth + 1);
          }
        }
      }
    };

    walk(entries, 0);
    return { rows, hiddenCount };
  };

  const startAddMemory = () => {
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
    addingMemory.set(true);
  };

  const startEditMemory = (item: MemoryItem) => {
    editingMemoryId.set(item.id);
    memoryScope.set(item.scope);
    memTitleDraft.set(item.title);
    memBodyDraft.set(item.content);
    addingMemory.set(true);
  };

  const cancelMemoryEdit = () => {
    addingMemory.set(false);
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
  };

  const commitMemory = () => {
    const title = memTitleDraft().trim();
    const content = memBodyDraft().trim();
    if (!title || !content) return;
    props.onSaveMemory?.({
      id: editingMemoryId() ?? undefined,
      scope: memoryScope(),
      title,
      content,
    });
    cancelMemoryEdit();
  };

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

  const targetProjectForProposal = (proposalId: string): ProjectSpace | null => {
    const list = activeProjects();
    if (!list.length) return null;
    const chosenCwd = proposalTargetCwds()[proposalId]?.trim() || props.activeProjectCwd?.trim() || "";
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
    const selectedProject = targetProjectForProposal(proposal.id);
    const resolvedProjectCwd =
      proposalTargetCwds()[proposal.id]?.trim() ||
      selectedProject?.cwd?.trim() ||
      props.activeProjectCwd?.trim() ||
      props.workspacePath?.trim() ||
      undefined;

    if (hasEdits || (action === "accept_project" && resolvedProjectCwd)) {
      props.onResolveMemoryProposal?.(proposal.id, action, {
        projectCwd: action === "accept_project" ? resolvedProjectCwd : undefined,
        editedTitle: hasEdits ? (editedTitle?.trim() || proposal.title) : undefined,
        editedContent: hasEdits ? (editedContent?.trim() || proposal.summary) : undefined,
      });
    } else {
      props.onResolveMemoryProposal?.(proposal.id, action);
    }
    if (pickingTargetForId() === proposal.id) pickingTargetForId.set(null);

    if (editingProposalId() === proposal.id) {
      editingProposalId.set(null);
    }
  };

  const hasCustomSlot = () => props.mode === "custom" || Boolean(props.customSlot);
  const isKnowledgeMode = () => !hasCustomSlot() && props.mode === "knowledge";
  const isProjectsMode = () => !hasCustomSlot() && props.mode === "projects";
  const isConversationMode = () =>
    !hasCustomSlot() && !isKnowledgeMode() && !isProjectsMode();

  const renderFileRows = (
    entries: readonly WorkspaceEntry[],
    emptyText: string,
    idPrefix: string,
    expandable = false,
  ) => {
    const treeState = () => flattenTree(entries, expandable);
    const rows = () => treeState().rows;
    const hiddenCount = () => treeState().hiddenCount;
    return (
      <View style={{ gap: 2 }}>
        <If when={rows().length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {emptyText}
          </Text>
        </If>
        <Each of={rows()} key={(row) => row.key}>
          {(row) => (
            <Button
              testID={`${idPrefix}-${row().entry.name}`}
              onPress={() => {
                const entry = row().entry;
                if (entry.kind === "dir" && expandable) {
                  toggleDir(entry);
                } else {
                  props.onSelectFile?.(entry);
                }
              }}
              style={{
                minHeight: 34,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingLeft: 8 + row().depth * 14,
                paddingRight: 10,
                paddingVertical: 5,
                borderRadius: RADIUS.control,
              }}
            >
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                <View
                  style={{
                    width: 24,
                    height: 24,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: RADIUS.tag,
                  }}
                >
                  <Text
                    style={{
                      fontSize: row().entry.kind === "dir" ? 13 : TYPOGRAPHY.fontSize.xs,
                      fontWeight: row().entry.kind === "dir" ? "600" : "400",
                      color: row().entry.kind === "dir" ? palette().inkMuted : palette().inkSubtle,
                    }}
                  >
                    {row().entry.kind === "dir" ? (row().expanded ? "▾" : "▸") : "·"}
                  </Text>
                </View>
                <Text
                  style={{
                    flex: 1,
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontFamily: "monospace",
                    fontWeight: row().entry.kind === "dir" ? "500" : "400",
                    color: palette().ink,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {row().entry.name}
                </Text>
              </View>
              <If when={row().loading}>
                <Text style={{ fontSize: 10, color: palette().inkSubtle }}>…</Text>
              </If>
              <If when={!row().loading && row().entry.size !== undefined}>
                <Text
                  style={{
                    fontSize: 10,
                    color: palette().inkSubtle,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {formatBytes(row().entry.size)}
                </Text>
              </If>
            </Button>
          )}
        </Each>
        <If when={expandable && hiddenCount() > 0}>
          <Button
            testID="inspector-toggle-hidden-files"
            onPress={() => showHiddenFiles.set(!showHiddenFiles())}
            style={{
              minHeight: 30,
              marginTop: 4,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: RADIUS.control,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {showHiddenFiles()
                ? zh()
                  ? "隐藏 . 开头文件"
                  : "Hide dotfiles"
                : zh()
                  ? `显示隐藏文件 (${hiddenCount()})`
                  : `Show hidden files (${hiddenCount()})`}
            </Text>
          </Button>
        </If>
      </View>
    );
  };

  return (
    <View
      testID={props.testID ?? "workbench-inspector"}
      style={{
        width: props.inSheet ? "100%" : PAGE.inspector,
        minHeight: props.inSheet ? 280 : undefined,
        flex: props.inSheet ? 1 : undefined,
        backgroundColor: palette().canvas,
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
            <CardFrame density="compact"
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
          <CardFrame density="compact"
            testID="inspector-files-panel"
            title={zh() ? "工作区文件" : "Workspace Files"}
            trailing={<MetaTag>{`${filterVisibleEntries(props.workspaceFiles, showHiddenFiles()).visible.length}`}</MetaTag>}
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
              {renderFileRows(
                props.workspaceFiles,
                shellStr("inspector.filesEmpty"),
                "inspector-file",
                true,
              )}
            </View>
          </CardFrame>

          <If when={projectArtifacts().length > 0}>
            <CardFrame density="compact"
              testID="inspector-projects-artifacts"
              title={shellStr("inspector.sectionProjectArtifacts")}
              trailing={<MetaTag>{`${projectArtifacts().length}`}</MetaTag>}
            >
              {renderFileRows(
                projectArtifacts(),
                shellStr("inspector.artifactsEmpty"),
                "inspector-artifact-row",
                false,
              )}
            </CardFrame>
          </If>
        </Scroll>
      </If>

      {/* Priority 4: Knowledge Route Inspector — Plan B Minimalist Unified Proposal Inbox (Wiki + Memory) */}
      <If when={!props.previewArtifact && isKnowledgeMode()}>
        <Scroll
          testID="inspector-knowledge-panel"
          style={{ flex: 1 }}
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
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
              {shellStr("inspector.kbProposalsTitle")}
            </Text>
            <MetaTag testID="inspector-kb-proposals-count" tone={totalPending() > 0 ? "accent" : "default"}>
              {`${totalPending()}`}
            </MetaTag>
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
                {(prop) => {
                  const isEditing = () => editingProposalId() === prop().id;
                  const isExpanded = () => expandedProposal() === prop().id;
                  const draftTitle = () =>
                    proposalTitleDrafts()[prop().id] ??
                    (prop().title === prop().id ? (zh() ? "新增记忆" : "New memory") : prop().title);
                  const draftBody = () => proposalBodyDrafts()[prop().id] ?? prop().summary;
                  const targetProj = () => targetProjectForProposal(prop().id);
                  const isPickingProject = () => pickingTargetForId() === prop().id;

                  return (
                    <View
                      testID={`memory-proposal-${prop().id}`}
                      style={{
                        paddingVertical: 10,
                        borderBottomWidth: 1,
                        borderBottomColor: palette().border,
                        gap: 8,
                      }}
                    >
                      <Button
                        testID={`proposal-open-${prop().id}`}
                        onPress={() => expandedProposal.set(isExpanded() ? null : prop().id)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 6,
                        }}
                      >
                        <Text
                          style={{
                            flex: 1,
                            fontSize: TYPOGRAPHY.fontSize.sm,
                            fontWeight: "600",
                            color: palette().ink,
                          }}
                        >
                          {(isExpanded() ? "▾ " : "▸ ") + draftTitle()}
                        </Text>
                        <MetaTag tone={prop().suggestedScope === "global" ? "accent" : "default"}>
                          {prop().suggestedScope === "project"
                            ? shellStr("inspector.memoryScopeProject")
                            : shellStr("inspector.memoryScopeGlobal")}
                        </MetaTag>
                      </Button>

                      <If when={isExpanded()}>
                        <View style={{ gap: 8, paddingLeft: 10 }}>
                          {/* Source Session + Refine Button */}
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                            }}
                          >
                            <If when={Boolean(prop().sourceSessionTitle)}>
                              <Text
                                style={{
                                  flex: 1,
                                  fontSize: 11,
                                  color: palette().inkSubtle,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {`${shellStr("inspector.kbProposalSource")} · ${prop().sourceSessionTitle ?? ""}`}
                              </Text>
                            </If>
                            <V2Button
                              testID={`proposal-edit-${prop().id}`}
                              variant="ghost"
                              size="xs"
                              onPress={() => toggleEditProposal(prop())}
                            >
                              {isEditing()
                                ? shellStr("inspector.kbProposalDoneEdit")
                                : shellStr("inspector.kbProposalEdit")}
                            </V2Button>
                          </View>

                          {/* Clean Hairline-Bar Summary Preview (no nested box) */}
                          <View
                            testID={`proposal-diff-${prop().id}`}
                            style={{
                              paddingLeft: 8,
                              borderLeftWidth: 2,
                              borderLeftColor: palette().ok,
                              gap: 2,
                            }}
                          >
                            <Text style={{ fontSize: 12, lineHeight: 18, color: palette().inkMuted }}>
                              {draftBody()}
                            </Text>
                          </View>

                          {/* Inline Title & Body Refinement */}
                          <If when={isEditing()}>
                            <View style={{ gap: 6 }}>
                              <Input
                                testID={`proposal-title-input-${prop().id}`}
                                value={draftTitle()}
                                onChange={(e) =>
                                  proposalTitleDrafts.set({
                                    ...proposalTitleDrafts(),
                                    [prop().id]: e.value,
                                  })
                                }
                                style={fieldStyle({ density: "compact", tone: "surface" })}
                              />
                              <Input
                                testID={`proposal-body-input-${prop().id}`}
                                value={draftBody()}
                                multiline={true}
                                onChange={(e) =>
                                  proposalBodyDrafts.set({
                                    ...proposalBodyDrafts(),
                                    [prop().id]: e.value,
                                  })
                                }
                                style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 54 }}
                              />
                            </View>
                          </If>

                          {/* Explicit Target Project Selector / Confirmation */}
                          <If when={activeProjects().length > 0}>
                            <View style={{ gap: 4 }}>
                              <Button
                                testID={`proposal-target-project-${prop().id}`}
                                onPress={() => {
                                  if (activeProjects().length > 1) {
                                    pickingTargetForId.set(isPickingProject() ? null : prop().id);
                                  }
                                }}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  paddingHorizontal: 8,
                                  paddingVertical: 5,
                                  borderRadius: RADIUS.control,
                                  backgroundColor: palette().surfaceSubtle,
                                  gap: 6,
                                }}
                              >
                                <Text
                                  style={{
                                    flex: 1,
                                    fontSize: 11,
                                    color: palette().inkMuted,
                                    numberOfLines: 1,
                                    textOverflow: "ellipsis",
                                  }}
                                >
                                  {`${zh() ? "目标项目" : "Target"} · ${targetProj()?.name ?? ""}`}
                                </Text>
                                <If when={activeProjects().length > 1}>
                                  <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                                    {isPickingProject() ? "▴" : "▾"}
                                  </Text>
                                </If>
                              </Button>

                              <If when={isPickingProject()}>
                                <View
                                  testID={`proposal-target-menu-${prop().id}`}
                                  style={{
                                    borderRadius: RADIUS.control,
                                    borderWidth: 1,
                                    borderColor: palette().border,
                                    backgroundColor: palette().surface,
                                    padding: 4,
                                    gap: 2,
                                  }}
                                >
                                  <Each of={activeProjects()} key={(p) => p.id}>
                                    {(proj) => {
                                      const selected = () => targetProj()?.id === proj().id;
                                      return (
                                        <Button
                                          testID={`proposal-target-option-${prop().id}-${proj().id}`}
                                          selected={selected()}
                                          onPress={() => {
                                            proposalTargetCwds.set({
                                              ...proposalTargetCwds(),
                                              [prop().id]: proj().cwd,
                                            });
                                            pickingTargetForId.set(null);
                                          }}
                                          style={{
                                            paddingHorizontal: 8,
                                            paddingVertical: 5,
                                            borderRadius: RADIUS.control,
                                            backgroundColor: selected() ? palette().surfaceHover : "transparent",
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 11,
                                              fontWeight: selected() ? "600" : "400",
                                              color: palette().ink,
                                              numberOfLines: 1,
                                              textOverflow: "ellipsis",
                                            }}
                                          >
                                            {selected() ? `✓ ${proj().name}` : proj().name}
                                          </Text>
                                        </Button>
                                      );
                                    }}
                                  </Each>
                                </View>
                              </If>
                            </View>
                          </If>

                          {/* Resolution Actions */}
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
                            <V2Button
                              testID={`proposal-accept-project-${prop().id}`}
                              variant="secondary"
                              size="xs"
                              onPress={() => resolveProposal(prop(), "accept_project")}
                            >
                              {shellStr("inspector.kbAcceptProject")}
                            </V2Button>
                            <V2Button
                              testID={`proposal-accept-global-${prop().id}`}
                              variant="secondary"
                              size="xs"
                              onPress={() => resolveProposal(prop(), "accept_global")}
                            >
                              {shellStr("inspector.kbAcceptGlobal")}
                            </V2Button>
                            <V2Button
                              testID={`proposal-dismiss-${prop().id}`}
                              variant="ghost"
                              size="xs"
                              onPress={() => resolveProposal(prop(), "dismiss")}
                            >
                              {shellStr("inspector.kbDismiss")}
                            </V2Button>
                          </View>
                        </View>
                      </If>
                    </View>
                  );
                }}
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
        </Scroll>
      </If>

      {/* Priority 5: Conversation Default Inspector (Card-Separated: Auto-Hiding Task + Files + Context Breakdown) */}
      <If when={!props.previewArtifact && isConversationMode()}>
        <Scroll
          testID="inspector-conversation-panel"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10 }}
        >
          {/* Card 1: Current Task / Todo — auto-hidden when idle with no todos */}
          <If when={hasActiveTaskOrTodo()}>
            <CardFrame density="compact"
              testID="inspector-stage-section"
              title={shellStr("inspector.sectionStage")}
              trailing={
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <If when={todoCount() > 0}>
                    <MetaTag testID="inspector-todo-progress">
                      {`${completedTodoCount()}/${todoCount()}`}
                    </MetaTag>
                  </If>
                  <StatusChip tone={props.isRunning ? "working" : "ok"}>
                    {props.isRunning ? shellStr("topbar.statusRunning") : shellStr("topbar.statusReady")}
                  </StatusChip>
                </View>
              }
            >
              <View style={{ gap: 6 }}>
                <If when={Boolean(props.stageSummary && props.stageSummary.trim().length > 0)}>
                  <Text
                    testID="inspector-stage-summary"
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      lineHeight: 18,
                      color: palette().inkMuted,
                    }}
                  >
                    {props.stageSummary ?? ""}
                  </Text>
                </If>
                <If when={todoCount() > 0}>
                  <View testID="inspector-todo-list" style={{ gap: 4 }}>
                    <Each of={props.todos ?? []} key={(item) => item.id}>
                      {(todo) => {
                        const status = () => resolveTodoStatus(todo());
                        const icon = () =>
                          status() === "completed"
                            ? "✓"
                            : status() === "in_progress"
                              ? "◐"
                              : "○";
                        const iconColor = () =>
                          status() === "completed"
                            ? palette().ok
                            : status() === "in_progress"
                              ? palette().warn
                              : palette().inkMuted;
                        const labelColor = () =>
                          status() === "completed"
                            ? palette().inkSubtle
                            : status() === "in_progress"
                              ? palette().ink
                              : palette().inkMuted;
                        return (
                          <View
                            testID={`inspector-todo-item-${todo().id}`}
                            style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                lineHeight: 16,
                                color: iconColor(),
                              }}
                            >
                              {icon()}
                            </Text>
                            <Text
                              style={{
                                flex: 1,
                                minWidth: 0,
                                fontSize: TYPOGRAPHY.fontSize.xs,
                                lineHeight: 16,
                                fontWeight: status() === "in_progress" ? "600" : "400",
                                color: labelColor(),
                              }}
                            >
                              {todo().label}
                            </Text>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </If>
              </View>
            </CardFrame>
          </If>

          {/* Card 2: Workspace Files & Artifacts */}
          <CardFrame density="compact"
            testID="inspector-files-panel"
            title={shellStr("inspector.sectionFiles")}
            trailing={<MetaTag>{`${filterVisibleEntries(props.workspaceFiles, showHiddenFiles()).visible.length}`}</MetaTag>}
          >
            {renderFileRows(
              props.workspaceFiles,
              shellStr("inspector.filesEmpty"),
              "inspector-file",
              true,
            )}
          </CardFrame>

          {/* Card 3: Context Usage + Content Breakdown */}
          <CardFrame density="compact"
            testID="inspector-context-panel"
            title={shellStr("inspector.sectionContext")}
            trailing={
              <RollingNumber
                testID="inspector-quota-percent"
                value={quotaPercent()}
                suffix="%"
                fontSize={11}
                color={quotaPercent() >= 80 ? palette().warn : palette().inkMuted}
              />
            }
          >
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
                <RollingNumber
                  testID="inspector-used-tokens"
                  value={usage().usedTokens}
                  suffix=" tok"
                  fontSize={15}
                  color={palette().ink}
                />
                <Text
                  style={{
                    fontSize: 10,
                    color: palette().inkSubtle,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {`${shellStr("inspector.contextMax")} ${formatContextLimit(usage().maxTokens)}`}
                </Text>
              </View>
              <HorizonStreamBar
                testID="inspector-context-bar"
                active={true}
                progress={usage().ratio}
                height={2.5}
              />

              {/* Context Content Breakdown by Category */}
              <If when={breakdownSegments().length > 0}>
                <View
                  testID="inspector-context-breakdown"
                  style={{
                    paddingTop: 6,
                    borderTopWidth: 1,
                    borderTopColor: palette().border,
                    gap: 7,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "600",
                      color: palette().inkSubtle,
                    }}
                  >
                    {shellStr("inspector.contextBreakdownTitle")}
                  </Text>
                  <Each of={breakdownSegments()} key={(seg) => seg.key}>
                    {(seg) => {
                      const segColor = () => BREAKDOWN_COLORS[seg().key] ?? palette().inkMuted;
                      const barPct = () =>
                        Math.max(4, Math.min(100, Math.round(seg().ratio * 100)));
                      const items = () => seg().items ?? [];
                      const hasItems = () => items().length > 0;
                      const isExpanded = () =>
                        hasItems() && Boolean(expandedBreakdownKeys()[seg().key]);
                      return (
                        <View testID={`context-breakdown-${seg().key}`} style={{ gap: 3 }}>
                          <Button
                            testID={`context-breakdown-toggle-${seg().key}`}
                            onPress={() => {
                              if (hasItems()) toggleBreakdownKey(seg().key);
                            }}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                              paddingVertical: 1,
                              borderRadius: RADIUS.tag,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
                              <If when={hasItems()}>
                                <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                                  {isExpanded() ? "▾" : "▸"}
                                </Text>
                              </If>
                              <View
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: RADIUS.pill,
                                  backgroundColor: segColor(),
                                }}
                              />
                              <Text style={{ fontSize: 11, color: palette().ink }}>
                                {language() === "en" ? seg().labelEn : seg().labelZh}
                              </Text>
                              <If when={seg().itemCount !== undefined}>
                                <Text
                                  style={{
                                    fontSize: 10,
                                    color: palette().inkSubtle,
                                    fontVariant: [...TYPOGRAPHY.tabularNums],
                                  }}
                                >
                                  {`${seg().itemCount} ${shellStr("inspector.contextItemsUnit")}`}
                                </Text>
                              </If>
                            </View>
                            <Text
                              style={{
                                fontSize: 11,
                                fontFamily: "monospace",
                                color: palette().inkMuted,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {`${seg().tokens.toLocaleString("en-US")} tok`}
                            </Text>
                          </Button>
                          <View
                            style={{
                              height: 3,
                              borderRadius: RADIUS.pill,
                              backgroundColor: palette().surfaceSubtle,
                              overflow: "hidden",
                            }}
                          >
                            <View
                              style={{
                                height: 3,
                                width: `${barPct()}%`,
                                borderRadius: RADIUS.pill,
                                backgroundColor: segColor(),
                              }}
                            />
                          </View>
                          <If when={isExpanded()}>
                            <View
                              testID={`context-breakdown-items-${seg().key}`}
                              style={{
                                marginTop: 2,
                                marginLeft: 2,
                                borderLeftWidth: 1.5,
                                borderLeftColor: palette().border,
                                paddingLeft: 8,
                                gap: 3,
                              }}
                            >
                              <Each of={items()} key={(item) => item.id}>
                                {(item) => (
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 6,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        flex: 1,
                                        fontSize: 11,
                                        fontFamily: "monospace",
                                        color: palette().inkMuted,
                                        numberOfLines: 1,
                                        textOverflow: "ellipsis",
                                      }}
                                    >
                                      {item().label}
                                    </Text>
                                    <Text
                                      style={{
                                        fontSize: 10,
                                        fontFamily: "monospace",
                                        color: palette().inkSubtle,
                                        fontVariant: [...TYPOGRAPHY.tabularNums],
                                      }}
                                    >
                                      {`${item().tokens.toLocaleString("en-US")} tok`}
                                    </Text>
                                  </View>
                                )}
                              </Each>
                            </View>
                          </If>
                        </View>
                      );
                    }}
                  </Each>
                </View>
              </If>
            </View>
          </CardFrame>

          {/* Legacy Compatibility Card: only rendered when caller still passes deprecated `onSaveMemory` */}
          <If when={showLegacyMemoryCard()}>
            <CardFrame density="compact"
              testID="inspector-memory-section"
              title={shellStr("inspector.memoryTitle")}
              trailing={
                <V2Button
                  testID="inspector-memory-add-btn"
                  variant="ghost"
                  size="xs"
                  onPress={startAddMemory}
                >
                  {shellStr("inspector.memoryAdd")}
                </V2Button>
              }
            >
              <View style={{ gap: 8 }}>
                <Segmented<"project" | "global">
                  testID="inspector-memory-scope"
                  label={shellStr("inspector.memoryTitle")}
                  size="sm"
                  value={memoryScope()}
                  options={[
                    { value: "project", label: shellStr("inspector.memoryScopeProject") },
                    { value: "global", label: shellStr("inspector.memoryScopeGlobal") },
                  ]}
                  onChange={(next) => memoryScope.set(next)}
                />

                <If when={addingMemory()}>
                  <View
                    testID="inspector-memory-editor"
                    style={{
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().borderStrong,
                      backgroundColor: palette().canvas,
                      padding: 8,
                      gap: 6,
                    }}
                  >
                    <Input
                      testID="inspector-memory-title-input"
                      value={memTitleDraft()}
                      placeholder={shellStr("inspector.memoryTitlePlaceholder")}
                      onChange={(e) => memTitleDraft.set(e.value)}
                      style={fieldStyle({ density: "compact", tone: "surface" })}
                    />
                    <Input
                      testID="inspector-memory-body-input"
                      value={memBodyDraft()}
                      multiline={true}
                      placeholder={shellStr("inspector.memoryBodyPlaceholder")}
                      onChange={(e) => memBodyDraft.set(e.value)}
                      style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 52 }}
                    />
                    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
                      <V2Button variant="ghost" size="xs" onPress={cancelMemoryEdit}>
                        {shellStr("inspector.memoryCancel")}
                      </V2Button>
                      <V2Button
                        testID="inspector-memory-save-btn"
                        variant="primary"
                        size="xs"
                        disabled={!memTitleDraft().trim() || !memBodyDraft().trim()}
                        onPress={commitMemory}
                      >
                        {shellStr("inspector.memorySave")}
                      </V2Button>
                    </View>
                  </View>
                </If>

                <If when={filteredMemory().length === 0}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                    {shellStr("inspector.memoryEmpty")}
                  </Text>
                </If>

                <Each of={filteredMemory()} key={(m) => m.id}>
                  {(item) => (
                    <Button
                      testID={`inspector-memory-item-${item().id}`}
                      onPress={() => startEditMemory(item())}
                      style={{
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().canvas,
                        padding: 8,
                        gap: 3,
                      }}
                    >
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                        {item().title}
                      </Text>
                      <Text style={{ fontSize: 11, lineHeight: 16, color: palette().inkMuted }}>
                        {item().content}
                      </Text>
                    </Button>
                  )}
                </Each>
              </View>
            </CardFrame>
          </If>
        </Scroll>
      </If>
    </View>
  );
}
