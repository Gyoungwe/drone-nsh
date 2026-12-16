import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  DroneClientWithResearchPlans,
  DroneEvent,
  ResearchPlanSnapshot,
  ResearchPlanUpdatedEvent,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ResearchPlanPanel } from "../../../../src/screens/research-plan/ResearchPlanPanel";
import { applyDroneTheme, palette } from "../../../../src/theme";

applyDroneTheme();
setLanguage("zh");

const SHA_A = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const SHA_B = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";
const SHA_C = "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";

function makeSamplePlan(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "plan-pbmc-01",
    swarmId: "swarm-pbmc-01",
    title: "PBMC scRNA-seq 文献复现计划",
    projectDir: "/lab/pbmc-repro",
    planHash: SHA_A,
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 200_000,
    rootBudgetUsed: 68_500,
    revision: 3,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:15:00Z",
    tickets: [
      {
        ticketId: "T1",
        planId: "plan-pbmc-01",
        kind: "task",
        status: "done",
        title: "文献抽参（PDF Methods）",
        botId: "literature",
        deps: [],
        artifactDigests: [{ path: "runs/t1/params_raw.json", sha256: SHA_A }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: true,
        taintSources: ["paper:pbmc2025.pdf"],
        childSessionId: "child-t1",
        summary: "已提取 min_genes=200, max_mt_pct=10, resolution=0.8",
        createdAt: "2026-12-16T10:00:00Z",
        updatedAt: "2026-12-16T10:03:00Z",
      },
      {
        ticketId: "T2",
        planId: "plan-pbmc-01",
        kind: "task",
        status: "done",
        title: "本地知识库历史基线对照",
        botId: "knowledge",
        deps: [],
        artifactDigests: [{ path: "runs/t2/local_baseline.json", sha256: SHA_B }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        childSessionId: "child-t2",
        summary: "本地同批 PBMC 惯例 max_mt_pct=15",
        createdAt: "2026-12-16T10:00:00Z",
        updatedAt: "2026-12-16T10:03:30Z",
      },
      {
        ticketId: "T3",
        planId: "plan-pbmc-01",
        kind: "param_card",
        status: "done",
        title: "CaMeL 参数对比卡",
        botId: "main",
        deps: ["T1", "T2"],
        artifactDigests: [{ path: "evidence/frozen-plan.json", sha256: SHA_C }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        childSessionId: "child-t3",
        frozenPlanRef: { planId: "ev-plan-42", planSha256: SHA_C, cardId: "card-pbmc-v2", tainted: false },
        pendingParamCard: {
          cardId: "card-pbmc-v2",
          studyId: "pbmc-2025",
          domain: "scrna",
          frozenPlanId: "ev-plan-42",
          frozenPlanSha256: SHA_C,
          parameters: [
            {
              name: "max_mt_pct",
              paperValue: 10,
              localConventionValue: 15,
              selectedValue: 12,
              diffReasonCode: "qc_adjustment",
              diffRationale: "结合本批次线粒体分布微调阈值",
              excerpt: { sourcePath: "papers/pbmc2025.pdf", page: 14, lineStart: 22, lineEnd: 28 },
            },
          ],
        },
        createdAt: "2026-12-16T10:04:00Z",
        updatedAt: "2026-12-16T10:06:00Z",
      },
      {
        ticketId: "T4",
        planId: "plan-pbmc-01",
        kind: "task",
        status: "invalidated",
        title: "Scanpy 聚类与 DE 复现",
        botId: "analysis",
        deps: ["T3"],
        artifactDigests: [{ path: "runs/t4/de_table.tsv", sha256: SHA_B }],
        reworkRound: 1,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        frozenPlanRef: { planId: "ev-plan-42", planSha256: SHA_C, cardId: "card-pbmc-v2", tainted: false },
        invalidatedBy: "T3",
        retryReason: "参数卡升级至 v2，等待重跑聚类",
        childSessionId: "child-t4",
        createdAt: "2026-12-16T10:06:30Z",
        updatedAt: "2026-12-16T10:12:00Z",
      },
      {
        ticketId: "T5",
        planId: "plan-pbmc-01",
        kind: "blind_review",
        status: "running",
        title: "独立方法学盲审",
        botId: "review",
        deps: ["T4"],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "isolated",
        tainted: false,
        summary: "SECRET_UNREVEALED_REVIEW_DRAFT_MUST_NOT_LEAK",
        childSessionId: "child-t5",
        createdAt: "2026-12-16T10:12:30Z",
        updatedAt: "2026-12-16T10:14:00Z",
      },
      {
        ticketId: "T6",
        planId: "plan-pbmc-01",
        kind: "blocker",
        status: "blocked",
        title: "第 7 簇双细胞归属争议",
        botId: "review",
        deps: ["T4"],
        artifactDigests: [{ path: "runs/t6/cluster7_qc.png", sha256: SHA_A }],
        reworkRound: 2,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        blockerReason: "连续 2 轮质询未收敛，第 3 轮升级交人工拍板",
        childSessionId: "child-t6",
        createdAt: "2026-12-16T10:13:00Z",
        updatedAt: "2026-12-16T10:15:00Z",
      },
    ],
    ...overrides,
  };
}

function ResearchPlanHarness() {
  const mode = signal<"active" | "legacy">("active");
  const listCount = signal(0);
  const listeners = new Set<(event: DroneEvent | ResearchPlanUpdatedEvent) => void>();
  let activePlans: ResearchPlanSnapshot[] = [makeSamplePlan()];

  const emit = (event: DroneEvent | ResearchPlanUpdatedEvent) => {
    for (const fn of [...listeners]) fn(event);
  };

  const makeClient = (legacy: boolean): DroneClient =>
    ({
      driverKind: "rust-pipe",
      connect: async () => {},
      disconnect: () => {},
      sessions: {
        getChild: async (childSessionId: string) => ({
          id: `handoff-${childSessionId}`,
          childSessionId,
          botId: "beetle",
          title: `子会话 ${childSessionId}`,
          status: "done",
          summary: "已完成扫描与摘要校验",
          startedAt: "2026-12-16T10:00:00Z",
          childMessages: [],
          readOnly: true,
        }),
        sendToChild: async () => ({ messageId: "m-1" }),
      },
      researchPlans: {
        listResearchPlans: async () => {
          listCount.update((n) => n + 1);
          if (legacy) {
            throw Object.assign(new Error("Method not found: researchPlans.list"), { code: "-32601" });
          }
          return activePlans;
        },
        getResearchPlan: async (planId: string) => {
          if (legacy) {
            throw Object.assign(new Error("Method not found: researchPlans.get"), { code: "UNSUPPORTED_METHOD" });
          }
          return activePlans.find((p) => p.planId === planId) ?? null;
        },
      },
      events: {
        subscribe: (fn: (event: DroneEvent) => void) => {
          listeners.add(fn as (event: DroneEvent | ResearchPlanUpdatedEvent) => void);
          return () => listeners.delete(fn as (event: DroneEvent | ResearchPlanUpdatedEvent) => void);
        },
      },
    }) as unknown as DroneClientWithResearchPlans as DroneClient;

  const activeClient = makeClient(false);
  const legacyClient = makeClient(true);

  return (
    <View style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Text testID="harness-list-count" style={{ fontSize: 11, color: palette().inkMuted }}>
          {`listCalls:${listCount()}`}
        </Text>
        <Button
          testID="harness-emit-delta"
          onPress={() =>
            emit({
              type: "researchPlan.updated",
              revision: 4,
              plan: makeSamplePlan({ revision: 4, storageBackend: "jsonl", rootBudgetUsed: 120_000 }),
            })
          }
        >
          <Text>EmitDelta</Text>
        </Button>
        <Button
          testID="harness-reconnect"
          onPress={() => {
            activePlans = [makeSamplePlan({ revision: 5, rootBudgetUsed: 150_000 })];
            emit({ type: "connection_state", state: "disconnected" });
            emit({ type: "connection_state", state: "connected" });
          }}
        >
          <Text>Reconnect</Text>
        </Button>
        <Button testID="harness-switch-legacy" onPress={() => mode.set("legacy")}>
          <Text>LegacyHost</Text>
        </Button>
      </View>

      <If when={mode() === "active"}>
        <ResearchPlanPanel client={activeClient} projectDir="/lab/pbmc-repro" />
      </If>
      <If when={mode() === "legacy"}>
        <ResearchPlanPanel client={legacyClient} projectDir="/lab/pbmc-repro" />
      </If>
    </View>
  );
}

mount(ResearchPlanHarness);
export default ResearchPlanHarness;
