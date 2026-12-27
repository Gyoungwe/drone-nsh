import { mount, signal, Text, View } from "nsh";
import type { MemoryProposal } from "../../../../src/client/types";
import type {
  KnowledgeChangeSetProposal,
  KnowledgeProposalHistoryItem,
  KnowledgeUndoResult,
} from "../../../../src/screens/knowledge/KnowledgeChangeSetView";
import { InspectorProposalsPanel } from "../../../../src/screens/shell/InspectorProposalsPanel";

const MEMORY_PROPOSALS: MemoryProposal[] = [
  {
    id: "mem-1",
    sourcePath: "sess-1",
    title: "应该彻底隐藏的记忆提案",
    summary: "这条记忆提案绝不能出现在知识库右栏中",
    suggestedScope: "project",
    status: "pending",
  },
];

const K3_PROPOSALS: KnowledgeChangeSetProposal[] = [
  {
    id: "k3-insp-1",
    proposalHash: "h1",
    title: "空间转录组预处理方法",
    targetPath: "Wiki/spatial-preprocess.md",
    summary: "改写标准化章节",
    kind: "update",
    tier: "K3",
    createdAt: "2026-12-27T10:00:00Z",
    status: "pending",
  },
];

const HISTORY_6: KnowledgeProposalHistoryItem[] = Array.from({ length: 6 }, (_, i) => ({
  id: `h-${i + 1}`,
  title: `沉淀笔记 ${i + 1}`,
  targetPath: `Wiki/note-${i + 1}.md`,
  tier: i === 0 ? "K1" : i === 1 ? "K2" : "K3",
  status: "applied",
  appliedAt: "2026-12-27T09:00:00Z",
  reversible: true,
}));

function Harness() {
  const showK3 = signal(true);
  const diag = signal("idle");

  const handleUndo = async (item: KnowledgeProposalHistoryItem): Promise<KnowledgeUndoResult> => {
    diag.set(`undo:${item.id}`);
    if (item.id === "h-2") {
      return { ok: false, conflict: true, code: "CONFLICT", error: "笔记已被手动修改" };
    }
    return { ok: true };
  };

  return (
    <View testID="w3c-inspector-harness" style={{ flex: 1, padding: 8, gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Text testID="w3c-toggle-k3" onPress={() => showK3.set(!showK3())}>toggle-k3</Text>
        <Text testID="w3c-inspector-diag">{diag()}</Text>
      </View>
      <InspectorProposalsPanel
        memoryProposals={MEMORY_PROPOSALS}
        knowledgeProposals={showK3() ? K3_PROPOSALS : []}
        knowledgeHistory={HISTORY_6}
        onOpenChangeSetView={() => diag.set("open-changeset")}
        onOpenNote={(path) => diag.set(`open-note:${path}`)}
        onUndoKnowledgeProposal={handleUndo}
      />
    </View>
  );
}

mount(() => <Harness />);
