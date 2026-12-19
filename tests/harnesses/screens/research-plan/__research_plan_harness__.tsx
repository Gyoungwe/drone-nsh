import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type {
  DroneClient,
  DroneClientWithResearchPlans,
  DroneEvent,
  ResearchParamCardView,
  ResearchPlanSnapshot,
  ResearchPlanUpdatedEvent,
  ResearchTicketSnapshot,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ParameterCardView } from "../../../../src/screens/research-plan/ResearchPlanCards";
import { ResearchPlanPanel } from "../../../../src/screens/research-plan/ResearchPlanPanel";
import { applyDroneTheme, palette } from "../../../../src/theme";

applyDroneTheme();
setLanguage("zh");

const SHA_A = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const SHA_B = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";
const SHA_C = "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";

function makeHostProtocolPlan(overrides?: Partial<ResearchPlanSnapshot>): ResearchPlanSnapshot {
  return {
    planId: "plan-pbmc-01",
    title: "PBMC scRNA-seq 文献复现计划",
    projectDir: "/lab/pbmc-repro",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetLimit: 200_000,
    rootBudgetUsed: 68_500,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:15:00Z",
    tickets: [
      {
        id: "T1",
        kind: "task",
        status: "done",
        title: "文献抽参（PDF Methods）",
        assigneeBotId: "literature",
        deps: [],
        artifactDigests: [{ path: "runs/t1/params_raw.json", sha256: SHA_A }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: true,
        taintSources: ["paper:pbmc2025.pdf"],
        childSessionId: "child-t1",
        summary: "已提取 min_genes=200, max_mt_pct=10, resolution=0.8",
        updatedAt: "2026-12-16T10:03:00Z",
      },
      {
        id: "T2",
        kind: "task",
        status: "done",
        title: "本地知识库历史基线对照",
        assigneeBotId: "knowledge",
        deps: [],
        artifactDigests: [{ path: "runs/t2/local_baseline.json", sha256: SHA_B }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        childSessionId: "child-t2",
        summary: "本地同批 PBMC 惯例 max_mt_pct=15",
        updatedAt: "2026-12-16T10:03:30Z",
      },
      {
        id: "T3",
        kind: "param_card",
        status: "done",
        title: "CaMeL 参数对比卡",
        assigneeBotId: "main",
        deps: ["T1", "T2"],
        artifactDigests: [{ path: "evidence/frozen-plan.json", sha256: SHA_C }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        childSessionId: "child-t3",
        frozenPlanRef: { planId: "ev-plan-42", planPath: "evidence/ev-plan-42.json", planSha256: SHA_C },
        pendingParamCard: {
          cardId: "card-pbmc-v2",
          studyId: "pbmc-2025",
          parameters: { max_mt_pct: 12 },
          excerptPointers: [{ path: "papers/pbmc2025.pdf", lineStart: 22, lineEnd: 28, page: 14 }],
          conventionDiffs: [
            {
              key: "max_mt_pct",
              paperValue: "10",
              localValue: "15",
              rationale: "结合本批次线粒体分布微调阈值",
            },
          ],
          frozenPlanRef: { planId: "ev-plan-42", planPath: "evidence/ev-plan-42.json", planSha256: SHA_C },
        },
        updatedAt: "2026-12-16T10:06:00Z",
      },
      {
        id: "T4",
        kind: "task",
        status: "invalidated",
        title: "Scanpy 聚类与 DE 复现",
        assigneeBotId: "analysis",
        deps: ["T3"],
        artifactDigests: [{ path: "runs/t4/de_table.tsv", sha256: SHA_B }],
        reworkRound: 1,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        frozenPlanRef: { planId: "ev-plan-42", planPath: "evidence/ev-plan-42.json", planSha256: SHA_C },
        invalidatedBy: "T3",
        retryReason: "参数卡升级至 v2，等待重跑聚类",
        childSessionId: "child-t4",
        updatedAt: "2026-12-16T10:12:00Z",
      },
      {
        id: "T5",
        kind: "blind_review",
        status: "running",
        title: "独立方法学盲审",
        assigneeBotId: "review",
        deps: ["T4"],
        artifactDigests: [{ path: "drafts/SECRET_ARTIFACT_MUST_NOT_LEAK.md", sha256: SHA_A }],
        reworkRound: 0,
        maxReworkRounds: 2,
        blindVisibility: "isolated",
        tainted: false,
        taintSources: [],
        summary: "SECRET_UNREVEALED_REVIEW_DRAFT_MUST_NOT_LEAK",
        retryReason: "SECRET_BLIND_RETRY_REASON_MUST_NOT_LEAK",
        blockerReason: "SECRET_BLIND_BLOCKER_MUST_NOT_LEAK",
        childSessionId: "child-t5-secret",
        updatedAt: "2026-12-16T10:14:00Z",
      },
      {
        id: "T6",
        kind: "blocker",
        status: "blocked",
        title: "第 7 簇双细胞归属争议",
        assigneeBotId: "review",
        deps: ["T4"],
        artifactDigests: [{ path: "runs/t6/cluster7_qc.png", sha256: SHA_A }],
        reworkRound: 2,
        maxReworkRounds: 2,
        blindVisibility: "revealed",
        tainted: false,
        taintSources: [],
        blockerReason: "连续 2 轮质询未收敛，第 3 轮升级交人工拍板",
        childSessionId: "child-t6",
        updatedAt: "2026-12-16T10:15:00Z",
      },
    ],
    ...overrides,
  };
}

function ResearchPlanHarness() {
  const mode = signal<"active" | "legacy" | "isolated-ui" | "unmounted">("active");
  const projectDir = signal("/lab/pbmc-repro");
  const listCount = signal(0);
  const listenerCount = signal(0);
  const listeners = new Set<(event: DroneEvent | ResearchPlanUpdatedEvent) => void>();
  let activePlans: ResearchPlanSnapshot[] = [makeHostProtocolPlan()];
  let deferNextList = false;
  let pendingListResolve: ((plans: ResearchPlanSnapshot[]) => void) | null = null;

  const rawIsolatedCard: ResearchParamCardView = {
    cardId: "card-secret-99",
    studyId: "study-secret-99",
    domain: "domain-secret-99",
    parameters: { secret_param: 42 },
    excerptPointers: [{ path: "papers/secret_paper.pdf", lineStart: 1, lineEnd: 5, page: 9 }],
    conventionDiffs: [
      { key: "secret_param", paperValue: "42", localValue: "10", rationale: "secret_rationale_99" },
    ],
    frozenPlanRef: {
      planId: "ev-secret-99",
      planPath: "evidence/secret.json",
      planSha256: "deadbeef1234567890abcdef1234567890abcdef1234567890abcdef12345678",
    },
  };
  const rawIsolatedParamTicket: ResearchTicketSnapshot = {
    id: "T_ISO_PARAM",
    kind: "param_card",
    status: "running",
    title: "隔离态参数卡标题",
    deps: [],
    artifactDigests: [],
    reworkRound: 0,
    maxReworkRounds: 2,
    blindVisibility: "isolated",
    tainted: false,
    taintSources: [],
    childSessionId: "secret-child-99",
    frozenPlanRef: rawIsolatedCard.frozenPlanRef,
    pendingParamCard: rawIsolatedCard,
    updatedAt: "2026-12-16T10:15:00Z",
  };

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
          status: "completed",
          summary: "已完成扫描与摘要校验",
          startedAt: Date.parse("2026-12-16T10:00:00Z"),
          stepCount: 2,
          childMessages: [],
          readOnly: true,
        }),
        sendToChild: async () => ({ messageId: "m-1" }),
      },
      researchPlans: {
        list: async () => {
          listCount.update((n) => n + 1);
          if (legacy) {
            throw Object.assign(new Error("Unknown RPC method"), { code: "METHOD_NOT_FOUND" });
          }
          if (deferNextList) {
            deferNextList = false;
            return await new Promise<{ plans: ResearchPlanSnapshot[] }>((resolve) => {
              pendingListResolve = (plans) => resolve({ plans });
            });
          }
          return { plans: activePlans };
        },
        get: async (input: string | { planId: string }) => {
          if (legacy) {
            throw Object.assign(new Error("Method not found: researchPlans.get"), { code: "UNSUPPORTED_METHOD" });
          }
          const planId = typeof input === "string" ? input : input.planId;
          return { plan: activePlans.find((p) => p.planId === planId) ?? null };
        },
      },
      events: {
        subscribe: (fn: (event: DroneEvent) => void) => {
          listeners.add(fn as (event: DroneEvent | ResearchPlanUpdatedEvent) => void);
          listenerCount.set(listeners.size);
          return () => {
            listeners.delete(fn as (event: DroneEvent | ResearchPlanUpdatedEvent) => void);
            listenerCount.set(listeners.size);
          };
        },
      },
    }) as unknown as DroneClientWithResearchPlans as DroneClient;

  const activeClient = makeClient(false);
  const legacyClient = makeClient(true);

  return (
    <View style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Text testID="harness-list-count" style={{ fontSize: 11, color: palette().inkMuted }}>
          {`listCalls:${listCount()} listeners:${listenerCount()}`}
        </Text>
        <Button
          testID="harness-emit-delta"
          onPress={() =>
            emit({
              type: "researchPlan.updated",
              planId: "plan-pbmc-01",
              plan: makeHostProtocolPlan({
                storageBackend: "jsonl",
                title: "PBMC scRNA-seq 文献复现计划 · 第二版",
                rootBudgetUsed: 120_000,
                updatedAt: "2026-12-16T10:20:00Z",
              }),
            })
          }
        >
          <Text>EmitDelta</Text>
        </Button>
        <Button
          testID="harness-emit-stale"
          onPress={() =>
            emit({
              type: "researchPlan.updated",
              planId: "plan-pbmc-01",
              plan: makeHostProtocolPlan({
                storageBackend: "sqlite",
                title: "STALE_DELTA_MUST_NOT_SHOW",
                rootBudgetUsed: 11_000,
                updatedAt: "2026-12-16T10:05:00Z",
              }),
            })
          }
        >
          <Text>EmitStale</Text>
        </Button>
        <Button
          testID="harness-reconnect"
          onPress={() => {
            activePlans = [
              makeHostProtocolPlan({
                title: "PBMC scRNA-seq 文献复现计划 · 第三版",
                rootBudgetUsed: 150_000,
                updatedAt: "2026-12-16T10:25:00Z",
              }),
            ];
            emit({ type: "connection_state", state: "disconnected" });
            emit({ type: "connection_state", state: "connected" });
          }}
        >
          <Text>Reconnect</Text>
        </Button>
        <Button
          testID="harness-switch-project-deferred"
          onPress={() => {
            deferNextList = true;
            projectDir.set("/lab/beta");
          }}
        >
          <Text>SwitchProjectDeferred</Text>
        </Button>
        <Button
          testID="harness-emit-inflight-pushes"
          onPress={() => {
            emit({
              type: "researchPlan.updated",
              planId: "plan-pbmc-01",
              plan: makeHostProtocolPlan({
                planId: "plan-pbmc-01",
                projectDir: "/lab/pbmc-repro",
                title: "OLD_PROJECT_MUST_NOT_LEAK",
                updatedAt: "2026-12-16T10:30:00Z",
              }),
            });
            emit({
              type: "researchPlan.updated",
              planId: "plan-beta-1",
              plan: makeHostProtocolPlan({
                planId: "plan-beta-1",
                projectDir: "/lab/beta",
                title: "Beta Primary Plan",
                rootBudgetUsed: 90_000,
                updatedAt: "2026-12-16T10:20:00Z",
              }),
            });
            emit({
              type: "researchPlan.updated",
              planId: "plan-beta-live",
              plan: makeHostProtocolPlan({
                planId: "plan-beta-live",
                projectDir: "/lab/beta",
                title: "Beta Live Push Plan",
                rootBudgetUsed: 45_000,
                updatedAt: "2026-12-16T10:21:00Z",
              }),
            });
          }}
        >
          <Text>EmitInFlightPushes</Text>
        </Button>
        <Button
          testID="harness-resolve-deferred-list"
          onPress={() => {
            const resolve = pendingListResolve;
            pendingListResolve = null;
            resolve?.([
              makeHostProtocolPlan({
                planId: "plan-beta-1",
                projectDir: "/lab/beta",
                title: "STALE_LIST_MUST_NOT_SHOW",
                rootBudgetUsed: 30_000,
                updatedAt: "2026-12-16T10:15:00Z",
              }),
            ]);
          }}
        >
          <Text>ResolveDeferredList</Text>
        </Button>
        <Button testID="harness-show-isolated-param-card" onPress={() => mode.set("isolated-ui")}>
          <Text>IsolatedParamCard</Text>
        </Button>
        <Button testID="harness-switch-legacy" onPress={() => mode.set("legacy")}>
          <Text>LegacyHost</Text>
        </Button>
        <Button testID="harness-unmount" onPress={() => mode.set("unmounted")}>
          <Text>Unmount</Text>
        </Button>
      </View>

      <If when={mode() === "active"}>
        <ResearchPlanPanel client={activeClient} projectDir={projectDir()} />
      </If>
      <If when={mode() === "isolated-ui"}>
        <ParameterCardView
          ticket={rawIsolatedParamTicket}
          card={rawIsolatedCard}
          onOpenChildSession={() => {}}
        />
      </If>
      <If when={mode() === "legacy"}>
        <ResearchPlanPanel client={legacyClient} projectDir="/lab/pbmc-repro" />
      </If>
    </View>
  );
}

mount(ResearchPlanHarness);
export default ResearchPlanHarness;
