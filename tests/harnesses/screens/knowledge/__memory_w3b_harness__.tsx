import { host, mount, Scroll, signal, Text, View } from "nsh";
import { applyDroneTheme, palette } from "../../../../src/theme";
import {
  CoreProfileSection,
  type CoreProfileItem,
  type CoreProfileUpsertInput,
} from "../../../../src/screens/knowledge/CoreProfileSection";
import {
  MemoryActivityTimeline,
  type MemoryActivityEntry,
  type MemoryArchiveEntry,
  type MemoryUndoResult,
} from "../../../../src/screens/knowledge/MemoryActivityTimeline";
import {
  MemoryConflictInbox,
  type MemoryConflictDecision,
  type MemoryConflictItem,
} from "../../../../src/screens/knowledge/MemoryConflictInbox";
import { V2Button } from "../../../../src/primitives";

const INITIAL_PROFILE: CoreProfileItem[] = [
  {
    id: "cp-1",
    layer: "global",
    category: "plotting",
    text: "科研图表默认使用 Nature 风格配色与 Arial 8pt。",
    locked: true,
    origin: "user_manual",
    updatedAt: "2026-12-27T08:00:00Z",
  },
  {
    id: "cp-2",
    layer: "project",
    projectCwd: "/research/lung-gut",
    category: "compute",
    text: "重算任务默认提交至 10.2.151.153。",
    locked: false,
    origin: "auto_chat",
    updatedAt: "2026-12-27T09:00:00Z",
  },
];

const INITIAL_CONFLICTS: MemoryConflictItem[] = [
  {
    conflictId: "cf-1",
    reason: "touches_locked_rule",
    createdAt: "2026-12-27T10:15:00Z",
    existingId: "cp-1",
    existingTitle: "图表规范",
    existingContent: "科研图表默认使用 Nature 风格配色与 Arial 8pt。",
    existingLocked: true,
    candidateTitle: "临时彩虹配色",
    candidateContent: "热图使用默认彩虹色并放大字号至 12pt。",
  },
];

const INITIAL_ACTIVITIES: MemoryActivityEntry[] = [
  {
    v: 1,
    activityId: "act-sleep-1",
    undoGroupId: "grp-sleep-0300",
    createdAt: "2026-12-27T03:00:00Z",
    layer: "global",
    riskTier: "L1_AUTO",
    origin: "sleep_tidy",
    action: "consolidate",
    summary: "合并 2 条重复算力配置",
    affectedFiles: ["ref_hpc.md"],
    archiveIds: ["arc-1"],
    revisionIds: [11],
    reversible: true,
  },
  {
    v: 1,
    activityId: "act-sleep-2",
    undoGroupId: "grp-sleep-0300",
    createdAt: "2026-12-27T03:00:05Z",
    layer: "global",
    riskTier: "L2_AUTO_ARCHIVE",
    origin: "sleep_tidy",
    action: "archive",
    summary: "归档 1 条过期临时路径",
    affectedFiles: ["tmp_path.md"],
    archiveIds: ["arc-2"],
    revisionIds: [12],
    reversible: true,
  },
  {
    v: 1,
    activityId: "act-conflict-single",
    createdAt: "2026-12-27T10:00:00Z",
    layer: "global",
    riskTier: "L1_AUTO",
    origin: "auto_chat",
    action: "add",
    summary: "自动记住：单细胞质控 mt% < 15",
    affectedFiles: ["qc_mt.md"],
    archiveIds: [],
    revisionIds: [13],
    reversible: true,
  },
  {
    v: 1,
    activityId: "act-manual-single",
    createdAt: "2026-12-27T11:00:00Z",
    layer: "global",
    riskTier: "L1_AUTO",
    origin: "user_manual",
    action: "demote_core",
    summary: "已降级核心画像：算力规则",
    affectedFiles: ["user_demoted_cp.md"],
    archiveIds: ["arc-1"],
    revisionIds: [14],
    reversible: false,
  },
];

const INITIAL_ARCHIVE: MemoryArchiveEntry[] = [
  {
    archiveId: "arc-1",
    originalFile: "ref_hpc_old.md",
    title: "旧集群 SSH 别名",
    originalContent: "旧算力节点使用 ssh old-gpu 提交作业。",
    replacedAt: "2026-12-27T03:00:00Z",
    replacedBy: "ref_hpc.md",
    reason: "consolidated",
    undoGroupId: "grp-sleep-0300",
  },
  {
    archiveId: "arc-yaml",
    originalFile: "feedback_archived_font.md",
    title: "feedback_archived_font.md",
    originalContent: "name: 绘图字号归档规范 description: 旧字号设置 type: feedback --- 科研图表字号改为 8pt，避免过小难以辨认。",
    replacedAt: "2026-12-27T03:05:00Z",
    replacedBy: "plotting.md",
    reason: "superseded",
  },
];

export default function MemoryW3BHarness() {
  applyDroneTheme();
  const fullLocked = Boolean(((host.params ?? {}) as { fullLocked?: boolean }).fullLocked);
  const profile = signal<CoreProfileItem[]>(
    fullLocked ? INITIAL_PROFILE.map((p) => ({ ...p, locked: true })) : INITIAL_PROFILE,
  );
  const maxTotal = fullLocked ? INITIAL_PROFILE.length : 30;
  const conflicts = signal<MemoryConflictItem[]>(INITIAL_CONFLICTS);
  const activities = signal<MemoryActivityEntry[]>(INITIAL_ACTIVITIES);
  const archive = signal<MemoryArchiveEntry[]>(INITIAL_ARCHIVE);
  const eventLog = signal<string[]>([]);

  const pushLog = (entry: string) => eventLog.update((prev) => [...prev, entry]);

  const handleUpsert = (input: CoreProfileUpsertInput) => {
    if (input.id) {
      profile.update((prev) =>
        prev.map((item) =>
          item.id === input.id
            ? { ...item, category: input.category, text: input.text, locked: Boolean(input.locked), layer: input.layer }
            : item,
        ),
      );
      pushLog(`upsert:update:${input.id}:${input.text}:confirm=${String(Boolean(input.confirmLockedOverwrite))}`);
    } else {
      const next: CoreProfileItem = {
        id: `cp-${profile().length + 1}`,
        layer: input.layer,
        projectCwd: input.projectCwd,
        category: input.category,
        text: input.text,
        locked: Boolean(input.locked),
        origin: "user_manual",
        updatedAt: "2026-12-27T12:00:00Z",
      };
      profile.update((prev) => [...prev, next]);
      pushLog(`upsert:create:${next.id}:${input.category}:${String(Boolean(input.locked))}`);
    }
  };

  const handleToggleLock = (id: string, locked: boolean) => {
    profile.update((prev) => prev.map((item) => (item.id === id ? { ...item, locked } : item)));
    pushLog(`lock:${id}:${String(locked)}`);
  };

  const handleDemote = (item: CoreProfileItem) => {
    profile.update((prev) => prev.filter((p) => p.id !== item.id));
    pushLog(`demote:${item.id}`);
  };

  const handleResolveConflict = (conflictId: string, decision: MemoryConflictDecision) => {
    conflicts.update((prev) => prev.filter((c) => c.conflictId !== conflictId));
    pushLog(`resolve:${conflictId}:${decision}`);
  };

  const handleUndoGroup = (undoGroupId: string): MemoryUndoResult => {
    activities.update((prev) =>
      prev.map((a) => (a.undoGroupId === undoGroupId ? { ...a, undoneAt: "2026-12-27T12:10:00Z" } : a)),
    );
    pushLog(`undoGroup:${undoGroupId}`);
    return { undone: true };
  };

  const handleUndoActivity = (activityId: string): MemoryUndoResult => {
    pushLog(`undoActivity:${activityId}`);
    if (activityId === "act-conflict-single") {
      return { conflict: true, message: "CONFLICT: qc_mt.md was manually edited." };
    }
    activities.update((prev) =>
      prev.map((a) => (a.activityId === activityId ? { ...a, undoneAt: "2026-12-27T12:11:00Z" } : a)),
    );
    return { undone: true };
  };

  const handleRestoreArchive = (archiveId: string) => {
    archive.update((prev) => prev.filter((a) => a.archiveId !== archiveId));
    pushLog(`restoreArchive:${archiveId}`);
  };

  return (
    <Scroll style={{ flex: 1, backgroundColor: palette().canvas }} contentStyle={{ padding: 16, gap: 12 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <V2Button testID="harness-clear-conflicts" variant="ghost" size="xs" onPress={() => conflicts.set([])}>
          Clear Conflicts
        </V2Button>
      </View>

      <CoreProfileSection
        items={profile()}
        maxTotal={maxTotal}
        activeProjectCwd="/research/lung-gut"
        activeProjectName="肺肠图谱"
        onUpsert={handleUpsert}
        onToggleLock={handleToggleLock}
        onDemote={handleDemote}
      />

      <MemoryConflictInbox
        conflicts={conflicts()}
        stageWidth={1080}
        onResolve={handleResolveConflict}
      />

      <MemoryActivityTimeline
        activities={activities()}
        archive={archive()}
        onUndoActivity={handleUndoActivity}
        onUndoGroup={handleUndoGroup}
        onRestoreArchive={handleRestoreArchive}
      />

      <Text testID="w3b-event-log">{eventLog().join(" | ")}</Text>
    </Scroll>
  );
}

mount(() => <MemoryW3BHarness />);
