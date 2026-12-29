import { effect, signal, Text, View, type JSX } from "nsh";
import type { ArtifactPreviewState } from "../../app/app-helpers";
import { partitionJobsByProject } from "../../app/job-project-scope";
import type { KnowledgeProposalHistoryItem, MemoryActivityEntry, MemoryConflictDecision, MemoryConflictItem } from "../../client/memory-lifecycle-client";
import type { ComputeHost, ComputeJob, ContextUsageSnapshot, KnowledgeProposal, KnowledgeProposalPreview, MemoryItem, MemoryProposal, ProjectSpace, ResolveKnowledgeProposalOptions, ResolveProposalOptions, SessionSummary, WorkspaceEntry } from "../../client/types";
import { language } from "../../i18n";
import { CardFrame, InlineCount, InsetScrollArea, SlidingTabBar, SlidingTabPanel, StatusChip } from "../../primitives";
import { palette, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { InspectorArtifactPreview, type ArtifactPreviewInfo } from "./InspectorArtifactPreview";
import { InspectorComputeTab, type ComputeJobTroubleshootPayload } from "./InspectorComputeTab";
import { countInspectorLinks, InspectorLinksTab, linkTargetToPreview, type InspectorLinkedNote, type InspectorLinkedPaper, type InspectorLinkTarget } from "./InspectorLinksTab";
import { InspectorLedgerOverviewCard } from "./InspectorLedgerOverviewCard";
import { InspectorLoadedContextCard } from "./InspectorLoadedContextCard";
import { InspectorLoadedSciencePacksRow } from "./InspectorLoadedSciencePacksRow";
import { InspectorProposalsPanel } from "./InspectorProposalsPanel";
import { InspectorRemoteFilesSection, type RemotePreviewRequest } from "./InspectorRemoteFilesSection";
import { createInspectorResearchLedgerTracker, InspectorResearchLedgerTab } from "./InspectorResearchLedgerTab";
import { InspectorSectionShell } from "./InspectorSectionShell";
import { CustomInspectorSlotHost } from "./CustomInspectorSlotHost";
import { openCustomViewInDock } from "../../ui-custom/CustomViewDockPanel";
import { workbenchWindowRegistry } from "./workbench-window-registry";
import { resolveWorkspaceFilePath } from "../projects/project-helpers";
import { pathBasename as pathTail } from "../../lib/format";
import { createInspectorSwarmTracker, InspectorSwarmTab } from "./InspectorSwarmTab";
import { filterVisibleInspectorTodos, InspectorContextCard, InspectorLegacyMemoryCard, InspectorTaskCard, resolveVisibleStageSummary } from "./InspectorTaskAndContext";
import { InspectorTurnMemorySection } from "./InspectorTurnMemorySection";
import { createInspectorFileTree, FileSection } from "./InspectorWorkspaceTree";
import { buildInspectorTabItems, type InspectorTabId } from "./inspector-tabs";
import type { RecentAcceptedMemoryItem, RecentAcceptedScope } from "./memory-proposal-scope";
import { loadRemoteArtifactPreview, pullRemoteEntryToLocal } from "./remote-preview-loader";
import { shellStr } from "./strings";
import { DOCK_TAB_BAR_HEIGHT } from "./workbench-dock-styles";

export type InspectorMode = "conversation" | "projects" | "knowledge" | "custom";
export type { ArtifactPreviewInfo, InspectorTabId };

export interface InspectorTodoItem {
  readonly id: string; readonly label: string; readonly done: boolean; readonly status?: "pending" | "in_progress" | "completed";
}

export interface InspectorSubagentStatus {
  readonly id: string; readonly name: string; readonly status: "running" | "done" | "failed" | "queued"; readonly summary?: string;
}

export interface RightInspectorPaneProps {
  mode?: InspectorMode; activeTab?: InspectorTabId; defaultTab?: InspectorTabId;
  onTabChange?: (tab: InspectorTabId) => void; onExpandSwarmSplit?: () => void; onLaunchSwarm?: (prompt: string) => void;
  workspaceFiles: readonly WorkspaceEntry[];
  onSelectFile?: (entry: WorkspaceEntry) => void; onListSubdir?: (subPath: string) => Promise<WorkspaceEntry[]>;
  onMentionFile?: (entry: WorkspaceEntry) => void; onCopyFilePath?: (entry: WorkspaceEntry) => void;
  contextUsage?: ContextUsageSnapshot; onCompactContext?: () => void; compactingContext?: boolean;
  stageSummary?: string; isRunning?: boolean; todos?: readonly InspectorTodoItem[]; subagents?: readonly InspectorSubagentStatus[];
  workspacePath?: string; recentArtifacts?: readonly WorkspaceEntry[];
  linkedNotes?: readonly InspectorLinkedNote[]; matchedMemories?: readonly MemoryItem[]; linkedPapers?: readonly InspectorLinkedPaper[];
  onSelectLink?: (target: InspectorLinkTarget) => void;
  computeHosts?: readonly ComputeHost[]; computeJobs?: readonly ComputeJob[]; sessions?: readonly SessionSummary[];
  onOpenGlobalCompute?: () => void; onSendJobToAssistant?: (payload: ComputeJobTroubleshootPayload) => void; onRefreshCompute?: () => void;
  memoryItems?: readonly MemoryItem[];
  onSaveMemory?: (item: { id?: string; scope: "project" | "global"; title: string; content: string }) => void;
  showLegacyMemory?: boolean; noteContext?: import("../knowledge/notes").NoteContext | null; knowledgeDiffText?: string | null;
  memoryProposals?: readonly MemoryProposal[];
  memoryConflicts?: readonly MemoryConflictItem[]; onResolveMemoryConflict?: (conflictId: string, decision: MemoryConflictDecision) => Promise<boolean> | void;
  recentMemoryActivities?: readonly MemoryActivityEntry[]; onToggleMemoryLock?: (id: string, locked: boolean) => Promise<boolean> | void;
  onUndoMemoryActivity?: (activityId: string, undoGroupId?: string) => Promise<unknown> | void; onOpenMemory?: (entry: MemoryActivityEntry) => void;
  sessionAcceptedIds?: ReadonlySet<string> | readonly string[] | null;
  recentAcceptedMemories?: readonly RecentAcceptedMemoryItem[] | null;
  recentAcceptedScope?: RecentAcceptedScope; onRecentAcceptedScopeChange?: (scope: RecentAcceptedScope) => void;
  onResolveMemoryProposal?: (id: string, action: "accept_project" | "accept_global" | "dismiss", options?: ResolveProposalOptions) => Promise<boolean> | void;
  knowledgeProposals?: readonly KnowledgeProposal[]; knowledgeHistory?: readonly KnowledgeProposalHistoryItem[];
  onOpenChangeSetView?: () => void; onOpenNote?: (path: string) => void;
  onUndoKnowledgeProposal?: (item: KnowledgeProposalHistoryItem) => Promise<{ ok: boolean; conflict?: boolean; code?: string; error?: string } | boolean> | void;
  defaultPreviewProposalId?: string;
  onPreviewKnowledgeProposal?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  onResolveKnowledgeProposal?: (id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions) => Promise<boolean> | void;
  proposalError?: string | null; onClearProposalError?: () => void;
  projects?: readonly ProjectSpace[]; activeProjectCwd?: string;
  previewArtifact?: ArtifactPreviewInfo | null; artifactPreviewSlot?: JSX.Element; onCloseArtifactPreview?: () => void;
  customSlot?: JSX.Element; customTitle?: string; inSheet?: boolean;
  client?: import("../../client").DroneClient; sessionId?: string | null; onOpenPlugin?: (pluginKey: string) => void; testID?: string;
}

const OVERVIEW_FILES_MAX_HEIGHT = 220;
const OVERVIEW_ARTIFACTS_MAX_HEIGHT = 180;

/**
 * Unified 6-tab Right Inspector Workbench ("总览 / 蜂群 / 关联 / 文件 / 算力 / 账本") with
 * InspectorSectionShell rhythm, dual-theme scroll fade masks, and full-pane ArtifactPreviewSlot overlay.
 */
export function RightInspectorPane(props: RightInspectorPaneProps) {
  const zh = () => language() === "zh";
  const internalTab = signal<InspectorTabId>(props.defaultTab ?? "overview");
  const panelWidth = signal<number>(PAGE.inspector);
  const localLinkPreview = signal<{ info: ArtifactPreviewInfo; body: string } | null>(null);
  const localRemotePreview = signal<ArtifactPreviewState | null>(null);
  let remotePreviewSeq = 0;
  effect(() => () => { remotePreviewSeq += 1; });
  let lastPreviewScope = `${props.mode ?? ""}|${props.activeProjectCwd ?? ""}|${props.sessionId ?? ""}`;
  effect(() => {
    const scope = `${props.mode ?? ""}|${props.activeProjectCwd ?? ""}|${props.sessionId ?? ""}`;
    if (scope !== lastPreviewScope) { lastPreviewScope = scope; remotePreviewSeq += 1; localLinkPreview.set(null); localRemotePreview.set(null); }
  });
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
  const hasActiveTask = () =>
    Boolean(props.isRunning) || Boolean(resolveVisibleStageSummary(props.stageSummary, props.isRunning)) || filterVisibleInspectorTodos(props.todos, props.isRunning).length > 0;
  const swarm = createInspectorSwarmTracker({ getClient: () => props.client, getProjectDir: () => effectiveProjectCwd() || undefined, getSessionId: () => props.sessionId ?? undefined, getActive: () => isConversationMode() && !activePreview() });
  const ledger = createInspectorResearchLedgerTracker({ getClient: () => props.client, getProjectDir: () => effectiveProjectCwd() || undefined, getSessionId: () => props.sessionId ?? undefined, getActive: () => isConversationMode() && !activePreview() });
  const visibleTabs = () => buildInspectorTabItems({
    panelWidth: panelWidth(), swarmBadgeCount: swarm.badge().badgeCount, linkCount: linkCount(),
    activeJobsCount: activeJobsCount(), ledgerBadgeCount: ledger.badgeCount(),
  });
  const currentTab = (): InspectorTabId => {
    const desired = props.activeTab ?? internalTab();
    return visibleTabs().some((t) => t.id === desired) ? desired : "overview";
  };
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
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
      {fileTree.renderHiddenToggle(props.workspaceFiles, true)}
      <InlineCount count={fileTree.visibleCount(props.workspaceFiles)} size="dense" />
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
      <If when={Boolean(activePreview())}>
        <InspectorArtifactPreview
          activePreview={activePreview()!} previewArtifact={props.previewArtifact} artifactPreviewSlot={props.artifactPreviewSlot}
          localRemotePreview={localRemotePreview()} localLinkPreviewBody={localLinkPreview()?.body}
          client={props.client} projectCwd={effectiveProjectCwd()} sessionId={props.sessionId} onClose={handleClosePreview}
        />
      </If>

      <If when={!activePreview() && hasCustomSlot()}>
        <InsetScrollArea testID="inspector-custom-panel" edgeFade="both" fadeTone="chrome" contentStyle={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.md, gap: SPACE.mdOptical }}>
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

      <If when={!activePreview() && isProjectsMode()}>
        <InsetScrollArea testID="inspector-projects-panel" edgeFade="both" fadeTone="chrome" contentStyle={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.md, gap: SPACE.mdOptical }}>
          <FileSection first testID="inspector-files-panel" title={zh() ? "工作区文件" : "Workspace Files"} trailing={fileSectionTrailing()}>
            <View style={{ gap: SPACE.smOptical }}>
              <If when={Boolean(props.workspacePath)}>
                <Text testID="inspector-workspace-path" style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {props.workspacePath ?? ""}
                </Text>
              </If>
              {fileTree.renderRows(props.workspaceFiles, shellStr("inspector.filesEmpty"), "inspector-file", true)}
            </View>
          </FileSection>
          <If when={projectArtifacts().length > 0}>
            <InspectorSectionShell testID="inspector-projects-artifacts" title={shellStr("inspector.sectionProjectArtifacts")} count={projectArtifacts().length} maxListHeight={OVERVIEW_ARTIFACTS_MAX_HEIGHT}>
              {fileTree.renderRows(projectArtifacts(), shellStr("inspector.artifactsEmpty"), "inspector-artifact-row", false)}
            </InspectorSectionShell>
          </If>
        </InsetScrollArea>
      </If>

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

      <If when={!activePreview() && isConversationMode()}>
        <View
          testID="inspector-conversation-panel"
          onLayout={(e) => {
            const w = e.bounds.size.width;
            if (Number.isFinite(w) && w > 0 && Math.abs(w - panelWidth()) >= 2) panelWidth.set(w);
          }}
          style={{ flex: 1, minHeight: 0 }}
        >
          <View style={{ height: DOCK_TAB_BAR_HEIGHT, paddingHorizontal: SPACE.smOptical, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: palette().border, flexShrink: 0 }}>
            <SlidingTabBar<InspectorTabId>
              testID="inspector-tabs" ariaLabel={zh() ? "右栏工作台页签" : "Inspector workbench tabs"} size="sm" fullWidth
              value={currentTab()} onChange={selectTab}
              tabs={visibleTabs()}
            />
          </View>

          <SlidingTabPanel tabKey={currentTab()} style={{ flex: 1, minHeight: 0 }}>
            <If when={currentTab() === "swarm"}>
              <View style={{ flex: 1, minHeight: 0, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm }}>
                <InspectorSwarmTab
                  client={props.client} projectDir={effectiveProjectCwd() || undefined} sessionId={props.sessionId ?? undefined} badge={swarm.badge()}
                  selectedPlanId={swarm.selectedPlanId()} onSelectPlanId={(id) => swarm.selectedPlanId.set(id)} onExpandSwarmSplit={props.onExpandSwarmSplit} onLaunchSwarm={props.onLaunchSwarm}
                />
              </View>
            </If>

            <If when={currentTab() !== "swarm"}>
              <InsetScrollArea testID="inspector-main-scroll" edgeFade="both" fadeTone="chrome" contentStyle={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, gap: SPACE.mdOptical }}>
                <If when={currentTab() === "overview"}>
                  <InspectorTaskCard sessionId={props.sessionId} isRunning={props.isRunning} stageSummary={props.stageSummary} todos={props.todos} />
                  <InspectorContextCard first={!hasActiveTask()} contextUsage={props.contextUsage} onCompactContext={props.onCompactContext} compactingContext={props.compactingContext} />
                  <CustomInspectorSlotHost
                    client={props.client}
                    active={isConversationMode() && !activePreview() && currentTab() === "overview"}
                    projectCwd={effectiveProjectCwd() || undefined}
                    onSendPrompt={(prompt) => props.onLaunchSwarm?.(prompt)}
                    onOpenFile={(relPath) => {
                      const cwd = effectiveProjectCwd();
                      const full = cwd ? resolveWorkspaceFilePath(cwd, relPath) : relPath;
                      props.onSelectFile?.({ name: pathTail(relPath) || relPath, path: full, kind: "file" });
                    }}
                    onRunSkill={(slug, args) => props.onLaunchSwarm?.(args ? `/skill:${slug} ${args}` : `/skill:${slug}`)}
                    onOpenInDock={(viewId) => openCustomViewInDock(workbenchWindowRegistry, viewId)}
                  />
                  <FileSection testID="inspector-files-panel" title={shellStr("inspector.sectionFiles")} trailing={fileSectionTrailing()} maxListHeight={OVERVIEW_FILES_MAX_HEIGHT} scrollTestID="inspector-files-overview-scroll">
                    {fileTree.renderRows(props.workspaceFiles, shellStr("inspector.filesEmpty"), "inspector-file", true)}
                  </FileSection>
                  <If when={projectArtifacts().length > 0}>
                    <InspectorSectionShell testID="inspector-overview-artifacts" title={zh() ? "会话产物" : "Session Outputs"} count={projectArtifacts().length} maxListHeight={OVERVIEW_ARTIFACTS_MAX_HEIGHT} scrollTestID="inspector-overview-artifacts-scroll">
                      {fileTree.renderRows(projectArtifacts(), shellStr("inspector.artifactsEmpty"), "inspector-overview-artifact", false)}
                    </InspectorSectionShell>
                  </If>
                  <InspectorLoadedContextCard client={props.client} sessionId={props.sessionId} />
                  <InspectorLoadedSciencePacksRow client={props.client} projectCwd={effectiveProjectCwd() || undefined} onOpenPlugin={props.onOpenPlugin} />
                  <InspectorLedgerOverviewCard projectDir={effectiveProjectCwd() || undefined} snapshot={ledger.snapshot()} onOpenLedger={() => selectTab("ledger")} />
                  <If when={(props.subagents?.length ?? 0) > 0}>
                    <InspectorSectionShell testID="inspector-subagents-panel" title={zh() ? "子助手状态" : "Subagents"} count={props.subagents?.length ?? 0} contentStyle={{ gap: SPACE.smOptical }}>
                      <Each of={props.subagents ?? []} key={(s) => s.id}>
                        {(sub) => (
                          <View testID={`inspector-subagent-${sub().id}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
                            <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                              {sub().summary ? `${sub().name} · ${sub().summary}` : sub().name}
                            </Text>
                            <StatusChip tone={sub().status === "running" ? "working" : sub().status === "failed" ? "err" : sub().status === "done" ? "ok" : "idle"}>
                              {sub().status}
                            </StatusChip>
                          </View>
                        )}
                      </Each>
                    </InspectorSectionShell>
                  </If>
                  <InspectorTurnMemorySection session={props.sessionId} />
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
                  <View testID="inspector-files-tab" style={{ gap: SPACE.mdOptical }}>
                    <If when={projectArtifacts().length > 0}>
                      <FileSection first testID="inspector-files-artifacts" title={zh() ? "本会话产出" : "Session outputs"} trailing={<InlineCount count={projectArtifacts().length} size="dense" />}>
                        {fileTree.renderRows(projectArtifacts(), shellStr("inspector.artifactsEmpty"), "inspector-tree-artifact", false)}
                      </FileSection>
                    </If>
                    <FileSection first={projectArtifacts().length === 0} testID="inspector-files-tree-card" title={zh() ? "工作目录文件树" : "Workspace Files"} trailing={fileSectionTrailing()}>
                      <View style={{ gap: SPACE.smOptical }}>
                        <If when={Boolean(props.workspacePath)}>
                          <Text testID="inspector-files-workspace-path" style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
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
