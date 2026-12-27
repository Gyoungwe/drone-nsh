import { mount, signal, Text, View } from "nsh";
import { createMemoryLifecycleWiring } from "../../../../src/app/memory-lifecycle-wiring";
import { createAppMemoryLifecycle } from "../../../../src/app/use-app-memory-lifecycle";
import type {
  CoreProfileItem,
  MemoryActivityEntry,
  MemoryConflictItem,
  MemoryLifecycleRpcApi,
} from "../../../../src/client/memory-lifecycle-client";
import type { DroneClient, KnowledgeProposal, KnowledgeProposalPreview } from "../../../../src/client/types";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { TurnProposals } from "../../../../src/screens/conversation/TurnProposals";
import { KnowledgeScreenBody, type KnowledgeTopTab } from "../../../../src/screens/knowledge/KnowledgeScreenBody";
import { RightInspectorPane } from "../../../../src/screens/shell/RightInspectorPane";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();
setLanguage("zh");

export default function I650Wave3IntegrationHarness() {
  const listeners = new Set<(ev: unknown) => void>();
  const diag = signal<string>("");
  const route = signal<"conversation" | "knowledge">("conversation");
  const kbTab = signal<KnowledgeTopTab>("vault");
  const reviewingChangeSet = signal(false);
  const requestedTab = signal<KnowledgeTopTab | null>(null);

  let coreItems: CoreProfileItem[] = [
    { id: "cp-1", layer: "global", category: "plotting", text: "Nature 风格配色 + Arial 8pt", locked: true, updatedAt: "2026-12-27T10:00:00Z" },
  ];
  let activityItems: MemoryActivityEntry[] = [];
  let conflictItems: MemoryConflictItem[] = [];

  const k3Proposals = signal<KnowledgeProposal[]>([
    {
      id: "k3-1", proposalHash: "h1", title: "DESeq2 批次校正规范", targetPath: "Wiki/deseq2.md",
      summary: "改写第 2 节批次校正流程", kind: "update", createdAt: "2026-12-27T11:00:00Z", status: "pending",
    } as KnowledgeProposal & { tier: "K3"; batchId: string },
    {
      id: "k3-2", proposalHash: "h2", title: "单细胞质控阈值", targetPath: "Wiki/sc-qc.md",
      summary: "更新线粒体比例阈值说明", kind: "update", createdAt: "2026-12-27T11:01:00Z", status: "pending",
    } as KnowledgeProposal & { tier: "K3"; batchId: string },
  ]);
  (k3Proposals()[0] as unknown as Record<string, unknown>).tier = "K3";
  (k3Proposals()[0] as unknown as Record<string, unknown>).batchId = "batch-w3";
  (k3Proposals()[1] as unknown as Record<string, unknown>).tier = "K3";
  (k3Proposals()[1] as unknown as Record<string, unknown>).batchId = "batch-w3";

  const baseClient = createMockFixtureDriver();
  const mockClient = {
    ...baseClient,
    events: {
      ...baseClient.events,
      subscribe: (fn: (ev: unknown) => void) => {
        listeners.add(fn);
        const unsub = baseClient.events.subscribe(fn as never);
        return () => { listeners.delete(fn); unsub(); };
      },
    },
    knowledge: {
      ...baseClient.knowledge,
      previewProposal: async (id: string): Promise<KnowledgeProposalPreview> => ({
        id, title: id === "k3-1" ? "DESeq2 批次校正规范" : "单细胞质控阈值", targetPath: id === "k3-1" ? "Wiki/deseq2.md" : "Wiki/sc-qc.md",
        currentMarkdown: "# 旧版本\n旧流程", proposedMarkdown: "# 新版本\n更新后的完整流程",
        diffPreview: "- 旧流程\n+ 更新后的完整流程", proposalHash: id === "k3-1" ? "h1" : "h2",
      }),
    },
  } as unknown as DroneClient;

  const mockApi: MemoryLifecycleRpcApi = {
    listCoreProfile: async () => ({ global: coreItems, project: [], maxTotal: 30 }),
    upsertCoreProfile: async (input) => {
      const saved: CoreProfileItem = { id: input.id ?? "cp-new", layer: input.layer, category: input.category, text: input.text, locked: Boolean(input.locked), updatedAt: "2026-12-27T12:00:00Z" };
      coreItems = [saved, ...coreItems.filter((i) => i.id !== saved.id)];
      return saved;
    },
    demoteCoreProfile: async ({ id, scope }) => {
      const found = coreItems.find((i) => i.id === id);
      coreItems = coreItems.filter((i) => i.id !== id);
      const layer = scope ?? found?.layer ?? "global";
      return { demoted: true, id, targetPath: `${layer}/user_demoted_${id}.md` };
    },
    toggleLock: async ({ id, locked }) => ({ id, locked, updatedAt: "2026-12-27T12:00:00Z" }),
    listActivity: async () => activityItems,
    undoActivity: async ({ activityId, undoGroupId }) => {
      const key = activityId ?? undoGroupId ?? "";
      diag.update((d) => `${d}|undoActivity:${key}`);
      activityItems = activityItems.map((a) => (a.activityId === activityId ? { ...a, undoneAt: "2026-12-27T12:05:00Z", reversible: false } : a));
      return { undone: true, restoredFiles: [], removedFiles: ["pref.md"] };
    },
    listArchive: async () => [],
    restoreArchive: async ({ archiveId }) => ({ id: archiveId, scope: "global", title: "Restored", content: "", updatedAt: Date.now() }),
    listConflicts: async () => conflictItems,
    resolveConflict: async ({ conflictId }) => {
      conflictItems = conflictItems.filter((c) => c.conflictId !== conflictId);
      return { resolved: true };
    },
    getPolicy: async () => ({ mode: "auto_reversible", k2AutoAppend: true }),
    setPolicy: async ({ mode }) => ({ mode, k2AutoAppend: true }),
    listProposalHistory: async () => [],
    undoProposal: async () => ({ undone: true }),
    resolveProposalBatch: async (items) => ({ results: items.map((it) => ({ id: it.id, ok: true, status: "applied" })) }),
  };

  const lifecycle = createAppMemoryLifecycle({
    getClient: () => mockClient,
    getSessionId: () => "sess-int-1",
    getProjectCwd: () => "/work/sc-rnaseq",
    apiOverride: mockApi,
  });

  const wiring = createMemoryLifecycleWiring({
    lifecycle,
    getClient: () => mockClient,
    getKnowledgeProposals: () => k3Proposals(),
    getReviewingChangeSet: () => reviewingChangeSet(),
    setReviewingChangeSet: (open) => reviewingChangeSet.set(open),
    getRequestedTab: () => requestedTab(),
    setRequestedTab: (tab) => {
      requestedTab.set(tab);
      if (tab) kbTab.set(tab);
    },
    onOpenKnowledgeRoute: () => route.set("knowledge"),
    onOpenNoteInKnowledge: (p) => { diag.update((d) => `${d}|openNote:${p}`); route.set("knowledge"); },
    onPreviewKnowledgeProposal: (id) => mockClient.knowledge.previewProposal!(id),
  });

  const emitLedgerChanged = () => {
    coreItems = [
      ...coreItems,
      { id: "cp-2", layer: "global", category: "compute", text: "干实验默认跑 10.2.151.153", locked: false, updatedAt: "2026-12-27T12:01:00Z" },
    ];
    activityItems = [
      {
        v: 1, activityId: "act-live-1", createdAt: "2026-12-27T12:01:00Z", sessionId: "sess-int-1",
        layer: "global", riskTier: "L1_AUTO", origin: "auto_chat", action: "add",
        summary: "干实验默认跑 10.2.151.153", affectedFiles: ["compute.md"], archiveIds: [], revisionIds: [1], reversible: true,
      },
    ];
    conflictItems = [
      {
        conflictId: "conf-live-1", kind: "locked_rule", scope: "global", createdAt: "2026-12-27T12:01:00Z",
        existingTitle: "图表字体铁律", existingText: "图表字体必须 Arial 8pt", existingLocked: true,
        candidateTitle: "新字体建议", candidateText: "图表字体改为 Times New Roman", reason: "touches_locked_rule", status: "pending",
      },
    ];
    for (const fn of listeners) {
      fn({ type: "memory_ledger_changed", version: 2, scope: "global", deltaSummary: "干实验默认跑 10.2.151.153", activityId: "act-live-1" });
    }
  };

  return (
    <View testID="i650-w3-integration-harness" style={{ flex: 1, backgroundColor: palette().canvas, padding: 10, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <V2Button testID="w3-int-emit-ledger" size="xs" variant="primary" onPress={emitLedgerChanged}>Emit Ledger Event</V2Button>
        <V2Button testID="w3-int-tab-conv" size="xs" variant="secondary" onPress={() => route.set("conversation")}>Conversation</V2Button>
        <V2Button testID="w3-int-tab-memory" size="xs" variant="secondary" onPress={() => { route.set("knowledge"); kbTab.set("memory"); reviewingChangeSet.set(false); }}>Memory Screen</V2Button>
        <Text testID="w3-int-diag" style={{ fontSize: 11, color: palette().inkSubtle }}>{diag()}</Text>
      </View>

      <If when={route() === "conversation"}>
        <View style={{ flex: 1, flexDirection: "row", gap: 10, minHeight: 0 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <TurnProposals
              session="sess-int-1"
              client={mockClient}
              memoryActivities={wiring.conversation.getMemoryActivities()}
              knowledgeActivities={wiring.conversation.getKnowledgeActivities()}
              pendingK3Count={wiring.conversation.getPendingK3Count()}
              onToggleMemoryLock={wiring.conversation.onToggleMemoryLock}
              onUndoMemoryActivity={wiring.conversation.onUndoMemoryActivity}
              onOpenKnowledgeNote={wiring.conversation.onOpenKnowledgeNote}
              onUndoKnowledgeActivity={wiring.conversation.onUndoKnowledgeActivity}
              onReviewK3Changes={wiring.conversation.onReviewK3Changes}
              fadeOutMs={120}
            />
          </View>
          <RightInspectorPane
            mode="conversation"
            activeTab="links"
            workspaceFiles={[]}
            sessionId="sess-int-1"
            memoryConflicts={lifecycle.conflicts()}
            onResolveMemoryConflict={lifecycle.resolveConflict}
            recentMemoryActivities={lifecycle.activities()}
            onToggleMemoryLock={lifecycle.toggleLock}
            onUndoMemoryActivity={wiring.onUndoMemoryActivity}
          />
        </View>
      </If>

      <If when={route() === "knowledge"}>
        <KnowledgeScreenBody
          client={mockClient}
          active={true}
          activeTab={kbTab()}
          onSelectTab={(t) => kbTab.set(t)}
          k3Proposals={wiring.knowledge.getK3Proposals()}
          knowledgeHistory={wiring.knowledge.getKnowledgeHistory()}
          reviewingChangeSet={wiring.knowledge.getReviewingChangeSet()}
          onToggleChangeSetView={wiring.knowledge.onToggleChangeSetView}
          onPreviewKnowledgeProposal={wiring.knowledge.onPreviewKnowledgeProposal}
          onResolveKnowledgeProposalBatch={wiring.knowledge.onResolveKnowledgeProposalBatch}
          onUndoKnowledgeProposal={wiring.knowledge.onUndoKnowledgeProposal}
          sharedMemoryProps={{
            coreProfile: wiring.knowledge.getCoreProfile(),
            coreProfileMax: wiring.knowledge.getCoreProfileMax(),
            conflicts: wiring.knowledge.getConflicts(),
            activities: wiring.knowledge.getActivities(),
            archive: wiring.knowledge.getArchive(),
            onUpsertCoreProfile: wiring.knowledge.onUpsertCoreProfile,
            onToggleLock: wiring.knowledge.onToggleLock,
            onDemoteCoreProfile: wiring.knowledge.onDemoteCoreProfile,
            onPromoteToCoreProfile: wiring.knowledge.onPromoteToCoreProfile,
            onResolveConflict: wiring.knowledge.onResolveConflict,
            onUndoActivity: wiring.knowledge.onUndoActivity,
            onUndoGroup: wiring.knowledge.onUndoGroup,
            onRestoreArchive: wiring.knowledge.onRestoreArchive,
          }}
          activeVault={null} noVaultBound={false} tidyRunning={false}
          onOpenVaultModal={() => {}} onVaultButtonRef={() => {}} onCreateButtonRef={() => {}} onRunTidy={() => {}}
          activeDoc={null} banner={null} onBannerChange={() => {}} tidyBanner={null} onDismissTidyBanner={() => {}}
          isWideStage={true} effectiveStageWidth={1100}
          treeNodes={[]} expandedIds={[]} onExpandedChange={() => {}} selectedPath={null}
          searchQuery="" searchResults={[]} onSearchChange={() => {}} onSelectPath={() => {}} onOpenCreateNote={() => {}}
          showHidden={false} ready={true} onShowHiddenChange={() => {}} anchors={new Map()} noteContext={null}
          draftContent="" editorMode="read" loadingDoc={false} applyingPatch={false} mutatingNote={false}
          onDraftChange={() => {}} onModeChange={() => {}} onResetDraft={() => {}} onApplyPatch={() => {}}
          modals={<View />}
        />
      </If>
    </View>
  );
}

mount(() => <I650Wave3IntegrationHarness />);
