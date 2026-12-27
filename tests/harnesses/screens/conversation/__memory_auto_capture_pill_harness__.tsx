import { host, mount, signal, Text, View } from "nsh";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../../../src/client/memory-lifecycle-client";
import { setLanguage } from "../../../../src/i18n";
import { TurnProposals } from "../../../../src/screens/conversation/TurnProposals";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

function makeActivity(id: string, summary: string, extra?: Partial<MemoryActivityEntry>): MemoryActivityEntry {
  return {
    v: 1, activityId: id, createdAt: "2026-12-27T10:00:00Z", layer: "project",
    riskTier: "L1_AUTO", origin: "auto_chat", action: "add", summary,
    affectedFiles: [`${id}.md`], archiveIds: [], revisionIds: [1], reversible: true,
    ...extra,
  };
}

export default function MemoryAutoCapturePillHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const mode = ((host.params ?? {}) as { mode?: string }).mode ?? "single-l1";
  const log = signal<string[]>([]);
  const client = createMockFixtureDriver();

  const activities: MemoryActivityEntry[] =
    mode === "single-l1"
      ? [makeActivity("act-1", "干实验默认跑 10.2.151.153")]
      : mode === "single-l2"
        ? [makeActivity("act-2", "图表字体默认 Arial 8pt", { riskTier: "L2_AUTO_ARCHIVE", action: "supersede" })]
        : mode === "single-locked"
          ? [makeActivity("act-locked", "已锁铁律测试", { locked: true })]
        : mode === "multi"
          ? [
              makeActivity("act-m1", "默认使用 Nature 配色", { undoGroupId: "grp-1" }),
              makeActivity("act-m2", "算力优先提交至 hpc-gpu", { undoGroupId: "grp-1" }),
            ]
          : mode === "multi-ungrouped"
            ? [
                makeActivity("act-u1", "无分组偏好 1"),
                makeActivity("act-u2", "无分组偏好 2"),
              ]
          : mode === "conflict"
            ? [makeActivity("act-c1", "测试冲突条目")]
            : mode === "mixed-with-k3"
              ? [makeActivity("act-mix1", "热图默认采用柔和暖色调")]
              : [];

  const knowledgeActivities: KnowledgeActivityEvent[] =
    mode === "knowledge" || mode === "mixed-with-k3"
      ? [
          { type: "knowledge_activity", action: "k1_created", id: "kp-k1", proposalId: "kp-k1", relPath: "Wiki/volcano.md", title: "Nature 火山图绘制规范", tier: "K1", afterHash: "h1", summary: "新建笔记" },
          { type: "knowledge_activity", action: "k2_appended", id: "kp-k2", proposalId: "kp-k2", relPath: "Wiki/deseq2.md", title: "DESeq2 批次校正", tier: "K2", afterHash: "h2", summary: "追加 2 条双链" },
        ]
      : [];

  return (
    <View testID="pill-harness" style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
      <TurnProposals
        client={client}
        session="sess-pill"
        cwd="/research/proj"
        memoryActivities={activities}
        knowledgeActivities={knowledgeActivities}
        pendingK3Count={mode === "k3" || mode === "mixed-with-k3" ? 2 : 0}
        fadeOutMs={250}
        onToggleMemoryLock={(id, locked) => { log.update((l) => [...l, `lock:${id}:${locked}`]); }}
        onUndoMemoryActivity={(id, group) => {
          log.update((l) => [...l, `undoMem:${id}:${group ?? ""}`]);
          if (mode === "conflict") return { ok: false, conflict: true };
          return { ok: true };
        }}
        onOpenKnowledgeNote={(relPath) => { log.update((l) => [...l, `openNote:${relPath}`]); }}
        onUndoKnowledgeActivity={(id, hash) => {
          log.update((l) => [...l, `undoKnow:${id}:${hash ?? ""}`]);
          return { ok: true };
        }}
        onReviewK3Changes={() => { log.update((l) => [...l, "reviewK3"]); }}
      />
      <Text testID="pill-harness-log">{log().join("|")}</Text>
    </View>
  );
}

mount(() => <MemoryAutoCapturePillHarness />);
