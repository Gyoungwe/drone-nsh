import { host, mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import { InspectorProposalsPanel } from "../../../../src/screens/shell/InspectorProposalsPanel";
import { RightInspectorPane } from "../../../../src/screens/shell/RightInspectorPane";
import { SharedMemoryPane } from "../../../../src/screens/knowledge/SharedMemoryPane";
import { TurnProposals } from "../../../../src/screens/conversation/TurnProposals";
import type {
  MemoryGroomApplyInput,
  MemoryGroomSuggestion,
  MemoryItem,
  MemoryProposal,
  ProjectSpace,
  ResolveProposalOptions,
} from "../../../../src/client/types";
import { setLanguage } from "../../../../src/i18n";
import { applyDroneTheme, palette, RADIUS } from "../../../../src/theme";

applyDroneTheme();

const PROJECTS: ProjectSpace[] = [
  {
    id: "proj-lung",
    name: "肺肠图谱项目",
    cwd: "/research/lung-gut-atlas",
    trusted: true,
    sessionCount: 6,
  },
  {
    id: "proj-virome",
    name: "病毒组分析流水线",
    cwd: "/research/virome-pipeline",
    trusted: true,
    sessionCount: 4,
  },
];

const INITIAL_MEMORY_ITEMS: MemoryItem[] = [
  {
    id: "mem-ref-hpc",
    scope: "global",
    type: "reference",
    host: "hpc-a100",
    editedByUser: true,
    title: "HPC A100 单细胞 Conda 环境",
    content: "conda activate /share/envs/scvi-1.1\nGPU 分区：--partition=a100 --gres=gpu:1",
    updatedAt: Date.now() - 5000,
  },
  {
    id: "mem-ref-local",
    scope: "global",
    type: "reference",
    host: "macbook-local",
    title: "本地绘图 R 环境路径",
    content: "Rscript 路径：/opt/homebrew/bin/Rscript，Seurat v5 仅用于本地小样本预览。",
    updatedAt: Date.now() - 4000,
  },
  {
    id: "mem-user-pref",
    scope: "global",
    type: "user",
    title: "统计图配色与导出偏好",
    content: "所有主图优先 Okabe-Ito 色盲安全配色，同时导出 300 DPI PNG 与矢量 PDF。",
    updatedAt: Date.now() - 3000,
  },
];

const INITIAL_PROPOSALS: MemoryProposal[] = [
  {
    id: "prop-locked-ask",
    sourcePath: "/tmp/prop-locked-ask.json",
    sourceSessionId: "sess-lung-01",
    sourceSessionTitle: "肺肠图谱 scVI 参数确认",
    sourceProjectCwd: "/research/lung-gut-atlas",
    title: "肺组织样本 mt% 质控阈值与 scVI 隐空间维度",
    summary: "肺肠图谱项目中肺组织样本统一采用 mt% < 15，scVI 隐空间固定 n_latent = 30，batch_key = donor_id。",
    basis: "ask-user-confirmed",
    userQuote: "肺组织样本统一用 mt% < 15，scVI 隐空间固定 n_latent = 30，不要套用到肠组织。",
    suggestedScope: "project",
    suggestedLayer: "project",
    suggestedType: "project",
    status: "pending",
  },
  {
    id: "prop-ref-host",
    sourcePath: "/tmp/prop-ref-host.json",
    sourceSessionId: "sess-hpc-02",
    sourceSessionTitle: "HPC 环境排查",
    title: "Slurm 作业临时目录约定",
    summary: "在 hpc-a100 上运行大规模比对时，临时文件统一写入 /scratch/$USER/tmp 避免打满主目录。",
    basis: "user-stated",
    userQuote: "记住在 hpc-a100 上临时文件都放 /scratch/$USER/tmp，别写家目录。",
    suggestedScope: "global",
    suggestedLayer: "global",
    suggestedType: "reference",
    host: "hpc-a100",
    status: "pending",
  },
];

const GROOM_SUGGESTIONS: MemoryGroomSuggestion[] = [
  {
    id: "groom-merge-1",
    scope: "global",
    action: "merge",
    title: "合并重复的 scVI 批次校正参数条目",
    reason: "发现 2 条高度重叠的批次校正参数记录，合并后可减少提示词冗余并消除参数歧义。",
    type: "project",
    affectedIds: ["mem-scvi-1", "mem-scvi-2"],
    affectedFiles: ["project-scvi-latent.md", "project-scvi-batch.md"],
    before: "- n_latent = 30\n- batch_key = donor_id\n- n_latent = 30（重复旧条目）",
    after: "- n_latent = 30（肺组织样本）\n- batch_key = donor_id\n- iLISI >= 2.1",
    diff: [
      {
        file: "project-scvi-latent.md",
        before: "- n_latent = 30\n- batch_key = donor_id",
        after: "- n_latent = 30（肺组织样本）\n- batch_key = donor_id\n- iLISI >= 2.1",
      },
    ],
    baselineHash: "sha256:hash-merge-v1",
    userProtected: false,
  },
  {
    id: "groom-supersede-2",
    scope: "global",
    action: "supersede",
    title: "以新版 Seurat v5 规范取代过时 v4 记录",
    reason: "旧条目仍记录 Seurat v4 的 IntegrateData 流程，已被当前 v5 规范完全取代。",
    type: "feedback",
    affectedIds: ["mem-seurat-v4"],
    affectedFiles: ["feedback-seurat-v4.md"],
    before: "默认使用 Seurat v4 FindIntegrationAnchors + IntegrateData。",
    after: "已由新版 Seurat v5 RPCAIntegration 规范取代。",
    diff: [
      {
        file: "feedback-seurat-v4.md",
        before: "默认使用 Seurat v4 FindIntegrationAnchors + IntegrateData。",
        after: null,
      },
    ],
    baselineHash: "sha256:hash-supersede-v1",
    userProtected: false,
  },
  {
    id: "groom-compress-3",
    scope: "global",
    action: "compress",
    title: "压缩 HPC A100 Conda 环境历史注释",
    reason: "包含 2023 年已下线集群路径注释，但该条目已被用户手工编辑。",
    type: "reference",
    host: "hpc-a100",
    affectedIds: ["mem-ref-hpc"],
    affectedFiles: ["ref-hpc-conda.md"],
    before: "# 旧路径 /opt/conda-2023 已下线\nconda activate /share/envs/scvi-1.1",
    after: "conda activate /share/envs/scvi-1.1",
    diff: [
      {
        file: "ref-hpc-conda.md",
        before: "# 旧路径 /opt/conda-2023 已下线\nconda activate /share/envs/scvi-1.1",
        after: "conda activate /share/envs/scvi-1.1",
      },
    ],
    baselineHash: "sha256:hash-compress-v1",
    userProtected: true,
  },
];

function MemoryStage23Harness() {
  const params = (host.params ?? {}) as Record<string, unknown>;
  const groomConflict = Boolean(params.groomConflict);
  const groomUnsupported = Boolean(params.groomUnsupported);
  const groomUnsupportedThrow = typeof params.groomUnsupportedThrow === "string"
    ? params.groomUnsupportedThrow
    : "";
  const groomApplyErrorCode = typeof params.groomApplyErrorCode === "string"
    ? params.groomApplyErrorCode
    : "";
  const groomFailSecondPreview = Boolean(params.groomFailSecondPreview);
  const groomSlowApplyMs = typeof params.groomSlowApplyMs === "number" ? params.groomSlowApplyMs : 0;
  const turnProposalMode = Boolean(params.turnProposalMode);
  setLanguage("zh");
  const client = createMockFixtureDriver();
  const proposals = signal<MemoryProposal[]>(INITIAL_PROPOSALS.map((p) => ({ ...p })));
  const memoryStore = INITIAL_MEMORY_ITEMS.map((m) => ({ ...m }));
  const lastResolveLog = signal<string>("");
  const lastGroomApplyLog = signal<string>("");
  const groomApplyCount = signal<number>(0);
  const memoryRevision = signal<number>(0);
  let conflictArmed = groomConflict;
  let previewCount = 0;

  client.ops.listProjects = async () => PROJECTS.map((p) => ({ ...p }));
  if (client.memory) {
    client.memory.list = async (scope?: "project" | "global", projectCwd?: string) => {
      if (scope === "global") return memoryStore.filter((m) => m.scope === "global").map((m) => ({ ...m }));
      return memoryStore.filter((m) => m.scope === "project" && m.projectCwd === projectCwd).map((m) => ({ ...m }));
    };
    client.memory.remove = async (id: string) => {
      const idx = memoryStore.findIndex((m) => m.id === id);
      if (idx >= 0) memoryStore.splice(idx, 1);
    };
    client.memory.groomPreview = async () => {
      previewCount += 1;
      if (groomUnsupportedThrow) {
        const err = new Error("Unsupported groom preview RPC");
        throw Object.assign(err, { code: groomUnsupportedThrow });
      }
      if (groomFailSecondPreview && previewCount >= 2) {
        throw new Error("Simulated scope preview network failure");
      }
      if (groomUnsupported) {
        return {
          supported: false,
          unsupportedReason: "当前 pi-core 版本低于 1.5.0，暂不支持园艺预览。",
          suggestions: [],
        };
      }
      const suffix = previewCount > 1 ? `-v${previewCount}` : "";
      return {
        supported: true,
        suggestions: GROOM_SUGGESTIONS.map((s) => ({
          ...s,
          baselineHash: `${s.baselineHash}${suffix}`,
        })),
      };
    };
    client.memory.groomApply = async (input: MemoryGroomApplyInput) => {
      groomApplyCount.update((n) => n + 1);
      if (groomSlowApplyMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, groomSlowApplyMs));
      }
      if (groomApplyErrorCode) {
        const err = new Error(`Host rejected with ${groomApplyErrorCode}`);
        throw Object.assign(err, { code: groomApplyErrorCode });
      }
      if (conflictArmed) {
        conflictArmed = false;
        const err = new Error("baselineHash mismatch");
        throw Object.assign(err, { code: "BASELINE_HASH_MISMATCH" });
      }
      lastGroomApplyLog.set(`groomApply:${input.proposalId}:${input.baselineHash}:count=${groomApplyCount()}`);
      return {
        applied: true,
        proposalId: input.proposalId,
        action: "merge",
        affectedIds: ["mem-scvi-1"],
        revisionIds: [previewCount],
      };
    };
  }

  const handleResolve = (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => {
    lastResolveLog.set(
      `resolve:${id}:${action}:${options?.projectCwd ?? "NONE"}:${options?.suggestedType ?? ""}:${options?.host ?? ""}`,
    );
    proposals.update((list) =>
      list.map((p) => (p.id === id ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" } : p)),
    );
    memoryRevision.update((v) => v + 1);
  };

  if (turnProposalMode && client.memory) {
    const listProposalCalls = signal(0);
    client.memory.listProposals = async () => {
      listProposalCalls.update((n) => n + 1);
      return [
        {
          ...INITIAL_PROPOSALS[0],
          sourcePath: "turn-session-1",
        },
      ];
    };
    const handleRightResolve = (
      id: string,
      action: "accept_project" | "accept_global" | "dismiss",
      options?: ResolveProposalOptions,
    ) => {
      lastResolveLog.set(
        `turnResolve:${id}:${action}:${options?.projectCwd ?? "NONE"}:${options?.suggestedType ?? ""}:${options?.host ?? ""}`,
      );
      proposals.update((list) =>
        list.map((p) => (p.id === id ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" } : p)),
      );
    };
    return (
      <View
        testID="turn-proposal-harness"
        style={{ flex: 1, flexDirection: "row", padding: 12, gap: 12, backgroundColor: palette().canvas }}
      >
        <View testID="turn-stream-slot" style={{ flex: 1, minWidth: 0, gap: 8 }}>
          <TurnProposals
            client={client}
            session="turn-session-1"
            cwd="/research/virome-pipeline"
            running={false}
          />
          <Text testID="turn-list-proposals-calls" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {`listProposals:${listProposalCalls()}`}
          </Text>
          <If when={Boolean(lastResolveLog())}>
            <Text testID="harness-turn-resolve-log" style={{ fontSize: 11, color: palette().inkSubtle }}>
              {lastResolveLog()}
            </Text>
          </If>
        </View>
        <View style={{ width: 340, flexShrink: 0 }}>
          <RightInspectorPane
            mode="conversation"
            activeTab="links"
            sessionId="turn-session-1"
            workspaceFiles={[]}
            memoryProposals={proposals().map((p) => ({ ...p, sourceSessionId: "turn-session-1" }))}
            memoryItems={memoryStore}
            projects={PROJECTS}
            activeProjectCwd="/research/virome-pipeline"
            onResolveMemoryProposal={handleRightResolve}
          />
        </View>
      </View>
    );
  }

  return (
    <View
      testID="memory-stage2-3-harness"
      style={{
        flex: 1,
        flexDirection: "row",
        backgroundColor: palette().canvas,
        padding: 14,
        gap: 12,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <SharedMemoryPane
          client={client}
          stageWidth={980}
          memoryRevision={memoryRevision()}
        />
        <If when={Boolean(lastResolveLog())}>
          <Text testID="harness-resolve-log" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {lastResolveLog()}
          </Text>
        </If>
        <If when={Boolean(lastGroomApplyLog())}>
          <Text testID="harness-groom-apply-log" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {lastGroomApplyLog()}
          </Text>
        </If>
      </View>

      <View
        style={{
          width: 340,
          flexShrink: 0,
          backgroundColor: palette().surface,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
        }}
      >
        <InspectorProposalsPanel
          memoryProposals={proposals()}
          projects={PROJECTS}
          // Active window is on a DIFFERENT project (/research/virome-pipeline) to prove strict sourceProjectCwd lock!
          activeProjectCwd="/research/virome-pipeline"
          onResolveMemoryProposal={handleResolve}
        />
      </View>
    </View>
  );
}

mount(() => <MemoryStage23Harness />);
