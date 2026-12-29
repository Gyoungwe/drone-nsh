import { LIGHT_PALETTE } from "../../src/theme/tokens";
import type {
  AccountQuotaSnapshot,
  AskRequest,
  BotSquadronMember,
  BuiltinExtensionInfo,
  ChatMessage,
  ComputeHost,
  ComputeJob,
  ContextBreakdownSegment,
  ContextUsageSnapshot,
  DroneSettingsSnapshot,
  InstitutionLoginStatus,
  IntegrationToggleEntry,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeProposal,
  KnowledgeVaultInfo,
  LiteratureRecord,
  LocalExtensionEntry,
  MemoryItem,
  MemoryProposal,
  ModelInfo,
  PermissionRequest,
  ProjectSpace,
  ProviderAuthInfo,
  ScheduleEntry,
  SessionSummary,
  SkillCatalogEntry,
  SubagentHandoffSnapshot,
} from "../../src/client/types";

export const INITIAL_SESSIONS: readonly SessionSummary[] = [
  {
    id: "sess-lung-gut-01",
    title: "肺肠轴单细胞多组学图谱整合（Harmony + scVI）",
    cwd: "/research/lung-gut-atlas",
    botId: "bee",
    updatedAt: Date.now() - 120_000,
    messageCount: 4,
    running: false,
  },
  {
    id: "sess-virome-02",
    title: "宏病毒组 contig 组装与宿主预测核验",
    cwd: "/research/virome-pipeline",
    botId: "beetle",
    updatedAt: Date.now() - 3_600_000,
    messageCount: 2,
    running: false,
  },
];

export const INITIAL_SUBAGENT_HANDOFFS: Record<string, SubagentHandoffSnapshot> = {
  "child-dragonfly-lit-01": {
    childSessionId: "child-dragonfly-lit-01",
    botId: "dragonfly",
    title: "核验 scVI 稀有亚群保真与肺肠轴引文",
    status: "completed",
    summary: "已核验 Xu 2021 (scANVI) 与 Luecken 2022 (scIB) 基准指标，确认 n_latent=30 对 IL17A+ 亚群召回率 > 92%。",
    stepCount: 4,
    durationMs: 2_640,
    childMessages: [
      {
        id: "child-m1",
        role: "user",
        content: "核验 scVI 与 Harmony 在跨组织单细胞批次校正中对稀有黏膜亚群的保真基准文献。",
        createdAt: Date.now() - 210_000,
      },
      {
        processSteps: [
          {kind:"tool",label:"检索引文",status:"done"},
          {kind:"tool",label:"核对跨组织样本",status:"done"},
          {kind:"knowledge",label:"查阅批次校正基准",status:"done"},
          {kind:"thinking",label:"比较稀有亚群保真度",status:"done"},
        ],
        id: "child-m2",
        role: "assistant",
        botId: "dragonfly",
        tokens: 612,
        durationMs: 2_640,
        costUsd: 0.0042,
        createdAt: Date.now() - 195_000,
        content:
          "已检索 Crossref 与本地文献库：\n1. **Xu et al. (2021, MSB)** 表明基于负二项分布的 scVI/scANVI 隐空间在跨组织整合中保持更高 cLISI 保真。\n2. **Luecken et al. (2022, Nature Methods)** 基准评测显示 Harmony 易在强批次差异下过度平滑稀有亚群。",
      },
    ],
  },
};

export function buildContextBreakdown(
  usedTokens: number,
  maxTokens: number,
): readonly ContextBreakdownSegment[] {
  const safeMax = Math.max(1, maxTokens);
  const systemTokens = 3_200;
  const toolsTokens = 4_800;
  const filesTokens = 6_450;
  const memoryTokens = 1_680;
  const historyTokens = Math.max(400, usedTokens);
  return [
    {
      key: "system",
      labelZh: "系统提示",
      labelEn: "System Prompt",
      tokens: systemTokens,
      ratio: Math.min(1, systemTokens / safeMax),
      itemCount: 3,
    },
    {
      key: "tools",
      labelZh: "工具定义",
      labelEn: "Tool Schemas",
      tokens: toolsTokens,
      ratio: Math.min(1, toolsTokens / safeMax),
      itemCount: 14,
    },
    {
      key: "history",
      labelZh: "会话历史",
      labelEn: "Conversation History",
      tokens: historyTokens,
      ratio: Math.min(1, historyTokens / safeMax),
      itemCount: 4,
    },
    {
      key: "files",
      labelZh: "注入文件",
      labelEn: "Injected Files",
      tokens: filesTokens,
      ratio: Math.min(1, filesTokens / safeMax),
      itemCount: 2,
    },
    {
      key: "memory",
      labelZh: "记忆与知识",
      labelEn: "Memory & Knowledge",
      tokens: memoryTokens,
      ratio: Math.min(1, memoryTokens / safeMax),
      itemCount: 3,
    },
  ];
}

/**
 * Builds a self-consistent context snapshot: `usedTokens === sum(breakdown.tokens)`
 * and `ratio === usedTokens / maxTokens` (clamped to [0, 1]).
 */
export function buildContextUsage(historyTokens: number, maxTokens: number): ContextUsageSnapshot {
  const breakdown = buildContextBreakdown(historyTokens, maxTokens);
  const usedTokens = breakdown.reduce((sum, seg) => sum + seg.tokens, 0);
  return {
    usedTokens,
    maxTokens,
    ratio: Math.min(1, usedTokens / Math.max(1, maxTokens)),
    breakdown,
  };
}

/**
 * Applies a conversation-history token delta (e.g. a streamed chunk) to a snapshot,
 * keeping the `history` segment, `usedTokens` and `ratio` in sync with the breakdown.
 */
export function applyHistoryTokenDelta(
  usage: ContextUsageSnapshot,
  addedTokens: number,
): ContextUsageSnapshot {
  const safeMax = Math.max(1, usage.maxTokens);
  const usedTokens = usage.usedTokens + addedTokens;
  const breakdown = usage.breakdown?.map((seg) =>
    seg.key === "history"
      ? {
          ...seg,
          tokens: seg.tokens + addedTokens,
          ratio: Math.min(1, (seg.tokens + addedTokens) / safeMax),
        }
      : seg,
  );
  return {
    ...usage,
    usedTokens,
    ratio: Math.min(1, usedTokens / safeMax),
    ...(breakdown ? { breakdown } : {}),
  };
}

export const INITIAL_MESSAGES: Record<string, ChatMessage[]> = {
  "sess-lung-gut-01": [
    {
      id: "msg-u1",
      role: "user",
      content: "对比 Harmony 与 scVI 在 12 万个肺泡巨噬细胞与肠上皮细胞批次校正后的 LISI 得分，并给出关键标志基因的方差分解公式。",
      createdAt: Date.now() - 240_000,
    },
    {
      id: "msg-a1",
      role: "assistant",
      botId: "bee",
      tokens: 1_842,
      durationMs: 4_820,
      costUsd: 0.0184,
      createdAt: Date.now() - 180_000,
      stage: { phase: "done", label: "已完成批次校正评估，覆盖度与 LISI 指标达标" },
      processSteps: [
        {
          kind: "jev",
          label: "任务分配：多组学生信整合 + 文献交叉核验",
          detail: "intent=scRNA_batch_benchmark (12ms)",
          durationMs: 12,
          status: "done",
        },
        {
          kind: "memory",
          label: "召回项目记忆：scVI 批次校正基准参数",
          sources: [{ title: "scVI 批次校正基准参数" }],
          detail: "n_latent=30, gene_likelihood='nb'",
          durationMs: 48,
          status: "done",
        },
        {
          kind: "knowledge",
          label: "引用知识库：protocols/scvi-integration.md",
          sources: [{ title: "scVI 跨组织整合标准参数", path: "protocols/scvi-integration.md" }],
          detail: "iLISI >= 2.1, cLISI <= 1.08",
          durationMs: 65,
          status: "done",
        },
        {
          kind: "thinking",
          label: "推导 iLISI/cLISI 指标与稀有亚群方差分解",
          durationMs: 1_240,
          status: "done",
        },
        {
          kind: "tool",
          label: "调用 compute_lisi 汇总 124,860 细胞评测表",
          detail: "scripts/run_scvi.py",
          durationMs: 3_455,
          status: "done",
        },
      ],
      subagentHandoff: INITIAL_SUBAGENT_HANDOFFS["child-dragonfly-lit-01"],
      content: [
        "## 批次校正综合评估（124,860 细胞）",
        "",
        "在肺肠轴跨组织整合中，我们采用局部逆辛普森指数衡量批次混合度：",
        "",
        "$$\\mathrm{iLISI}(x_i) = \\frac{1}{\\sum_{b=1}^{B} p_b(x_i)^2}, \\quad \\mathrm{cLISI}(x_i) \\approx 1.04$$",
        "",
        "其中 $p_b(x_i)$ 为第 $i$ 个细胞近邻中来自批次 $b$ 的比例。scVI 在保留稀有 $\\mathrm{IL17A}^+$ 亚群上优于 Harmony。",
        "",
        "```python",
        "import scvi",
        "scvi.model.SCVI.setup_anndata(adata, batch_key='tissue_batch', layer='counts')",
        "model = scvi.model.SCVI(adata, n_latent=30, gene_likelihood='nb')",
        "model.train(max_epochs=250, early_stopping=True)",
        "```",
        "",
        "```r",
        "library(lisi)",
        "scores <- compute_lisi(emb_scvi, meta_data, c('tissue_batch', 'cell_type'))",
        "summary(scores$tissue_batch)",
        "```",
      ].join("\n"),
    },
  ],
  "sess-virome-02": [
    {
      id: "msg-v1",
      role: "user",
      content: "核查 CheckV 输出中完整度 > 90% 的候选噬菌体基因组。",
      createdAt: Date.now() - 3_650_000,
    },
  ],
};

export const DEMO_ASK_REQUEST: AskRequest = {
  requestId: "ask-scvi-01",
  sessionId: "sess-lung-gut-01",
  title: "确认差异表达校正参数",
  questions: [
    {
      id: "q1",
      prompt: "单细胞拟批量（pseudobulk）检验采用哪种协变量模型？",
      options: ["DESeq2 (~ batch + condition)", "edgeR QL (~ tissue + condition)", "MAST (单细胞零膨胀)"],
    },
    {
      id: "q2",
      prompt: "是否同步导出 Fig. 2B 所需的高分辨率矢量坐标表？",
      options: ["导出 TSV + SVG 坐标", "仅保存内存摘要"],
    },
  ],
};

export const DEMO_PERMISSION_REQUEST: PermissionRequest = {
  requestId: "perm-slurm-01",
  sessionId: "sess-lung-gut-01",
  action: "sbatch_submit",
  subject: "提交 4×A100 GPU 作业：scvi_lung_gut_v3.sbatch（预计 38 分钟）",
  risk: "high",
  sessionOnly: true,
  notes: "将写入 /scratch/lung-gut/runs/run_042 并占用集群配额 2.5 GPU·h。",
};

export const INITIAL_BOTS: readonly BotSquadronMember[] = [
  {
    id: "bee",
    nameZh: "蜜蜂 · 主助手",
    nameEn: "Bee · Main",
    role: "科研统筹与实验设计",
    status: "running",
    progressText: "正在整合肺肠轴 12 万细胞隐空间与拟批量差异表",
    soulContent: "# Bee · 主助手人格设定\n\n负责多组学研究路线拆解、跨昆虫编队调度与最终科学结论把关，严格区分已验证数据与待检验假设。\n",
    memoryContent: "# Bee · 长期工作记忆\n\n- 当前主攻课题：肺肠轴单细胞多组学图谱（n=6 生物学重复）\n- 偏好输出：先给结论表格，再附可复现 Python/R 代码块\n",
    recentRuns: [
      {
        id: "run-bee-1",
        taskTitle: "肺肠轴 12 万细胞 Harmony vs scVI 基准对比",
        status: "running",
        startedAt: "今天 13:18",
        durationText: "4m 12s",
        summary: "已汇总 iLISI/cLISI 得分并等待拟批量差异检验审批。",
      },
      {
        id: "run-bee-2",
        taskTitle: "拟定 Fig. 2B 亚群轨迹与配色方案",
        status: "done",
        startedAt: "今天 10:40",
        durationText: "2m 05s",
        summary: "输出 Okabe-Ito 纸墨友好色板与坐标导出清单。",
      },
    ],
    handoffs: [
      {
        id: "ho-bee-1",
        toBotId: "dragonfly",
        title: "核验 scVI 稀有亚群保真引文",
        summary: "请交叉核验 Xu 2021 与 Luecken 2022 的批次校正基准指标。",
        at: "今天 13:20",
      },
    ],
  },
  {
    id: "dragonfly",
    nameZh: "蜻蜓 · 文献",
    nameEn: "Dragonfly · Literature",
    role: "文献检索与引文交叉核验",
    status: "completed",
    progressText: "已完成 18 篇关键文献 DOI 与样本量核验",
    handoffSummary: "Handoff v2: 16 篇通过 Crossref/PubMed 核验，2 篇存在样本量表述偏差已标注。",
    soulContent: "# Dragonfly · 文献核验设定\n\n逐条交叉核对 PubMed / Crossref 元数据，零容忍杜撰 DOI、卷期与页码，优先给出双语结构化摘要。\n",
    memoryContent: "# Dragonfly · 文献偏好记忆\n\n- 关注期刊：Nature Methods, MSB, Nature Reviews Microbiology, Cell\n- 核验重点：生物学重复数 n 与批次校正方法细节\n",
    recentRuns: [
      {
        id: "run-df-1",
        taskTitle: "肺肠轴 18 篇核心参考文献 DOI 核验",
        status: "done",
        startedAt: "今天 08:30",
        durationText: "1m 48s",
        summary: "16 篇通过核验，标记 Luecken 2022 页码偏差 1 处。",
      },
    ],
    handoffs: [
      {
        id: "ho-df-1",
        toBotId: "bee",
        title: "回传 scVI 文献核验摘要",
        summary: "已将 2 篇关键基准文献的定量指标回填主会话。",
        at: "今天 13:23",
      },
    ],
  },
  {
    id: "beetle",
    nameZh: "独角仙 · 分析",
    nameEn: "Beetle · Analysis",
    role: "生信脚本与统计建模",
    status: "blocked",
    progressText: "等待审批：向 Slurm 队列提交 4×A100 训练脚本",
    soulContent: "# Beetle · 生信分析设定\n\n专注 Python (Scanpy/scVI) 与 R (DESeq2/edgeR) 可复现脚本工程，提交 Slurm 高耗能作业前必经审批。\n",
    memoryContent: "# Beetle · 分析环境记忆\n\n- BioHPC GPU 分区：`gpu-a100`，默认 conda 环境 `scvi-1.2`\n- 拟批量聚合键：`donor_id + tissue_batch`\n",
    recentRuns: [
      {
        id: "run-bt-1",
        taskTitle: "提交 scvi_lung_gut_v3.sbatch (4×A100)",
        status: "blocked",
        startedAt: "今天 13:25",
        durationText: "等待审批",
        summary: "等待人类确认 2.5 GPU·h 集群配额消耗。",
      },
      {
        id: "run-bt-2",
        taskTitle: "CheckV 噬菌体完整度过滤批处理",
        status: "done",
        startedAt: "昨天 21:10",
        durationText: "11m 04s",
        summary: "筛出 37 条完整度 > 90% 的高质量候选基因组。",
      },
    ],
    handoffs: [
      {
        id: "ho-bt-1",
        toBotId: "mantis",
        title: "移交拟批量 DESeq2 协变量矩阵复核",
        summary: "已导出 donor 聚合计数矩阵，请审查多重校正与离群样本。",
        at: "今天 12:50",
      },
    ],
  },
  {
    id: "mantis",
    nameZh: "螳螂 · 审核",
    nameEn: "Mantis · Review",
    role: "统计学与可复现性审查",
    status: "completed",
    progressText: "已完成批次效应敏感性分析复核",
    handoffSummary: "Handoff v2: 建议在图注补充 biological replicates n=6 与 FDR 校正方法。",
    soulContent: "# Mantis · 统计审核设定\n\n以顶刊审稿人标准审查实验单元定义、伪重复风险、效应量区间与多重检验校正。\n",
    memoryContent: "# Mantis · 审阅红线记忆\n\n- 严禁将单细胞数量当作独立样本量做 t-test/Wilcoxon 推断\n- 所有图注必写 n、误差线含义与 BH-FDR 阈值\n",
    recentRuns: [
      {
        id: "run-mt-1",
        taskTitle: "批次效应敏感性分析与图注统计核查",
        status: "done",
        startedAt: "今天 11:30",
        durationText: "3m 15s",
        summary: "确认 6 名供体配对设计无显著混杂，提出 2 条图注补充建议。",
      },
    ],
    handoffs: [],
  },
  {
    id: "ant",
    nameZh: "蚂蚁 · 知识",
    nameEn: "Ant · Knowledge",
    role: "知识库归档与双链整理",
    status: "idle",
    progressText: "已同步 4 篇实验记录至知识库",
    soulContent: "# Ant · 知识库整理设定\n\n持续维护科研笔记双链、标签体系与记忆沉淀提案，保持每条结论可回溯至原始会话。\n",
    memoryContent: "# Ant · 知识库结构记忆\n\n- 目录规范：`protocols/`（标准规程）、`findings/`（阶段结论）、`notes/`（阅读笔记）\n",
    recentRuns: [
      {
        id: "run-ant-1",
        taskTitle: "每周知识库孤立双链与标签体检",
        status: "done",
        startedAt: "周五 18:00",
        durationText: "42s",
        summary: "检查 24 篇笔记，自动补全 3 条失效双向链接。",
      },
    ],
    handoffs: [],
  },
];

export const INITIAL_KNOWLEDGE_TREE: readonly KnowledgeNode[] = [
  {
    id: "kn-root-protocols",
    path: "protocols",
    title: "实验与分析规程",
    kind: "folder",
    children: [
      {
        id: "kn-scvi",
        path: "protocols/scvi-integration.md",
        title: "scVI 跨组织整合标准参数",
        kind: "note",
        tags: ["scRNA-seq", "scVI", "肺肠轴"],
      },
      {
        id: "kn-pseudobulk",
        path: "protocols/pseudobulk-deseq2.md",
        title: "拟批量差异表达核查清单",
        kind: "note",
        tags: ["DESeq2", "统计审核", "scRNA-seq"],
      },
      {
        id: "kn-harmony",
        path: "protocols/harmony-benchmark.md",
        title: "Harmony 与 scVI 批次混合基准",
        kind: "note",
        tags: ["scRNA-seq", "scVI"],
      },
    ],
  },
  {
    id: "kn-root-findings",
    path: "findings",
    title: "阶段性结论",
    kind: "folder",
    children: [
      {
        id: "kn-il17",
        path: "findings/il17-axis-markers.md",
        title: "IL17A+ 黏膜迁移亚群标志基因",
        kind: "note",
        tags: ["IL17A", "肺肠轴"],
      },
      {
        id: "kn-macrophage",
        path: "findings/lung-gut-macrophage.md",
        title: "肺泡-肠黏膜巨噬细胞共定位",
        kind: "note",
        tags: ["肺肠轴", "巨噬细胞"],
      },
      {
        id: "kn-rare-recall",
        path: "findings/rare-cell-recall.md",
        title: "稀有免疫亚群召回率评估",
        kind: "note",
        tags: ["scRNA-seq", "肺肠轴"],
      },
    ],
  },
  {
    id: "kn-root-virome",
    path: "virome",
    title: "宏病毒组分析",
    kind: "folder",
    children: [
      {
        id: "kn-virome-hub",
        path: "virome/virome-assembly-hub.md",
        title: "宏病毒组组装与宿主预测",
        kind: "note",
        tags: ["宏病毒组", "噬菌体"],
      },
      {
        id: "kn-megahit",
        path: "virome/megahit-spades.md",
        title: "metaSPAdes 与 MEGAHIT 对比",
        kind: "note",
        tags: ["宏病毒组", "组装"],
      },
      {
        id: "kn-checkv",
        path: "virome/checkv-quality.md",
        title: "CheckV 病毒完整度质控阈值",
        kind: "note",
        tags: ["宏病毒组", "CheckV"],
      },
      {
        id: "kn-iphop",
        path: "virome/iphop-host.md",
        title: "iPHoP 噬菌体宿主预测置信度",
        kind: "note",
        tags: ["宏病毒组", "噬菌体"],
      },
      {
        id: "kn-crispr",
        path: "virome/crispr-spacer.md",
        title: "CRISPR 间隔区宿主匹配验证",
        kind: "note",
        tags: ["噬菌体", "宿主验证"],
      },
    ],
  },
  {
    id: "kn-root-spatial",
    path: "spatial",
    title: "空间转录组",
    kind: "folder",
    children: [
      {
        id: "kn-visium-qc",
        path: "spatial/visium-hd-qc.md",
        title: "Visium HD 空间斑点质控",
        kind: "note",
        tags: ["空间转录组", "VisiumHD"],
      },
      {
        id: "kn-cell2loc",
        path: "spatial/cell2location-deconv.md",
        title: "Cell2location 空间反卷积参数",
        kind: "note",
        tags: ["空间转录组", "反卷积"],
      },
      {
        id: "kn-border",
        path: "spatial/border-artifact.md",
        title: "组织边缘离群斑点剔除规程",
        kind: "note",
        tags: ["空间转录组", "VisiumHD"],
      },
      {
        id: "kn-stagate",
        path: "spatial/spatial-domain.md",
        title: "STAGATE 空间域聚类平滑参数",
        kind: "note",
        tags: ["空间转录组", "空间域"],
      },
    ],
  },
  {
    id: "kn-root-inbox",
    path: "inbox",
    title: "待整理备忘",
    kind: "folder",
    children: [
      {
        id: "kn-orphan-memo",
        path: "inbox/lab-equipment-memo.md",
        title: "冷冻切片机维护备忘",
        kind: "note",
        tags: [],
      },
    ],
  },
];

export const INITIAL_KNOWLEDGE_DOCS: Record<string, KnowledgeDocument> = {
  "protocols/scvi-integration.md": {
    path: "protocols/scvi-integration.md",
    title: "scVI 跨组织整合标准参数",
    updatedAt: Date.now() - 600_000,
    tags: ["scRNA-seq", "scVI", "肺肠轴"],
    content: [
      "# scVI 跨组织整合标准参数",
      "",
      "- 隐空间维度：`n_latent = 30`",
      "- 基因分布假设：`gene_likelihood = 'nb'`",
      "- 批次键：`tissue_batch`（保留生物学条件 `condition` 不校正）",
      "- 目标指标：`iLISI >= 2.1`，`cLISI <= 1.08`",
      "- 下游统计见 [[protocols/pseudobulk-deseq2|拟批量差异表达核查清单]] 与 [[findings/il17-axis-markers|IL17A+ 黏膜迁移亚群标志基因]]，方法参考 @lit-001。",
    ].join("\n"),
  },
  "protocols/pseudobulk-deseq2.md": {
    path: "protocols/pseudobulk-deseq2.md",
    title: "拟批量差异表达核查清单",
    updatedAt: Date.now() - 1_200_000,
    tags: ["DESeq2", "统计审核", "scRNA-seq"],
    content: "# 拟批量差异表达核查清单\n\n按供体样本聚合原始 counts，严禁将单细胞直接视作独立生物学重复。上游整合遵循 [[protocols/scvi-integration]]，关键标记基因见 [[findings/il17-axis-markers]]。\n",
  },
  "protocols/harmony-benchmark.md": {
    path: "protocols/harmony-benchmark.md",
    title: "Harmony 与 scVI 批次混合基准",
    updatedAt: Date.now() - 1_500_000,
    tags: ["scRNA-seq", "scVI"],
    content: "# Harmony 与 scVI 批次混合基准\n\n在高异质性跨组织队列中，[[protocols/scvi-integration]] 的 iLISI 较 Harmony 提升 18%，拟批量检验遵循 [核查清单](./pseudobulk-deseq2.md)。\n",
  },
  "findings/il17-axis-markers.md": {
    path: "findings/il17-axis-markers.md",
    title: "IL17A+ 黏膜迁移亚群标志基因",
    updatedAt: Date.now() - 2_400_000,
    tags: ["IL17A", "肺肠轴"],
    content: "# IL17A+ 黏膜迁移亚群标志基因\n\n核心上调基因：`CCR6`、`RORC`、`IL23R`、`S100A8`（FDR < 0.01）。基于 [[protocols/scvi-integration]] 识别，并与 [[findings/lung-gut-macrophage]] 存在空间共定位。\n",
  },
  "findings/lung-gut-macrophage.md": {
    path: "findings/lung-gut-macrophage.md",
    title: "肺泡-肠黏膜巨噬细胞共定位",
    updatedAt: Date.now() - 2_800_000,
    tags: ["肺肠轴", "巨噬细胞"],
    content: "# 肺泡-肠黏膜巨噬细胞共定位\n\n跨组织巨噬细胞亚群共享趋化轴通路，整合参数参考 [[protocols/scvi-integration]] 与 [[findings/il17-axis-markers]]。\n",
  },
  "findings/rare-cell-recall.md": {
    path: "findings/rare-cell-recall.md",
    title: "稀有免疫亚群召回率评估",
    updatedAt: Date.now() - 3_100_000,
    tags: ["scRNA-seq", "肺肠轴"],
    content: "# 稀有免疫亚群召回率评估\n\n对比 [[protocols/harmony-benchmark]] 与 [[protocols/scvi-integration]]，稀有 IL17A+ 亚群召回率维持 >= 92%。\n",
  },
  "virome/virome-assembly-hub.md": {
    path: "virome/virome-assembly-hub.md",
    title: "宏病毒组组装与宿主预测",
    updatedAt: Date.now() - 3_600_000,
    tags: ["宏病毒组", "噬菌体"],
    content: "# 宏病毒组组装与宿主预测\n\n端到端宏病毒组管线总控文档：串联 [[virome/checkv-quality]] 质量评估与 [[virome/iphop-host]] 宿主推断。\n",
  },
  "virome/megahit-spades.md": {
    path: "virome/megahit-spades.md",
    title: "metaSPAdes 与 MEGAHIT 对比",
    updatedAt: Date.now() - 4_000_000,
    tags: ["宏病毒组", "组装"],
    content: "# metaSPAdes 与 MEGAHIT 对比\n\n高复杂度样本中 metaSPAdes 产出更长病毒 contig，纳入 [[virome/virome-assembly-hub]] 与 [[virome/checkv-quality]] 基准评估。\n",
  },
  "virome/checkv-quality.md": {
    path: "virome/checkv-quality.md",
    title: "CheckV 病毒完整度质控阈值",
    updatedAt: Date.now() - 4_200_000,
    tags: ["宏病毒组", "CheckV"],
    content: "# CheckV 病毒完整度质控阈值\n\n保留 High-quality 与 Complete（completeness >= 90%、宿主污染 < 5%）序列，回流至 [[virome/virome-assembly-hub]]。\n",
  },
  "virome/iphop-host.md": {
    path: "virome/iphop-host.md",
    title: "iPHoP 噬菌体宿主预测置信度",
    updatedAt: Date.now() - 4_500_000,
    tags: ["宏病毒组", "噬菌体"],
    content: "# iPHoP 噬菌体宿主预测置信度\n\n设定综合置信度阈值 `score >= 90`，并结合 [[virome/crispr-spacer]] 交叉验证，结果汇总至 [[virome/virome-assembly-hub]]。\n",
  },
  "virome/crispr-spacer.md": {
    path: "virome/crispr-spacer.md",
    title: "CRISPR 间隔区宿主匹配验证",
    updatedAt: Date.now() - 4_800_000,
    tags: ["噬菌体", "宿主验证"],
    content: "# CRISPR 间隔区宿主匹配验证\n\n允许 <= 1 mismatch 的精确 CRISPR spacer 命中用于验证 [[virome/iphop-host]] 与 [[virome/virome-assembly-hub]] 的宿主归属。\n",
  },
  "spatial/visium-hd-qc.md": {
    path: "spatial/visium-hd-qc.md",
    title: "Visium HD 空间斑点质控",
    updatedAt: Date.now() - 5_100_000,
    tags: ["空间转录组", "VisiumHD"],
    content: "# Visium HD 空间斑点质控\n\n过滤门槛：UMI >= 500、线粒体占比 < 15%，联动 [[spatial/border-artifact]] 与 [[spatial/cell2location-deconv]]。\n",
  },
  "spatial/cell2location-deconv.md": {
    path: "spatial/cell2location-deconv.md",
    title: "Cell2location 空间反卷积参数",
    updatedAt: Date.now() - 5_400_000,
    tags: ["空间转录组", "反卷积"],
    content: "# Cell2location 空间反卷积参数\n\n以 [[protocols/scvi-integration]] 参考图谱作为细胞类型先验，质控斑点来自 [[spatial/visium-hd-qc]]。\n",
  },
  "spatial/border-artifact.md": {
    path: "spatial/border-artifact.md",
    title: "组织边缘离群斑点剔除规程",
    updatedAt: Date.now() - 5_800_000,
    tags: ["空间转录组", "VisiumHD"],
    content: "# 组织边缘离群斑点剔除规程\n\n剔除切片边缘折叠与低捕获区斑点，作为 [[spatial/visium-hd-qc]] 前置步骤。\n",
  },
  "spatial/spatial-domain.md": {
    path: "spatial/spatial-domain.md",
    title: "STAGATE 空间域聚类平滑参数",
    updatedAt: Date.now() - 6_100_000,
    tags: ["空间转录组", "空间域"],
    content: "# STAGATE 空间域聚类平滑参数\n\n基于 [[spatial/visium-hd-qc]] 质控矩阵与 [[spatial/cell2location-deconv]] 细胞比例划分黏膜微环境域。\n",
  },
  "inbox/lab-equipment-memo.md": {
    path: "inbox/lab-equipment-memo.md",
    title: "冷冻切片机维护备忘",
    updatedAt: Date.now() - 9_000_000,
    tags: [],
    content: "# 冷冻切片机维护备忘\n\n周五下午更换刀片并校准箱体温度至 -20°C，尚未归档到实验规程目录。\n",
  },
};

export const INITIAL_KNOWLEDGE_VAULTS: readonly KnowledgeVaultInfo[] = [
  {
    id: "vault-main",
    name: "肺肠轴科研知识库",
    path: "/research/lung-gut-kb",
    noteCount: 24,
    active: true,
  },
  {
    id: "vault-methods",
    name: "生信方法学归档库",
    path: "/research/bio-methods-kb",
    noteCount: 68,
    active: false,
  },
];

export const INITIAL_INSTITUTION_STATUS: InstitutionLoginStatus = {
  loggedIn: true,
  institution: "Example University Library",
  accountHint: "researcher@example.edu",
};

export const INITIAL_LITERATURE: readonly LiteratureRecord[] = [
  {
    id: "lit-001",
    title: "Probabilistic harmonization and annotation of single-cell transcriptomics data with deep generative models",
    authors: "Xu C., Lopez R., Mehlman E., Regier J., Jordan M. I., Yosef N.",
    journal: "Molecular Systems Biology",
    year: 2021,
    doi: "10.15252/msb.20209620",
    verification: "verified",
    category: "单细胞与空间转录组",
    abstractZh: "提出 scANVI 深度生成模型，在跨批次单细胞转录组整合中兼顾批次混合度与稀有细胞类型保真。",
    abstractEn: "Introduces scANVI, a semi-supervised deep generative model for probabilistic harmonization and annotation of single-cell datasets.",
    previewKind: "pdf",
    previewPath: "/research/papers/xu-2021-scanvi.pdf",
    pageCount: 12,
    lastPage: 1,
    importedAt: 1733900000000,
    url: "https://doi.org/10.15252/msb.20209620",
  },
  {
    id: "lit-002",
    title: "The gut-lung axis in respiratory mucosal immunity and microbial metabolite signaling",
    authors: "Budden K. F., Gellatly S. L., Wood D. L. A., Cooper M. A., Hansbro P. M.",
    journal: "Nature Reviews Microbiology",
    year: 2023,
    doi: "10.1038/s41579-023-00874-1",
    verification: "verified",
    category: "宏病毒组与微生物组",
    abstractZh: "系统综述肠道菌群短链脂肪酸经体循环调控肺泡巨噬细胞极化与黏膜屏障稳态的机制。",
    abstractEn: "Reviews how gut-derived short-chain fatty acids regulate alveolar macrophage polarization and pulmonary mucosal homeostasis.",
    previewKind: "html",
    previewPath: "drone-html://demo-token/lit-002/summary.html",
    pageCount: 16,
    lastPage: 1,
    importedAt: 1734000000000,
    url: "https://doi.org/10.1038/s41579-023-00874-1",
  },
  {
    id: "lit-003",
    title: "Benchmarking atlas-level data integration in single-cell genomics",
    authors: "Luecken M. D., Büttner M., Chaichoompu K., Danese A., Theis F. J.",
    journal: "Nature Methods",
    year: 2022,
    doi: "10.1038/s41592-021-01336-8",
    verification: "conflict",
    category: "方法学与基准评测",
    abstractZh: "系统评测 16 种单细胞图谱整合算法在批次去除与生物学变异保留之间的权衡（注：本地 BibTeX 页码与 Crossref 存在 1 页偏差）。",
    abstractEn: "Benchmarks 16 atlas-level single-cell integration methods across batch removal and bio-conservation metrics.",
    previewKind: "pdf",
    previewPath: "/research/papers/luecken-2022-scib.pdf",
    pageCount: 14,
    lastPage: 4,
    importedAt: 1733950000000,
    url: "https://doi.org/10.1038/s41592-021-01336-8",
    suggestedMetadata: {
      journal: "Nature Methods (19: 41–50)",
      year: 2022,
      doi: "10.1038/s41592-021-01336-8",
    },
  },
];

export const INITIAL_PROJECTS: readonly ProjectSpace[] = [
  {
    id: "proj-1",
    name: "肺肠轴单细胞多组学",
    cwd: "/research/lung-gut-atlas",
    trusted: true,
    sessionCount: 6,
    archived: false,
    background:
      "整合 6 例配对供体的肺泡灌洗液与结肠黏膜单细胞转录组（124,860 细胞），解析 IL17A+ 黏膜迁移亚群的跨器官信号通路。",
    goals: [
      { id: "g-1", title: "完成 12 万细胞 scVI 与 Harmony 批次校正对比评估（iLISI ≥ 2.1）", done: true },
      { id: "g-2", title: "核验 IL17A+ 黏膜迁移亚群拟批量 DESeq2 协变量与 FDR 校正", done: false },
      { id: "g-3", title: "导出 Fig. 2B 出版级矢量图与可复现 R/Python 脚本文档", done: false },
    ],
    recentBatches: [
      {
        id: "batch-101",
        title: "scVI v3 跨组织隐空间训练（4×A100）",
        status: "running",
        updatedAt: "今天 13:22",
        summary: "Epoch 170/250，验证集 ELBO 收敛平稳，预计剩余 14 分钟。",
      },
      {
        id: "batch-100",
        title: "Harmony vs scVI LISI 基准评测",
        status: "done",
        updatedAt: "今天 11:05",
        summary: "scVI iLISI=2.34、cLISI=1.04，稀有亚群召回率领先 Harmony 9.2%。",
      },
    ],
  },
  {
    id: "proj-2",
    name: "宏病毒组组装管线",
    cwd: "/research/virome-pipeline",
    trusted: true,
    sessionCount: 3,
    archived: false,
    background:
      "面向肠道与呼吸道宏基因组测序样本的病毒 contig 组装、CheckV 质量评估与 CRISPR 宿主预测标准化流程。",
    goals: [
      { id: "g-4", title: "筛查 CheckV 完整度 > 90% 的候选噬菌体基因组", done: true },
      { id: "g-5", title: "在 BioHPC Slurm GPU 队列完成宿主预测交叉验证", done: false },
    ],
    recentBatches: [
      {
        id: "batch-201",
        title: "CheckV Batch-2 完整度与污染度质控",
        status: "done",
        updatedAt: "昨天 21:21",
        summary: "保留 37 条高质量完整候选噬菌体，零宿主基因组残留。",
      },
    ],
  },
];

export const INITIAL_ACCOUNT_QUOTA: AccountQuotaSnapshot = {
  accountName: "Gyoungwe",
  provider: "anthropic",
  tier: "Pro",
  fiveHourRemainingPct: 78,
  sevenDayRemainingPct: 42,
  providers: [
    {
      provider: "anthropic",
      accountName: "Gyoungwe",
      tier: "Pro",
      fiveHourRemainingPct: 78,
      sevenDayRemainingPct: 42,
    },
    {
      provider: "google",
      accountName: "researcher@example.edu",
      tier: "AI Ultra",
      fiveHourRemainingPct: 91,
      sevenDayRemainingPct: 68,
    },
  ],
};

export const INITIAL_MEMORY_ITEMS: readonly MemoryItem[] = [
  {
    id: "mem-proj-1",
    scope: "project",
    title: "scVI 批次校正基准参数",
    content: "固定 n_latent=30、gene_likelihood='nb'，仅校正 tissue_batch，保留 condition 生物学差异。",
    projectCwd: "/research/lung-gut-atlas",
    updatedAt: Date.now() - 180_000,
  },
  {
    id: "mem-proj-2",
    scope: "project",
    title: "拟批量差异检验红线",
    content: "必须按 donor 聚合原始 counts 后运行 DESeq2，严禁以单细胞数作为独立生物学重复。",
    projectCwd: "/research/lung-gut-atlas",
    updatedAt: Date.now() - 420_000,
  },
  {
    id: "mem-global-1",
    scope: "global",
    title: "科研绘图与引文规范",
    content: "所有统计图默认标注 n、误差线定义与多重校正方法；引文 DOI 需经 Crossref 核验。",
    updatedAt: Date.now() - 900_000,
  },
];

export interface MockKnowledgeProposalFixture extends KnowledgeProposal {
  proposedMarkdown: string;
  currentMarkdown?: string;
  warnings?: string[];
}

export const INITIAL_KNOWLEDGE_PROPOSALS: readonly MockKnowledgeProposalFixture[] = [
  {
    id: "kp-create-spatial-qc",
    proposalHash: "sha256:9f3c2a1e7b4d08c1",
    title: "空间转录组斑点质控与边界过滤规程",
    targetPath: "protocols/spatial-spot-qc.md",
    summary: "沉淀 Visium HD 空间转录组斑点过滤阈值（UMI ≥ 500、线粒体占比 < 15%）与组织边界离群点剔除流程，便于跨切片复现。",
    kind: "create",
    sourceProjectCwd: "/research/lung-gut-atlas",
    sourceProjectName: "肺肠轴单细胞图谱",
    sourceSessionTitle: "Visium HD 肺泡-肠黏膜空间共定位分析",
    modelReviewSummary: "结构完整，阈值与实验记录一致，建议直接写入 protocols/ 目录。",
    createdAt: "2026-12-13T10:30:00.000Z",
    status: "pending",
    proposedMarkdown: [
      "# 空间转录组斑点质控与边界过滤规程",
      "",
      "## 核心质控阈值",
      "- 单斑点最小 UMI 数：`n_counts >= 500`",
      "- 线粒体基因占比上限：`pct_counts_mt < 15%`",
      "- 至少检出基因数：`n_genes_by_counts >= 250`",
      "",
      "## 边界离群点剔除",
      "- 仅保留组织掩膜内且 6 邻域至少含 2 个有效斑点的区域",
      "- 下游整合沿用 [[protocols/scvi-integration|scVI 跨组织整合标准参数]]",
    ].join("\n"),
    diffPreview: [
      "--- /dev/null",
      "+++ b/protocols/spatial-spot-qc.md",
      "@@ -0,0 +1,10 @@",
      "+# 空间转录组斑点质控与边界过滤规程",
      "+",
      "+## 核心质控阈值",
      "+- 单斑点最小 UMI 数：`n_counts >= 500`",
      "+- 线粒体基因占比上限：`pct_counts_mt < 15%`",
      "+- 至少检出基因数：`n_genes_by_counts >= 250`",
      "+",
      "+## 边界离群点剔除",
      "+- 仅保留组织掩膜内且 6 邻域至少含 2 个有效斑点的区域",
      "+- 下游整合沿用 [[protocols/scvi-integration|scVI 跨组织整合标准参数]]",
    ].join("\n"),
  },
  {
    id: "kp-update-scvi",
    proposalHash: "sha256:4a8e1c6f9d2b73e0",
    title: "scVI 跨组织整合标准参数",
    targetPath: "protocols/scvi-integration.md",
    summary: "补充早停轮次 `early_stopping_patience = 20` 与稀有亚群召回门槛 `IL17A+ recall >= 92%`，并细化高异质性队列的 `n_latent` 调参建议。",
    kind: "update",
    sourceProjectCwd: "/research/lung-gut-atlas",
    sourceProjectName: "肺肠轴单细胞图谱",
    sourceSessionTitle: "肺肠轴单细胞多组学图谱整合（Harmony + scVI）",
    modelReviewSummary: "仅增补两项已验证参数并保留原有基线约束，无结构冲突风险。",
    createdAt: "2026-12-13T11:15:00.000Z",
    status: "pending",
    currentMarkdown: [
      "# scVI 跨组织整合标准参数",
      "",
      "- 隐空间维度：`n_latent = 30`",
      "- 基因分布假设：`gene_likelihood = 'nb'`",
      "- 批次键：`tissue_batch`（保留生物学条件 `condition` 不校正）",
      "- 目标指标：`iLISI >= 2.1`，`cLISI <= 1.08`",
    ].join("\n"),
    proposedMarkdown: [
      "# scVI 跨组织整合标准参数",
      "",
      "- 隐空间维度：`n_latent = 30`（高异质性跨器官队列可扩至 `40`）",
      "- 基因分布假设：`gene_likelihood = 'nb'`",
      "- 训练早停：`early_stopping = True`，`early_stopping_patience = 20`",
      "- 批次键：`tissue_batch`（保留生物学条件 `condition` 不校正）",
      "- 目标指标：`iLISI >= 2.1`，`cLISI <= 1.08`，`IL17A+ recall >= 92%`",
    ].join("\n"),
    diffPreview: [
      "--- a/protocols/scvi-integration.md",
      "+++ b/protocols/scvi-integration.md",
      "@@ -1,6 +1,7 @@",
      " # scVI 跨组织整合标准参数",
      " ",
      "-- 隐空间维度：`n_latent = 30`",
      "+- 隐空间维度：`n_latent = 30`（高异质性跨器官队列可扩至 `40`）",
      " - 基因分布假设：`gene_likelihood = 'nb'`",
      "+- 训练早停：`early_stopping = True`，`early_stopping_patience = 20`",
      " - 批次键：`tissue_batch`（保留生物学条件 `condition` 不校正）",
      "-- 目标指标：`iLISI >= 2.1`，`cLISI <= 1.08`",
      "+- 目标指标：`iLISI >= 2.1`，`cLISI <= 1.08`，`IL17A+ recall >= 92%`",
    ].join("\n"),
  },
];

export const INITIAL_MEMORY_PROPOSALS: readonly MemoryProposal[] = [
  {
    id: "prop-1",
    sourcePath: "protocols/scvi-integration.md",
    sourceSessionTitle: "肺肠轴单细胞多组学图谱整合（Harmony + scVI）",
    title: "肺肠轴稀有亚群保真阈值",
    summary: "当 cLISI ≤ 1.08 且 IL17A+ 亚群召回率 > 92% 时优先采用 scVI 隐空间，避免 Harmony 过度平滑。",
    suggestedScope: "project",
    status: "pending",
  },
  {
    id: "prop-2",
    sourcePath: "protocols/pseudobulk-deseq2.md",
    sourceSessionTitle: "宏病毒组 contig 组装与宿主预测核验",
    title: "跨课题统计审阅默认清单",
    summary: "所有 RNA-seq / scRNA-seq 差异表达报告须同时汇报供体重复数、协变量公式与 BH-FDR 阈值。",
    suggestedScope: "global",
    status: "pending",
  },
];

export const INITIAL_BUILTIN_EXTENSIONS: readonly BuiltinExtensionInfo[] = [
  { id: "ext-harness", name: "@gyoungwe/drone-harness", version: "2.4.0", description: "核心工具路由、权限审批与会话沙箱", enabled: true },
  { id: "ext-research", name: "pi-research", version: "1.8.2", description: "文献检索、DOI 交叉核验与双语摘要", enabled: true },
  { id: "ext-knowledge", name: "pi-knowledge", version: "1.6.1", description: "知识库双链索引、Diff 审阅与记忆沉淀", enabled: true },
  { id: "ext-analysis", name: "pi-analysis", version: "1.9.0", description: "单细胞/多组学脚本执行与统计核查", enabled: true },
  { id: "ext-lab-tools", name: "pi-lab-tools", version: "1.3.4", description: "SSH / Slurm 集群作业监控与配额状态栏", enabled: true },
  { id: "ext-bots", name: "pi-bots", version: "2.1.0", description: "五位科研助手协同工作与任务交接", enabled: true },
];

export const INITIAL_LOCAL_EXTENSIONS: readonly LocalExtensionEntry[] = [
  {
    id: "local-ext-1",
    path: "~/dev/my-bio-ext",
    label: "my-bio-ext",
    enabled: true,
    loadedAt: Date.now() - 3_600_000,
  },
];

export const INITIAL_HOSTS: readonly ComputeHost[] = [
  { id: "host-hpc-01", label: "BioHPC · Slurm GPU", address: "hpc01.lab.edu", scheduler: "slurm", online: true, cpuUsage: 0.64, memUsage: 0.72 },
  { id: "host-ws-02", label: "Lab Workstation", address: "10.0.4.22", scheduler: "ssh", online: true, cpuUsage: 0.28, memUsage: 0.41 },
];

export const INITIAL_JOBS: readonly ComputeJob[] = [
  {
    id: "job-4821",
    hostId: "host-hpc-01",
    projectDir: "/research/lung-gut-atlas",
    name: "scvi_lung_gut_v3",
    state: "running",
    progress: 0.68,
    elapsed: "24m 12s",
    command: "sbatch --gres=gpu:a100:4 scripts/scvi_lung_gut_v3.sbatch --latent 30 --epochs 250",
    logSnippet:
      "[13:18:04] Loaded AnnData (124860 cells x 4000 HVGs)\n[13:34:19] Epoch 170/250 | train_loss=1182.4 | val_elbo=1209.1 | lr=1.0e-3",
  },
  {
    id: "job-4819",
    hostId: "host-hpc-01",
    projectDir: "/research/virome-pipeline",
    name: "checkv_virome_batch2",
    state: "succeeded",
    progress: 1,
    elapsed: "11m 04s",
    command: "checkv end_to_end contigs_batch2.fa out/checkv_batch2 -t 32",
    logSnippet:
      "[21:10:02] Running CheckV v1.0.3 on 412 viral contigs\n[21:21:06] Complete: 37 high-quality (>90% completeness), 0 host contamination",
  },
];

export const INITIAL_SCHEDULES: readonly ScheduleEntry[] = [
  {
    id: "sch-1",
    botId: "dragonfly",
    title: "每日 pubmed 肺肠轴新文献巡航",
    task: "检索过去 24 小时 PubMed 与 bioRxiv 中涉及 gut-lung axis / single-cell / IL17A 的新发表文献，核验 DOI 并写入知识库文献简报。",
    rhythm: "每天 08:30",
    enabled: true,
    nextRunAt: new Date(Date.now() + 14 * 3_600_000).toISOString(),
    lastRunAt: new Date(Date.now() - 10 * 3_600_000).toISOString(),
    lastOutcome: "passed",
    recentRuns: [
      {
        id: "sr-101",
        startedAt: new Date(Date.now() - 10 * 3_600_000).toISOString(),
        finishedAt: new Date(Date.now() - 10 * 3_600_000 + 82_000).toISOString(),
        outcome: "passed",
        summary: "命中 6 篇新文献，已完成 DOI 交叉核验并归档 3 篇高相关论文。",
      },
      {
        id: "sr-100",
        startedAt: new Date(Date.now() - 34 * 3_600_000).toISOString(),
        finishedAt: new Date(Date.now() - 34 * 3_600_000 + 64_000).toISOString(),
        outcome: "passed",
        summary: "命中 2 篇预印本，无重复条目。",
      },
    ],
  },
  {
    id: "sch-2",
    botId: "ant",
    title: "每周知识库孤立双链整理",
    task: "扫描当前知识库中缺少反向链接与标签的笔记，生成可审阅的整理建议草稿，不直接覆盖正文。",
    rhythm: "每周五 18:00",
    enabled: true,
    nextRunAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    lastRunAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
    lastOutcome: "passed",
    recentRuns: [
      {
        id: "sr-201",
        startedAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
        finishedAt: new Date(Date.now() - 4 * 86_400_000 + 45_000).toISOString(),
        outcome: "passed",
        summary: "巡检 42 篇笔记，提出 4 条双链补全与 2 条标签合并建议。",
      },
    ],
  },
];

export const INITIAL_MODELS: readonly ModelInfo[] = [
  { provider: "anthropic", id: "claude-opus-4-6", label: "Claude Opus 4.6", contextWindow: 1_000_000, enabled: true, supportsVision: true },
  { provider: "antigravity", id: "gemini-3.1-pro", label: "Gemini 3.1 Pro", contextWindow: 1_000_000, enabled: false, supportsVision: true },
  { provider: "antigravity", id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6", contextWindow: 1_000_000, enabled: false, supportsVision: true },
  { provider: "google", id: "gemini-3.5-pro", label: "Gemini 3.5 Pro", contextWindow: 1_000_000, enabled: true, supportsVision: true },
  { provider: "deepseek", id: "deepseek-r1", label: "DeepSeek R1", contextWindow: 128_000, enabled: true, supportsVision: false },
];

export const INITIAL_PROVIDERS: readonly ProviderAuthInfo[] = [
  { provider: "anthropic", label: "Anthropic", authKind: "oauth", connected: true, accountHint: "Gyoungwe · Pro 5h/7d" },
  { provider: "antigravity", label: "Antigravity", authKind: "oauth", connected: false },
  { provider: "google", label: "Google Gemini", authKind: "oauth", connected: true, accountHint: "researcher@example.edu" },
  { provider: "deepseek", label: "DeepSeek API", authKind: "api-key", connected: true, accountHint: "sk-••••9f2a" },
];

export const INITIAL_SKILLS: readonly SkillCatalogEntry[] = [
  {
    id: "skill-nature-figure",
    repo: "drone-bio/bio-skills",
    name: "nature-figure",
    version: "2.3.1",
    summaryZh: "出版级科研多面板绘图、色盲友好色板与矢量导出规范",
    summaryEn: "Publication-ready scientific multi-panel plotting and vector export",
    detailMarkdown:
      "# nature-figure\n\n面向 *Nature* / *Cell* / *Science* 期刊投稿的多面板科研绘图规范。\n\n## 核心能力\n- 支持 Python/Matplotlib 与 R/ggplot2 双链路\n- 自动校验字号、误差线定义与 DPI 分辨率（≥300 DPI / 矢量 PDF）\n- 内置 Okabe-Ito 色盲友好调色板与统计显著性标注模板\n\n## 适用场景\n在单细胞图谱、差异表达火山图、多组学热图导出前自动执行视觉与统计核验。\n",
    updatable: true,
    source: "builtin",
  },
  {
    id: "skill-nature-ref-verifier",
    repo: "drone-bio/bio-skills",
    name: "nature-ref-verifier",
    version: "1.9.0",
    summaryZh: "多源交叉核验参考文献作者、年份、DOI 与卷期页码",
    summaryEn: "Multi-source bibliographic verification across Crossref and PubMed",
    detailMarkdown:
      "# nature-ref-verifier\n\n## 核验流程\n- 逐字段对比 Crossref / PubMed 的 DOI、卷期与页码偏差\n- 输出结构化核验报告并标记冲突条目\n- 支持一键同步修正至本地文献库\n",
    updatable: false,
    source: "builtin",
  },
  {
    id: "skill-drone-scvi-qc",
    repo: "Gyoungwe/drone-plugins",
    name: "scvi-batch-qc",
    version: "1.2.0",
    summaryZh: "单细胞跨组织整合质控（iLISI / cLISI / 稀有亚群召回基准）",
    summaryEn: "Single-cell cross-tissue integration QC (iLISI / cLISI / rare-cluster recall)",
    detailMarkdown:
      "# scvi-batch-qc\n\n## 质控红线\n- 自动评估 `iLISI ≥ 2.1` 与 `cLISI ≤ 1.08` 指标\n- 防止 Harmony 在强批次效应下过度平滑稀有亚群\n- 输出可复现 Jupyter / Python 审阅清单\n",
    updatable: true,
    source: "user",
  },
  {
    id: "skill-kb-tidy",
    repo: "drone-lab/knowledge-skills",
    name: "kb-tidy",
    version: "1.4.2",
    summaryZh: "自动巡检知识库孤立双链、重复标签与断链引用",
    summaryEn: "Audits orphan wikilinks, duplicate tags, and broken knowledge base links",
    detailMarkdown:
      "# kb-tidy\n\n## 巡检项\n- 扫描 Markdown frontmatter 与双向链接\n- 生成可审阅 Diff 补丁，默认不破坏原始笔记\n",
    updatable: true,
    source: "builtin",
  },
];

export const INITIAL_INTEGRATIONS: readonly IntegrationToggleEntry[] = [
  {
    id: "int-acp-claude",
    kind: "acp",
    name: "Claude Code",
    detail: "/usr/local/bin/claude · v2.1.18",
    binaryPath: "/usr/local/bin/claude",
    version: "2.1.18",
    fullPermission: true,
    toolRouting: true,
    available: true,
    enabled: true,
  },
  {
    id: "int-acp-codex",
    kind: "acp",
    name: "OpenAI Codex CLI",
    detail: "/opt/homebrew/bin/codex · v0.42.0",
    binaryPath: "/opt/homebrew/bin/codex",
    version: "0.42.0",
    fullPermission: true,
    toolRouting: true,
    available: true,
    enabled: true,
  },
  {
    id: "int-acp-agy",
    kind: "acp",
    name: "Antigravity CLI",
    detail: "/opt/homebrew/bin/agy · v1.9.4",
    binaryPath: "/opt/homebrew/bin/agy",
    version: "1.9.4",
    fullPermission: true,
    toolRouting: false,
    available: true,
    enabled: false,
  },
  {
    id: "int-mcp-pubmed",
    kind: "mcp",
    name: "PubMed & Crossref MCP",
    detail: "stdio · npx -y @drone/pubmed-mcp",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@drone/pubmed-mcp"],
    enabled: true,
  },
  {
    id: "int-mcp-slurm",
    kind: "mcp",
    name: "BioHPC Slurm Bridge MCP",
    detail: "https · https://slurm-mcp.lab.edu/sse",
    transport: "https",
    url: "https://slurm-mcp.lab.edu/sse",
    enabled: true,
  },
];

export const INITIAL_SETTINGS: DroneSettingsSnapshot = {
  language: "zh",
  defaultModel: "anthropic/claude-opus-4-6",
  autoCompact: true,
  compactionMaxTriggerTokens: null,
  permissionMode: "default",
  fastBrainEnabled: true,
  fastBrainModel: "jev-fast-v1",
  fastBrainLatencyMs: 12,
  translationModel: "google/gemini-3.5-pro",
  webdavUrl: "https://dav.lab.edu/research/drone-kb",
  webdavUsername: "gyoungwe",
  webdavPasswordSet: true,
  webdavEnabled: true,
};

/** Generate N synthetic research turns (Markdown + LaTeX + Python/R) for 200-turn stress benchmarking. */
export function generateStressTurns(count = 200): ChatMessage[] {
  const turns: ChatMessage[] = [];
  const baseTs = Date.now() - count * 15_000;
  for (let i = 0; i < count; i++) {
    turns.push({
      id: `stress-u-${i}`,
      role: "user",
      createdAt: baseTs + i * 15_000,
      content: `第 ${i + 1} 轮：请核查亚群 C${i % 12} 在批次 B${i % 4} 下的差异显著性与效应量。`,
    });
    turns.push({
      id: `stress-a-${i}`,
      role: "assistant",
      botId: i % 2 === 0 ? "bee" : "beetle",
      tokens: 320 + (i % 7) * 64,
      createdAt: baseTs + i * 15_000 + 3_000,
      content: [
        `### 亚群 C${i % 12} 检验结果（第 ${i + 1} 轮）`,
        `效应量 $\\log_2\\mathrm{FC} = ${(1.2 + (i % 9) * 0.15).toFixed(2)}$，校正显著性 $q = 1.4 \\times 10^{-${3 + (i % 5)}}$。`,
        "```python",
        `res = de_table.query("cluster == 'C${i % 12}' and padj < 0.01")`,
        "```",
      ].join("\n"),
    });
  }
  return turns;
}

const MOCK_PAPER_EXCERPTS: Record<string, { readonly methods: string; readonly results: string }> = {
  "lit-001": {
    methods:
      "scANVI extends the scVI variational autoencoder with a semi-supervised cell-type latent variable. Counts are modelled with a zero-inflated negative binomial likelihood conditioned on batch, and labels are propagated through the latent space with a mixture prior, enabling annotation transfer from a reference atlas to unlabelled query datasets.",
    results:
      "Across 13 integration tasks, scANVI achieved the highest combined bio-conservation score while maintaining competitive batch mixing (kBET, iLISI). Rare populations below 1% abundance retained distinct clusters, and label transfer accuracy exceeded 0.92 on held-out lung and PBMC donors.",
  },
  "lit-002": {
    methods:
      "We synthesise clinical cohorts, germ-free and antibiotic-treated murine models, and metabolomic profiling to trace how gut-derived microbial products reach the lung. Particular emphasis is placed on short-chain fatty acids (SCFAs) acting through FFAR2/FFAR3 and HDAC inhibition in haematopoietic precursors.",
    results:
      "Propionate and butyrate reprogram bone-marrow precursors towards alternatively activated alveolar macrophages, dampening Th2-driven airway inflammation. Dysbiosis reduces circulating SCFAs and is associated with exacerbations in asthma, COPD and respiratory viral infection.",
  },
  "lit-003": {
    methods:
      "We benchmarked 16 integration methods on 13 tasks comprising 85 batches and over 1.2 million cells. Performance was scored with 14 metrics grouped into batch removal (kBET, iLISI, ASW batch, graph connectivity, PCR) and bio-conservation (NMI, ARI, cLISI, isolated label scores, trajectory and cell-cycle conservation).",
    results:
      "scANVI, Scanorama, scVI and scGen ranked highest on complex atlas tasks, whereas Harmony performed well on simpler tasks but tended to over-correct when batch effects were strong. Highly variable gene selection consistently improved results, and scaling the input often traded bio-conservation for batch removal.",
  },
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Builds a self-contained `data:text/html;charset=utf-8,...` preview that mimics an academic
 * paper's first page (title block, authors, journal/year/DOI, two-column abstract, methods and
 * results excerpts). Zero external network dependencies so the native WebView renders it offline.
 * Colors come exclusively from the Paper & Ink `LIGHT_PALETTE` tokens.
 */
export function buildMockPaperPreviewUrl(rec: LiteratureRecord, page = 1): string {
  const p = LIGHT_PALETTE;
  const totalPages = Math.max(1, rec.pageCount ?? 12);
  const clampedPage = Math.max(1, Math.min(totalPages, page));
  const excerpt = MOCK_PAPER_EXCERPTS[rec.id] ?? {
    methods: `${rec.abstractEn} The full methods section is available in the imported PDF; this mock preview reproduces the academic page layout.`,
    results: "Key quantitative findings will appear here once the PDF has been parsed by the Drone literature pipeline.",
  };
  const css = [
    `html,body{margin:0;padding:0;background:${p.canvas};color:${p.ink};}`,
    `body{font-family:"Charter","Iowan Old Style","Times New Roman",Georgia,serif;font-size:13.5px;line-height:1.58;}`,
    `.page{max-width:780px;margin:20px auto;padding:40px 48px 52px;background:${p.surface};border:1px solid ${p.border};box-shadow:0 1px 3px ${p.backdrop};}`,
    `.journal{display:flex;justify-content:space-between;font-family:-apple-system,"Helvetica Neue",sans-serif;font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:${p.inkMuted};border-bottom:2px solid ${p.ink};padding-bottom:6px;}`,
    `h1{font-size:22px;line-height:1.25;font-weight:600;margin:20px 0 10px;}`,
    `.authors{font-size:13px;color:${p.inkMuted};margin-bottom:4px;}`,
    `.doi{font-family:Menlo,monospace;font-size:11px;color:${p.inkSubtle};margin-bottom:16px;}`,
    `.abstract{border-top:1px solid ${p.border};border-bottom:1px solid ${p.border};padding:12px 0;margin-bottom:16px;column-count:2;column-gap:26px;text-align:justify;hyphens:auto;}`,
    `.abstract p{margin:0 0 8px;}`,
    `.label{font-family:-apple-system,"Helvetica Neue",sans-serif;font-weight:700;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${p.ink};}`,
    `.body{column-count:2;column-gap:26px;text-align:justify;hyphens:auto;}`,
    `h2{font-family:-apple-system,"Helvetica Neue",sans-serif;font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin:0 0 6px;break-after:avoid;}`,
    `.body p{margin:0 0 12px;text-indent:1.2em;}`,
    `.footer{margin-top:20px;border-top:1px solid ${p.border};padding-top:8px;font-family:-apple-system,"Helvetica Neue",sans-serif;font-size:10px;color:${p.inkSubtle};display:flex;justify-content:space-between;}`,
  ].join("");
  const pageSection = clampedPage === 1
    ? `<h1>${escapeHtml(rec.title)}</h1>` +
      `<div class="authors">${escapeHtml(rec.authors)}</div>` +
      `<div class="doi">https://doi.org/${escapeHtml(rec.doi)}</div>` +
      `<section class="abstract"><p><span class="label">Abstract</span> ${escapeHtml(rec.abstractEn)}</p>` +
      `<p><span class="label">摘要</span> ${escapeHtml(rec.abstractZh)}</p></section>` +
      `<section class="body"><h2>1 · Methods</h2><p>${escapeHtml(excerpt.methods)}</p>` +
      `<h2>2 · Results</h2><p>${escapeHtml(excerpt.results)}</p></section>`
    : `<section class="body">` +
      `<h2>${clampedPage <= 3 ? "2 · Experimental Design & Cohorts" : clampedPage <= 7 ? "3 · Quantitative Results & Validation" : "4 · Discussion & Reproducibility"} (p. ${clampedPage})</h2>` +
      `<p>${escapeHtml(excerpt.methods)}</p>` +
      `<p>${escapeHtml(excerpt.results)}</p>` +
      `<p>Across paired donor replicates (n = 6, FDR &lt; 0.05), latent harmonization preserves rare cell states while controlling batch variance (iLISI &ge; 2.1). Select any passage on page ${clampedPage} to trigger automatic academic translation.</p>` +
      `</section>`;
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escapeHtml(rec.title)}</title><style>${css}</style></head><body>` +
    `<article class="page">` +
    `<div class="journal"><span>${escapeHtml(rec.journal)}</span><span>${rec.year} · p. ${clampedPage}/${totalPages}</span></div>` +
    pageSection +
    `<div class="footer"><span>${escapeHtml(rec.journal)} · ${rec.year}</span><span>p. ${clampedPage} / ${totalPages}</span></div>` +
    `</article></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

export interface MockMcpAppFixture {
  readonly serverName: string;
  readonly resourceUri: string;
  readonly title: string;
  readonly pendingApprovalDomains: readonly string[];
}

export const INITIAL_MCP_APPS: readonly MockMcpAppFixture[] = [
  {
    serverName: "molstar-protein",
    resourceUri: "ui://molstar-protein/pocket-viewer",
    title: "蛋白结合口袋与差异表达交互视图",
    pendingApprovalDomains: ["https://cdn.rcsb.org", "https://files.rcsb.org"],
  },
];
