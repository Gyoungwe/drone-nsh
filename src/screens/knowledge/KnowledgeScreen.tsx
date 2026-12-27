import { batch, Storage, computed, effect, signal, untracked, type ViewRef, windowSize } from "nsh";
import type { KnowledgeScreenLifecycleBindings } from "../../app/memory-lifecycle-wiring";
import type { DroneClient, KnowledgeDocument, KnowledgeNode, KnowledgeVaultInfo } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { knowledgeTabToUsageKey, trackUsageEvent } from "../../lib/usage-telemetry";
import type { KnowledgeBannerState, KnowledgeEditorMode } from "./KnowledgeEditor";
import { KnowledgeModals, type TidyMode } from "./KnowledgeModals";
import { KnowledgeScreenBody, type KnowledgeTopTab } from "./KnowledgeScreenBody";
import { collectTopFolderIds, findFirstNotePath } from "./KnowledgeTree";
import {
  createKnowledgeScreenActions,
  isNoVaultError,
  normalizeRelationNodes,
  type TidyBannerState,
} from "./knowledge-screen-actions";
import { relations, sections, visibleDocument, visibleTree, type NoteContext } from "./notes";
import { kt } from "./strings";

export type { KnowledgeTopTab };

export interface KnowledgeScreenProps {
  client: DroneClient;
  /** Available center stage width (from WorkbenchShell/DroneApp). < 720px uses compact top switcher. */
  stageWidth?: number;
  onInspectorChange?: (context: NoteContext | null) => void;
  onOpenInConversation?: (doc: KnowledgeDocument) => void;
  onDiffPreviewChange?: (diffText: string | null) => void;
  registerNoteGuard?: (guard: () => boolean) => () => void;
  pendingCount?: number;
  onShowPending?: () => void;
  lifecycle?: KnowledgeScreenLifecycleBindings;
  memoryRevision?: number;
  knowledgeRevision?: number;
  knowledgeFocusPath?: string | null;
  initialTab?: KnowledgeTopTab;
  active?: boolean;
  testID?: string;
}

export function KnowledgeScreen(props: KnowledgeScreenProps) {
  const isZh = () => language() === "zh";
  const activeTab = signal<KnowledgeTopTab>(props.initialTab ?? "vault");
  const treeNodes = signal<KnowledgeNode[]>([]); const expandedIds = signal<string[]>([]);
  const selectedPath = signal<string | null>(null); const activeDoc = signal<KnowledgeDocument | null>(null);
  const draftContent = signal<string>(""); const editorMode = signal<KnowledgeEditorMode>("read");
  const searchQuery = signal<string>(""); const searchResults = signal<KnowledgeDocument[]>([]);
  const loadingDoc = signal<boolean>(false); const applyingPatch = signal<boolean>(false);
  const mutatingNote = signal<boolean>(false); const noVaultBound = signal<boolean>(false);
  const banner = signal<KnowledgeBannerState | null>(null); const vaults = signal<KnowledgeVaultInfo[]>([]);
  const tidyRunning = signal<boolean>(false); const tidyBanner = signal<TidyBannerState | null>(null);

  let createButton: ViewRef | undefined; let vaultButton: ViewRef | undefined;
  const createNoteOpen = signal<boolean>(false); const newNotePath = signal<string>("");
  const newNoteTitle = signal<string>(""); const newNoteTags = signal<string>("");
  const newNoteContent = signal<string>(""); const noteError = signal<ViewRef | null>(null);
  const newNoteError = signal<string | null>(null); const creatingNote = signal<boolean>(false);

  const vaultModalOpen = signal<boolean>(false); const bindVaultName = signal<string>("");
  const bindVaultPath = signal<string>(""); const vaultError = signal<ViewRef | null>(null);
  const bindVaultError = signal<string | null>(null); const bindingVault = signal<boolean>(false);
  const pickingVaultFolder = signal<boolean>(false);
  const tidyPromptOpen = signal<boolean>(false); const newlyBoundVault = signal<KnowledgeVaultInfo | null>(null);
  const tidyMode = signal<TidyMode>("auto-fix");

  const anchors = new Map<number, ViewRef>();
  const related = signal<Pick<NoteContext, "backlinks" | "related">>({ backlinks: [], related: [] });

  const noteContext = computed<NoteContext | null>(() => {
    const doc = activeDoc();
    if (!doc || activeTab() !== "vault" || loadingDoc()) return null;
    const outline = sections(draftContent(), activeVault()?.path, doc.path, doc.title)
      .map(({ title, depth }, index) => ({
        title,
        depth,
        jump: () => {
          editorMode.set("read");
          requestAnimationFrame(() => anchors.get(index)?.reveal());
        },
      }))
      .filter((h) => h.depth > 0);
    return { ...related(), path: doc.path, outline, open: (path: string) => void loadNote(path) };
  });

  effect(() => {
    props.onInspectorChange?.(noteContext());
  });

  let relationsSeq = 0;
  effect(() => {
    const doc = activeDoc();
    const nodes = treeNodes();
    const client = props.client;
    const seq = ++relationsSeq;
    let cancelled = false;
    const isStale = () => cancelled || seq !== relationsSeq || props.client !== client || untracked(() => activeDoc()?.path) !== doc?.path;

    const loadRelations = async () => {
      if (!doc) return;
      if (client.knowledge.relations) {
        try {
          const res = await client.knowledge.relations(doc.path);
          if (!isStale()) related.set({ backlinks: normalizeRelationNodes(res.backlinks), related: normalizeRelationNodes(res.related) });
          return;
        } catch {
          if (isStale()) return;
        }
      }
      const hits = await client.knowledge.search("[[").catch(() => [] as KnowledgeDocument[]);
      if (!isStale()) related.set(relations(doc, nodes, hits, untracked(() => showHidden())));
    };

    queueMicrotask(() => {
      if (cancelled || seq !== relationsSeq) return;
      related.set({ backlinks: [], related: [] });
      if (doc) void loadRelations();
    });
    return () => { cancelled = true; };
  });

  const canLeave = () => {
    if (applyingPatch()) return false;
    const doc = activeDoc();
    if (!doc || doc.content === draftContent()) return true;
    activeTab.set("vault");
    banner.set({ tone: "warn", title: kt("kb.statusDirty"), message: isZh() ? "请先保存或重置草稿。" : "Save or reset the draft first." });
    return false;
  };

  effect(() => props.registerNoteGuard?.(canLeave));

  let searchSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let readSeq = 0;
  effect(() => () => { if (searchTimer !== undefined) clearTimeout(searchTimer); });

  const preference = "knowledge.showHidden";
  const showHidden = signal(false);
  const ready = signal(false);
  void Storage.getItem(preference).then((v) => showHidden.set(v === "true")).catch(() => showHidden.set(false)).finally(() => ready.set(true));

  const activeVault = () => vaults().find((v) => v.active) ?? vaults()[0] ?? null;

  const loadNote = async (path: string, targetClient = props.client, skipGuard = false) => {
    if (!skipGuard && !canLeave()) return;
    const seq = ++readSeq;
    selectedPath.set(path);
    loadingDoc.set(true);
    banner.set(null);
    try {
      const doc = await targetClient.knowledge.read(path);
      if (seq !== readSeq || props.client !== targetClient) return;
      if (!showHidden() && !visibleDocument(doc)) {
        activeDoc.set(null);
        selectedPath.set(null);
        return;
      }
      anchors.clear();
      activeDoc.set(doc);
      draftContent.set(doc.content);
      editorMode.set("read");
      props.onDiffPreviewChange?.(null);
    } catch (err) {
      if (seq !== readSeq || props.client !== targetClient) return;
      banner.set({ tone: "err", title: kt("kb.loadErrorTitle"), message: actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions.") });
    } finally {
      if (seq === readSeq && props.client === targetClient) loadingDoc.set(false);
    }
  };

  const readTree = async (client: DroneClient) => {
    const includeHidden = showHidden();
    const nodes = await client.knowledge.tree({ includeHidden });
    return includeHidden ? nodes : visibleTree(nodes);
  };

  const refreshTree = async (targetClient = props.client, selectPathAfter?: string) => {
    const nodes = await readTree(targetClient);
    if (props.client !== targetClient) return;
    noVaultBound.set(false);
    treeNodes.set(nodes);
    expandedIds.set(collectTopFolderIds(nodes));
    ++searchSeq;
    ++readSeq;
    if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
    searchQuery.set("");
    searchResults.set([]);
    loadingDoc.set(false);
    const targetPath = selectPathAfter ?? findFirstNotePath(nodes);
    if (!targetPath) {
      activeDoc.set(null);
      selectedPath.set(null);
      draftContent.set("");
      props.onDiffPreviewChange?.(null);
      return;
    }
    await loadNote(targetPath, targetClient, true);
  };

  let lastKnowledgeRev = props.knowledgeRevision ?? 0;
  effect(() => {
    const rev = props.knowledgeRevision ?? 0;
    if (!ready() || rev === lastKnowledgeRev) return;
    lastKnowledgeRev = rev;
    const focusPath = props.knowledgeFocusPath ?? selectedPath() ?? undefined;
    const targetClient = props.client;
    const doc = activeDoc();
    const hasUnsavedDraft = Boolean(doc && doc.content !== draftContent());
    const task = hasUnsavedDraft
      ? readTree(targetClient).then((nodes) => {
          if (props.client !== targetClient) return;
          noVaultBound.set(false);
          treeNodes.set(nodes);
          expandedIds.set(collectTopFolderIds(nodes));
        })
      : refreshTree(targetClient, focusPath);
    void task
      .then(async () => {
        if (props.client !== targetClient) return;
        const nextVaults = await targetClient.knowledge.listVaults().catch(() => vaults());
        if (props.client === targetClient) vaults.set(nextVaults);
      })
      .catch(() => undefined);
  });

  effect(() => {
    if (!ready()) return;
    const activeClient = props.client;
    const includeHidden = showHidden();
    ++readSeq;
    ++searchSeq;
    if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      batch(() => {
        loadingDoc.set(false); noVaultBound.set(false); treeNodes.set([]); activeDoc.set(null);
        searchQuery.set(""); searchResults.set([]); banner.set(null); tidyBanner.set(null);
      });
      void Promise.all([
        activeClient.knowledge.tree({ includeHidden }).then((n) => (includeHidden ? n : visibleTree(n))).catch((err) => { if (isNoVaultError(err)) return null; throw err; }),
        activeClient.knowledge.listVaults().catch(() => [] as KnowledgeVaultInfo[]),
      ])
        .then(async ([nodes, vaultList]) => {
          if (cancelled) return;
          vaults.set(vaultList);
          if (nodes === null || (vaultList.length === 0 && nodes.length === 0)) {
            noVaultBound.set(true); treeNodes.set([]); expandedIds.set([]); activeDoc.set(null); selectedPath.set(null);
            return;
          }
          noVaultBound.set(false); treeNodes.set(nodes); expandedIds.set(collectTopFolderIds(nodes));
          const firstPath = findFirstNotePath(nodes);
          if (firstPath) await loadNote(firstPath, activeClient, true);
          else { activeDoc.set(null); selectedPath.set(null); draftContent.set(""); props.onDiffPreviewChange?.(null); }
        })
        .catch((err) => {
          if (cancelled) return;
          banner.set({ tone: "err", title: kt("kb.loadErrorTitle"), message: actionError(err, "请检查知识库目录和读取权限。", "Check the library folder and read permissions.") });
        });
    });

    return () => { cancelled = true; };
  });

  const runSearchNow = (query: string) => {
    const trimmed = query.trim();
    const seq = ++searchSeq;
    const targetClient = props.client;
    if (!trimmed) { searchResults.set([]); return; }
    void (async () => {
      try {
        const hits = await targetClient.knowledge.search(trimmed);
        if (seq !== searchSeq || props.client !== targetClient) return;
        searchResults.set(showHidden() ? hits : hits.filter(visibleDocument));
      } catch {
        if (seq !== searchSeq || props.client !== targetClient) return;
        searchResults.set([]);
      }
    })();
  };

  const handleSearchChange = (query: string) => {
    searchQuery.set(query);
    if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
    if (!query.trim()) { ++searchSeq; searchResults.set([]); return; }
    searchTimer = setTimeout(() => { searchTimer = undefined; runSearchNow(query); }, 180);
  };

  const actions = createKnowledgeScreenActions({
    getClient: () => props.client, isZh, canLeave, refreshTree, runSearchNow, onDiffPreviewChange: props.onDiffPreviewChange,
    treeNodes, selectedPath, activeDoc, draftContent, editorMode, searchQuery, applyingPatch, mutatingNote, banner, showHidden,
    vaults, tidyRunning, tidyBanner, createNoteOpen, newNotePath, newNoteTitle, newNoteTags, newNoteContent, newNoteError, creatingNote,
    vaultModalOpen, bindVaultName, bindVaultPath, bindVaultError, bindingVault, pickingVaultFolder, tidyPromptOpen, newlyBoundVault, tidyMode,
  });

  const handleOpenCreateNote = () => {
    if (!canLeave()) return;
    newNotePath.set(""); newNoteTitle.set(""); newNoteTags.set(""); newNoteContent.set(""); newNoteError.set(null);
    createNoteOpen.set(true);
  };

  const handleShowHiddenChange = (value: boolean) => {
    if (!canLeave()) return;
    showHidden.set(value);
    void Storage.setItem(preference, String(value)).catch(() =>
      banner.set({ tone: "err", title: kt("kb.showHidden"), message: isZh() ? "未能保存显示偏好。" : "Could not save display preferences." }),
    );
  };

  let disposed = false;
  effect(() => () => { disposed = true; });
  const openVaultModal = () => { if (!canLeave()) return; bindVaultError.set(null); vaultModalOpen.set(true); };
  effect(() => {
    const requested = props.lifecycle?.getRequestedTab();
    if (!requested) return;
    queueMicrotask(() => {
      if (disposed) return;
      batch(() => {
        if (requested !== untracked(() => activeTab())) activeTab.set(requested);
        props.lifecycle?.onClearRequestedTab();
      });
    });
  });
  const effectiveStageWidth = () => props.stageWidth ?? windowSize().width;
  const canPickVaultFolder = () => Boolean(props.client.knowledge.pickVaultFolder || props.client.workspace.pickProjectFolder);

  return (
    <KnowledgeScreenBody
      testID={props.testID} client={props.client} active={props.active} activeTab={activeTab()}
      onSelectTab={(next) => {
        if (next === activeTab()) return;
        if ((activeTab() === "vault" || activeTab() === "graph") && next === "memory" && !canLeave()) return;
        activeTab.set(next);
        trackUsageEvent(props.client, "ui", knowledgeTabToUsageKey(next === "graph" ? "vault" : next));
      }}
      pendingCount={props.pendingCount} onShowPending={props.onShowPending}
      k3Proposals={props.lifecycle?.getK3Proposals()} knowledgeHistory={props.lifecycle?.getKnowledgeHistory()}
      reviewingChangeSet={props.lifecycle?.getReviewingChangeSet()} onToggleChangeSetView={props.lifecycle?.onToggleChangeSetView}
      onPreviewKnowledgeProposal={props.lifecycle?.onPreviewKnowledgeProposal} onResolveKnowledgeProposal={props.lifecycle?.onResolveKnowledgeProposal}
      onResolveKnowledgeProposalBatch={props.lifecycle?.onResolveKnowledgeProposalBatch} onUndoKnowledgeProposal={props.lifecycle?.onUndoKnowledgeProposal}
      sharedMemoryProps={props.lifecycle ? {
        coreProfile: props.lifecycle.getCoreProfile(), coreProfileMax: props.lifecycle.getCoreProfileMax(),
        conflicts: props.lifecycle.getConflicts(), activities: props.lifecycle.getActivities(), archive: props.lifecycle.getArchive(),
        memoryPolicy: props.lifecycle.getMemoryPolicy(), onChangeMemoryPolicy: props.lifecycle.onChangeMemoryPolicy,
        onUpsertCoreProfile: props.lifecycle.onUpsertCoreProfile, onToggleLock: props.lifecycle.onToggleLock,
        onDemoteCoreProfile: props.lifecycle.onDemoteCoreProfile, onPromoteToCoreProfile: props.lifecycle.onPromoteToCoreProfile,
        onResolveConflict: props.lifecycle.onResolveConflict, onUndoActivity: props.lifecycle.onUndoActivity,
        onUndoGroup: props.lifecycle.onUndoGroup, onRestoreArchive: props.lifecycle.onRestoreArchive,
      } : undefined}
      activeVault={activeVault()} noVaultBound={noVaultBound()} tidyRunning={tidyRunning()}
      onOpenVaultModal={openVaultModal}
      onVaultButtonRef={(node) => { vaultButton = node; }}
      onCreateButtonRef={(node) => { createButton = node; }}
      onRunTidy={() => void actions.handleRunTidy(activeVault()?.path, "auto-fix")}
      activeDoc={activeDoc()} banner={banner()} onBannerChange={(next) => banner.set(next)}
      tidyBanner={tidyBanner()} onDismissTidyBanner={() => tidyBanner.set(null)}
      isWideStage={effectiveStageWidth() >= 720} effectiveStageWidth={effectiveStageWidth()} memoryRevision={props.memoryRevision}
      treeNodes={treeNodes()} expandedIds={expandedIds()} onExpandedChange={(ids) => expandedIds.set(ids)}
      selectedPath={selectedPath()} searchQuery={searchQuery()} searchResults={searchResults()}
      onSearchChange={handleSearchChange} onSelectPath={(path) => void loadNote(path)} onOpenCreateNote={handleOpenCreateNote}
      showHidden={showHidden()} ready={ready()} onShowHiddenChange={handleShowHiddenChange}
      anchors={anchors} noteContext={noteContext()} draftContent={draftContent()} editorMode={editorMode()}
      loadingDoc={loadingDoc()} applyingPatch={applyingPatch()} mutatingNote={mutatingNote()}
      onDraftChange={(next) => { draftContent.set(next); if (banner()?.tone === "ok") banner.set(null); }}
      onModeChange={(next) => {
        editorMode.set(next);
        if (next === "read" && draftContent() !== activeDoc()?.content) {
          banner.set({ tone: "warn", title: kt("kb.statusDirty"), message: isZh() ? "正在预览草稿，保存后才会更新笔记。" : "Previewing an unsaved draft." });
        } else if (banner()?.tone === "warn") banner.set(null);
      }}
      onResetDraft={actions.handleResetDraft} onApplyPatch={() => void actions.handleApplyPatch()}
      onRenameNote={props.client.knowledge.renameNote ? (next) => void actions.handleRenameNote(next) : undefined}
      onDeleteNote={props.client.knowledge.deleteNote ? () => void actions.handleDeleteNote() : undefined}
      onOpenInConversation={props.onOpenInConversation}
      modals={
        <KnowledgeModals
          createNoteOpen={createNoteOpen()} onCloseCreateNote={() => createNoteOpen.set(false)} restoreCreateFocus={() => createButton?.focus()}
          newNotePath={newNotePath()} onNewNotePathChange={(v) => newNotePath.set(v)} newNoteTitle={newNoteTitle()} onNewNoteTitleChange={(v) => newNoteTitle.set(v)}
          newNoteTags={newNoteTags()} onNewNoteTagsChange={(v) => newNoteTags.set(v)} newNoteContent={newNoteContent()} onNewNoteContentChange={(v) => newNoteContent.set(v)}
          newNoteError={newNoteError()} noteErrorRef={noteError()} onNoteErrorRef={(node) => noteError.set(node)} creatingNote={creatingNote()} onSubmitCreateNote={() => void actions.handleCreateNote()}
          vaultModalOpen={vaultModalOpen()} onCloseVaultModal={() => vaultModalOpen.set(false)} restoreVaultFocus={() => vaultButton?.focus()}
          vaults={vaults()} bindVaultName={bindVaultName()} onBindVaultNameChange={(v) => bindVaultName.set(v)} bindVaultPath={bindVaultPath()} onBindVaultPathChange={(v) => bindVaultPath.set(v)}
          bindVaultError={bindVaultError()} vaultErrorRef={vaultError()} onVaultErrorRef={(node) => vaultError.set(node)} bindingVault={bindingVault()}
          pickingVaultFolder={pickingVaultFolder()} onPickVaultFolder={canPickVaultFolder() ? () => void actions.handlePickVaultFolder() : undefined}
          onSwitchVault={(v) => void actions.handleSwitchVault(v)} onSubmitBindVault={() => void actions.handleBindNewVault()}
          tidyPromptOpen={tidyPromptOpen()} onCloseTidyPrompt={() => tidyPromptOpen.set(false)} newlyBoundVault={newlyBoundVault()}
          tidyMode={tidyMode()} onTidyModeChange={(m) => tidyMode.set(m)} tidyRunning={tidyRunning()}
          onConfirmRunTidy={() => { const p = newlyBoundVault()?.path; const m = tidyMode(); tidyPromptOpen.set(false); void actions.handleRunTidy(p, m); }}
        />
      }
    />
  );
}
