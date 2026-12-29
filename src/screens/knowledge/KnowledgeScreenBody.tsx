import { signal, Text, View, type JSX, type ViewRef } from "nsh";
import type {
  DroneClient,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeProposalPreview,
  KnowledgeVaultInfo,
  ResolveKnowledgeProposalOptions,
} from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, SectionActions, SlidingTabBar, V2Button, type SlidingTabItem } from "../../primitives";
import { SPACE } from "../../theme";
import { PAGE, pageStyle } from "../../theme/page";
import {
  isK3PendingProposal,
  KnowledgeChangeSetView,
  type KnowledgeBatchItemResult,
  type KnowledgeBatchResolveItem,
  type KnowledgeChangeSetProposal,
  type KnowledgeProposalHistoryItem,
  type KnowledgeUndoResult,
} from "./KnowledgeChangeSetView";
import { KnowledgeEditor, type KnowledgeBannerState, type KnowledgeEditorMode } from "./KnowledgeEditor";
import { KnowledgeGraphView } from "./KnowledgeGraphView";
import { KnowledgeTree } from "./KnowledgeTree";
import { NoteSwitcherBar } from "./NoteSwitcherBar";
import { SharedMemoryPane, type SharedMemoryPaneProps } from "./SharedMemoryPane";
import type { TidyBannerState } from "./knowledge-screen-actions";
import { linkedNote, type NoteContext } from "./notes";
import { kt } from "./strings";

export type KnowledgeTopTab = "vault" | "graph" | "memory";

export interface KnowledgeScreenBodyProps {
  readonly testID?: string;
  readonly client: DroneClient;
  readonly active?: boolean;
  readonly activeTab: KnowledgeTopTab;
  readonly onSelectTab: (next: KnowledgeTopTab) => void;
  /** @deprecated Mixed memory+knowledge count; ignored in favor of K3-only `k3Proposals`/`k3PendingCount`. */
  readonly pendingCount?: number;
  readonly onShowPending?: () => void;
  readonly k3Proposals?: readonly KnowledgeChangeSetProposal[];
  readonly k3PendingCount?: number;
  readonly knowledgeHistory?: readonly KnowledgeProposalHistoryItem[];
  readonly reviewingChangeSet?: boolean;
  readonly onToggleChangeSetView?: (open: boolean) => void;
  readonly onPreviewKnowledgeProposal?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  readonly onResolveKnowledgeProposal?: (id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions) => Promise<boolean> | void;
  readonly onResolveKnowledgeProposalBatch?: (items: readonly KnowledgeBatchResolveItem[]) => Promise<readonly KnowledgeBatchItemResult[]>;
  readonly onUndoKnowledgeProposal?: (item: KnowledgeProposalHistoryItem) => Promise<KnowledgeUndoResult | boolean> | void;
  readonly sharedMemoryProps?: Omit<SharedMemoryPaneProps, "client" | "stageWidth" | "memoryRevision">;
  readonly activeVault: KnowledgeVaultInfo | null;
  readonly noVaultBound: boolean;
  readonly tidyRunning: boolean;
  readonly onOpenVaultModal: () => void;
  readonly onVaultButtonRef: (node: ViewRef) => void;
  readonly onCreateButtonRef: (node: ViewRef) => void;
  readonly onRunTidy: () => void;
  readonly activeDoc: KnowledgeDocument | null;
  readonly banner: KnowledgeBannerState | null;
  readonly onBannerChange: (next: KnowledgeBannerState | null) => void;
  readonly tidyBanner: TidyBannerState | null;
  readonly onDismissTidyBanner: () => void;
  readonly isWideStage: boolean;
  readonly effectiveStageWidth: number;
  readonly memoryRevision?: number;
  readonly treeNodes: readonly KnowledgeNode[];
  readonly expandedIds: readonly string[];
  readonly onExpandedChange: (ids: string[]) => void;
  readonly selectedPath: string | null;
  readonly searchQuery: string;
  readonly searchResults: readonly KnowledgeDocument[];
  readonly onSearchChange: (q: string) => void;
  readonly onSelectPath: (path: string) => void;
  readonly onOpenCreateNote: () => void;
  readonly showHidden: boolean;
  readonly ready: boolean;
  readonly onShowHiddenChange: (next: boolean) => void;
  readonly anchors: Map<number, ViewRef>;
  readonly noteContext: NoteContext | null;
  readonly draftContent: string;
  readonly editorMode: KnowledgeEditorMode;
  readonly loadingDoc: boolean;
  readonly applyingPatch: boolean;
  readonly mutatingNote: boolean;
  readonly onDraftChange: (next: string) => void;
  readonly onModeChange: (next: KnowledgeEditorMode) => void;
  readonly onResetDraft: () => void;
  readonly onApplyPatch: () => void;
  readonly onRenameNote?: (next: string) => void;
  readonly onDeleteNote?: () => void;
  readonly onOpenInConversation?: (doc: KnowledgeDocument) => void;
  readonly modals: JSX.Element;
}

export function KnowledgeScreenBody(props: KnowledgeScreenBodyProps) {
  const isZh = () => language() === "zh";
  const localReviewOpen = signal(false);
  const k3Pending = () => (props.k3Proposals ?? []).filter(isK3PendingProposal);
  const k3Count = () => (props.k3Proposals !== undefined ? k3Pending().length : (props.k3PendingCount ?? 0));
  const hasChangeSetHistory = () => (props.knowledgeHistory?.length ?? 0) > 0;
  const isReviewingChangeSet = () =>
    Boolean((props.reviewingChangeSet ?? localReviewOpen()) && (k3Count() > 0 || hasChangeSetHistory()) && props.activeTab !== "memory");
  const setReviewOpen = (open: boolean) => {
    localReviewOpen.set(open);
    props.onToggleChangeSetView?.(open);
  };

  const topTabs = (): SlidingTabItem<KnowledgeTopTab>[] => [
    { id: "vault", label: kt("kb.topTabVault"), icon: "book-open" },
    { id: "graph", label: isZh() ? "图谱" : "Graph", icon: "layers" },
    { id: "memory", label: kt("kb.topTabMemory"), icon: "bookmark" },
  ];

  return (
    <View testID={props.testID ?? "knowledge-screen"} style={pageStyle()}>
      <SectionActions wrap>
        <SlidingTabBar<KnowledgeTopTab>
          testID="knowledge-top-tabs"
          ariaLabel={kt("kb.topTabsLabel")}
          size="md"
          tabs={topTabs()}
          value={props.activeTab}
          onChange={props.onSelectTab}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
          <If when={props.activeTab !== "memory" && k3Count() > 0}>
            <V2Button
              testID="knowledge-k3-pending-btn"
              size="xs"
              variant={isReviewingChangeSet() ? "primary" : "secondary"}
              onPress={() => {
                const next = !isReviewingChangeSet();
                setReviewOpen(next);
              }}
            >
              {isZh() ? `待审变更 (${k3Count()})` : `Pending Diffs (${k3Count()})`}
            </V2Button>
          </If>
          <If when={props.activeTab === "vault"}>
            <If when={Boolean(props.activeVault)}>
              <View tooltip={<Text>{props.activeVault?.path ?? ""}</Text>}>
                <MetaTag testID="knowledge-active-vault-tag">{props.activeVault?.name ?? ""}</MetaTag>
              </View>
            </If>
            <V2Button buttonRef={props.onVaultButtonRef} testID="knowledge-vault-btn" variant="ghost" size="xs" onPress={props.onOpenVaultModal}>
              {kt("kb.btnBindVault")}
            </V2Button>
            <V2Button
              testID="knowledge-tidy-btn"
              variant="ghost"
              size="xs"
              disabled={props.tidyRunning || props.noVaultBound}
              busy={props.tidyRunning}
              onPress={props.onRunTidy}
            >
              {props.tidyRunning ? kt("kb.btnTidying") : kt("kb.btnRunTidy")}
            </V2Button>
          </If>
        </View>
      </SectionActions>

      <If when={!isReviewingChangeSet() && !props.activeDoc && props.banner !== null}>
        <InlineBanner testID="knowledge-status-banner" tone={props.banner?.tone ?? "info"} title={props.banner?.title}>
          {props.banner?.message ?? ""}
        </InlineBanner>
      </If>

      <If when={!isReviewingChangeSet() && props.activeTab === "vault" && props.tidyBanner !== null}>
        <InlineBanner
          testID="knowledge-tidy-banner"
          tone={props.tidyBanner?.mode === "check-only" ? "info" : "ok"}
          title={
            props.tidyBanner?.mode === "check-only"
              ? `${kt("kb.tidyCheckDoneTitle")} · ${kt("kb.tidyCheckStats", { checked: props.tidyBanner?.report.checkedFiles ?? 0, issues: props.tidyBanner?.report.issuesFound ?? 0 })}`
              : `${kt("kb.tidyDoneTitle")} · ${kt("kb.tidyStats", { checked: props.tidyBanner?.report.checkedFiles ?? 0, issues: props.tidyBanner?.report.issuesFound ?? 0, fixed: props.tidyBanner?.report.fixedCount ?? 0 })}`
          }
          actions={
            <V2Button testID="knowledge-tidy-banner-close" variant="ghost" size="xs" onPress={props.onDismissTidyBanner}>
              {isZh() ? "关闭" : "Dismiss"}
            </V2Button>
          }
        >
          {props.tidyBanner?.report.summary ?? ""}
        </InlineBanner>
      </If>

      <If when={isReviewingChangeSet()}>
        <KnowledgeChangeSetView
          proposals={props.k3Proposals ?? []}
          history={props.knowledgeHistory}
          stageWidth={props.effectiveStageWidth}
          onBack={() => setReviewOpen(false)}
          onPreviewProposal={props.onPreviewKnowledgeProposal}
          onResolveProposal={props.onResolveKnowledgeProposal}
          onResolveBatch={props.onResolveKnowledgeProposalBatch}
          onUndoProposal={props.onUndoKnowledgeProposal}
          onOpenNote={(path) => {
            setReviewOpen(false);
            props.onSelectPath(path);
            props.onSelectTab("vault");
          }}
        />
      </If>

      <If when={!isReviewingChangeSet() && (props.activeTab === "vault" || props.activeTab === "graph")}>
        <View
          testID={props.activeTab === "graph" ? "knowledge-graph-tab-body" : "knowledge-vault-tab-body"}
          style={{ flex: 1, minHeight: 0, flexDirection: props.isWideStage ? "row" : "column", gap: PAGE.gap }}
        >
          <If when={props.activeTab === "graph" && !props.noVaultBound}>
            <View style={{ flex: 1, minWidth: 0, minHeight: 360 }}>
              <KnowledgeGraphView
                client={props.client}
                nodes={props.treeNodes}
                selectedPath={props.selectedPath}
                onOpenNote={(path) => { props.onSelectPath(path); props.onSelectTab("vault"); }}
                onCiteNote={props.onOpenInConversation}
              />
            </View>
          </If>
          <If when={props.activeTab === "vault" && !props.isWideStage && !props.noVaultBound}>
            <NoteSwitcherBar
              nodes={props.treeNodes} selectedPath={props.selectedPath} selectedTitle={props.activeDoc?.title ?? null}
              searchQuery={props.searchQuery} searchResults={props.searchResults} onSearchChange={props.onSearchChange}
              onSelectPath={props.onSelectPath} createButtonRef={props.onCreateButtonRef} onCreateNote={props.onOpenCreateNote}
              showHidden={props.showHidden} showHiddenDisabled={!props.ready} onShowHiddenChange={props.onShowHiddenChange}
            />
          </If>
          <If when={props.activeTab === "vault" && props.isWideStage && !props.noVaultBound}>
            <View style={{ width: 236, flexShrink: 0 }}>
              <KnowledgeTree
                nodes={props.treeNodes} expandedIds={props.expandedIds} selectedPath={props.selectedPath}
                searchQuery={props.searchQuery} searchResults={props.searchResults} onSearchChange={props.onSearchChange}
                onExpandedChange={props.onExpandedChange} onSelectPath={props.onSelectPath}
                createButtonRef={props.onCreateButtonRef} onCreateNote={props.onOpenCreateNote}
                showHidden={props.showHidden} showHiddenDisabled={!props.ready} onShowHiddenChange={props.onShowHiddenChange}
              />
            </View>
          </If>
          <If when={props.activeTab === "vault" || props.noVaultBound}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <KnowledgeEditor
                active={props.active} vaultPath={props.activeVault?.path} nodes={props.treeNodes}
                onSelectPath={props.onSelectPath} onCreateNote={props.onOpenCreateNote} onOpenGraph={() => props.onSelectTab("graph")}
                noVaultBound={props.noVaultBound} onBindVault={props.onOpenVaultModal} anchors={props.anchors}
                noteContext={props.noteContext}
                onLink={(url) => {
                  const target = linkedNote(url, props.treeNodes, props.selectedPath ?? "");
                  if (target) props.onSelectPath(target);
                  else if (url.startsWith("#wiki-")) {
                    props.onBannerChange({ tone: "err", message: "", title: isZh() ? "未找到目标笔记" : "Note not found" });
                  }
                }}
                document={props.activeDoc} draft={props.draftContent} mode={props.editorMode}
                loading={props.loadingDoc} applying={props.applyingPatch} mutatingNote={props.mutatingNote}
                banner={props.banner} onDraftChange={props.onDraftChange} onModeChange={props.onModeChange}
                onResetDraft={props.onResetDraft} onApplyPatch={props.onApplyPatch}
                onRenameNote={props.onRenameNote} onDeleteNote={props.onDeleteNote} onOpenInConversation={props.onOpenInConversation}
              />
            </View>
          </If>
        </View>
      </If>

      <If when={props.activeTab === "memory"}>
        <SharedMemoryPane
          client={props.client}
          stageWidth={props.effectiveStageWidth}
          memoryRevision={props.memoryRevision}
          coreProfile={props.sharedMemoryProps?.coreProfile}
          coreProfileMax={props.sharedMemoryProps?.coreProfileMax}
          conflicts={props.sharedMemoryProps?.conflicts}
          activities={props.sharedMemoryProps?.activities}
          archive={props.sharedMemoryProps?.archive}
          memoryPolicy={props.sharedMemoryProps?.memoryPolicy}
          onChangeMemoryPolicy={props.sharedMemoryProps?.onChangeMemoryPolicy}
          onUpsertCoreProfile={props.sharedMemoryProps?.onUpsertCoreProfile}
          onToggleLock={props.sharedMemoryProps?.onToggleLock}
          onDemoteCoreProfile={props.sharedMemoryProps?.onDemoteCoreProfile}
          onPromoteToCoreProfile={props.sharedMemoryProps?.onPromoteToCoreProfile}
          onResolveConflict={props.sharedMemoryProps?.onResolveConflict}
          onUndoActivity={props.sharedMemoryProps?.onUndoActivity}
          onUndoGroup={props.sharedMemoryProps?.onUndoGroup}
          onRestoreArchive={props.sharedMemoryProps?.onRestoreArchive}
        />
      </If>

      {props.modals}
    </View>
  );
}
