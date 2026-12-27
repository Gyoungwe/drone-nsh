import { mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import {
  KnowledgeChangeSetView,
  type KnowledgeBatchItemResult,
  type KnowledgeChangeSetProposal,
  type KnowledgeProposalHistoryItem,
  type KnowledgeUndoResult,
} from "../../../../src/screens/knowledge/KnowledgeChangeSetView";
import { KnowledgeScreenBody } from "../../../../src/screens/knowledge/KnowledgeScreenBody";

const INITIAL_PROPOSALS: KnowledgeChangeSetProposal[] = [
  {
    id: "k3-1",
    proposalHash: "h1",
    title: "scVI 批次校正参数规范",
    targetPath: "Wiki/scvi-batch-correction.md",
    summary: "更新隐空间维度与线粒体过滤阈值说明",
    kind: "update",
    tier: "K3",
    batchId: "batch-alpha",
    createdAt: "2026-12-27T10:00:00Z",
    status: "pending",
  },
  {
    id: "k3-2",
    proposalHash: "h2",
    title: "DESeq2 差异表达模板",
    targetPath: "Wiki/deseq2-template.md",
    summary: "补充协变量设计矩阵示例",
    kind: "update",
    tier: "K3",
    batchId: "batch-alpha",
    createdAt: "2026-12-27T10:01:00Z",
    status: "pending",
  },
  {
    id: "k3-3",
    proposalHash: "h3",
    title: "单细胞质控清单",
    targetPath: "Inbox/qc-checklist.md",
    summary: "修订双细胞过滤标准",
    kind: "update",
    tier: "K3",
    createdAt: "2026-12-27T10:02:00Z",
    status: "pending",
  },
];

const INITIAL_HISTORY: KnowledgeProposalHistoryItem[] = [
  {
    id: "hist-k1",
    title: "Nature 火山图绘制规范",
    targetPath: "Wiki/volcano-plot.md",
    tier: "K1",
    status: "applied",
    appliedAt: "2026-12-27T09:00:00Z",
    reversible: true,
  },
  {
    id: "hist-k2",
    title: "DESeq2 批次校正",
    targetPath: "Wiki/deseq2-batch.md",
    tier: "K2",
    status: "applied",
    appliedAt: "2026-12-27T09:30:00Z",
    reversible: true,
  },
  {
    id: "hist-k3",
    title: "scVI 批次校正参数规范",
    targetPath: "Wiki/scvi-batch-correction.md",
    tier: "K3",
    status: "applied",
    appliedAt: "2026-12-27T09:45:00Z",
    reversible: true,
  },
];

function Harness() {
  const mode = signal<"empty" | "changeset" | "body-zero" | "body-k3">("changeset");
  const stageWidth = signal(1100);
  const proposals = signal<KnowledgeChangeSetProposal[]>(INITIAL_PROPOSALS);
  const history = signal<KnowledgeProposalHistoryItem[]>(INITIAL_HISTORY);
  const diag = signal("ready");
  const client = createMockFixtureDriver();

  const handleBatch = async (items: readonly { id: string; decision: "approve" | "accept" | "reject" }[]): Promise<readonly KnowledgeBatchItemResult[]> => {
    const results: KnowledgeBatchItemResult[] = [];
    const remaining = [...proposals()];
    for (const item of items) {
      if (item.id === "k3-2" && item.decision !== "reject") {
        results.push({ id: item.id, ok: false, status: "conflict", code: "CONFLICT", error: "笔记已被手动修改" });
      } else {
        results.push({ id: item.id, ok: true, status: item.decision === "reject" ? "rejected" : "applied" });
        const idx = remaining.findIndex((p) => p.id === item.id);
        if (idx >= 0) remaining.splice(idx, 1);
      }
    }
    proposals.set(remaining);
    diag.set(`batch:${items.map((i) => `${i.id}=${i.decision}`).join(",")}`);
    return results;
  };

  const handleUndo = async (item: KnowledgeProposalHistoryItem): Promise<KnowledgeUndoResult> => {
    diag.set(`undo:${item.id}`);
    if (item.id === "hist-k2") {
      return { ok: false, conflict: true, code: "CONFLICT", error: "用户已手动编辑，阻止覆盖" };
    }
    return { ok: true };
  };

  return (
    <View testID="w3c-changeset-harness" style={{ flex: 1, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Text testID="w3c-mode-empty" onPress={() => mode.set("empty")}>empty</Text>
        <Text testID="w3c-mode-changeset" onPress={() => { proposals.set(INITIAL_PROPOSALS); mode.set("changeset"); }}>changeset</Text>
        <Text testID="w3c-mode-narrow" onPress={() => stageWidth.set(390)}>narrow</Text>
        <Text testID="w3c-mode-clear-pending" onPress={() => proposals.set([])}>clear-pending</Text>
        <Text testID="w3c-mode-body-zero" onPress={() => mode.set("body-zero")}>body-zero</Text>
        <Text testID="w3c-mode-body-k3" onPress={() => { proposals.set(INITIAL_PROPOSALS); mode.set("body-k3"); }}>body-k3</Text>
        <Text testID="w3c-diag">{diag()}</Text>
      </View>

      <If when={mode() === "empty"}>
        <KnowledgeChangeSetView proposals={[]} stageWidth={stageWidth()} />
      </If>

      <If when={mode() === "changeset"}>
        <KnowledgeChangeSetView
          proposals={proposals()}
          history={history()}
          stageWidth={stageWidth()}
          onBack={() => diag.set("back-pressed")}
          onPreviewProposal={async (id) => {
            if (id === "k3-2") {
              const beforeLines = Array.from({ length: 430 }, (_, idx) => `line ${idx + 1} original content`).join("\n");
              const afterLines = Array.from({ length: 430 }, (_, idx) => (idx % 40 === 0 ? `line ${idx + 1} updated content` : `line ${idx + 1} original content`)).join("\n");
              return {
                id,
                proposalHash: "h2",
                title: "Large Preview",
                targetPath: "Wiki/very-long-single-cell-deseq2-differential-expression-template.md",
                diffPreview: "- old\n+ new",
                currentMarkdown: beforeLines,
                proposedMarkdown: afterLines,
              };
            }
            return {
              id,
              proposalHash: "h1",
              title: "Preview",
              targetPath: "Wiki/scvi-batch-correction.md",
              diffPreview: "- old\n+ new",
              currentMarkdown: "# Title\nold line\n",
              proposedMarkdown: "# Title\nnew line\n",
            };
          }}
          onResolveBatch={handleBatch}
          onUndoProposal={handleUndo}
        />
      </If>

      <If when={mode() === "body-zero" || mode() === "body-k3"}>
        <KnowledgeScreenBody
          client={client}
          activeTab="vault"
          onSelectTab={() => undefined}
          pendingCount={5}
          onShowPending={() => diag.set("show-pending")}
          k3Proposals={mode() === "body-zero" ? [] : proposals()}
          knowledgeHistory={history()}
          activeVault={null}
          noVaultBound={false}
          tidyRunning={false}
          onOpenVaultModal={() => undefined}
          onVaultButtonRef={() => undefined}
          onCreateButtonRef={() => undefined}
          onRunTidy={() => undefined}
          activeDoc={null}
          banner={null}
          onBannerChange={() => undefined}
          tidyBanner={null}
          onDismissTidyBanner={() => undefined}
          isWideStage={true}
          effectiveStageWidth={1100}
          treeNodes={[]}
          expandedIds={[]}
          onExpandedChange={() => undefined}
          selectedPath={null}
          searchQuery=""
          searchResults={[]}
          onSearchChange={() => undefined}
          onSelectPath={() => undefined}
          onOpenCreateNote={() => undefined}
          showHidden={false}
          ready={true}
          onShowHiddenChange={() => undefined}
          anchors={new Map()}
          noteContext={null}
          draftContent=""
          editorMode="read"
          loadingDoc={false}
          applyingPatch={false}
          mutatingNote={false}
          onDraftChange={() => undefined}
          onModeChange={() => undefined}
          onResetDraft={() => undefined}
          onApplyPatch={() => undefined}
          modals={<View />}
        />
      </If>
    </View>
  );
}

mount(() => <Harness />);
