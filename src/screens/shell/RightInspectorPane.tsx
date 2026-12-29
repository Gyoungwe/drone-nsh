import { effect, signal, Text, View, type JSX } from "nsh";
import { partitionJobsByProject } from "../../app/job-project-scope";
import type { KnowledgeProposalHistoryItem, MemoryActivityEntry, MemoryConflictDecision, MemoryConflictItem } from "../../client/memory-lifecycle-client";
import type { ComputeHost, ComputeJob, ContextUsageSnapshot, KnowledgeProposal, KnowledgeProposalPreview, MemoryItem, MemoryProposal, ProjectSpace, ResolveKnowledgeProposalOptions, ResolveProposalOptions, SessionSummary, WorkspaceEntry } from "../../client/types";
import { language } from "../../i18n";
import { CardFrame, CloseButton, InsetScrollArea, MetaTag, SlidingTabBar, SlidingTabPanel, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { InspectorComputeTab, type ComputeJobTroubleshootPayload } from "./InspectorComputeTab";
import { countInspectorLinks, InspectorLinksTab, linkTargetToPreview, type InspectorLinkedNote, type InspectorLinkedPaper, type InspectorLinkTarget } from "./InspectorLinksTab";
import { InspectorLoadedContextCard } from "./InspectorLoadedContextCard";
import { InspectorLoadedSciencePacksRow } from "./InspectorLoadedSciencePacksRow";
import { InspectorLedgerOverviewCard } from "./InspectorLedgerOverviewCard";
import { createInspectorResearchLedgerTracker, InspectorResearchLedgerTab } from "./InspectorResearchLedgerTab";
import type { RecentAcceptedMemoryItem, RecentAcceptedScope } from "./memory-proposal-scope";
import { InspectorProposalsPanel } from "./InspectorProposalsPanel";
import { createInspectorSwarmTracker, InspectorSwarmTab } from "./InspectorSwarmTab";
import { filterVisibleInspectorTodos, InspectorContextCard, InspectorLegacyMemoryCard, InspectorTaskCard, resolveVisibleStageSummary } from "./InspectorTaskAndContext";
import { ArtifactPreviewSlot } from "../../app/ArtifactPreviewSlot";
import type { ArtifactPreviewState } from "../../app/app-helpers";
import { InspectorRemoteFilesSection, type RemotePreviewRequest } from "./InspectorRemoteFilesSection";
import { loadRemoteArtifactPreview, pullRemoteEntryToLocal } from "./remote-preview-loader";
import { createInspectorFileTree, FileSection } from "./InspectorWorkspaceTree";
import { shellStr } from "./strings";

export type InspectorMode = "conversation" | "projects" | "knowledge" | "custom";
export type InspectorTabId = "overview" | "swarm" | "links" | "files" | "compute" | "ledger";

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

export interface InspectorSubagentStatus {
  readonly id: string;
  readonly name: string;
  readonly status: "running" | "done" | "failed" | "queued";
  readonly summary?: string;
}

export interface RightInspectorPaneProps {
  mode?: InspectorMode;
  activeTab?: InspectorTabId;
  defaultTab?: InspectorTabId;
  onTabChange?: (tab: InspectorTabId) => void;
  onExpandSwarmSplit?: () => void;
  onLaunchSwarm?: (prompt: string) => void;
  workspaceFiles: readonly WorkspaceEntry[];
  onSelectFile?: (entry: WorkspaceEntry) => void;
  onListSubdir?: (subPath: string) => Promise<WorkspaceEntry[]>;
  onMentionFile?: (entry: WorkspaceEntry) => void;
  onCopyFilePath?: (entry: WorkspaceEntry) => void;
  contextUsage?: ContextUsageSnapshot;
  onCompactContext?: () => void;
  compactingContext?: boolean;
  stageSummary?: string;
  isRunning?: boolean;
  todos?: readonly InspectorTodoItem[];
  subagents?: readonly InspectorSubagentStatus[];
  workspacePath?: string;
  recentArtifacts?: readonly WorkspaceEntry[];
  linkedNotes?: readonly InspectorLinkedNote[];
  matchedMemories?: readonly MemoryItem[];
  linkedPapers?: readonly InspectorLinkedPaper[];
  onSelectLink?: (target: InspectorLinkTarget) => void;
  computeHosts?: readonly ComputeHost[];
  computeJobs?: readonly ComputeJob[];
  sessions?: readonly SessionSummary[];
  onOpenGlobalCompute?: () => void;
  onSendJobToAssistant?: (payload: ComputeJobTroubleshootPayload) => void;
  onRefreshCompute?: () => void;
  memoryItems?: readonly MemoryItem[];
  onSaveMemory?: (item: { id?: string; scope: "project" | "global"; title: string; content: string }) => void;
  showLegacyMemory?: boolean;
  noteContext?: import("../knowledge/notes").NoteContext | null;
  knowledgeDiffText?: string | null;
  memoryProposals?: readonly MemoryProposal[];
  memoryConflicts?: readonly MemoryConflictItem[]; onResolveMemoryConflict?: (conflictId: string, decision: MemoryConflictDecision) => Promise<boolean> | void;
  recentMemoryActivities?: readonly MemoryActivityEntry[]; onToggleMemoryLock?: (id: string, locked: boolean) => Promise<boolean> | void;
  onUndoMemoryActivity?: (activityId: string, undoGroupId?: string) => Promise<unknown> | void; onOpenMemory?: (entry: MemoryActivityEntry) => void;
  sessionAcceptedIds?: ReadonlySet<string> | readonly string[] | null;
  recentAcceptedMemories?: readonly RecentAcceptedMemoryItem[] | null;
  recentAcceptedScope?: RecentAcceptedScope; onRecentAcceptedScopeChange?: (scope: RecentAcceptedScope) => void;
  onResolveMemoryProposal?: (id: string, action: "accept_project" | "accept_global" | "dismiss", options?: ResolveProposalOptions) => Promise<boolean> | void;
  knowledgeProposals?: readonly KnowledgeProposal[];
  knowledgeHistory?: readonly KnowledgeProposalHistoryItem[];
  onOpenChangeSetView?: () => void; onOpenNote?: (path: string) => void;
  onUndoKnowledgeProposal?: (item: KnowledgeProposalHistoryItem) => Promise<{ ok: boolean; conflict?: boolean; code?: string; error?: string } | boolean> | void;
  defaultPreviewProposalId?: string;
  onPreviewKnowledgeProposal?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  onResolveKnowledgeProposal?: (id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions) => Promise<boolean> | void;
  proposalError?: string | null;
  onClearProposalError?: () => void;
  projects?: readonly ProjectSpace[];
  activeProjectCwd?: string;
  previewArtifact?: ArtifactPreviewInfo | null;
  artifactPreviewSlot?: JSX.Element;
  onCloseArtifactPreview?: () => void;
  customSlot?: JSX.Element;
  customTitle?: string;
  inSheet?: boolean;
  /** Used to read loaded context files (AGENTS.md / SYSTEM.md) and live Swarm plans. */
  client?: import("../../client").DroneClient;
  sessionId?: string | null; onOpenPlugin?: (pluginKey: string) => void;
  testID?: string;
}

/**
 * Unified 6-tab Right Inspector Workbench ("总览 / 蜂群 / 关联 / 文件 / 算力 / 账本") with low-glare
 * Warm Alabaster / Soft Light Glass surfaces and full-pane ArtifactPreviewSlot overlay.
 */
export function RightInspectorPane(props: RightInspectorPaneProps) {
  const zh = () => language() === "zh";
  const internalTab = signal<InspectorTabId>(props.defaultTab ?? "overview");
  const localLinkPreview = signal<{ info: ArtifactPreviewInfo; body: string } | null>(null);
  const localRemotePreview = signal<ArtifactPreviewState | null>(null);
  let remotePreviewSeq = 0;
  effect(() => () => { remotePreviewSeq += 1; });
  let lastPreviewScope = `${props.mode ?? ""}|${props.activeProjectCwd ?? ""}|${props.sessionId ?? ""}`;
  effect(() => {
    const scope = `${props.mode ?? ""}|${props.activeProjectCwd ?? ""}|${props.sessionId ?? ""}`;
    if (scope !== lastPreviewScope) { lastPreviewScope = scope; remotePreviewSeq += 1; localLinkPreview.set(null); localRemotePreview.set(null); }
  });
  const currentTab = (): InspectorTabId => props.activeTab ?? internalTab();
  const selectTab = (tab: InspectorTabId) => { internalTab.set(tab); props.onTabChange?.(tab); };
  const fileTree = createInspectorFileTree({
    getWorkspacePath: () => props.workspacePath, onSelectFile: (entry) => props.onSelectFile?.(entry),
    onListSubdir: props.onListSubdir ? (subPath) => props.onListSubdir!(subPath) : undefined,
    onMentionFile: props.onMentionFile ? (entry) => props.onMentionFile!(entry) : undefined,
    onCopyPath: props.onCopyFilePath ? (entry) => props.onCopyFilePath!(entry) : undefined,
  });
  const projectArtifacts = (): readonly WorkspaceEntry[] => {
    const raw = props.recentArtifacts ?? [];
    if (raw.length <= 1) return raw;
    const seen = new Set<string>();
    return raw.filter((entry) => (seen.has(entry.path) ? false : (seen.add(entry.path), true)));
  };
  const linkCount = () => countInspectorLinks({ sessionId: props.sessionId, linkedNotes: props.linkedNotes, matchedMemories: props.matchedMemories, linkedPapers: props.linkedPapers, memoryConflicts: props.memoryConflicts, activeProjectCwd: props.activeProjectCwd });
  const effectiveProjectCwd = () => props.activeProjectCwd?.trim() || props.workspacePath?.trim() || "";
  const scopedCompute = () => {
    const cwd = effectiveProjectCwd(), all = props.computeJobs ?? [];
    if (!cwd) return { current: [] as ComputeJob[], unscopedCount: all.length };
    const part = partitionJobsByProject(all, cwd, props.sessions ?? [], props.projects ?? []);
    return { current: part.current, unscopedCount: part.unscoped.length };
  };
  const activeJobsCount = () => scopedCompute().current.filter((j) => j.state === "running" || j.state === "queued").length;
  const activePreview = (): ArtifactPreviewInfo | null => props.previewArtifact ?? localRemotePreview() ?? localLinkPreview()?.info ?? null;
  const hasCustomSlot = () => props.mode === "custom" || Boolean(props.customSlot);
  const isKnowledgeMode = () => !hasCustomSlot() && props.mode === "knowledge";
  const isProjectsMode = () => !hasCustomSlot() && props.mode === "projects";
  const isConversationMode = () => !hasCustomSlot() && !isKnowledgeMode() && !isProjectsMode();
  const swarm = createInspectorSwarmTracker({ getClient: () => props.client, getProjectDir: () => effectiveProjectCwd() || undefined, getSessionId: () => props.sessionId ?? undefined, getActive: () => isConversationMode() && !activePreview() });
  const ledger = createInspectorResearchLedgerTracker({ getClient: () => props.client, getProjectDir: () => effectiveProjectCwd() || undefined, getSessionId: () => props.sessionId ?? undefined, getActive: () => isConversationMode() && !activePreview() });
  const handleClosePreview = () => { remotePreviewSeq += 1; localLinkPreview.set(null); localRemotePreview.set(null); props.onCloseArtifactPreview?.(); };
  const handleOpenRemoteFile = (req: RemotePreviewRequest) => {
    const seq = ++remotePreviewSeq;
    void loadRemoteArtifactPreview({
      client: props.client, hostId: req.hostId, hostLabel: req.hostLabel, entry: req.entry, projectDir: req.projectDir ?? (effectiveProjectCwd() || undefined),
      isCurrent: () => seq === remotePreviewSeq, onUpdate: (next) => localRemotePreview.set(next),
      onPullToLocal: async () => { await pullRemoteEntryToLocal({ client: props.client, hostId: req.hostId, entry: req.entry, projectDir: req.projectDir ?? effectiveProjectCwd() }); },
    });
  };
  const handleSelectLink = (target: InspectorLinkTarget) => { props.onSelectLink?.(target); if (!props.previewArtifact) localLinkPreview.set(linkTargetToPreview(target, zh())); };

  const fileSectionTrailing = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
      {fileTree.renderHiddenToggle(props.workspaceFiles, true)}
      <MetaTag>{`${fileTree.visibleCount(props.workspaceFiles)}`}</MetaTag>
    </View>
  );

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
      {/* Priority 1: Full-pane Artifact / Linked Item Comparison Preview */}
      <If when={Boolean(activePreview())}>
        <View testID="inspector-artifact-preview" style={{ flex: 1, backgroundColor: palette().surface }}>
          <View style={{ minHeight: 40, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Text testID="inspector-artifact-title" style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {activePreview()?.title ?? ""}
              </Text>
              <If when={!props.artifactPreviewSlot && !localRemotePreview() && Boolean(activePreview()?.kind)}>
                <MetaTag>{activePreview()?.kind ?? ""}</MetaTag>
              </If>
            </View>
            <View desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
              <V2Button testID="inspector-artifact-back" variant="ghost" size="xs" desktop={{ windowDrag: false }} accessibilityLabel={shellStr("inspector.previewClose")} onPress={handleClosePreview}>{shellStr("inspector.back")}</V2Button>
              <CloseButton testID="inspector-artifact-close" accessibilityLabel={shellStr("inspector.previewClose")} onPress={handleClosePreview} />
            </View>
          </View>
          <InsetScrollArea contentStyle={{ padding: 12, gap: 8 }}>
            <If when={!props.artifactPreviewSlot && Boolean(activePreview()?.subtitle)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>{activePreview()?.subtitle ?? ""}</Text>
            </If>
            <If when={Boolean(props.previewArtifact) && Boolean(props.artifactPreviewSlot)}>
              <View testID="inspector-artifact-slot">{props.artifactPreviewSlot}</View>
            </If>
            <If when={!props.previewArtifact && Boolean(localRemotePreview())}>
              <View testID="inspector-remote-preview-slot"><ArtifactPreviewSlot artifact={localRemotePreview()!} onClose={handleClosePreview} client={props.client} projectCwd={effectiveProjectCwd()} sessionId={props.sessionId} /></View>
            </If>
            <If when={!props.previewArtifact && !localRemotePreview() && Boolean(localLinkPreview())}>
              <View testID="inspector-link-preview-body" style={{ ...surfaceProps("card"), borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, padding: 10 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 19, color: palette().ink }}>
                  {localLinkPreview()?.body ?? ""}
                </Text>
              </View>
            </If>
          </InsetScrollArea>
        </View>
      </If>

      {/* Priority 2: Generic Coplanar Custom Slot */}
      <If when={!activePreview() && hasCustomSlot()}>
        <InsetScrollArea testID="inspector-custom-panel" contentStyle={{ paddingHorizontal: 14, paddingVertical: 12, gap: 10 }}>
          <If when={Boolean(props.customTitle)}>
            <CardFrame density="compact" testID="inspector-custom-card" title={props.customTitle ?? shellStr("inspector.title")}>
              <View>{props.customSlot}</View>
            </CardFrame>
          </If>
          <If when={!props.customTitle}>
            <View testID="inspector-custom-card">{props.customSlot}</View>
          </If>
        </InsetScrollArea>
      </If>

      {/* Priority 3: Projects Mode Inspector */}
      <If when={!activePreview() && isProjectsMode()}>
        <InsetScrollArea testID="inspector-projects-panel" contentStyle={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10 }}>
          <FileSection first testID="inspector-files-panel" title={zh() ? "工作区文件" : "Workspace Files"} trailing={fileSectionTrailing()}>
            <View style={{ gap: 6 }}>
              <If when={Boolean(props.workspacePath)}>
                <Text testID="inspector-workspace-path" style={{ fontSize: 10, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {props.workspacePath ?? ""}
                </Text>
              </If>
              {fileTree.renderRows(props.workspaceFiles, shellStr("inspector.filesEmpty"), "inspector-file", true)}
            </View>
          </FileSection>
          <If when={projectArtifacts().length > 0}>
            <CardFrame density="compact" testID="inspector-projects-artifacts" title={shellStr("inspector.sectionProjectArtifacts")} trailing={<MetaTag>{`${projectArtifacts().length}`}</MetaTag>}>
              {fileTree.renderRows(projectArtifacts(), shellStr("inspector.artifactsEmpty"), "inspector-artifact-row", false)}
            </CardFrame>
          </If>
        </InsetScrollArea>
      </If>

      {/* Priority 4: Knowledge Route Inspector */}
      <If when={!activePreview() && isKnowledgeMode()}>
        <InspectorProposalsPanel
          modeKey={props.mode} memoryProposals={props.memoryProposals} onResolveMemoryProposal={props.onResolveMemoryProposal}
          knowledgeProposals={props.knowledgeProposals} knowledgeHistory={props.knowledgeHistory}
          onOpenChangeSetView={props.onOpenChangeSetView} onOpenNote={props.onOpenNote}
          onUndoKnowledgeProposal={props.onUndoKnowledgeProposal} defaultPreviewProposalId={props.defaultPreviewProposalId}
          onPreviewKnowledgeProposal={props.onPreviewKnowledgeProposal} onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
          proposalError={props.proposalError} onClearProposalError={props.onClearProposalError}
          projects={props.projects} activeProjectCwd={props.activeProjectCwd} workspacePath={props.workspacePath}
        />
      </If>

      {/* Priority 5: Conversation Unified 6-Tab Workbench (总览 / 蜂群 / 关联 / 文件 / 算力 / 账本) */}
      <If when={!activePreview() && isConversationMode()}>
        <View testID="inspector-conversation-panel" style={{ flex: 1, minHeight: 0 }}>
          <View style={{ paddingHorizontal: 8, paddingTop: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: palette().border }}>
            <SlidingTabBar<InspectorTabId>
              testID="inspector-tabs"
              ariaLabel={zh() ? "右栏工作台页签" : "Inspector workbench tabs"}
              size="sm"
              fullWidth
              value={currentTab()}
              onChange={selectTab}
              tabs={[
                { id: "overview", label: shellStr("inspector.tabOverview"), testID: "inspector-tab-overview" },
                { id: "swarm", label: shellStr("inspector.tabSwarm"), count: swarm.badge().badgeCount, testID: "inspector-tab-swarm" },
                { id: "links", label: shellStr("inspector.tabLinks"), count: linkCount() > 0 ? linkCount() : undefined, testID: "inspector-tab-links" },
                { id: "files", label: shellStr("inspector.tabFiles"), testID: "inspector-tab-files" },
                { id: "compute", label: shellStr("inspector.tabCompute"), count: activeJobsCount() > 0 ? activeJobsCount() : undefined, testID: "inspector-tab-compute" },
                { id: "ledger", label: shellStr("inspector.tabLedger"), count: ledger.badgeCount(), testID: "inspector-tab-ledger" },
              ]}
            />
          </View>

          <SlidingTabPanel tabKey={currentTab()} style={{ flex: 1, minHeight: 0 }}>
          <If when={currentTab() === "swarm"}>
            <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 10, paddingVertical: 8 }}>
              <InspectorSwarmTab
                client={props.client} projectDir={effectiveProjectCwd() || undefined} sessionId={props.sessionId ?? undefined} badge={swarm.badge()}
                selectedPlanId={swarm.selectedPlanId()} onSelectPlanId={(id) => swarm.selectedPlanId.set(id)} onExpandSwarmSplit={props.onExpandSwarmSplit} onLaunchSwarm={props.onLaunchSwarm}
              />
            </View>
          </If>

          <If when={currentTab() !== "swarm"}>
            <InsetScrollArea contentStyle={{ paddingHorizontal: 12, paddingVertical: 10, gap: 10 }}>
              <If when={currentTab() === "overview"}>
                <InspectorTaskCard sessionId={props.sessionId} isRunning={props.isRunning} stageSummary={props.stageSummary} todos={props.todos} />
                <FileSection first={!props.isRunning && !resolveVisibleStageSummary(props.stageSummary, props.isRunning) && filterVisibleInspectorTodos(props.todos, props.isRunning).length === 0} testID="inspector-files-panel" title={shellStr("inspector.sectionFiles")} trailing={fileSectionTrailing()}>
                  {fileTree.renderRows(props.workspaceFiles, shellStr("inspector.filesEmpty"), "inspector-file", true)}
                </FileSection>
                <InspectorContextCard contextUsage={props.contextUsage} onCompactContext={props.onCompactContext} compactingContext={props.compactingContext} />
                <InspectorLoadedContextCard client={props.client} sessionId={props.sessionId} />
                <InspectorLoadedSciencePacksRow client={props.client} projectCwd={effectiveProjectCwd() || undefined} onOpenPlugin={props.onOpenPlugin} />
                <InspectorLedgerOverviewCard projectDir={effectiveProjectCwd() || undefined} snapshot={ledger.snapshot()} onOpenLedger={() => selectTab("ledger")} />
                <If when={(props.subagents?.length ?? 0) > 0}>
                  <CardFrame density="compact" testID="inspector-subagents-panel" title={zh() ? "子助手状态" : "Subagents"} trailing={<MetaTag>{String(props.subagents?.length ?? 0)}</MetaTag>}>
                    <View style={{ gap: 6 }}>
                      <Each of={props.subagents ?? []} key={(s) => s.id}>
                        {(sub) => (
                          <View testID={`inspector-subagent-${sub().id}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                            <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                              {sub().summary ? `${sub().name} · ${sub().summary}` : sub().name}
                            </Text>
                            <StatusChip tone={sub().status === "running" ? "working" : sub().status === "failed" ? "err" : sub().status === "done" ? "ok" : "idle"}>
                              {sub().status}
                            </StatusChip>
                          </View>
                        )}
                      </Each>
                    </View>
                  </CardFrame>
                </If>
                <InspectorLegacyMemoryCard modeKey={props.mode} memoryItems={props.memoryItems} onSaveMemory={props.onSaveMemory} showLegacyMemory={props.showLegacyMemory} />
              </If>

              <If when={currentTab() === "links"}>
                <InspectorLinksTab
                  sessionId={props.sessionId} sessionAcceptedIds={props.sessionAcceptedIds}
                  memoryConflicts={props.memoryConflicts} onResolveMemoryConflict={props.onResolveMemoryConflict}
                  recentActivities={props.recentMemoryActivities} onToggleMemoryLock={props.onToggleMemoryLock}
                  onUndoMemoryActivity={props.onUndoMemoryActivity} onOpenMemory={props.onOpenMemory}
                  recentAcceptedMemories={props.recentAcceptedMemories} recentAcceptedScope={props.recentAcceptedScope}
                  onRecentAcceptedScopeChange={props.onRecentAcceptedScopeChange}
                  linkedNotes={props.linkedNotes} matchedMemories={props.matchedMemories} linkedPapers={props.linkedPapers}
                  memoryProposals={props.memoryProposals} memoryItems={props.memoryItems}
                  onResolveMemoryProposal={props.onResolveMemoryProposal} proposalError={props.proposalError}
                  onClearProposalError={props.onClearProposalError} projects={props.projects}
                  activeProjectCwd={props.activeProjectCwd} workspacePath={props.workspacePath} onSelectLink={handleSelectLink}
                />
              </If>

              <If when={currentTab() === "files"}>
                <View testID="inspector-files-tab" style={{ gap: 10 }}>
                  <If when={projectArtifacts().length > 0}>
                    <FileSection first testID="inspector-files-artifacts" title={zh() ? "本会话产出" : "Session outputs"} trailing={<MetaTag>{`${projectArtifacts().length}`}</MetaTag>}>
                      {fileTree.renderRows(projectArtifacts(), shellStr("inspector.artifactsEmpty"), "inspector-tree-artifact", false)}
                    </FileSection>
                  </If>
                  <FileSection first={projectArtifacts().length === 0} testID="inspector-files-tree-card" title={zh() ? "工作目录文件树" : "Workspace Files"} trailing={fileSectionTrailing()}>
                    <View style={{ gap: 6 }}>
                      <If when={Boolean(props.workspacePath)}>
                        <Text testID="inspector-files-workspace-path" style={{ fontSize: 10, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                          {props.workspacePath ?? ""}
                        </Text>
                      </If>
                      {fileTree.renderRows(props.workspaceFiles, shellStr("inspector.filesEmpty"), "inspector-tree-file", true)}
                    </View>
                  </FileSection>
                  <InspectorRemoteFilesSection client={props.client} computeHosts={props.computeHosts} projects={props.projects} projectDir={effectiveProjectCwd() || undefined} onOpenGlobalCompute={props.onOpenGlobalCompute} onMentionFile={props.onMentionFile} onOpenRemoteFile={handleOpenRemoteFile} />
                </View>
              </If>

              <If when={currentTab() === "compute"}>
                <InspectorComputeTab
                  hosts={props.computeHosts} jobs={scopedCompute().current} workspacePath={effectiveProjectCwd() || undefined}
                  sessions={props.sessions} projects={props.projects} unscopedCount={scopedCompute().unscopedCount}
                  onOpenGlobalCompute={props.onOpenGlobalCompute} onSendJobToAssistant={props.onSendJobToAssistant} onRefresh={props.onRefreshCompute}
                />
              </If>

              <If when={currentTab() === "ledger"}>
                <InspectorResearchLedgerTab client={props.client} projectDir={effectiveProjectCwd()} sessionId={props.sessionId} snapshot={ledger.snapshot()} onSnapshotChange={ledger.setSnapshot} onSendPrompt={props.onLaunchSwarm} />
              </If>
            </InsetScrollArea>
          </If>
          </SlidingTabPanel>
        </View>
      </If>
    </View>
  );
}
