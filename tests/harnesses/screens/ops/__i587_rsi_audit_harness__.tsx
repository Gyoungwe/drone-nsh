import { host, mount, signal, Text, View } from "nsh";
import type {
  DroneClient,
  DroneEvent,
  RsiAuditReport,
  RsiProposalCard,
  ScheduleEntry,
  ScheduleTemplate,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ToastHost } from "../../../../src/primitives/ToastHost";
import { SquadronScheduleScreen } from "../../../../src/screens/ops/SquadronScheduleScreen";
import { palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";
import { applyHarnessTheme } from "../../shared/dark-palette";

function buildRichReport(runId: string): RsiAuditReport {
  const proposals: RsiProposalCard[] = [
    {
      schema: "rsi-proposal-card/1",
      id: "prop-harness-1",
      kind: "harness_patch",
      title: "补充 DESeq2 / Scanpy 域别名以降低短问句误派",
      benefit: "将生信差异分析短问句路由准确率从 86% 提升至 98%，且 0 退化。",
      status: "pending",
      checkedByDefault: false,
      evidence: [
        { sessionId: "sess-bio-42", turnIndex: 3, toolName: "bot-dispatch.v1", errorSignature: "misrouted-short-prompt" },
      ],
      regressionGate: {
        status: "passed",
        baselinePassed: 48,
        baselineTotal: 48,
        candidatePassed: 50,
        candidateTotal: 50,
        regressions: 0,
        regressedCaseIds: [],
        newFixes: 2,
        fixedCaseIds: ["case-deseq2-short-1", "case-scanpy-qc-2"],
        promptCharDelta: 124,
        maxAliasesInDomain: 12,
        requiresLayaEval: false,
        layaOnline: true,
        evaluatedAt: "2026-12-23T21:01:00Z",
        durationMs: 240,
        reasons: [],
      },
      harnessPatch: {
        scope: "global",
        baseHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        patch: { domainAliases: { analysis: ["deseq2", "scanpy"] } },
        unifiedDiff: [
          "--- a/harness/override.json",
          "+++ b/harness/override.json",
          "@@ -4,2 +4,4 @@",
          "   \"analysis\": [",
          "+    \"deseq2\",",
          "+    \"scanpy\"",
          "   ]",
        ].join("\n"),
      },
    },
    {
      schema: "rsi-proposal-card/1",
      id: "prop-skill-2",
      kind: "skill_draft",
      title: "生信差异表达质控自检 Skill 草案（deseq2-qc-check）",
      benefit: "沉淀已复现通过的批次效应与离群样本核验流程，避免重复写脚本报错。",
      status: "pending",
      checkedByDefault: false,
      evidence: [{ sessionId: "sess-bio-51", toolName: "python_exec" }],
      skillDraft: {
        slug: "deseq2-qc-check",
        description: "Verify sample metadata alignment and dispersion diagnostics before running DESeq2.",
        content: "# DESeq2 QC Check\n1. Check colData rownames match count matrix columns.\n2. Inspect PCA and Cook's distance.",
        expectedSha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        targetLayer: "project",
        staticChecksPassed: true,
        replayVerified: true,
        reviewVerdict: "pass",
      },
    },
    {
      schema: "rsi-proposal-card/1",
      id: "prop-laya-3",
      kind: "laya_regression",
      title: "追加 2 条人工纠偏样本至 Laya 回归基准集",
      benefit: "固化本周人工标注的 2 条短问句边界，防止未来版本出现路由遗忘。",
      status: "pending",
      checkedByDefault: false,
      evidence: [{ sessionId: "sess-bio-63", turnIndex: 1 }],
      layaRegression: {
        cases: [
          {
            id: "laya-case-01",
            question: "bot-dispatch.v1",
            input: { prompt: "解释一下这个 p 值" },
            expected: { route: "none" },
          },
          {
            id: "laya-case-02",
            question: "recall-gate.v1",
            input: { prompt: "继续" },
            expected: { recall: false },
          },
        ],
      },
    },
    {
      schema: "rsi-proposal-card/1",
      id: "prop-overflow-4",
      kind: "laya_regression",
      title: "第 4 条超额提案（前端必须截断最多显示 3 条）",
      benefit: "验证严格 3 张上限。",
      status: "pending",
      checkedByDefault: false,
      evidence: [],
    },
  ];

  return {
    version: 1,
    runId,
    createdAt: "2026-12-23T21:02:00Z",
    status: "completed",
    summaryMarkdown:
      "本周共巡检 18 个活跃科研会话，识别出 3 类高频摩擦：短问句偶发误派、DESeq2 样本列对齐报错、以及 1 次长上下文截断返工。已生成 3 条通过 0 退化门禁的高杠杆建议供审阅。",
    health: {
      windowDays: 7,
      scannedSessions: 18,
      totalSessionsInWindow: 18,
      toolFailureRate: 0.04,
      topFailingTools: [{ name: "python_exec", failures: 3, calls: 42 }],
      routingHitRate: 0.94,
      manualOverrides: 2,
      compactionReworks: 1,
      totalTokens: 285_000,
      tokenSpikeSessions: 1,
      auditTokensUsed: 14_200,
      auditDurationMs: 38_000,
    },
    proposals,
    blockedCandidates: [
      {
        id: "blk-1",
        kind: "harness_patch",
        title: "激进放宽 literature 域关键词触发阈值",
        gateStatus: "blocked",
        reasons: ["导致 1 条短问句负例退化（regressions = 1）"],
        regressedCaseIds: ["core-short-neg-04"],
      },
    ],
    memoryGroom: {
      supported: true,
      totalCount: 4,
      mergeCount: 2,
      supersedeCount: 1,
      compressCount: 1,
    },
  };
}

function buildEmptyWeekReport(runId: string): RsiAuditReport {
  return {
    version: 1,
    runId,
    createdAt: "2026-12-16T21:00:02Z",
    status: "skipped",
    skipReason: "近 7 天无新增会话与人工纠偏，已触发空周短路（0 Token 消耗）。",
    summaryMarkdown: "本周无新增科研会话，跳过模型研判。",
    health: {
      windowDays: 7,
      scannedSessions: 0,
      totalSessionsInWindow: 0,
      toolFailureRate: null,
      topFailingTools: [],
      routingHitRate: null,
      manualOverrides: 0,
      compactionReworks: 0,
      totalTokens: 0,
      tokenSpikeSessions: 0,
      auditTokensUsed: 0,
      auditDurationMs: 120,
    },
    proposals: [],
    blockedCandidates: [],
    memoryGroom: {
      supported: true,
      totalCount: 0,
      mergeCount: 0,
      supersedeCount: 0,
      compressCount: 0,
    },
  };
}

function buildMissingHashReport(runId: string): RsiAuditReport {
  const base = buildRichReport(runId);
  return {
    ...base,
    proposals: [
      {
        ...base.proposals[0]!,
        id: "prop-harness-nohash",
        harnessPatch: { ...base.proposals[0]!.harnessPatch!, baseHash: "   " },
      },
      {
        ...base.proposals[1]!,
        id: "prop-skill-nohash",
        skillDraft: { ...base.proposals[1]!.skillDraft!, expectedSha256: "" },
      },
    ],
  };
}

export function I587RsiAuditHarness() {
  applyHarnessTheme("light");
  setLanguage("zh");

  const baseClient = createMockFixtureDriver();
  const listeners = new Set<(event: DroneEvent) => void>();
  const origSubscribe = baseClient.events.subscribe.bind(baseClient.events);

  let templates: ScheduleTemplate[] = [
    {
      id: "weekly-rsi-audit",
      botId: "review",
      title: "每周科研工作台进化巡检",
      description: "由只读审核助手每周回顾失败记录、路由偏差与 Token 消耗，输出精简周报与最多 3 条待批建议。",
      task: "执行每周只读自进化巡检并输出周报",
      rhythm: "每周日 21:00",
      frequency: "weekly",
      weekdays: ["sun"],
      time: "21:00",
      capabilities: { exec: false, egress: false },
      budgetSummary: "60K Token / 3 分钟",
      safetyNote: "仅生成建议不自动改配置",
      enabled: false,
    },
  ];

  const reports = new Map<string, RsiAuditReport>([
    ["rsi-run-20261223", buildRichReport("rsi-run-20261223")],
    ["rsi-run-second", buildRichReport("rsi-run-second")],
    ["rsi-run-empty", buildEmptyWeekReport("rsi-run-empty")],
    ["rsi-run-nohash", buildMissingHashReport("rsi-run-nohash")],
  ]);

  let schedules: ScheduleEntry[] = [
    {
      id: "sch-lit-1",
      botId: "literature",
      title: "每日 PubMed 肺肠轴新文献巡航",
      rhythm: "每天 08:30",
      enabled: true,
      nextRunAt: "2026-12-25T08:30:00+08:00",
      lastRunAt: "2026-12-24T08:30:00+08:00",
      lastOutcome: "passed",
      recentRuns: [],
    },
  ];

  const createdPayloads: Array<{ botId: string; title: string; rhythm: string }> = [];
  let failConflictForId: string | null = null;
  let failRunAuditError: string | null = null;
  let nextAuditReportId = "rsi-run-20261223";
  let holdApply = false;
  let releaseApply: (() => void) | null = null;
  let applyCalls = 0;
  let activeApplies = 0;
  let maxConcurrentApplies = 0;
  let groomApplyCalls = 0;
  const applyInputs: Array<{ proposalId: string; expectedSha256?: string }> = [];
  const statsJson = signal("");

  const emitEvent = (event: DroneEvent) => {
    for (const fn of [...listeners]) fn(event);
  };

  const client: DroneClient = {
    ...baseClient,
    events: {
      subscribe: (listener) => {
        listeners.add(listener);
        const unsub = origSubscribe(listener);
        return () => {
          listeners.delete(listener);
          unsub();
        };
      },
    },
    ops: {
      ...baseClient.ops,
      listSchedules: async () => [...schedules],
      createSchedule: async (input) => {
        if (!["main", "literature", "analysis", "review", "knowledge"].includes(String(input.botId))) {
          throw new Error(`NOT_FOUND: Unknown bot: ${String(input.botId)}`);
        }
        createdPayloads.push({ botId: String(input.botId), title: input.title, rhythm: input.rhythm });
        const created: ScheduleEntry = {
          id: `sch-created-${createdPayloads.length}`,
          botId: input.botId,
          title: input.title,
          task: input.task,
          rhythm: input.rhythm,
          enabled: true,
          nextRunAt: "2026-12-27T21:00:00+08:00",
          recentRuns: [],
        };
        schedules = [...schedules, created];
        return created;
      },
      listScheduleTemplates: async () => [...templates],
      enableScheduleTemplate: async (input) => {
        const tpl = templates.find((t) => t.id === input.templateId)!;
        const created = {
          id: "sch-rsi-weekly",
          botId: "review",
          title: tpl.title,
          task: tpl.task,
          rhythm: tpl.rhythm,
          enabled: true,
          nextRunAt: "2026-12-27T21:00:00+08:00",
          lastRunAt: "2026-12-23T21:02:00+08:00",
          lastOutcome: "passed" as const,
          recentRuns: [
            {
              id: "run-hist-1",
              startedAt: "2026-12-23T21:00:00+08:00",
              finishedAt: "2026-12-23T21:02:00+08:00",
              outcome: "passed" as const,
              summary: "本周巡检完成 · 生成 3 条改进提案",
              auditRunId: "rsi-run-20261223",
              proposalCount: 3,
              tokenUsage: 14_200,
              durationMs: 38_000,
            },
          ],
        };
        templates = templates.map((t) =>
          t.id === input.templateId ? { ...t, enabled: true, scheduleId: created.id } : t,
        );
        schedules = [created, ...schedules.filter((s) => s.id !== created.id)];
        return {
          templateId: input.templateId,
          schedule: created,
          created: true,
          approved: true,
          backgroundEnabled: true,
        };
      },
    },
    rsi: {
      listReports: async () => [
        {
          runId: "rsi-run-20261223",
          createdAt: "2026-12-23T21:02:00Z",
          status: "completed",
          scannedSessions: 18,
          pendingProposals: 3,
          totalProposals: 3,
          blockedCandidates: 1,
          auditTokensUsed: 14_200,
          auditDurationMs: 38_000,
        },
      ],
      getReport: async (runId) => {
        const found = reports.get(runId);
        if (!found) throw new Error(`Unknown audit report: ${runId}`);
        return found;
      },
      runAuditNow: async () => {
        if (failRunAuditError) {
          throw new Error(failRunAuditError);
        }
        return reports.get(nextAuditReportId)!;
      },
      applyProposal: async (input) => {
        applyCalls += 1;
        applyInputs.push({ proposalId: input.proposalId, expectedSha256: input.expectedSha256 });
        activeApplies += 1;
        if (activeApplies > maxConcurrentApplies) maxConcurrentApplies = activeApplies;
        try {
          if (holdApply) {
            await new Promise<void>((resolve) => { releaseApply = resolve; });
          }
          if (failConflictForId === input.proposalId) {
            const err = Object.assign(new Error("BASELINE_HASH_MISMATCH: override.json changed"), {
              code: "BASELINE_HASH_MISMATCH",
            });
            throw err;
          }
          return {
            applied: true,
            runId: input.runId,
            proposalId: input.proposalId,
            kind: "harness_patch",
            targetPath: "~/.pi/agent/drone/harness/override.json",
          };
        } finally {
          activeApplies -= 1;
        }
      },
      dismissProposal: async (input) => ({
        dismissed: true,
        runId: input.runId,
        proposalId: input.proposalId,
      }),
    },
    memory: {
      ...baseClient.memory!,
      groomPreview: async () => ({
        supported: true,
        baselineHash: "groom-hash-1",
        suggestions: [
          {
            id: "groom-1",
            action: "merge",
            scope: "global",
            title: "合并重复的 DESeq2 归一化约定",
            reason: "2 条记忆表达相同口径，建议合并以减少上下文冗余。",
            affectedIds: ["mem-1", "mem-2"],
            affectedFiles: ["MEMORY.md"],
            baselineHash: "groom-hash-1",
            userProtected: false,
            before: "DESeq2 使用默认中位数比率归一化",
            after: "DESeq2 统一使用中位数比率归一化并记录批次因子",
            diff: [],
          },
        ],
      }),
      groomApply: async () => {
        groomApplyCalls += 1;
        return {
          applied: true,
          proposalId: "groom-1",
          action: "merge",
          affectedIds: ["mem-1", "mem-2"],
          revisionIds: [1],
        };
      },
    },
  };

  host.on("set_theme", (payload: unknown) => {
    const mode = (payload as { mode?: "light" | "dark" })?.mode ?? "light";
    applyHarnessTheme(mode);
  });

  host.on("set_conflict_proposal", (payload: unknown) => {
    failConflictForId = (payload as { proposalId?: string | null })?.proposalId ?? null;
  });

  host.on("set_audit_mode", (payload: unknown) => {
    const p = (payload ?? {}) as { reportId?: string; failError?: string | null; holdApply?: boolean };
    if (p.reportId !== undefined) nextAuditReportId = p.reportId;
    if (p.failError !== undefined) failRunAuditError = p.failError;
    if (p.holdApply !== undefined) holdApply = p.holdApply;
  });

  host.on("release_apply", () => {
    const fn = releaseApply;
    releaseApply = null;
    fn?.();
  });

  host.on("get_stats", () => {
    statsJson.set(JSON.stringify({ applyCalls, maxConcurrentApplies, groomApplyCalls, applyInputs }));
  });

  host.on("emit_schedule_run_updated", (payload: unknown) => {
    const p = (payload ?? {}) as { auditRunId?: string; outcome?: "passed" | "failed" | "skipped"; summary?: string };
    const rid = p.auditRunId ?? "rsi-run-20261223";
    schedules = schedules.map((s) =>
      s.id === "sch-rsi-weekly"
        ? {
            ...s,
            lastOutcome: p.outcome ?? "passed",
            recentRuns: [
              {
                id: `run-${rid}`,
                startedAt: "2026-12-23T21:00:00+08:00",
                outcome: p.outcome ?? "passed",
                summary: p.summary ?? "本周进化巡检已完成",
                auditRunId: rid,
                proposalCount: rid === "rsi-run-empty" ? 0 : 3,
              },
            ],
          }
        : s,
    );
    emitEvent({
      type: "schedule_run_updated",
      scheduleId: "sch-rsi-weekly",
      botId: "review",
      runId: `dispatch-${rid}`,
      outcome: p.outcome ?? "passed",
      auditRunId: rid,
      proposalCount: rid === "rsi-run-empty" ? 0 : 3,
      summary: p.summary ?? "本周工作台巡检完成 · 发现 3 条高杠杆改进建议",
      updatedAt: Date.now(),
    });
  });

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
      <SquadronScheduleScreen client={client} activeTab="schedules" stageWidth={1220} />
      <ToastHost />
      <If when={Boolean(statsJson())}>
        <Text testID="i587-harness-stats">{statsJson()}</Text>
      </If>
    </View>
  );
}

mount(() => <I587RsiAuditHarness />);
