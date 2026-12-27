import { host, mount, signal, Text, View } from "nsh";
import type { MemoryActivityEntry, MemoryConflictItem } from "../../../../src/client/memory-lifecycle-client";
import type { KnowledgeProposal } from "../../../../src/client/types";
import { setLanguage } from "../../../../src/i18n";
import { InspectorLinksTab } from "../../../../src/screens/shell/InspectorLinksTab";
import { applyDroneTheme, palette } from "../../../../src/theme";

function makeAct(idx: number): MemoryActivityEntry {
  return {
    v: 1, activityId: `auto-${idx}`, createdAt: "2026-12-27T10:00:00Z", layer: "project",
    riskTier: "L1_AUTO", origin: "auto_chat", action: "add", summary: `自动记住规则 ${idx}`,
    affectedFiles: [`f${idx}.md`], archiveIds: [], revisionIds: [idx], reversible: true,
  };
}

export default function InspectorMemoryLifecycleHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const params = (host.params ?? {}) as { hasConflicts?: boolean; undoConflict?: boolean; blankLongConflict?: boolean };
  const hasConflicts = Boolean(params.hasConflicts);
  const undoConflict = Boolean(params.undoConflict);
  const blankLongConflict = Boolean(params.blankLongConflict);
  const log = signal<string[]>([]);
  const conflicts = signal<MemoryConflictItem[]>(
    blankLongConflict
      ? [{
          conflictId: "cf-blank-long", scope: "global",
          createdAt: "2026-12-27T10:00:00Z", existingTitle: "   ",
          existingText: "差异表达铁律：单细胞差异分析按生物学重复做 pseudobulk，不可把单个细胞当独立重复 https://example.org/unbroken_token_1234567890",
          existingLocked: true, candidateTitle: undefined,
          candidateText: "改用单细胞 Wilcoxon 检验并忽略生物学重复分组 https://example.org/another_unbroken_token_abcdefghij",
          reason: "touches_locked_rule",
        }]
      : hasConflicts
      ? [{
          conflictId: "cf-locked-1", scope: "global",
          createdAt: "2026-12-27T10:00:00Z", existingTitle: "绘图字体", existingText: "图注一律 Arial 8pt",
          existingLocked: true, candidateTitle: "绘图字体", candidateText: "改用 Times 10pt",
          reason: "touches_locked_rule",
        }]
      : [],
  );
  const activities = signal<MemoryActivityEntry[]>([makeAct(1), makeAct(2), makeAct(3), makeAct(4)]);
  const knowledgeProposals: KnowledgeProposal[] = [{
    id: "kp-hidden", proposalHash: "h1", kind: "update", targetPath: "Wiki/a.md",
    title: "不应在右栏出现", summary: "应迁出至知识库主屏", status: "pending", createdAt: "2026-12-27T00:00:00Z",
  }];

  return (
    <View testID="inspector-lifecycle-harness" style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
      <InspectorLinksTab
        sessionId="sess-1"
        activeProjectCwd="/research/proj"
        memoryConflicts={conflicts()}
        recentActivities={activities()}
        knowledgeProposals={knowledgeProposals}
        linkedNotes={[{ id: "n1", path: "Wiki/n1.md", title: "实验设计笔记" }]}
        onResolveMemoryConflict={(id, decision) => {
          log.update((l) => [...l, `resolve:${id}:${decision}`]);
          conflicts.update((list) => list.filter((c) => c.conflictId !== id));
          return Promise.resolve(true);
        }}
        onToggleMemoryLock={(id, locked) => {
          log.update((l) => [...l, `lock:${id}:${locked}`]);
          activities.update((list) => list.map((a) => (a.activityId === id ? { ...a, locked } : a)));
          return Promise.resolve(true);
        }}
        onUndoMemoryActivity={(id) => {
          log.update((l) => [...l, `undo:${id}`]);
          if (undoConflict) return Promise.resolve({ ok: false, conflict: true, error: "CONFLICT: 记录已被手动修改，无法自动撤销" });
          activities.update((list) => list.map((a) => (a.activityId === id ? { ...a, undoneAt: "2026-12-27T10:05:00Z" } : a)));
          return Promise.resolve(true);
        }}
      />
      <Text testID="inspector-lifecycle-log">{log().join("|")}</Text>
    </View>
  );
}

mount(() => <InspectorMemoryLifecycleHarness />);
