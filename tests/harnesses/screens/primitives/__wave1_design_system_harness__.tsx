import { host, mount, Text, View } from "nsh";
import { ArtifactPreviewHeaderBar } from "../../../../src/app/ArtifactPreviewHeaderBar";
import type { AskRequest, ResearchPlanSnapshot, ResearchTicketSnapshot } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { CardFrame, EditorialModal, PressableRow, V2Button } from "../../../../src/primitives";
import { InlineAskCard } from "../../../../src/screens/conversation/InlineAskCard";
import { ResearchPlanOverviewSection } from "../../../../src/screens/research-plan/ResearchPlanOverviewSection";
import { applyDroneTheme, palette, setDroneThemePreset, setPaletteOverrideForTests } from "../../../../src/theme";
import { TRUE_DARK_HARNESS_PALETTE } from "../../shared/dark-palette";

function makeDoneTicket(id: string, title: string): ResearchTicketSnapshot {
  return {
    id,
    title,
    kind: "task",
    status: "done",
    deps: [],
    artifactDigests: [],
    reworkRound: 0,
    maxReworkRounds: 2,
    blindVisibility: "revealed",
    tainted: false,
    taintSources: [],
    updatedAt: "2026-12-25T00:00:00Z",
  };
}

const COMPLETED_TICKETS: readonly ResearchTicketSnapshot[] = [
  makeDoneTicket("T1", "步骤 1：样本质控与批次核查"),
  makeDoneTicket("T2", "步骤 2：差异表达与通路富集汇总"),
];

const COMPLETED_PLAN: ResearchPlanSnapshot = {
  planId: "plan-done-1",
  title: "差异表达双工单只读核验",
  status: "completed",
  createdAt: "2026-12-25T00:00:00Z",
  updatedAt: "2026-12-25T00:00:00Z",
  storageBackend: "sqlite",
  rootBudgetUsed: 2,
  rootBudgetLimit: 8,
  tickets: [...COMPLETED_TICKETS],
  members: [],
  boardPosts: [
    {
      seq: 1,
      authorId: "coordinator",
      targetIds: [],
      kind: "brief",
      text: "BUILT-IN PLAYBOOK TEMPLATE: Do not overwrite the user plan title with this long prompt.",
      createdAt: "2026-12-25T00:00:00Z",
    },
  ],
};

const DUPLICATED_ASK: AskRequest = {
  requestId: "ask-dup-1",
  sessionId: "sess-1",
  title: "是否继续执行只读双工单并汇总报告？",
  questions: [
    {
      id: "q1",
      prompt: "  是否继续执行只读双工单并汇总报告？ ",
      options: ["继续执行（推荐）", "暂缓并修改计划"],
      multiSelect: false,
    },
  ],
};

const DISTINCT_ASK: AskRequest = {
  ...DUPLICATED_ASK,
  requestId: "ask-distinct-1",
  title: "执行前参数确认",
};

interface Wave1HarnessParams {
  readonly mode?: "swarm_done" | "swarm_empty" | "swarm_failed" | "ask_dup" | "ask_distinct" | "ghost_icons";
  readonly theme?: "light" | "dark";
}

const params = (host.params as unknown as Wave1HarnessParams | undefined) ?? { mode: "swarm_done", theme: "light" };
setLanguage("zh");
applyDroneTheme();
if (params.theme === "dark") {
  setPaletteOverrideForTests(TRUE_DARK_HARNESS_PALETTE);
} else {
  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster");
}

const mode = params.mode ?? "swarm_done";

if (mode === "ask_dup" || mode === "ask_distinct") {
  const req = mode === "ask_dup" ? DUPLICATED_ASK : DISTINCT_ASK;
  mount(() => (
    <View style={{ flex: 1, backgroundColor: palette().shellBackdrop, padding: 24 }}>
      <EditorialModal
        open={true}
        testID="review-dialog"
        backdropTestID="review-backdrop"
        title="待确认问题"
        badgeText="第 1/1 条"
        size="lg"
        animation="none"
        onClose={() => {}}
      >
        <InlineAskCard request={req} onSubmit={() => {}} />
      </EditorialModal>
    </View>
  ));
} else if (mode === "ghost_icons") {
  mount(() => (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 24, gap: 16 }}>
      <CardFrame title="Ghost 次级操作 × 矢量图标 × PressableRow" density="compact">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <V2Button testID="ghost-rename" variant="ghost" size="sm" icon="pencil" onPress={() => {}}>重命名</V2Button>
          <V2Button testID="ghost-migrate" variant="ghost" size="sm" icon="folder-open" onPress={() => {}}>迁移目录</V2Button>
          <V2Button testID="ghost-archive" variant="ghost" size="sm" icon="archive" onPress={() => {}}>归档</V2Button>
          <V2Button testID="ghost-release" variant="ghost" size="sm" icon="external-link" onPress={() => {}}>查看发布说明</V2Button>
          <V2Button testID="ghost-uninstall" variant="ghost" size="sm" icon="trash-2" onPress={() => {}}>卸载模型</V2Button>
          <V2Button testID="ghost-expand" variant="ghost" size="sm" icon="chevrons-up-down" onPress={() => {}}>展开全部</V2Button>
        </View>
        <PressableRow
          testID="demo-pressable-row"
          accessibilityLabel="Demo row action"
          onPress={() => {}}
          style={{ paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: palette().border }}
        >
          <Text style={{ fontSize: 13, color: palette().ink }}>PressableRow 行级热区原语</Text>
        </PressableRow>
      </CardFrame>

      <CardFrame title="右栏图片预览路径条（含无障碍标签）" density="compact">
        <ArtifactPreviewHeaderBar
          path="/Users/gaoyangwei/Documents/drone-nsh-test/fig_t1.png"
          formatLabel="PNG"
          isImage={true}
          dimensions={{ width: 600, height: 480 }}
        />
      </CardFrame>
    </View>
  ));
} else if (mode === "swarm_empty") {
  const emptyPlan: ResearchPlanSnapshot = {
    ...COMPLETED_PLAN,
    planId: "plan-empty-1",
    status: "active",
    tickets: [],
  };
  mount(() => (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 20 }}>
      <ResearchPlanOverviewSection
        plan={emptyPlan}
        tickets={[]}
        members={[]}
        onOpenChildSession={() => {}}
      />
    </View>
  ));
} else if (mode === "swarm_failed") {
  const failedTickets: readonly ResearchTicketSnapshot[] = [
    { ...makeDoneTicket("T1", "步骤 1：样本质控失败"), status: "failed", blockerReason: "缺少测序目录" },
    { ...makeDoneTicket("T2", "步骤 2：等待参数确认"), status: "blocked", blockerReason: "需确认参考基因组" },
  ];
  const failedPlan: ResearchPlanSnapshot = {
    ...COMPLETED_PLAN,
    planId: "plan-failed-1",
    status: "failed",
    tickets: [...failedTickets],
  };
  mount(() => (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 20 }}>
      <ResearchPlanOverviewSection
        plan={failedPlan}
        tickets={failedTickets}
        members={[]}
        onOpenChildSession={() => {}}
      />
    </View>
  ));
} else {
  mount(() => (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 20 }}>
      <ResearchPlanOverviewSection
        plan={COMPLETED_PLAN}
        tickets={COMPLETED_TICKETS}
        members={[]}
        onOpenChildSession={() => {}}
      />
    </View>
  ));
}
