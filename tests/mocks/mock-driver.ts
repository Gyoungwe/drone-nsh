import { isSameProjectScope, matchesProjectScope, resolveJobProjectDir } from "../../src/app/job-project-scope";
import { createMockSlidesApi } from "./mock-slides";
import { buildBreakUiMockDataset, type BreakUiDatasetMode } from "./worst-case-fixtures";
import {
  buildContextUsage,
  buildMockPaperPreviewUrl,
  DEMO_ASK_REQUEST,
  DEMO_PERMISSION_REQUEST,
  generateStressTurns,
  INITIAL_ACCOUNT_QUOTA,
  INITIAL_BOTS,
  INITIAL_BUILTIN_EXTENSIONS,
  INITIAL_HOSTS,
  INITIAL_INSTITUTION_STATUS,
  INITIAL_INTEGRATIONS,
  INITIAL_JOBS,
  INITIAL_KNOWLEDGE_DOCS,
  INITIAL_KNOWLEDGE_PROPOSALS,
  INITIAL_KNOWLEDGE_TREE,
  INITIAL_KNOWLEDGE_VAULTS,
  type MockKnowledgeProposalFixture,
  INITIAL_LITERATURE,
  INITIAL_LOCAL_EXTENSIONS,
  INITIAL_MCP_APPS,
  INITIAL_MEMORY_ITEMS,
  INITIAL_MEMORY_PROPOSALS,
  INITIAL_MESSAGES,
  INITIAL_MODELS,
  INITIAL_PROJECTS,
  INITIAL_PROVIDERS,
  INITIAL_SCHEDULES,
  INITIAL_SESSIONS,
  INITIAL_SETTINGS,
  INITIAL_SKILLS,
  INITIAL_SUBAGENT_HANDOFFS,
} from "./mock-fixtures";
import {
  MOCK_BIOCONTEXT_DIRECTIONS,
  MOCK_BIOCONTEXT_ITEMS,
  MOCK_BIOCONTEXT_RUNTIME,
  MOCK_BIOCONTEXT_TOOLS_BY_ID,
} from "./mock-biocontext-catalog";
import {
  MOCK_CONNECTOR_CATALOG_ITEMS,
  MOCK_CONNECTOR_CATALOG_SOURCES,
} from "./mock-connector-catalog";
import {
  MOCK_SKILL_CATALOG_BLUEPRINTS,
  MOCK_SKILL_CATALOG_SOURCES,
} from "./mock-skill-catalog";
import { isSafeUsageKey, isValidUsageCategory } from "../../src/lib/usage-telemetry";
import { buildDefaultProjectCwd } from "../../src/screens/projects/project-helpers";
import { providerTitle } from "../../src/client/model-options";
import type {
  ApproveActionInput,
  AskRequest,
  LiteratureAnnotation,
  BotSquadronMember,
  BuiltinExtensionInfo,
  ChatMessage,
  ComputeHost,
  ComputeJob,
  ConnectorCatalogItem,
  ConnectorCatalogSourceId,
  DroneClient,
  DroneEvent,
  DroneSettingsSnapshot,
  FastBrainCorpusStats,
  FastBrainDecisionPoint,
  FastBrainStatus,
  FileDiffPreview,
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  UpdateCheckResult,
  UpdateStatusSnapshot,
  InstitutionLoginStatus,
  InstallSkillResult,
  IntegrationToggleEntry,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeProposal,
  KnowledgeProposalPreview,
  KnowledgeVaultInfo,
  LiteratureRecord,
  LocalExtensionEntry,
  LocalLayaStatusView,
  MemoryItem,
  MemoryProposal,
  MobileLinkStatus,
    ModelInfo,
  PermissionDecision,
  PermissionRequest,
  ProjectSpace,
  ProviderAuthInfo,
  RemoteSkillCatalogItem,
  ResolveProposalOptions,
  ScheduleEntry,
  SessionSummary,
  SkillCatalogEntry,
  SlashCommandInfo,
  SubagentHandoffSnapshot,
  UsageCategory,
  UsageCounterItem,
  UsageDailyPoint,
  UsageModelItem,
  UsageRecommendation,
  UsageStatsReport,
  UsageTokenTotals,
} from "../../src/client/types";

function cloneKnowledgeNode(node: KnowledgeNode): KnowledgeNode {
  return {
    ...node,
    tags: node.tags ? [...node.tags] : undefined,
    children: node.children ? node.children.map(cloneKnowledgeNode) : undefined,
  };
}

function cloneHandoff(handoff: SubagentHandoffSnapshot): SubagentHandoffSnapshot {
  return {
    ...handoff,
    childMessages: handoff.childMessages.map((m) => ({ ...m })),
  };
}

function cloneMessage(msg: ChatMessage): ChatMessage {
  return {
    ...msg,
    processSteps: msg.processSteps ? msg.processSteps.map((s) => ({ ...s })) : undefined,
    subagentHandoff: msg.subagentHandoff ? cloneHandoff(msg.subagentHandoff) : undefined,
  };
}

function cloneBot(bot: BotSquadronMember): BotSquadronMember {
  return {
    ...bot,
    recentRuns: bot.recentRuns ? bot.recentRuns.map((r) => ({ ...r })) : undefined,
    handoffs: bot.handoffs ? bot.handoffs.map((h) => ({ ...h })) : undefined,
  };
}

function cloneProject(project: ProjectSpace): ProjectSpace {
  return {
    ...project,
    goals: project.goals ? project.goals.map((g) => ({ ...g })) : [],
    recentBatches: project.recentBatches ? project.recentBatches.map((b) => ({ ...b })) : [],
  };
}

function bumpPatchVersion(version: string): string {
  const parts = version.split(".");
  if (parts.length === 3 && /^\d+$/.test(parts[2]!)) {
    return `${parts[0]}.${parts[1]}.${Number(parts[2]) + 1}`;
  }
  return `${version}.1`;
}

function buildUnifiedDiff(path: string, before: string, after: string): string {
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  const lines: string[] = [`--- a/${path}`, `+++ b/${path}`];
  const max = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < max; i++) {
    const a = oldLines[i];
    const b = newLines[i];
    if (a === b) {
      if (a !== undefined) lines.push(` ${a}`);
    } else {
      if (a !== undefined) lines.push(`-${a}`);
      if (b !== undefined) lines.push(`+${b}`);
    }
  }
  return lines.join("\n");
}

export interface MockDriverConfig {
  kind: "mock";
  streamChunkDelayMs?: number;
  datasetMode?: BreakUiDatasetMode;
}

export interface MockDroneClient extends DroneClient {
  /** Load a 200-turn stress benchmark session into memory for perf verification. */
  seedStressSession(turnCount?: number): SessionSummary;
  /** Emit a synthetic live event (useful for interactive showcase & tests). */
  emitDemoEvent(event: DroneEvent): void;
}

/**
 * High-fidelity bioinformatics mock driver for instant zero-backend development & testing.
 */
export function createMockFixtureDriver(config?: Omit<MockDriverConfig, "kind">): MockDroneClient {
  const chunkDelayMs = config?.streamChunkDelayMs ?? 25;
  const listeners = new Set<(event: DroneEvent) => void>();
  const alt = config?.datasetMode && config.datasetMode !== "demo"
    ? buildBreakUiMockDataset(config.datasetMode)
    : null;
  const sessions = (alt ? alt.sessions : INITIAL_SESSIONS).map((s) => ({ ...s }));
  const messagesBySession = new Map<string, ChatMessage[]>(
    Object.entries(alt ? alt.messages : INITIAL_MESSAGES).map(([k, v]) => [k, v.map(cloneMessage)]),
  );
  const childSessions = new Map<string, SubagentHandoffSnapshot>(
    Object.entries(alt ? {} : INITIAL_SUBAGENT_HANDOFFS).map(([k, v]) => [k, cloneHandoff(v)]),
  );
  const pendingAsks = new Map<string, AskRequest>(
    alt
      ? alt.pendingAsk ? [[alt.pendingAsk.sessionId, { ...alt.pendingAsk }]] : []
      : [[DEMO_ASK_REQUEST.sessionId, { ...DEMO_ASK_REQUEST }]],
  );
  const pendingPerms = new Map<string, PermissionRequest>(
    alt
      ? alt.pendingPerm ? [[alt.pendingPerm.sessionId, { ...alt.pendingPerm }]] : []
      : [[DEMO_PERMISSION_REQUEST.sessionId, { ...DEMO_PERMISSION_REQUEST }]],
  );
  const knowledgeTree: KnowledgeNode[] = (alt ? alt.knowledgeTree : INITIAL_KNOWLEDGE_TREE).map(cloneKnowledgeNode);
  const docs = new Map<string, KnowledgeDocument>(
    Object.entries(alt ? alt.docs : INITIAL_KNOWLEDGE_DOCS).map(([k, v]) => [k, { ...v, tags: [...v.tags] }]),
  );
  const vaults: KnowledgeVaultInfo[] = INITIAL_KNOWLEDGE_VAULTS.map((v) => ({ ...v }));
  const knowledgeProposals: MockKnowledgeProposalFixture[] = (alt ? alt.knowledgeProposals : INITIAL_KNOWLEDGE_PROPOSALS).map((p) => ({
    ...p,
    ...(p.warnings ? { warnings: [...p.warnings] } : {}),
  }));
  const literatureRecords: LiteratureRecord[] = (alt ? alt.literature : INITIAL_LITERATURE).map((r) => ({ ...r }));
  const literatureAnnotations = new Map<string, LiteratureAnnotation[]>();
  let institutionStatus: InstitutionLoginStatus = { ...INITIAL_INSTITUTION_STATUS };
  const workspaceFiles = new Map<string, string>([
    [
      "/research/lung-gut-atlas/scripts/run_scvi.py",
      "import scvi\n\nscvi.model.SCVI.setup_anndata(adata, batch_key='tissue_batch')\nmodel = scvi.model.SCVI(adata, n_latent=30, gene_likelihood='nb')\nprint('ready')\n",
    ],
    [
      "/research/lung-gut-atlas/scripts/deseq2_pseudobulk.R",
      "library(DESeq2)\ndds <- DESeqDataSetFromMatrix(counts, colData, design = ~ tissue_batch + condition)\ndds <- DESeq(dds)\n",
    ],
    [
      "/research/lung-gut-atlas/results/fig2b_markers.tsv",
      "gene\tlog2FC\tpadj\nCCR6\t2.41\t1.2e-8\nRORC\t1.98\t4.5e-7\nIL23R\t1.76\t9.1e-6\n",
    ],
    [
      "/research/lung-gut-atlas/README.md",
      "# Lung-Gut Multi-omics Atlas\n\nPaired BALF & colonic mucosa scRNA-seq integration (124,860 cells).\n",
    ],
    [
      "/research/virome-pipeline/pipelines/checkv_filter.py",
      "#!/usr/bin/env python3\n# Filter candidate phage contigs with CheckV completeness > 90%\n",
    ],
    [
      "/research/virome-pipeline/README.md",
      "# Virome Assembly Pipeline\n\nMetagenomic viral contig assembly, CheckV QC, and CRISPR host prediction.\n",
    ],
  ]);
  const bots: BotSquadronMember[] = INITIAL_BOTS.map(bot => ({ ...cloneBot(bot), model: null }));
  const projects: ProjectSpace[] = (alt ? alt.projects : INITIAL_PROJECTS).map(cloneProject);
  const hosts: ComputeHost[] = INITIAL_HOSTS.map((h) => ({ ...h }));
  const jobs: ComputeJob[] = INITIAL_JOBS.map((j) => ({ ...j }));
  const schedules: ScheduleEntry[] = INITIAL_SCHEDULES.map((s) => ({ ...s }));
  const memoryItems: MemoryItem[] = INITIAL_MEMORY_ITEMS.map((m) => ({ ...m }));
  const memoryProposals: MemoryProposal[] = (alt ? alt.memoryProposals : INITIAL_MEMORY_PROPOSALS).map((p) => ({ ...p }));
  const builtinExtensions: BuiltinExtensionInfo[] = INITIAL_BUILTIN_EXTENSIONS.map((e) => ({ ...e }));
  const localExtensions: LocalExtensionEntry[] = INITIAL_LOCAL_EXTENSIONS.map((e) => ({ ...e }));
  const models: ModelInfo[] = INITIAL_MODELS.map((m) => ({ ...m }));
  const connectors = [{id:"github",name:"GitHub",connected:false},{id:"google",name:"Google",connected:true}];
  const providers: ProviderAuthInfo[] = INITIAL_PROVIDERS.map((p) => ({ ...p }));
  const skills: SkillCatalogEntry[] = INITIAL_SKILLS.map((s) => ({ ...s }));
  const usageStore: Record<UsageCategory, Map<string, { count: number; lastUsedAt: string }>> = {
    skills: new Map([
      ["nature-figure", { count: 18, lastUsedAt: "2026-12-13T12:40:00.000Z" }],
      ["scvi-batch-qc", { count: 11, lastUsedAt: "2026-12-13T11:15:00.000Z" }],
      ["nature-ref-verifier", { count: 6, lastUsedAt: "2026-12-12T18:30:00.000Z" }],
    ]),
    mcp: new Map([
      ["biomcp", { count: 24, lastUsedAt: "2026-12-13T12:42:00.000Z" }],
      ["biocontext-kb", { count: 15, lastUsedAt: "2026-12-13T10:50:00.000Z" }],
      ["pubmed-mcp", { count: 9, lastUsedAt: "2026-12-12T19:15:00.000Z" }],
    ]),
    connectors: new Map([
      ["zotero", { count: 19, lastUsedAt: "2026-12-13T11:55:00.000Z" }],
      ["benchling", { count: 12, lastUsedAt: "2026-12-12T21:10:00.000Z" }],
      ["github", { count: 7, lastUsedAt: "2026-12-11T17:40:00.000Z" }],
    ]),
    plugins: new Map([
      ["@gyoungwe/pi-research", { count: 28, lastUsedAt: "2026-12-13T12:38:00.000Z" }],
      ["@gyoungwe/pi-knowledge", { count: 17, lastUsedAt: "2026-12-13T09:50:00.000Z" }],
      ["@gyoungwe/pi-analysis", { count: 9, lastUsedAt: "2026-12-12T16:20:00.000Z" }],
    ]),
    tools: new Map([
      ["literature_search", { count: 42, lastUsedAt: "2026-12-13T12:45:00.000Z" }],
      ["knowledge_search", { count: 29, lastUsedAt: "2026-12-13T12:30:00.000Z" }],
      ["run_python", { count: 21, lastUsedAt: "2026-12-13T10:12:00.000Z" }],
      ["read_file", { count: 15, lastUsedAt: "2026-12-12T20:05:00.000Z" }],
    ]),
    ui: new Map([
      ["screen:chat", { count: 34, lastUsedAt: "2026-12-13T12:50:00.000Z" }],
      ["screen:literature", { count: 16, lastUsedAt: "2026-12-13T11:45:00.000Z" }],
      ["screen:knowledge", { count: 12, lastUsedAt: "2026-12-13T09:30:00.000Z" }],
      ["tab:settings:usage", { count: 9, lastUsedAt: "2026-12-13T12:49:00.000Z" }],
      ["tab:settings:skills", { count: 7, lastUsedAt: "2026-12-13T12:48:00.000Z" }],
      ["screen:projects", { count: 4, lastUsedAt: "2026-12-11T16:20:00.000Z" }],
    ]),
  };

  interface MutableDailyPoint {
    date: string;
    total: number;
    skills: number;
    mcp: number;
    connectors: number;
    plugins: number;
    tools: number;
    ui: number;
    tokens: number;
    requests: number;
    costUsd: number;
  }

  const mockModels: readonly UsageModelItem[] = [
    {
      key: "anthropic/claude-sonnet-4-5",
      requests: 1284,
      totalTokens: 186_400_000,
      inputTokens: 48_200_000,
      outputTokens: 14_900_000,
      cacheReadTokens: 123_300_000,
      costUsd: 138.42,
      lastUsedAt: "2026-12-13T12:48:00.000Z",
    },
    {
      key: "deepseek/deepseek-flash",
      requests: 946,
      totalTokens: 112_800_000,
      inputTokens: 31_400_000,
      outputTokens: 9_600_000,
      cacheReadTokens: 71_800_000,
      costUsd: 18.65,
      lastUsedAt: "2026-12-13T12:44:00.000Z",
    },
    {
      key: "google/gemini-2.5-pro",
      requests: 412,
      totalTokens: 64_500_000,
      inputTokens: 22_100_000,
      outputTokens: 6_400_000,
      cacheReadTokens: 36_000_000,
      costUsd: 54.2,
      lastUsedAt: "2026-12-13T11:30:00.000Z",
    },
    {
      key: "openai/gpt-5",
      requests: 198,
      totalTokens: 28_900_000,
      inputTokens: 9_800_000,
      outputTokens: 3_100_000,
      cacheReadTokens: 16_000_000,
      costUsd: 31.18,
      lastUsedAt: "2026-12-12T20:15:00.000Z",
    },
  ];

  const mockTokenTotals: UsageTokenTotals = {
    totalTokens: mockModels.reduce((s, m) => s + m.totalTokens, 0),
    inputTokens: mockModels.reduce((s, m) => s + m.inputTokens, 0),
    outputTokens: mockModels.reduce((s, m) => s + m.outputTokens, 0),
    cacheReadTokens: mockModels.reduce((s, m) => s + m.cacheReadTokens, 0),
    requests: mockModels.reduce((s, m) => s + m.requests, 0),
    costUsd: Number(mockModels.reduce((s, m) => s + m.costUsd, 0).toFixed(2)),
  };

  function formatLocalYmd(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function buildInitialHeatmap(): MutableDailyPoint[] {
    const totalDays = 53 * 7; // 371 days
    const anchor = new Date();
    anchor.setHours(12, 0, 0, 0);
    const points: MutableDailyPoint[] = [];

    const hash01 = (seed: number): number => {
      const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return x - Math.floor(x);
    };

    for (let i = 0; i < totalDays; i++) {
      const offset = totalDays - 1 - i;
      const d = new Date(anchor.getTime() - offset * 86_400_000);
      const date = formatLocalYmd(d);
      const weekIdx = Math.floor(i / 7);
      const dow = d.getDay(); // 0=Sun..6=Sat
      const isWeekend = dow === 0 || dow === 6;
      const isMidWeek = dow >= 2 && dow <= 4;

      if (offset === 0) {
        points.push({
          date,
          skills: 12,
          mcp: 5,
          connectors: 3,
          plugins: 6,
          tools: 9,
          ui: 7,
          total: 42,
          tokens: 21_400_000,
          requests: 158,
          costUsd: 14.87,
        });
        continue;
      }

      const r1 = hash01(i * 17 + 3);
      const r2 = hash01(i * 31 + 11);
      const r3 = hash01(i * 53 + 29);

      // Realistic progression: quiet early months -> ramp-up -> dense active recent months
      let activeProb = 0.08;
      let scale = 0.3;
      if (weekIdx >= 17 && weekIdx < 28) {
        activeProb = isWeekend ? 0.28 : 0.62;
        scale = isMidWeek ? 0.72 : 0.48;
      } else if (weekIdx >= 28 && weekIdx < 40) {
        activeProb = isWeekend ? 0.45 : 0.82;
        scale = isMidWeek ? 1.05 : 0.75;
      } else if (weekIdx >= 40) {
        activeProb = isWeekend ? 0.58 : 0.92;
        scale = isMidWeek ? 1.45 : 1.05;
      }

      if (r1 > activeProb) {
        points.push({
          date,
          total: 0,
          skills: 0,
          mcp: 0,
          connectors: 0,
          plugins: 0,
          tools: 0,
          ui: 0,
          tokens: 0,
          requests: 0,
          costUsd: 0,
        });
        continue;
      }

      const burst = r2 > 0.78 ? 1.55 : r2 > 0.4 ? 1.0 : 0.55;
      const energy = Math.max(1, Math.round((4 + r3 * 22) * scale * burst));

      // Distinct per-category rhythms so switching heatmap dimensions reveals clear category-specific patterns
      const skillWave = hash01(i * 7 + 1);
      const mcpWave = hash01(i * 11 + 2);
      const connWave = hash01(i * 13 + 5);
      const pluginWave = hash01(i * 19 + 7);
      const toolWave = hash01(i * 23 + 9);
      const uiWave = hash01(i * 29 + 13);
      const tokWave = hash01(i * 37 + 17);

      const skillsCount = skillWave > 0.35 ? Math.round(energy * (0.14 + skillWave * 0.28)) : 0;
      const mcpSprint = weekIdx >= 32 && (weekIdx % 3 === 0 || mcpWave > 0.62);
      const mcpCount = mcpSprint ? Math.max(1, Math.round(energy * (0.12 + mcpWave * 0.32))) : mcpWave > 0.72 ? Math.round(energy * 0.12) : 0;
      const connectorsCount = connWave > 0.55 ? Math.round(energy * (0.06 + connWave * 0.18)) : 0;
      const pluginsCount = pluginWave > 0.42 ? Math.round(energy * (0.1 + pluginWave * 0.22)) : 0;
      const toolsCount = Math.max(1, Math.round(energy * (0.2 + toolWave * 0.18)));
      const uiCount = Math.max(1, Math.round(energy * (0.12 + uiWave * 0.14)));
      const total = skillsCount + mcpCount + connectorsCount + pluginsCount + toolsCount + uiCount;

      // Realistic research token/request/cost profile (millions of tokens, tens-to-180 requests, $0.5-$20/day)
      const tokens = Math.round((1_200_000 + energy * 480_000) * (0.55 + tokWave * 0.95));
      const requests = Math.max(4, Math.round(total * (2.6 + hash01(i * 41 + 19) * 2.2)));
      const costRatePerM = 0.45 + hash01(i * 43 + 23) * 0.45;
      const costUsd = Number(((tokens / 1_000_000) * costRatePerM).toFixed(2));

      points.push({
        date,
        total,
        skills: skillsCount,
        mcp: mcpCount,
        connectors: connectorsCount,
        plugins: pluginsCount,
        tools: toolsCount,
        ui: uiCount,
        tokens,
        requests,
        costUsd,
      });
    }

    return points;
  }

  const heatmapStore: MutableDailyPoint[] = buildInitialHeatmap();

  function sortUsageItems(map: Map<string, { count: number; lastUsedAt: string }>): UsageCounterItem[] {
    return [...map.entries()]
      .map(([key, val]) => ({ key, count: val.count, lastUsedAt: val.lastUsedAt }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (b.lastUsedAt !== a.lastUsedAt) return b.lastUsedAt.localeCompare(a.lastUsedAt);
        return a.key.localeCompare(b.key);
      });
  }

  function buildUsageStatsReport(): UsageStatsReport {
    const skillItems = sortUsageItems(usageStore.skills);
    const mcpItems = sortUsageItems(usageStore.mcp);
    const connectorItems = sortUsageItems(usageStore.connectors);
    const pluginItems = sortUsageItems(usageStore.plugins);
    const toolItems = sortUsageItems(usageStore.tools);
    const uiItems = sortUsageItems(usageStore.ui);

    const skillsTotal = skillItems.reduce((sum, item) => sum + item.count, 0);
    const mcpTotal = mcpItems.reduce((sum, item) => sum + item.count, 0);
    const connectorsTotal = connectorItems.reduce((sum, item) => sum + item.count, 0);
    const pluginsTotal = pluginItems.reduce((sum, item) => sum + item.count, 0);
    const toolsTotal = toolItems.reduce((sum, item) => sum + item.count, 0);
    const uiTotal = uiItems.reduce((sum, item) => sum + item.count, 0);

    const totals = {
      all: skillsTotal + mcpTotal + connectorsTotal + pluginsTotal + toolsTotal + uiTotal,
      skills: skillsTotal,
      mcp: mcpTotal,
      connectors: connectorsTotal,
      plugins: pluginsTotal,
      tools: toolsTotal,
      ui: uiTotal,
    };

    let updatedAt: string | null = null;
    for (const item of [
      ...skillItems,
      ...mcpItems,
      ...connectorItems,
      ...pluginItems,
      ...toolItems,
      ...uiItems,
    ]) {
      if (!updatedAt || item.lastUsedAt > updatedAt) {
        updatedAt = item.lastUsedAt;
      }
    }

    const recommendations: UsageRecommendation[] = [];
    for (const item of skillItems.filter((i) => i.count >= 5).slice(0, 2)) {
      recommendations.push({
        kind: "promote",
        category: "skills",
        key: item.key,
        count: item.count,
        reason: `高频技能（已调用 ${item.count} 次），建议置顶展示`,
      });
    }
    for (const item of mcpItems.filter((i) => i.count >= 10).slice(0, 1)) {
      recommendations.push({
        kind: "promote",
        category: "mcp",
        key: item.key,
        count: item.count,
        reason: `高频 MCP 服务（已调用 ${item.count} 次），建议保持常驻连接`,
      });
    }
    for (const item of pluginItems.filter((i) => i.count >= 10).slice(0, 1)) {
      recommendations.push({
        kind: "promote",
        category: "plugins",
        key: item.key,
        count: item.count,
        reason: `核心科研插件（已触发 ${item.count} 次），建议随会话自动加载`,
      });
    }
    for (const item of uiItems.filter((i) => i.count >= 10).slice(0, 2)) {
      recommendations.push({
        kind: "promote",
        category: "ui",
        key: item.key,
        count: item.count,
        reason: `高频界面模块（已访问 ${item.count} 次），建议保留快捷入口`,
      });
    }
    if (totals.skills + totals.tools >= 10) {
      let unusedCount = 0;
      for (const sk of skills) {
        if (unusedCount >= 5) break;
        const entry = usageStore.skills.get(sk.name);
        if (!entry || entry.count === 0) {
          recommendations.push({
            kind: "retire_candidate",
            category: "skills",
            key: sk.name,
            count: 0,
            reason: "已安装但尚未使用（0 次），可考虑精简或延后加载",
          });
          unusedCount += 1;
        }
      }
    }

    const heatmap: UsageDailyPoint[] = heatmapStore.map((pt) => ({ sessions: 0, toolCalls: 0, ...pt }));

    return {
      version: 1,
      updatedAt,
      totals,
      tokenTotals: { ...mockTokenTotals },
      heatmap,
      skills: skillItems,
      mcp: mcpItems,
      connectors: connectorItems,
      plugins: pluginItems,
      tools: toolItems,
      ui: uiItems,
      models: mockModels.map((m) => ({ ...m })),
      recommendations,
    };
  }

  function hydrateSkillUsage(sk: SkillCatalogEntry): SkillCatalogEntry {
    const stat = usageStore.skills.get(sk.name);
    return {
      ...sk,
      usageCount: stat?.count ?? 0,
      lastUsedAt: stat?.lastUsedAt ?? null,
    };
  }
  const integrations: IntegrationToggleEntry[] = INITIAL_INTEGRATIONS.map((i) => ({ ...i }));
  let settings: DroneSettingsSnapshot = { ...INITIAL_SETTINGS };
  let localLaya: LocalLayaStatusView = {
    installed: true,
    state: "ready",
    modelId: "drone-laya-zh-en-v1",
    source: "huggingface",
    installedVersion: "1.0.0",
    installedSha256Short: "a1b2c3d4",
    dir: "~/.drone/models/drone-laya-zh-en-v1",
    repoId: "Gyoungwe/drone-laya-zh-en-v1",
    percent: 100,
    downloadedBytes: 642_000_000,
    totalBytes: 642_000_000,
  };
  let layaInstallTimer: ReturnType<typeof setTimeout> | null = null;
  let fastBrainPoints: FastBrainDecisionPoint[] = [
    { key: "catalogClassify", label: "Catalog Classification", labelZh: "扩展与技能分类", labelEn: "Catalog Classification", enabled: true },
    { key: "turnRouting", label: "Turn Routing", labelZh: "对话轮次路由", labelEn: "Turn Routing", enabled: true },
    { key: "routineScreening", label: "Routine Screening", labelZh: "例行巡检初筛", labelEn: "Routine Screening", enabled: true },
    { key: "recallGate", label: "Recall Gate", labelZh: "记忆召回门控", labelEn: "Recall Gate", enabled: true },
    { key: "recallRerank", label: "Recall Rerank", labelZh: "召回结果重排", labelEn: "Recall Rerank", enabled: true },
    { key: "memoryWriteGate", label: "Memory Write Gate", labelZh: "记忆写入把关", labelEn: "Memory Write Gate", enabled: false },
  ];
  let corpusStats: FastBrainCorpusStats = {
    total: 42,
    withTeacher: 18,
    withOutcome: 29,
    byQuestion: {
      catalogClassify: 9,
      turnRouting: 14,
      routineScreening: 6,
      recallGate: 7,
      recallRerank: 4,
      memoryWriteGate: 2,
    },
  };
  const assistance: FastBrainStatus = {
    installed: true,
    mode: settings.fastBrainEnabled ? "local" : null,
    keySet: false,
    model: settings.fastBrainModel ?? "jev-fast-v1",
    availableModels: ["jev-fast-v1", "jev-reason-v1", "jev-bio-lite"],
    latencyMs: settings.fastBrainLatencyMs ?? 12,
    localLaya,
    points: fastBrainPoints,
    corpusCaptureEnabled: true,
    corpusDir: "~/.pi/agent/drone/decision-corpus/",
    corpusStats,
  };
  let updateStatus: UpdateStatusSnapshot = {
    currentVersion: "0.40.0",
    shellVersion: "0.40.0",
    installMethod: "homebrew-cask",
    activeSlot: "slot-a",
    previousSlot: null,
    highWaterSeq: 12,
    homebrewAvailable: true,
    lastCheckedAt: null,
    lastAppliedAt: null,
    lastResult: null,
    restartRecommended: false,
    channel: "stable",
    activeSeq: 0,
    activeCommitSha: null,
    uiHotApplied: false,
  };
  const readUpdateStatus = (): UpdateStatusSnapshot => ({
    ...updateStatus,
    lastResult: updateStatus.lastResult ? { ...updateStatus.lastResult } : null,
  });
  let pairingSeq = 1;
  let mobileLink: MobileLinkStatus = {
    enabled: true,
    connectedDevices: 1,
    accessMode: "collaborate",
    gatewayOrigin: "http://127.0.0.1:4319",
    pairingCode: "482-917",
    pairingUrl: "https://link.drone.lab/pair?code=482917",
    devices: [
      { id: "dev-iphone-16", name: "Gyoungwe’s iPhone 16 Pro", lastSeenAt: "刚刚在线", online: true },
      { id: "dev-ipad-lab", name: "Lab iPad Air (Wet-Lab)", lastSeenAt: "2 小时前", online: false },
    ],
  };
  const readAssistance = (): FastBrainStatus => ({
    ...assistance,
    availableModels: assistance.availableModels ? [...assistance.availableModels] : undefined,
    localLaya: { ...localLaya },
    points: fastBrainPoints.map((p) => ({ ...p })),
    corpusStats: {
      ...corpusStats,
      byQuestion: { ...corpusStats.byQuestion },
    },
  });
  const readMobileLink = (): MobileLinkStatus => ({
    ...mobileLink,
    connectedDevices: (mobileLink.devices ?? []).filter((d) => d.online).length,
    devices: (mobileLink.devices ?? []).map((d) => ({ ...d })),
  });
  let pickedFolderSeq = 0;
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();

  const emit = (event: DroneEvent): void => {
    for (const fn of listeners) fn(event);
  };

  const clearTimers = (): void => {
    for (const timer of activeTimers) clearTimeout(timer);
    activeTimers.clear();
  };

  return {
    driverKind: "mock",

    async connect() {
      emit({ type: "connection_state", state: "connected", detail: "MockFixtureDriver ready" });
      emit({ type: "access_mode", mode: "collaborate" });
    },

    disconnect() {
      clearTimers();
      emit({ type: "connection_state", state: "disconnected" });
    },

    emitDemoEvent(event) {
      emit(event);
    },

    seedStressSession(turnCount = 200) {
      const id = `sess-stress-${turnCount}`;
      const existing = sessions.find((s) => s.id === id);
      const turns = generateStressTurns(turnCount);
      messagesBySession.set(id, turns);
      if (existing) {
        existing.messageCount = turns.length;
        existing.updatedAt = Date.now();
        return { ...existing };
      }
      const created: SessionSummary = {
        id,
        title: `压测会话（${turnCount} 轮公式与代码块）`,
        cwd: "/research/lung-gut-atlas",
        botId: "beetle",
        updatedAt: Date.now(),
        messageCount: turns.length,
        running: false,
      };
      sessions.unshift(created);
      return { ...created };
    },

    sessions: {
      async list(filter) {
        const wantCwd = filter?.cwd?.trim() ?? "";
        return sessions
          .filter((s) => (filter?.includeArchived ? true : !s.archived))
          .filter((s) => !wantCwd || matchesProjectScope(s.cwd, wantCwd))
          .map((s) => ({ ...s }));
      },

      async get(sessionId) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (!meta) throw new Error(`Session not found: ${sessionId}`);
        const msgs = messagesBySession.get(sessionId) ?? [];
        const historyTokens = msgs.reduce((sum, m) => sum + (m.tokens ?? Math.max(40, m.content.length)), 0);
        return {
          meta: { ...meta },
          messages: msgs.map((m) => {
            const cloned = cloneMessage(m);
            if (cloned.subagentHandoff) {
              const latestChild = childSessions.get(cloned.subagentHandoff.childSessionId);
              if (latestChild) cloned.subagentHandoff = cloneHandoff(latestChild);
            }
            return cloned;
          }),
          context: buildContextUsage(historyTokens, 200_000),
          pendingAsk: pendingAsks.get(sessionId),
          pendingPermission: pendingPerms.get(sessionId),
        };
      },

      async create(input) {
        const id = `sess-${Date.now()}-${sessions.length + 1}`;
        const summary: SessionSummary = {
          id,
          title: input.title ?? "新会话",
          cwd: input.cwd,
          botId: input.botId ?? "bee",
          updatedAt: Date.now(),
          messageCount: 0,
          running: false,
        };
        sessions.unshift(summary);
        messagesBySession.set(id, []);
        return { ...summary };
      },

      async send(sessionId, text, attachments, config) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (!meta) throw new Error(`Session not found: ${sessionId}`);
        const attachmentList = attachments ?? [];
        const hasImageAttachment = attachmentList.some((p) => /\.(png|jpe?g|webp|gif)$/i.test(p));
        const activeModelRef = typeof config?.modelRef === "string" && config.modelRef.trim()
          ? config.modelRef.trim()
          : settings.defaultModel;
        if (hasImageAttachment && activeModelRef) {
          const matchedModel = models.find(
            (m) => `${m.provider}/${m.id}` === activeModelRef || m.id === activeModelRef,
          );
          if (matchedModel && matchedModel.supportsVision === false) {
            throw Object.assign(
              new Error(`Model ${matchedModel.label} does not support image input`),
              { code: "VISION_UNSUPPORTED" },
            );
          }
        }
        const msgs = messagesBySession.get(sessionId) ?? [];
        const displayContent = text.trim()
          ? text
          : attachmentList.length > 0
            ? `[已发送 ${attachmentList.length} 个附件]`
            : text;
        msgs.push({
          id: `u-${Date.now()}`,
          role: "user",
          content: displayContent,
          createdAt: Date.now(),
        });
        const assistantId = `a-${Date.now() + 1}`;
        const replyChunks = hasImageAttachment
          ? [
              "已读取所附图片并完成视觉解析：",
              `共接收 ${attachmentList.length} 张图像（${attachmentList.map((p) => p.split("/").pop() ?? p).join("、")}），`,
              "UMAP 聚类边界清晰，核心亚群 `IL17A+` / `CCR6+` 分布与参考图谱一致。",
            ]
          : [
              "已接收研究指令，正在比对参考图谱：",
              `针对「${displayContent.slice(0, 32)}」，拟批量校正结果显示 $\\mathrm{FDR} = 0.0032$，`,
              "核心标记基因 `IL17A` / `CCR6` 在肺肠黏膜亚群中显著富集。",
            ];
        const startedAt = Date.now();
        const assistantMsg: ChatMessage = {
          id: assistantId,
          role: "assistant",
          botId: meta.botId,
          content: "",
          tokens: 0,
          createdAt: startedAt,
          stage: { phase: "running", label: "正在比对参考图谱…" },
          processSteps: [
            {
              kind: "jev",
              label: "任务分配：生信研究任务解析",
              durationMs: 12,
              status: "done",
            },
            {
              kind: "tool",
              label: "比对参考图谱与差异表",
              status: "running",
            },
          ],
        };
        msgs.push(assistantMsg);
        messagesBySession.set(sessionId, msgs);
        meta.running = true;
        meta.messageCount = msgs.length;
        meta.updatedAt = Date.now();

        emit({ type: "tool_stage", sessionId, stage: "正在比对参考图谱…", phase: "running", progress: 0.25 });

        for (const [index, chunk] of replyChunks.entries()) {
          const timer = setTimeout(() => {
            activeTimers.delete(timer);
            assistantMsg.content += chunk;
            assistantMsg.tokens = (assistantMsg.tokens ?? 0) + 180;
            const done = index === replyChunks.length - 1;
            emit({ type: "stream_delta", sessionId, messageId: assistantId, delta: chunk, done });
            if (done) {
              meta.running = false;
              const elapsedMs = Math.max(120, Date.now() - startedAt);
              assistantMsg.durationMs = elapsedMs;
              assistantMsg.costUsd = 0.0036;
              assistantMsg.processSteps = [
                {
                  kind: "jev",
                  label: "任务分配：生信研究任务解析",
                  durationMs: 12,
                  status: "done",
                },
                {
                  kind: "tool",
                  label: "比对参考图谱与差异表",
                  durationMs: Math.max(80, elapsedMs - 12),
                  status: "done",
                },
              ];
              assistantMsg.stage = { phase: "done", label: "比对完成，覆盖度与显著性达标" };
              emit({ type: "tool_stage", sessionId, stage: "比对完成，覆盖度与显著性达标", phase: "done", progress: 1 });
            }
          }, chunkDelayMs * (index + 1));
          activeTimers.add(timer);
        }

        return { messageId: assistantId };
      },

      async abort(sessionId) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (meta) meta.running = false;
        clearTimers();
        emit({ type: "tool_stage", sessionId, stage: "已中止当前回合", phase: "error", progress: 0 });
      },

      async respondAsk(requestId, _answers) {
        for (const [sid, req] of pendingAsks.entries()) {
          if (req.requestId === requestId) pendingAsks.delete(sid);
        }
      },

      async archive(sessionId) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (meta) meta.archived = true;
      },

      async rename(sessionId, title) {
        const nextTitle = title.trim();
        const meta = sessions.find((s) => s.id === sessionId);
        if (!meta) throw new Error(`Session not found: ${sessionId}`);
        if (nextTitle) {
          meta.title = nextTitle;
          meta.updatedAt = Date.now();
        }
        return { sessionId, title: meta.title };
      },

      async delete(sessionId) {
        const idx = sessions.findIndex((s) => s.id === sessionId);
        if (idx >= 0) sessions.splice(idx, 1);
        messagesBySession.delete(sessionId);
        pendingAsks.delete(sessionId);
        pendingPerms.delete(sessionId);
        return { deleted: idx >= 0, sessionId };
      },

      async moveToProject(sessionId, targetCwd) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (!meta) throw new Error(`Session not found: ${sessionId}`);
        meta.cwd = targetCwd;
        meta.updatedAt = Date.now();
        return { sessionId, cwd: targetCwd };
      },

      async contextUsage(sessionId) {
        const msgs = messagesBySession.get(sessionId) ?? [];
        const historyTokens = msgs.reduce((sum, m) => sum + (m.tokens ?? Math.max(40, m.content.length)), 0);
        return buildContextUsage(historyTokens, 200_000);
      },

      async listSlashCommands(_sessionId?: string, _cwd?: string): Promise<SlashCommandInfo[]> {
        const base: SlashCommandInfo[] = [
          {
            name: "compact",
            description: "压缩当前会话上下文，释放 Token 空间",
            source: "builtin",
          },
          {
            name: "reload",
            description: "重新加载扩展、技能与工作区配置",
            source: "builtin",
          },
          {
            name: "name",
            description: "重命名当前研究会话",
            source: "builtin",
            argumentHint: "<新名称>",
          },
          {
            name: "bot",
            description: "调度指定科研助手协同执行任务",
            source: "extension",
            argumentHint: "<助手> <任务>",
          },
          {
            name: "mcp",
            description: "查看或调用已接入的 MCP 连接器工具",
            source: "extension",
            argumentHint: "<服务名> [操作]",
          },
          {
            name: "skill:capability-request",
            description: "按需求检索并安装缺失的科研技能或 MCP 连接器",
            source: "skill",
            argumentHint: "<能力需求>",
          },
        ];
        const seen = new Set(base.map((cmd) => cmd.name));
        for (const sk of skills) {
          const cmdName = `skill:${sk.name}`;
          if (seen.has(cmdName)) continue;
          seen.add(cmdName);
          base.push({
            name: cmdName,
            description: sk.summaryZh || sk.summaryEn || sk.name,
            source: "skill",
          });
        }
        return base;
      },

      async getChild(childSessionId) {
        const child = childSessions.get(childSessionId);
        return child ? cloneHandoff(child) : null;
      },

      async sendToChild(childSessionId, text) {
        const child = childSessions.get(childSessionId);
        if (!child) throw new Error(`Child session not found: ${childSessionId}`);
        const now = Date.now();
        const userMsg: ChatMessage = {
          id: `child-u-${now}`,
          role: "user",
          content: text,
          createdAt: now,
        };
        const replyId = `child-a-${now + 1}`;
        const replyMsg: ChatMessage = {
          id: replyId,
          role: "assistant",
          botId: child.botId,
          tokens: 210,
          durationMs: 680,
          costUsd: 0.0018,
          createdAt: now + 10,
          content: `已收到补充指令「${text.slice(0, 36)}」，已同步更新核验摘要并回写至主会话上下文。`,
        };
        const updated: SubagentHandoffSnapshot = {
          ...child,
          status: "completed",
          stepCount: child.stepCount + 1,
          childMessages: [...child.childMessages, userMsg, replyMsg],
        };
        childSessions.set(childSessionId, updated);
        return { messageId: replyId };
      },
    },

    workspace: {
      async pickAttachment(preselectedPath?: string) {
        pickedFolderSeq += 1;
        if (preselectedPath && preselectedPath.trim()) {
          const clean = preselectedPath.trim();
          const name = clean.split(/[\\/]/).pop() || clean;
          const isImg = /\.(png|jpe?g|webp|gif)$/i.test(name);
          return {
            id: `att-mock-${pickedFolderSeq}`,
            path: clean,
            name,
            kind: isImg ? ("image" as const) : ("file" as const),
            sizeBytes: 12_800,
          };
        }
        const name = pickedFolderSeq === 1
          ? "fig2b-umap-cluster.png"
          : `cell-atlas-panel-${pickedFolderSeq}.png`;
        return {
          id: `att-img-${pickedFolderSeq}`,
          path: `/Users/researcher/Desktop/${name}`,
          name,
          kind: "image" as const,
          sizeBytes: 428_910,
        };
      },

      async validateAttachments(paths) {
        for (const p of paths) {
          if (!p || !p.trim()) {
            throw Object.assign(new Error("Invalid attachment path"), { code: "ATTACHMENT_UNREADABLE" });
          }
        }
      },

      async listFiles(cwd, subPath) {
        const cleanCwd = cwd.replace(/\/+$/, "");
        const cleanSub = subPath ? subPath.replace(/^\/+|\/+$/g, "") : "";
        const prefix = subPath
          ? subPath.startsWith("/")
            ? subPath.replace(/\/+$/, "")
            : cleanSub
              ? `${cleanCwd}/${cleanSub}`
              : cleanCwd
          : cleanCwd;
        const dirSet = new Map<string, { path: string; name: string; kind: "dir" }>();
        const fileList: { path: string; name: string; kind: "file"; size: number }[] = [];
        for (const [fullPath, content] of workspaceFiles.entries()) {
          if (!fullPath.startsWith(`${prefix}/`)) continue;
          const rel = fullPath.slice(prefix.length + 1);
          if (!rel) continue;
          const slashIdx = rel.indexOf("/");
          if (slashIdx > 0) {
            const dirName = rel.slice(0, slashIdx);
            const dirPath = `${prefix}/${dirName}`;
            if (!dirSet.has(dirPath)) {
              dirSet.set(dirPath, { path: dirPath, name: dirName, kind: "dir" });
            }
          } else {
            fileList.push({
              path: fullPath,
              name: rel,
              kind: "file",
              size: content.length,
            });
          }
        }
        const dirs = [...dirSet.values()].sort((a, b) => a.name.localeCompare(b.name));
        const files = fileList.sort((a, b) => a.name.localeCompare(b.name));
        return [...dirs, ...files];
      },

      async readFile(path) {
        const content = workspaceFiles.get(path);
        if (content === undefined) throw new Error(`File not found: ${path}`);
        return content;
      },

      async writeFile(path, content) {
        workspaceFiles.set(path, content);
      },

      async diff(path, nextContent) {
        const before = workspaceFiles.get(path) ?? "";
        return { path, before, after: nextContent, unifiedDiff: buildUnifiedDiff(path, before, nextContent) };
      },
    },

    knowledge: {
      async tree(options) {
        const cloned = knowledgeTree.map(cloneKnowledgeNode);
        if (options?.includeHidden === false) {
          const filterHidden = (nodes: readonly KnowledgeNode[]): KnowledgeNode[] => {
            const out: KnowledgeNode[] = [];
            for (const n of nodes) {
              if (n.kind === "folder") {
                const kids = filterHidden(n.children ?? []);
                if (kids.length) out.push({ ...n, children: kids });
              } else if (!(n.tags ?? []).some((t) => /^#?drone\//i.test(t))) {
                out.push(n);
              }
            }
            return out;
          };
          return filterHidden(cloned);
        }
        return cloned;
      },

      async read(path) {
        const doc = docs.get(path);
        if (!doc) throw new Error(`Knowledge note not found: ${path}`);
        return { ...doc, tags: [...doc.tags] };
      },

      async search(query) {
        const q = query.trim().toLowerCase();
        const all = [...docs.values()];
        if (!q) return all.map((d) => ({ ...d, tags: [...d.tags] }));
        return all
          .filter(
            (d) =>
              d.title.toLowerCase().includes(q) ||
              d.content.toLowerCase().includes(q) ||
              d.tags.some((tag) => tag.toLowerCase().includes(q)),
          )
          .map((d) => ({ ...d, tags: [...d.tags] }));
      },

      async applyPatch(path, nextContent, options): Promise<FileDiffPreview> {
        const existing = docs.get(path);
        if (
          existing &&
          options?.expectedUpdatedAt &&
          String(existing.updatedAt) !== options.expectedUpdatedAt &&
          new Date(existing.updatedAt).toISOString() !== options.expectedUpdatedAt
        ) {
          throw Object.assign(new Error("Note was modified externally. Reload before saving."), {
            code: "CONFLICT",
          });
        }
        const before = existing?.content ?? "";
        const unifiedDiff = buildUnifiedDiff(path, before, nextContent);
        docs.set(path, {
          path,
          title: existing?.title ?? path.split("/").pop() ?? path,
          content: nextContent,
          updatedAt: Date.now(),
          tags: existing?.tags ? [...existing.tags] : [],
        });
        return { path, before, after: nextContent, unifiedDiff };
      },

      async createNote(input) {
        const normalizedPath = input.path.trim().replace(/^\/+/, "");
        if (!normalizedPath) throw new Error("Knowledge note path cannot be empty");
        const title = input.title.trim() || normalizedPath.split("/").pop()?.replace(/\.md$/i, "") || normalizedPath;
        const tags = input.tags ? [...input.tags] : [];
        const body = input.content.trim() ? input.content : `# ${title}\n\n`;
        const doc: KnowledgeDocument = {
          path: normalizedPath,
          title,
          content: body,
          updatedAt: Date.now(),
          tags,
        };
        const existed = docs.has(normalizedPath);
        docs.set(normalizedPath, doc);

        if (!existed) {
          const noteNode: KnowledgeNode = {
            id: `kn-${Date.now()}-${docs.size}`,
            path: normalizedPath,
            title,
            kind: "note",
            tags,
          };
          const slashIdx = normalizedPath.indexOf("/");
          if (slashIdx > 0) {
            const folderPath = normalizedPath.slice(0, slashIdx);
            const folder = knowledgeTree.find((n) => n.kind === "folder" && n.path === folderPath);
            if (folder) {
              const nextChildren = [...(folder.children ?? []), noteNode];
              const idx = knowledgeTree.indexOf(folder);
              knowledgeTree[idx] = { ...folder, children: nextChildren };
            } else {
              knowledgeTree.push({
                id: `kn-folder-${folderPath}`,
                path: folderPath,
                title: folderPath,
                kind: "folder",
                children: [noteNode],
              });
            }
          } else {
            knowledgeTree.push(noteNode);
          }
          const activeIdx = vaults.findIndex((v) => v.active);
          if (activeIdx >= 0) {
            const cur = vaults[activeIdx]!;
            vaults[activeIdx] = { ...cur, noteCount: cur.noteCount + 1 };
          }
        }
        return { ...doc, tags: [...doc.tags] };
      },

      async renameNote(oldRelPath, newRelPath) {
        const existing = docs.get(oldRelPath);
        if (!existing) throw new Error(`Knowledge note not found: ${oldRelPath}`);
        const cleanNew = newRelPath.trim().replace(/^\/+/, "");
        if (!cleanNew) throw new Error("New note path cannot be empty");
        const normalizedNew = cleanNew.endsWith(".md") ? cleanNew : `${cleanNew}.md`;
        if (normalizedNew !== oldRelPath && docs.has(normalizedNew)) {
          throw new Error(`Note already exists: ${normalizedNew}`);
        }
        const nextTitle =
          normalizedNew.split("/").pop()?.replace(/\.md$/i, "") || existing.title;
        const updated: KnowledgeDocument = {
          ...existing,
          path: normalizedNew,
          title: nextTitle,
          updatedAt: Date.now(),
          tags: [...existing.tags],
        };
        docs.delete(oldRelPath);
        docs.set(normalizedNew, updated);

        const removeNode = (nodes: readonly KnowledgeNode[]): KnowledgeNode[] =>
          nodes
            .map((n) =>
              n.kind === "folder"
                ? { ...n, children: removeNode(n.children ?? []) }
                : n,
            )
            .filter((n) =>
              n.kind === "note" ? n.path !== oldRelPath : (n.children?.length ?? 0) > 0,
            );
        const pruned = removeNode(knowledgeTree);
        knowledgeTree.length = 0;
        knowledgeTree.push(...pruned);

        const noteNode: KnowledgeNode = {
          id: `kn-${Date.now()}-${docs.size}`,
          path: normalizedNew,
          title: nextTitle,
          kind: "note",
          tags: [...updated.tags],
        };
        const slashIdx = normalizedNew.indexOf("/");
        if (slashIdx > 0) {
          const folderPath = normalizedNew.slice(0, slashIdx);
          const folder = knowledgeTree.find((n) => n.kind === "folder" && n.path === folderPath);
          if (folder) {
            const idx = knowledgeTree.indexOf(folder);
            knowledgeTree[idx] = { ...folder, children: [...(folder.children ?? []), noteNode] };
          } else {
            knowledgeTree.push({
              id: `kn-folder-${folderPath}`,
              path: folderPath,
              title: folderPath,
              kind: "folder",
              children: [noteNode],
            });
          }
        } else {
          knowledgeTree.push(noteNode);
        }
        return { ...updated, tags: [...updated.tags] };
      },

      async deleteNote(relPath) {
        if (!docs.has(relPath)) throw new Error(`Knowledge note not found: ${relPath}`);
        docs.delete(relPath);
        const removeNode = (nodes: readonly KnowledgeNode[]): KnowledgeNode[] =>
          nodes
            .map((n) =>
              n.kind === "folder"
                ? { ...n, children: removeNode(n.children ?? []) }
                : n,
            )
            .filter((n) =>
              n.kind === "note" ? n.path !== relPath : (n.children?.length ?? 0) > 0,
            );
        const pruned = removeNode(knowledgeTree);
        knowledgeTree.length = 0;
        knowledgeTree.push(...pruned);
        const activeIdx = vaults.findIndex((v) => v.active);
        if (activeIdx >= 0) {
          const cur = vaults[activeIdx]!;
          vaults[activeIdx] = { ...cur, noteCount: Math.max(0, cur.noteCount - 1) };
        }
      },

      async relations(relPath) {
        const doc = docs.get(relPath);
        if (!doc) return { backlinks: [], related: [] };
        const flatNotes: KnowledgeNode[] = [];
        const walk = (nodes: readonly KnowledgeNode[]) => {
          for (const n of nodes) {
            if (n.kind === "note") flatNotes.push(cloneKnowledgeNode(n));
            else if (n.children) walk(n.children);
          }
        };
        walk(knowledgeTree);
        const stem = relPath.replace(/\.md$/i, "").toLowerCase();
        const base = stem.split("/").pop() ?? stem;
        const backlinks: KnowledgeNode[] = [];
        const related: KnowledgeNode[] = [];
        for (const n of flatNotes) {
          if (n.path === relPath) continue;
          const other = docs.get(n.path);
          if (!other) continue;
          const matchesWiki = Array.from(other.content.matchAll(/\[\[([^\]|#]+)/g)).some((m) => {
            const target = m[1]!.trim().replace(/\.md$/i, "").toLowerCase();
            return target === stem || target === base || target === doc.title.toLowerCase();
          });
          if (matchesWiki) backlinks.push(n);
          const docLinksOther = Array.from(doc.content.matchAll(/\[\[([^\]|#]+)/g)).some((m) => {
            const target = m[1]!.trim().replace(/\.md$/i, "").toLowerCase();
            const oStem = n.path.replace(/\.md$/i, "").toLowerCase();
            return target === oStem || target === (oStem.split("/").pop() ?? oStem) || target === n.title.toLowerCase();
          });
          const sharedTag = (n.tags ?? []).some((t) => doc.tags.includes(t));
          if (docLinksOther || sharedTag) related.push(n);
        }
        return { backlinks, related: related.slice(0, 12) };
      },

      async pickVaultFolder() {
        return "/research/obsidian-vault";
      },

      async listVaults() {
        return vaults.map((v) => ({ ...v }));
      },

      async bindVault(input) {
        const name = input.name.trim();
        const path = input.path.trim();
        if (!name || !path) throw new Error("Knowledge base name and path are required");
        for (let i = 0; i < vaults.length; i++) {
          vaults[i] = { ...vaults[i]!, active: false };
        }
        const existingIdx = vaults.findIndex((v) => v.path === path);
        if (existingIdx >= 0) {
          const updated: KnowledgeVaultInfo = { ...vaults[existingIdx]!, name, active: true };
          vaults[existingIdx] = updated;
          return { ...updated };
        }
        const created: KnowledgeVaultInfo = {
          id: `vault-${Date.now()}-${vaults.length + 1}`,
          name,
          path,
          noteCount: docs.size,
          active: true,
        };
        vaults.push(created);
        return { ...created };
      },

      async runTidy(vaultPath, options) {
        const target = vaultPath ?? vaults.find((v) => v.active)?.path ?? "/research/lung-gut-kb";
        const checkedFiles = Math.max(docs.size, vaults.find((v) => v.path === target)?.noteCount ?? docs.size);
        const mode = options?.mode ?? "auto-fix";
        if (mode === "check-only") {
          return {
            checkedFiles,
            issuesFound: 3,
            fixedCount: 0,
            summary: `已完成 ${target} 仅巡检报告：核查 ${checkedFiles} 篇笔记，发现 2 处孤立双链与 1 处重复标签（未改写原笔记）。`,
          };
        }
        return {
          checkedFiles,
          issuesFound: 3,
          fixedCount: 3,
          summary: `已完成 ${target} 知识库体检：核查 ${checkedFiles} 篇笔记，已自动修复 2 处孤立双链与 1 处重复标签。`,
        };
      },

      async listProposals(projectCwd?: string): Promise<KnowledgeProposal[]> {
        const filterCwd = projectCwd?.trim();
        return knowledgeProposals
          .filter((p) => p.status === "pending" && (!filterCwd || p.sourceProjectCwd === filterCwd))
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .map(({ proposedMarkdown: _pm, currentMarkdown: _cm, warnings: _w, ...proposal }) => ({
            ...proposal,
          }));
      },

      async previewProposal(id: string, _projectCwd?: string): Promise<KnowledgeProposalPreview> {
        const prop = knowledgeProposals.find((p) => p.id === id);
        if (!prop) {
          throw Object.assign(new Error(`Knowledge proposal not found: ${id}`), { code: "NOT_FOUND" });
        }
        const liveCurrent = docs.get(prop.targetPath)?.content ?? prop.currentMarkdown;
        const diffPreview =
          prop.diffPreview ||
          buildUnifiedDiff(prop.targetPath, liveCurrent ?? "", prop.proposedMarkdown);
        return {
          id: prop.id,
          proposalHash: prop.proposalHash,
          title: prop.title,
          targetPath: prop.targetPath,
          diffPreview,
          proposedMarkdown: prop.proposedMarkdown,
          ...(liveCurrent !== undefined ? { currentMarkdown: liveCurrent } : {}),
          ...(prop.modelReviewSummary ? { modelReviewSummary: prop.modelReviewSummary } : {}),
          ...(prop.warnings ? { warnings: [...prop.warnings] } : {}),
        };
      },

      async resolveProposal(id, decision, options) {
        const idx = knowledgeProposals.findIndex((p) => p.id === id);
        if (idx < 0) {
          throw Object.assign(new Error(`Knowledge proposal not found: ${id}`), { code: "NOT_FOUND" });
        }
        const prop = knowledgeProposals[idx]!;
        if (prop.status !== "pending") {
          throw Object.assign(new Error(`Knowledge proposal already ${prop.status}: ${id}`), {
            code: "CONFLICT",
          });
        }
        if (options?.proposalHash && options.proposalHash !== prop.proposalHash) {
          throw Object.assign(
            new Error("Proposal hash mismatch: proposal has been updated externally"),
            { code: "CONFLICT" },
          );
        }

        if (decision === "reject") {
          knowledgeProposals[idx] = { ...prop, status: "rejected" };
          return { id: prop.id, status: "rejected", targetPath: prop.targetPath };
        }

        const normalizedPath = prop.targetPath.replace(/\\/g, "/").replace(/^\/+/, "");
        const existingDoc = docs.get(normalizedPath);
        const nextDoc: KnowledgeDocument = {
          path: normalizedPath,
          title: prop.title || existingDoc?.title || normalizedPath,
          content: prop.proposedMarkdown,
          updatedAt: Date.now(),
          tags: existingDoc ? [...existingDoc.tags] : ["Wiki提案", "规程"],
        };
        docs.set(normalizedPath, nextDoc);

        const hasNoteInTree = (nodes: readonly KnowledgeNode[]): boolean =>
          nodes.some((n) =>
            n.kind === "note" ? n.path === normalizedPath : hasNoteInTree(n.children ?? []),
          );

        if (!hasNoteInTree(knowledgeTree)) {
          const noteNode: KnowledgeNode = {
            id: `kn-prop-${prop.id}`,
            path: normalizedPath,
            title: nextDoc.title,
            kind: "note",
            tags: [...nextDoc.tags],
          };
          const slashIdx = normalizedPath.indexOf("/");
          if (slashIdx > 0) {
            const folderPath = normalizedPath.slice(0, slashIdx);
            const folder = knowledgeTree.find((n) => n.kind === "folder" && n.path === folderPath);
            if (folder) {
              const fIdx = knowledgeTree.indexOf(folder);
              knowledgeTree[fIdx] = { ...folder, children: [...(folder.children ?? []), noteNode] };
            } else {
              knowledgeTree.push({
                id: `kn-folder-${folderPath}`,
                path: folderPath,
                title: folderPath,
                kind: "folder",
                children: [noteNode],
              });
            }
          } else {
            knowledgeTree.push(noteNode);
          }
          const activeIdx = vaults.findIndex((v) => v.active);
          if (activeIdx >= 0) {
            const curVault = vaults[activeIdx]!;
            vaults[activeIdx] = { ...curVault, noteCount: curVault.noteCount + 1 };
          }
        }

        knowledgeProposals[idx] = { ...prop, status: "applied" };
        return { id: prop.id, status: "applied", targetPath: normalizedPath };
      },
    },

    literature: {
      async list() {
        return literatureRecords.map((r) => ({ ...r }));
      },

      async search(query) {
        const q = query.trim().toLowerCase();
        if (!q) return literatureRecords.map((r) => ({ ...r }));
        return literatureRecords
          .filter(
            (r) =>
              r.title.toLowerCase().includes(q) ||
              r.authors.toLowerCase().includes(q) ||
              r.doi.toLowerCase().includes(q) ||
              r.abstractZh.toLowerCase().includes(q) ||
              (r.category?.toLowerCase().includes(q) ?? false),
          )
          .map((r) => ({ ...r }));
      },

      async inspect(id) {
        const rec = literatureRecords.find((r) => r.id === id);
        if (!rec) throw new Error(`Literature not found: ${id}`);
        return { ...rec };
      },

      async previewPage(id, page) {
        const record = literatureRecords.find((item) => item.id === id);
        const total = Math.max(1, record?.pageCount ?? 12);
        if (!record || record.previewKind !== "pdf" || page < 1 || page > total) {
          throw new Error("无法打开原文");
        }
        return {
          page,
          pages: total,
          html: decodeURIComponent(buildMockPaperPreviewUrl(record, page).split(",").slice(1).join(",")),
          text: [
            page === 1 ? `${record.title}\n\nAbstract` : `Section ${page}. Results & Quantitative Analysis (Page ${page})`,
            page === 1
              ? record.abstractEn
              : `On page ${page}, we evaluated cross-batch harmonization across ${record.journal} cohorts using latent variational inference and paired donor covariates (FDR < 0.05).`,
            page === 1 && record.abstractZh
              ? record.abstractZh
              : `Statistical validation confirmed robust bio-conservation of rare cell subpopulations while eliminating technical batch variance across independent sequencing runs.`,
          ]
            .filter(Boolean)
            .join("\n\n"),
        };
      },
      async previewUrl(id, page = 1) {
        const rec = literatureRecords.find((r) => r.id === id);
        if (!rec) throw new Error(`Literature not found: ${id}`);
        // Mock mode: self-contained paper-layout HTML (no fictional file:// / drone-html:// URLs
        // that the native WKWebView cannot resolve).
        return buildMockPaperPreviewUrl(rec, page);
      },

      async importPaths({ paths, category }) {
        return Promise.all(paths.map((path) => this.importRecord({ queryOrDoi: path, category })));
      },

      async importRecord(input) {
        const raw = input.queryOrDoi.trim();
        if (!raw) throw new Error("DOI or title query cannot be empty");
        const isDoi = /^10\.\d{4,9}\//.test(raw);
        const id = `lit-${Date.now()}-${literatureRecords.length + 1}`;
        const created: LiteratureRecord = {
          id,
          title: isDoi ? `Imported Record (${raw})` : raw,
          authors: "Imported via Crossref / Local PDF",
          journal: "Preprint / Crossref",
          year: 2026,
          doi: isDoi ? raw : `10.1101/2026.${String(literatureRecords.length + 100)}`,
          verification: "pending",
          category: input.category ?? "单细胞与空间转录组",
          abstractZh: `已导入文献「${raw}」，等待蜻蜓执行 Crossref/PubMed 元数据核验。`,
          abstractEn: `Imported record "${raw}", pending Dragonfly bibliographic verification.`,
          previewKind: "pdf",
          previewPath: `/research/papers/${id}.pdf`,
          pageCount: 10,
          lastPage: 1,
          importedAt: Date.now(),
        };
        literatureRecords.unshift(created);
        return { ...created };
      },

      async translateSelection(text, targetLang) {
        const clean = text.trim();
        const model = settings.translationModel ?? settings.defaultModel;
        const translated =
          targetLang === "zh"
            ? `【学术译文】${clean}（已按生物信息学术语规范润色）`
            : `[Academic Translation] ${clean}`;
        const terms =
          targetLang === "zh"
            ? [
                { source: "harmonization", target: "跨批次整合对齐", note: "单细胞多批次校正术语" },
                { source: "deep generative model", target: "深度生成模型" },
                { source: "bio-conservation", target: "生物学变异保留" },
              ]
            : [
                { source: "跨批次整合", target: "cross-batch harmonization" },
                { source: "稀有细胞亚群", target: "rare cell subpopulation" },
              ];
        return { translated, translatedText: translated, model, terms };
      },

      async askAboutPaper(paperId, question, options) {
        const rec = literatureRecords.find((r) => r.id === paperId);
        if (!rec) throw new Error(`Literature not found: ${paperId}`);
        const pageHint = options?.page ?? rec.lastPage ?? 1;
        const passageNote = options?.passage?.trim()
          ? `结合你引用的第 ${pageHint} 页选段，`
          : "";
        return {
          answer: `${passageNote}针对《${rec.title}》（${rec.journal}, ${rec.year}）关于「${question.trim()}」的核验：文中核心方法在批次校正与稀有亚群保真之间取得了平衡，建议在复现时重点检查供体样本量与协变量设置。`,
          citations: [
            { page: Math.min(3, rec.pageCount ?? 12), label: `p.${Math.min(3, rec.pageCount ?? 12)} · Methods`, snippet: "Latent space variational inference with paired donor covariates" },
            { page: Math.min(7, rec.pageCount ?? 12), label: `p.${Math.min(7, rec.pageCount ?? 12)} · Results`, snippet: "Batch mixing (iLISI) and rare cell-type conservation benchmark" },
          ],
          model: settings.defaultModel,
        };
      },

      async outline(id) {
        const rec = literatureRecords.find((r) => r.id === id);
        if (!rec) return [];
        const total = Math.max(4, rec.pageCount ?? 12);
        return [
          { title: "Abstract & Summary", page: 1, level: 0 },
          { title: "1. Introduction", page: 2, level: 0 },
          { title: "2. Results", page: Math.min(3, total), level: 0 },
          { title: "2.1 Cross-batch harmonization", page: Math.min(4, total), level: 1 },
          { title: "2.2 Rare subpopulation conservation", page: Math.min(6, total), level: 1 },
          { title: "3. Methods & Statistical Analysis", page: Math.min(8, total), level: 0 },
          { title: "4. Discussion & Limitations", page: Math.min(10, total), level: 0 },
          { title: "References", page: total, level: 0 },
        ];
      },

      async searchInPaper(id, query) {
        const rec = literatureRecords.find((r) => r.id === id);
        const q = query.trim();
        if (!rec || !q) return [];
        const total = Math.max(4, rec.pageCount ?? 12);
        return [
          { page: 1, snippet: `…${q}… (${rec.abstractEn.slice(0, 72)})`, matchCount: 2 },
          { page: Math.min(3, total), snippet: `Methods: evaluated ${q} across paired donor batches with FDR < 0.05.`, matchCount: 3 },
          { page: Math.min(7, total), snippet: `Results: ${q} improved bio-conservation metrics while preserving rare states.`, matchCount: 1 },
        ];
      },

      async update(id, patch) {
        const idx = literatureRecords.findIndex((r) => r.id === id);
        if (idx < 0) throw new Error(`Literature not found: ${id}`);
        const prev = literatureRecords[idx]!;
        const next: LiteratureRecord = {
          ...prev,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.authors !== undefined ? { authors: patch.authors } : {}),
          ...(patch.journal !== undefined ? { journal: patch.journal } : {}),
          ...(patch.year !== undefined ? { year: patch.year } : {}),
          ...(patch.doi !== undefined ? { doi: patch.doi } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.lastPage !== undefined ? { lastPage: patch.lastPage } : {}),
          ...(patch.abstractZh !== undefined ? { abstractZh: patch.abstractZh } : {}),
          ...(patch.abstractEn !== undefined ? { abstractEn: patch.abstractEn } : {}),
        };
        literatureRecords[idx] = next;
        return { ...next };
      },

      async remove(id) {
        const idx = literatureRecords.findIndex((r) => r.id === id);
        if (idx < 0) throw new Error(`Literature not found: ${id}`);
        literatureRecords.splice(idx, 1);
        return { deleted: true };
      },

      async reverify(id, options) {
        const idx = literatureRecords.findIndex((r) => r.id === id);
        if (idx < 0) throw new Error(`Literature not found: ${id}`);
        const prev = literatureRecords[idx]!;
        const suggested = options?.applySuggested ? prev.suggestedMetadata : undefined;
        const next: LiteratureRecord = {
          ...prev,
          ...(suggested?.title ? { title: suggested.title } : {}),
          ...(suggested?.authors ? { authors: suggested.authors } : {}),
          ...(suggested?.journal ? { journal: suggested.journal } : {}),
          ...(suggested?.year ? { year: suggested.year } : {}),
          ...(suggested?.doi ? { doi: suggested.doi } : {}),
          verification: "verified",
          suggestedMetadata: undefined,
        };
        literatureRecords[idx] = next;
        return { ...next };
      },

      async generateSummary(id) {
        const idx = literatureRecords.findIndex((r) => r.id === id);
        if (idx < 0) throw new Error(`Literature not found: ${id}`);
        const prev = literatureRecords[idx]!;
        const next: LiteratureRecord = {
          ...prev,
          abstractZh:
            prev.abstractZh.trim() ||
            `【AI 生成摘要】本文《${prev.title}》围绕核心实验设计与统计推断框架展开系统验证，并提供了可复现的分析流程。`,
          abstractEn:
            prev.abstractEn.trim() ||
            `[AI Summary] "${prev.title}" presents a systematic evaluation of experimental design, quantitative modeling, and reproducible validation.`,
        };
        literatureRecords[idx] = next;
        return { ...next };
      },

      async saveExcerptToVault(id, payload) {
        const rec = literatureRecords.find((r) => r.id === id);
        if (!rec) throw new Error(`Literature not found: ${id}`);
        const hasContent = Boolean(
          payload.quote?.trim() || payload.translation?.trim() || payload.qaSummary?.trim(),
        );
        if (!hasContent) {
          throw Object.assign(new Error("Provide quote, translation, or qaSummary to save"), {
            code: "INVALID_ARGS",
          });
        }
        const activeVault = vaults.find((v) => v.active);
        if (!activeVault) {
          throw Object.assign(new Error("Bind a knowledge vault first"), {
            code: "VAULT_NOT_BOUND",
          });
        }
        const slug = rec.id.replace(/[^a-zA-Z0-9_-]/g, "-");
        const relPath = `Literature/${slug}-notes.md`;
        const noteTitle = payload.title?.trim() || rec.title;
        const body = [
          `# ${noteTitle}`,
          `- **Authors**: ${rec.authors}`,
          `- **Journal**: ${rec.journal} (${rec.year})`,
          `- **DOI**: ${rec.doi}`,
          payload.page ? `- **Page**: p.${payload.page}` : "",
          "",
          payload.quote ? `## Excerpt\n\n> ${payload.quote}` : "",
          payload.translation ? `## Translation\n\n${payload.translation}` : "",
          payload.qaSummary ? `## Q&A Summary\n\n${payload.qaSummary}` : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        const existing = docs.get(relPath);
        docs.set(relPath, {
          path: relPath,
          title: noteTitle,
          content: existing ? `${existing.content}\n\n---\n\n${body}` : body,
          updatedAt: Date.now(),
          tags: ["literature", ...(payload.tags ?? []), ...(rec.category ? [rec.category] : [])],
        });
        return {
          path: relPath,
          title: noteTitle,
          vaultName: activeVault.name,
        };
      },

      async pageMetrics(paperId) {
        const rec = literatureRecords.find((item) => item.id === paperId);
        const pageCount = Math.max(1, rec?.pageCount ?? 12);
        return {
          paperId,
          pageCount,
          pages: Array.from({ length: pageCount }, (_, i) => ({
            page: i + 1,
            width: 612,
            height: 792,
          })),
        };
      },

      annotations: {
        async list(paperId) {
          const list = literatureAnnotations.get(paperId) ?? [];
          return [...list]
            .sort((a, b) => (a.sortIndex || "").localeCompare(b.sortIndex || "") || a.page - b.page || a.createdAt - b.createdAt)
            .map((item) => ({ ...item }));
        },
        async create(paperId, input) {
          const existing = literatureAnnotations.get(paperId) ?? [];
          const now = Date.now();
          const firstRect = input.rects?.[0];
          const sortIndex = `${String(Math.max(1, Math.floor(input.page))).padStart(5, "0")}|${String(Math.round((firstRect?.y ?? 0) * 10000)).padStart(5, "0")}|${String(Math.round((firstRect?.x ?? 0) * 10000)).padStart(5, "0")}`;
          const comment = input.comment ?? input.note;
          const created: LiteratureAnnotation = {
            id: input.id || `ann-${now}-${existing.length + 1}`,
            paperId,
            page: input.page,
            kind: input.kind,
            color: input.color,
            ...(input.rects ? { rects: input.rects } : {}),
            sortIndex,
            quote: input.quote ?? "",
            ...(comment !== undefined ? { comment, note: comment } : {}),
            createdAt: now,
            updatedAt: now,
          };
          literatureAnnotations.set(paperId, [...existing, created]);
          return { ...created };
        },
        async update(paperId, annotationId, patch) {
          const existing = literatureAnnotations.get(paperId) ?? [];
          const idx = existing.findIndex((item) => item.id === annotationId);
          if (idx < 0) throw new Error(`Annotation not found: ${annotationId}`);
          const prev = existing[idx]!;
          const nextPage = patch.page ?? prev.page;
          const nextRects = patch.rects !== undefined ? patch.rects : prev.rects;
          const firstRect = nextRects?.[0];
          const sortIndex = `${String(Math.max(1, Math.floor(nextPage))).padStart(5, "0")}|${String(Math.round((firstRect?.y ?? 0) * 10000)).padStart(5, "0")}|${String(Math.round((firstRect?.x ?? 0) * 10000)).padStart(5, "0")}`;
          const nextComment = patch.comment !== undefined ? patch.comment : patch.note !== undefined ? patch.note : (prev.comment ?? prev.note);
          const updated: LiteratureAnnotation = {
            ...prev,
            page: nextPage,
            kind: patch.kind ?? prev.kind,
            color: patch.color ?? prev.color,
            ...(nextRects !== undefined ? { rects: nextRects } : {}),
            sortIndex,
            quote: patch.quote ?? prev.quote,
            ...(nextComment !== undefined ? { comment: nextComment, note: nextComment } : {}),
            updatedAt: Date.now(),
          };
          const next = [...existing];
          next[idx] = updated;
          literatureAnnotations.set(paperId, next);
          return { ...updated };
        },
        async delete(paperId, annotationId) {
          const existing = literatureAnnotations.get(paperId) ?? [];
          const next = existing.filter((item) => item.id !== annotationId);
          literatureAnnotations.set(paperId, next);
          return { deleted: next.length < existing.length, id: annotationId };
        },
        async exportToVault(paperId, options) {
          const rec = literatureRecords.find((item) => item.id === paperId);
          const activeVault = vaults.find((v) => v.active);
          if (!activeVault) throw new Error("No Knowledge Vault bound");
          const all = literatureAnnotations.get(paperId) ?? [];
          const chosen = options?.annotationIds?.length
            ? all.filter((a) => options.annotationIds!.includes(a.id))
            : all;
          const slug = paperId.replace(/[^a-zA-Z0-9_-]/g, "-");
          const relPath = `literature/${slug}-annotations.md`;
          const title = `${rec?.title ?? paperId} · Annotations`;
          const body = chosen.map((a) => `### p.${a.page} · ${a.kind} (${a.color})\n> ${a.quote}\n${a.comment ?? a.note ?? ""}`).join("\n\n");
          docs.set(relPath, { path: relPath, title, content: body, updatedAt: Date.now(), tags: ["literature", "annotations"] });
          return { path: relPath, title, vaultName: activeVault.name };
        },
      },

      async listAnnotations(paperId) {
        const list = literatureAnnotations.get(paperId) ?? [];
        return [...list]
          .sort((a, b) => (a.sortIndex || "").localeCompare(b.sortIndex || "") || a.page - b.page || a.createdAt - b.createdAt)
          .map((item) => ({ ...item }));
      },

      async saveAnnotation(paperId, input) {
        const existing = literatureAnnotations.get(paperId) ?? [];
        const now = Date.now();
        const existingIdx = input.id ? existing.findIndex((item) => item.id === input.id) : -1;
        const firstRect = input.rects?.[0];
        const sortIndex = `${String(Math.max(1, Math.floor(input.page))).padStart(5, "0")}|${String(Math.round((firstRect?.y ?? 0) * 10000)).padStart(5, "0")}|${String(Math.round((firstRect?.x ?? 0) * 10000)).padStart(5, "0")}`;
        const comment = input.comment ?? input.note;
        if (existingIdx >= 0) {
          const prev = existing[existingIdx]!;
          const updated: LiteratureAnnotation = {
            ...prev,
            page: input.page,
            kind: input.kind,
            color: input.color,
            ...(input.rects !== undefined ? { rects: input.rects } : {}),
            sortIndex,
            quote: input.quote,
            ...(comment !== undefined ? { comment, note: comment } : {}),
            updatedAt: now,
          };
          const next = [...existing];
          next[existingIdx] = updated;
          literatureAnnotations.set(paperId, next);
          return { ...updated };
        }
        const created: LiteratureAnnotation = {
          id: input.id || `ann-${now}-${existing.length + 1}`,
          paperId,
          page: input.page,
          kind: input.kind,
          color: input.color,
          ...(input.rects ? { rects: input.rects } : {}),
          sortIndex,
          quote: input.quote,
          ...(comment !== undefined ? { comment, note: comment } : {}),
          createdAt: now,
          updatedAt: now,
        };
        literatureAnnotations.set(paperId, [...existing, created]);
        return { ...created };
      },

      async deleteAnnotation(paperId, annotationId) {
        const existing = literatureAnnotations.get(paperId) ?? [];
        const next = existing.filter((item) => item.id !== annotationId);
        literatureAnnotations.set(paperId, next);
        return { deleted: next.length < existing.length };
      },

      async institutionStatus() {
        return { ...institutionStatus };
      },

      async toggleInstitutionLogin(institution) {
        if (institutionStatus.loggedIn && (!institution || institution === institutionStatus.institution)) {
          institutionStatus = { loggedIn: false };
        } else {
          institutionStatus = {
            loggedIn: true,
            institution: institution ?? INITIAL_INSTITUTION_STATUS.institution ?? "Example University Library",
            accountHint: INITIAL_INSTITUTION_STATUS.accountHint ?? "researcher@lab.edu",
          };
        }
        return { ...institutionStatus };
      },
    },

    ops: {
      async listBots(filter) {
        const wantDir = filter?.projectDir?.trim() ?? "";
        return bots.map((b) => {
          const cloned = cloneBot(b);
          if (!wantDir) return cloned;
          return {
            ...cloned,
            recentRuns: cloned.recentRuns?.filter((r) => isSameProjectScope(r.projectDir, wantDir)),
            handoffs: cloned.handoffs?.filter((h) => isSameProjectScope(h.projectDir, wantDir)),
          };
        });
      },

      async setBotModel(botId, model) {
        const bot = bots.find(b => b.id === botId);
        if (!bot) throw new Error("Unknown assistant");
        if (model !== null && !models.some(m => m.enabled && m.provider + "/" + m.id === model)) {
          throw new Error("Model unavailable");
        }
        bot.model = model;
        bot.modelFallback = false;
      },

      async updateBotDoc(botId, docKind, content) {
        const idx = bots.findIndex((b) => b.id === botId);
        if (idx < 0) throw new Error(`Bot not found: ${botId}`);
        const prev = bots[idx]!;
        const next: BotSquadronMember =
          docKind === "soul"
            ? { ...prev, soulContent: content }
            : { ...prev, memoryContent: content };
        bots[idx] = next;
        return cloneBot(next);
      },

      async listProjects() {
        return projects.filter((p) => !p.archived).map(cloneProject);
      },

      async createProject(input) {
        const name = input.name.trim();
        if (!name) throw new Error("Project name is required");
        const cwd = (input.cwd ?? "").trim() || buildDefaultProjectCwd(name);
        if (!cwd) throw new Error("Project cwd is required");
        const created: ProjectSpace = {
          id: `proj-${Date.now()}-${projects.length + 1}`,
          name,
          cwd,
          trusted: input.trusted ?? false,
          sessionCount: 0,
          goals: [],
          background: input.background ?? "",
          archived: false,
          recentBatches: [],
        };
        projects.push(created);
        return cloneProject(created);
      },

      async updateProject(id, patch) {
        const idx = projects.findIndex((p) => p.id === id);
        if (idx < 0) throw new Error(`Project not found: ${id}`);
        const prev = projects[idx]!;
        const nextCwd = patch.cwd !== undefined ? patch.cwd : prev.cwd;
        const next: ProjectSpace = {
          ...prev,
          name: patch.name !== undefined ? patch.name : prev.name,
          cwd: nextCwd,
          trusted: patch.trusted !== undefined ? patch.trusted : prev.trusted,
          background: patch.background !== undefined ? patch.background : prev.background,
          archived: patch.archived !== undefined ? patch.archived : prev.archived,
          goals: patch.goals !== undefined ? patch.goals.map((g) => ({ ...g })) : prev.goals,
        };
        projects[idx] = next;
        if (patch.cwd !== undefined && nextCwd !== prev.cwd) {
          const oldPrefix = prev.cwd.replace(/\/+$/, "");
          const newPrefix = nextCwd.replace(/\/+$/, "");
          for (const sess of sessions) {
            if (sess.cwd === prev.cwd) sess.cwd = nextCwd;
          }
          for (const mem of memoryItems) {
            if (mem.scope === "project" && mem.projectCwd === prev.cwd) {
              mem.projectCwd = nextCwd;
            }
          }
          for (const [filePath, content] of [...workspaceFiles.entries()]) {
            if (filePath.startsWith(`${oldPrefix}/`)) {
              workspaceFiles.delete(filePath);
              workspaceFiles.set(`${newPrefix}${filePath.slice(oldPrefix.length)}`, content);
            }
          }
        }
        return cloneProject(next);
      },

      async archiveProject(id) {
        const idx = projects.findIndex((p) => p.id === id);
        if (idx < 0) throw new Error(`Project not found: ${id}`);
        projects[idx] = { ...projects[idx]!, archived: true };
      },

      async listHosts() {
        return hosts.map((h) => ({ ...h }));
      },

      async addHost(input) {
        const label = input.label.trim();
        const address = input.address.trim();
        if (!label || !address) throw new Error("Host label and address are required");
        const created: ComputeHost = {
          id: `host-${Date.now()}-${hosts.length + 1}`,
          label,
          address,
          scheduler: input.scheduler,
          online: true,
          cpuUsage: 0.12,
          memUsage: 0.24,
        };
        hosts.push(created);
        return { ...created };
      },

      async updateHost(id, patch) {
        const idx = hosts.findIndex((h) => h.id === id);
        if (idx < 0) throw new Error(`Host not found: ${id}`);
        const prev = hosts[idx]!;
        const label = patch.label !== undefined ? patch.label.trim() : prev.label;
        const address = patch.address !== undefined ? patch.address.trim() : prev.address;
        if (!label || !address) throw new Error("Host label and address are required");
        const updated: ComputeHost = {
          ...prev,
          label,
          address,
          scheduler: patch.scheduler !== undefined ? patch.scheduler : prev.scheduler,
        };
        hosts[idx] = updated;
        return { ...updated };
      },

      async deleteHost(id) {
        const idx = hosts.findIndex((h) => h.id === id);
        if (idx < 0) throw new Error(`Host not found: ${id}`);
        hosts.splice(idx, 1);
      },

      async prepareDirect(id, input) {
        return { ...input, id: "direct-fixture", host: id };
      },
      async reviewDirect() { throw new Error("Offline"); },
      async getJobResult(id, options) {
        if (options?.projectDir?.trim()) {
          const job = jobs.find((j) => j.id === id);
          if (!job) throw new Error(`Job not found: ${id}`);
          const owner = resolveJobProjectDir(job, sessions, projects);
          if (!owner || !isSameProjectScope(owner, options.projectDir)) {
            throw new Error(`Job ${id} does not belong to project ${options.projectDir}`);
          }
        }
        throw new Error("Offline");
      },
      async testHost(id) {
        const host = hosts.find((h) => h.id === id);
        if (!host) throw new Error(`Host not found: ${id}`);
        return {
          ok: host.online,
          latencyMs: host.scheduler === "slurm" ? 38 : 19,
          message: host.online
            ? `${host.label} (${host.address}) 连通正常（${host.scheduler.toUpperCase()}）`
            : `${host.label} 当前离线`,
        };
      },

      async listJobs(filter) {
        const wantDir = filter?.projectDir?.trim() ?? "";
        return jobs
          .filter((j) => {
            if (filter?.hostId && j.hostId !== filter.hostId) return false;
            if (filter?.sessionId && j.sessionId !== filter.sessionId) return false;
            if (!wantDir) return true;
            const owner = resolveJobProjectDir(j, sessions, projects);
            if (!owner) return Boolean(filter?.includeGlobal);
            return isSameProjectScope(owner, wantDir);
          })
          .map((j) => ({ ...j }));
      },

      async cancelJob(id) {
        const idx = jobs.findIndex((j) => j.id === id);
        if (idx < 0) throw new Error(`Job not found: ${id}`);
        const updated: ComputeJob = { ...jobs[idx]!, state: "cancelled" };
        jobs[idx] = updated;
        emit({ type: "job_updated", job: { ...updated } });
        return { ...updated };
      },

      async deleteJob(id) {
        const idx = jobs.findIndex((j) => j.id === id);
        if (idx < 0) throw new Error(`Job not found: ${id}`);
        const job = jobs[idx]!;
        if (job.state === "running" || job.state === "queued") {
          throw new Error(`Cannot delete active job: ${id} (${job.state})`);
        }
        jobs.splice(idx, 1);
        return { deleted: true, id };
      },

      async clearFinishedJobs() {
        const deletedIds: string[] = [];
        for (let i = jobs.length - 1; i >= 0; i--) {
          const job = jobs[i]!;
          if (job.state !== "running" && job.state !== "queued") {
            deletedIds.push(job.id);
            jobs.splice(i, 1);
          }
        }
        return { deletedCount: deletedIds.length, deletedIds };
      },

      async getJobLog(id, options) {
        const job = jobs.find((j) => j.id === id);
        if (!job) throw new Error(`Job not found: ${id}`);
        if (options?.projectDir?.trim()) {
          const owner = resolveJobProjectDir(job, sessions, projects);
          if (!owner || !isSameProjectScope(owner, options.projectDir)) {
            throw new Error(`Job ${id} does not belong to project ${options.projectDir}`);
          }
        }
        return job.logSnippet ?? `[${job.id}] ${job.name} (${job.state}) - no log output yet.`;
      },

      async listSchedules(filter) {
        const wantDir = filter?.projectDir?.trim() ?? "";
        return schedules.map((s) => ({
          ...s,
          recentRuns: s.recentRuns
            ? s.recentRuns.filter((r) => !wantDir || isSameProjectScope(r.projectDir, wantDir)).map((r) => ({ ...r }))
            : undefined,
        }));
      },

      async createSchedule(input) {
        const title = input.title.trim();
        const rhythm = input.rhythm.trim();
        const task = input.task?.trim();
        if (!title || !rhythm) throw new Error("Schedule title and rhythm are required");
        const created: ScheduleEntry = {
          id: `sch-${Date.now()}-${schedules.length + 1}`,
          botId: input.botId,
          title,
          ...(task ? { task } : {}),
          rhythm,
          enabled: true,
          nextRunAt: new Date(Date.now() + 6 * 3_600_000).toISOString(),
          recentRuns: [],
        };
        schedules.push(created);
        return { ...created, recentRuns: [] };
      },

      async updateSchedule(id, patch) {
        const idx = schedules.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error(`Schedule not found: ${id}`);
        const prev = schedules[idx]!;
        const updated: ScheduleEntry = {
          ...prev,
          title: patch.title !== undefined ? patch.title : prev.title,
          task: patch.task !== undefined ? patch.task : prev.task,
          rhythm: patch.rhythm !== undefined ? patch.rhythm : prev.rhythm,
          enabled: patch.enabled !== undefined ? patch.enabled : prev.enabled,
          nextRunAt: patch.rhythm !== undefined ? new Date(Date.now() + 8 * 3_600_000).toISOString() : prev.nextRunAt,
        };
        schedules[idx] = updated;
        return {
          ...updated,
          recentRuns: updated.recentRuns ? updated.recentRuns.map((r) => ({ ...r })) : undefined,
        };
      },

      async triggerScheduleNow(id) {
        const idx = schedules.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error(`Schedule not found: ${id}`);
        const prev = schedules[idx]!;
        const nowIso = new Date().toISOString();
        const run = {
          id: `sr-now-${Date.now()}`,
          startedAt: nowIso,
          finishedAt: nowIso,
          outcome: "passed" as const,
          summary: "手动立即触发，已派发对应助手执行。",
        };
        const updated: ScheduleEntry = {
          ...prev,
          lastRunAt: nowIso,
          lastOutcome: "passed",
          recentRuns: [run, ...(prev.recentRuns ?? [])].slice(0, 10),
        };
        schedules[idx] = updated;
        return {
          ...updated,
          recentRuns: updated.recentRuns ? updated.recentRuns.map((r) => ({ ...r })) : undefined,
        };
      },

      async deleteSchedule(id) {
        const idx = schedules.findIndex((s) => s.id === id);
        if (idx >= 0) schedules.splice(idx, 1);
      },

      async approveAction(requestId: string, decision: ApproveActionInput) {
        for (const [sid, req] of pendingPerms.entries()) {
          if (req.requestId === requestId) pendingPerms.delete(sid);
        }
        const resolvedDecision: PermissionDecision =
          typeof decision === "string"
            ? decision
            : decision.optionId === "deny"
              ? "deny"
              : decision.optionId.includes("session")
                ? "session"
                : decision.optionId.includes("always") || decision.optionId.includes("global") || decision.optionId.includes("project")
                  ? "always"
                  : "once";
        const beetle = bots.find((b) => b.id === "beetle");
        if (beetle) {
          beetle.status = resolvedDecision === "deny" ? "idle" : "running";
          beetle.progressText =
            resolvedDecision === "deny" ? "作业提交已拒绝" : "已获批准，正在 Slurm 4×A100 节点执行训练";
        }
        emit({ type: "permission_resolved", requestId, decision: resolvedDecision });
      },
    },

    settings: {
      async getFastBrain() { return readAssistance(); },
      async setFastBrainMode(mode) {
        assistance.mode = mode;
        settings.fastBrainEnabled = mode !== null;
        return readAssistance();
      },
      async setFastBrainKey(key) {
        if (key !== null && !key.trim()) throw new Error("Empty credential");
        assistance.keySet = key !== null;
        return readAssistance();
      },
      async setFastBrainModel(model) {
        const trimmed = model.trim();
        if (!trimmed) throw new Error("Model cannot be empty");
        assistance.model = trimmed;
        settings.fastBrainModel = trimmed;
        return readAssistance();
      },
      async setFastBrain(patch) {
        if (patch.mode !== undefined) {
          assistance.mode = patch.mode;
          settings.fastBrainEnabled = patch.mode !== null;
        }
        if (patch.model !== undefined && patch.model.trim()) {
          assistance.model = patch.model.trim();
          settings.fastBrainModel = patch.model.trim();
        }
        if (patch.points) {
          fastBrainPoints = fastBrainPoints.map((p) =>
            patch.points![p.key] !== undefined ? { ...p, enabled: Boolean(patch.points![p.key]) } : p,
          );
        }
        if (patch.corpusCaptureEnabled !== undefined) {
          assistance.corpusCaptureEnabled = Boolean(patch.corpusCaptureEnabled);
        }
        return readAssistance();
      },
      async exportFastBrainCorpus(input) {
        const mode = input?.mode ?? "clean-open";
        const count = mode === "clean-open" ? corpusStats.withTeacher : corpusStats.total;
        return {
          canceled: false,
          path: `~/.pi/agent/drone/decision-corpus/export-${mode}.jsonl`,
          count,
          mode,
        };
      },
      async clearFastBrainCorpus() {
        const cleared = corpusStats.total;
        corpusStats = {
          total: 0,
          withTeacher: 0,
          withOutcome: 0,
          byQuestion: {
            catalogClassify: 0,
            turnRouting: 0,
            routineScreening: 0,
            recallGate: 0,
            recallRerank: 0,
            memoryWriteGate: 0,
          },
        };
        return {
          cleared,
          corpusStats: { ...corpusStats, byQuestion: { ...corpusStats.byQuestion } },
        };
      },
      async testFastBrain() {
        if (assistance.mode === "jev" && !assistance.keySet) {
          throw new Error("Jev API key is not configured");
        }
        if (assistance.mode === "local" && !localLaya.installed) {
          throw new Error("Local Laya model is not installed");
        }
        const latencyMs = assistance.mode === "local" ? 12 : 96;
        assistance.latencyMs = latencyMs;
        settings.fastBrainLatencyMs = latencyMs;
        const msg =
          assistance.mode === "local"
            ? "本地 Laya 推理就绪（12 ms）"
            : `Jev ${assistance.model} 连通正常（96 ms）`;
        return {
          ok: true,
          latencyMs,
          model: assistance.mode === "local" ? (localLaya.modelId ?? "drone-laya-zh-en-v1") : assistance.model,
          message: msg,
          detail: msg,
        };
      },
      async getLocalLayaStatus() {
        return { ...localLaya };
      },
      async installLocalLaya() {
        if (layaInstallTimer) {
          clearTimeout(layaInstallTimer);
          activeTimers.delete(layaInstallTimer);
          layaInstallTimer = null;
        }
        localLaya = {
          installed: false,
          state: "downloading",
          modelId: "drone-laya-zh-en-v1",
          repoId: "Gyoungwe/drone-laya-zh-en-v1",
          fileName: "model-q4_k_m.gguf",
          percent: 32,
          downloadedBytes: 205_440_000,
          totalBytes: 642_000_000,
        };
        assistance.localLaya = localLaya;
        emit({
          type: "local_laya_progress",
          state: "downloading",
          fileName: "model-q4_k_m.gguf",
          percent: 32,
          downloadedBytes: 205_440_000,
          totalBytes: 642_000_000,
          status: { ...localLaya },
        });
        layaInstallTimer = setTimeout(() => {
          if (localLaya.state !== "downloading") return;
          localLaya = {
            installed: true,
            state: "ready",
            modelId: "drone-laya-zh-en-v1",
            dir: "~/.drone/models/drone-laya-zh-en-v1",
            repoId: "Gyoungwe/drone-laya-zh-en-v1",
            fileName: "model-q4_k_m.gguf",
            percent: 100,
            downloadedBytes: 642_000_000,
            totalBytes: 642_000_000,
          };
          assistance.localLaya = localLaya;
          layaInstallTimer = null;
          emit({
            type: "local_laya_progress",
            state: "ready",
            fileName: "model-q4_k_m.gguf",
            percent: 100,
            downloadedBytes: 642_000_000,
            totalBytes: 642_000_000,
            status: { ...localLaya },
          });
        }, 60);
        activeTimers.add(layaInstallTimer);
        return { ...localLaya };
      },
      async cancelLocalLayaInstall() {
        if (layaInstallTimer) {
          clearTimeout(layaInstallTimer);
          activeTimers.delete(layaInstallTimer);
          layaInstallTimer = null;
        }
        localLaya = {
          installed: false,
          state: "not_installed",
          modelId: "drone-laya-zh-en-v1",
          repoId: "Gyoungwe/drone-laya-zh-en-v1",
          percent: 0,
        };
        assistance.localLaya = localLaya;
        emit({ type: "local_laya_progress", state: "not_installed", percent: 0, status: { ...localLaya } });
        return { ...localLaya };
      },
      async uninstallLocalLaya() {
        if (layaInstallTimer) {
          clearTimeout(layaInstallTimer);
          activeTimers.delete(layaInstallTimer);
          layaInstallTimer = null;
        }
        localLaya = {
          installed: false,
          state: "not_installed",
          modelId: "drone-laya-zh-en-v1",
          repoId: "Gyoungwe/drone-laya-zh-en-v1",
          percent: 0,
        };
        assistance.localLaya = localLaya;
        emit({ type: "local_laya_progress", state: "not_installed", percent: 0, status: { ...localLaya } });
        return { ...localLaya };
      },
      async importLocalLayaDir(dir) {
        const resolved = dir?.trim() || "~/models/drone-laya-zh-en-v1";
        localLaya = {
          installed: true,
          state: "ready",
          modelId: "drone-laya-zh-en-v1",
          source: "local",
          installedVersion: "custom-local",
          installedSha256Short: "f9e8d7c6",
          dir: resolved,
          repoId: "local-import",
          percent: 100,
        };
        assistance.localLaya = localLaya;
        emit({ type: "local_laya_progress", state: "ready", percent: 100, status: { ...localLaya } });
        return { ...localLaya };
      },
      async checkLocalLayaUpdate() {
        const currentVersion = localLaya.installedVersion ?? "1.0.0";
        const currentSha = localLaya.installedSha256Short ?? "a1b2c3d4";
        const latestVersion = "1.1.0";
        const latestSha = "e5f6a7b8";
        const updateAvailable = currentVersion !== latestVersion;
        return {
          currentVersion,
          latestVersion,
          currentSha256Short: currentSha,
          latestSha256Short: latestSha,
          updateAvailable,
          releaseNotes: updateAvailable
            ? "Improved bilingual domain routing accuracy and reduced cold-start latency."
            : undefined,
          checkedAt: new Date().toISOString(),
        };
      },
      async updateLocalLaya() {
        localLaya = {
          ...localLaya,
          installed: true,
          state: "ready",
          source: "huggingface",
          installedVersion: "1.1.0",
          installedSha256Short: "e5f6a7b8",
          percent: 100,
        };
        assistance.localLaya = localLaya;
        emit({ type: "local_laya_progress", state: "ready", percent: 100, status: { ...localLaya } });
        return { ...localLaya };
      },
      async get() {
        return { ...settings };
      },

      async patch(patch) {
        if (patch.fastBrainEnabled !== undefined) assistance.mode = patch.fastBrainEnabled ? "local" : null;
        settings = { ...settings, ...patch };
        return { ...settings };
      },

      async listConnectors() { return connectors.map(c => ({...c})); },
      async authorizeConnector(id) {
        const row = connectors.find(c => c.id === id);
        if (!row) throw new Error("Unknown connector");
        row.connected = true;
      },
      async browseBioContextCatalog(params) {
        const direction = params?.direction && params.direction !== "all" ? params.direction : undefined;
        const q = params?.query?.trim().toLowerCase() ?? "";
        const installedNames = new Set(
          integrations
            .filter((i) => i.kind === "mcp")
            .flatMap((i) => [i.id.toLowerCase(), i.name.toLowerCase()]),
        );
        const allItems = MOCK_BIOCONTEXT_ITEMS.map((item) => ({
          ...item,
          installed:
            installedNames.has(item.serverName.toLowerCase()) ||
            installedNames.has(`mcp-${item.serverName.toLowerCase()}`) ||
            installedNames.has(item.name.toLowerCase()),
          installedServerName:
            installedNames.has(item.serverName.toLowerCase()) || installedNames.has(`mcp-${item.serverName.toLowerCase()}`)
              ? item.serverName
              : null,
        }));
        const filtered = allItems.filter((item) => {
          if (!params?.includeMetadataOnly && item.installability === "metadata-only") return false;
          if (direction && item.direction !== direction) return false;
          if (params?.cloudOnly && item.installMode !== "cloud-https") return false;
          if (!q) return true;
          return `${item.name} ${item.serverName} ${item.description} ${item.license} ${item.direction}`
            .toLowerCase()
            .includes(q);
        });
        return {
          items: filtered,
          directions: MOCK_BIOCONTEXT_DIRECTIONS,
          totalCount: allItems.length,
          installableCount: allItems.filter((i) => i.installability === "installable").length,
          cloudCount: allItems.filter((i) => i.installMode === "cloud-https").length,
          cached: !params?.refresh,
          offlineFallback: false,
          fetchedAt: "2026-12-29T10:30:00.000Z",
          warning: null,
          runtimeAvailability: MOCK_BIOCONTEXT_RUNTIME,
        };
      },
      async getBioContextServerTools(params) {
        const id = typeof params === "string" ? params : params.id;
        const item = MOCK_BIOCONTEXT_ITEMS.find((i) => i.id === id || i.serverName === id);
        const tools = MOCK_BIOCONTEXT_TOOLS_BY_ID[item?.id ?? id] ?? [];
        const toolCount = item?.toolCount ?? tools.length;
        return {
          id: item?.id ?? id,
          toolCount,
          tools,
          truncated: toolCount > tools.length,
        };
      },
      async browseConnectorCatalog(params) {
        const requestedSource: ConnectorCatalogSourceId =
          params?.source &&
          MOCK_CONNECTOR_CATALOG_SOURCES.some((s) => s.id === params.source)
            ? params.source
            : "curated-research";
        const q = params?.query?.trim().toLowerCase() ?? "";
        const installedNames = new Set(
          integrations
            .filter((i) => i.kind === "mcp")
            .flatMap((i) => [i.id.toLowerCase(), i.name.toLowerCase()]),
        );

        const sourceItems: ConnectorCatalogItem[] = MOCK_CONNECTOR_CATALOG_ITEMS
          .filter((bp) => bp.sourceId === requestedSource)
          .map((bp) => {
            const sn = bp.serverName ?? bp.id;
            return {
              ...bp,
              serverName: sn,
              args: bp.args ? [...bp.args] : undefined,
              tags: bp.tags ? [...bp.tags] : undefined,
              envHints: bp.envHints
                ? bp.envHints.map((h) => (typeof h === "string" ? h : { ...h }))
                : undefined,
              installed:
                installedNames.has(sn.toLowerCase()) ||
                installedNames.has(`mcp-${sn.toLowerCase()}`) ||
                installedNames.has(bp.name.toLowerCase()),
            };
          });

        const filtered = q
          ? sourceItems.filter((item) =>
              `${item.name} ${item.serverName ?? item.id} ${item.description} ${item.category ?? ""} ${item.license} ${item.runtimeNote ?? ""} ${(item.tags ?? []).join(" ")}`
                .toLowerCase()
                .includes(q),
            )
          : sourceItems;

        return {
          sources: MOCK_CONNECTOR_CATALOG_SOURCES.map((s) => ({ ...s })),
          activeSource: requestedSource,
          items: filtered,
          totalCount: sourceItems.length,
          cached: !params?.refresh,
          warning: null,
        };
      },
      async installCatalogConnector(params) {
        const bp = MOCK_CONNECTOR_CATALOG_ITEMS.find(
          (item) =>
            item.id === params.id ||
            item.serverName === params.id ||
            item.serverName === params.name,
        );
        const exposure = params.exposure ?? bp?.defaultExposure ?? "deferred";
        if (exposure !== "deferred" && exposure !== "codemode") {
          throw new Error(
            `不允许的暴露模式「${String(exposure)}」：连接器目录仅允许 deferred 或 codemode（禁止 direct）。`,
          );
        }
        const transport = params.transport ?? bp?.transport;
        if (transport !== "streamable-http" && transport !== "stdio") {
          throw new Error("不支持的连接器传输方式。");
        }
        const serverName = (params.name?.trim() || bp?.serverName || params.id).replace(/\s+/g, "-");
        if (!serverName) {
          throw new Error("请提供有效的连接器名称。");
        }
        const resolvedUrl =
          transport === "streamable-http" ? (params.url?.trim() || bp?.url || "") : undefined;
        if (transport === "streamable-http") {
          if (!resolvedUrl || !/^https:\/\//i.test(resolvedUrl)) {
            throw new Error("云端连接器必须提供有效的 https:// 地址。");
          }
          if (/\{[^}]+\}|<[^>]+>|%7b[^%]+%7d|YOUR_/i.test(resolvedUrl)) {
            throw new Error("请先将占位域名替换为实验室实际地址后再接入。");
          }
          try {
            const parsed = new URL(resolvedUrl);
            if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
              throw new Error("invalid");
            }
          } catch {
            throw new Error("云端连接器必须提供不含凭据与查询参数的有效 https:// 地址。");
          }
        }
        const resolvedCommand =
          transport === "stdio" ? (params.command?.trim() || bp?.command || "") : undefined;
        if (transport === "stdio" && !resolvedCommand) {
          throw new Error("本机 stdio 连接器必须提供可执行命令。");
        }
        const resolvedArgs =
          transport === "stdio" ? (params.args ? [...params.args] : [...(bp?.args ?? [])]) : undefined;
        const cleanEnv: Record<string, string> = {};
        if (params.env) {
          for (const [k, v] of Object.entries(params.env)) {
            const key = k.trim();
            const val = v.trim();
            if (key && val) cleanEnv[key] = val;
          }
        }
        const hasEnv = Object.keys(cleanEnv).length > 0;
        const entryId = `mcp-${serverName}`;
        const detail =
          transport === "streamable-http"
            ? `https · ${resolvedUrl} · ${exposure}`
            : `stdio · ${resolvedCommand}${resolvedArgs && resolvedArgs.length > 0 ? ` ${resolvedArgs.join(" ")}` : ""} · ${exposure}`;
        const nextEntry: IntegrationToggleEntry = {
          id: entryId,
          kind: "mcp",
          name: serverName,
          detail,
          enabled: true,
          transport: transport === "streamable-http" ? "https" : "stdio",
          ...(transport === "streamable-http"
            ? { url: resolvedUrl }
            : { command: resolvedCommand, args: resolvedArgs }),
          ...(hasEnv ? { env: cleanEnv } : {}),
        };
        const existingIdx = integrations.findIndex(
          (i) => i.kind === "mcp" && (i.id === entryId || i.name.toLowerCase() === serverName.toLowerCase()),
        );
        if (existingIdx >= 0) {
          integrations[existingIdx] = nextEntry;
        } else {
          integrations.push(nextEntry);
        }

        const authKind = bp?.authKind;
        const connectorId = authKind === "oauth" ? (bp?.connectorId ?? serverName) : undefined;
        if (connectorId && !connectors.some((c) => c.id === connectorId)) {
          connectors.push({ id: connectorId, name: bp?.name ?? serverName, connected: false });
        }

        return {
          ok: true,
          serverName,
          exposure,
          entry: { ...nextEntry },
          ...(connectorId ? { connectorId } : {}),
          ...(authKind ? { authKind } : {}),
          integration: { ...nextEntry },
        };
      },
      async authorizeProvider(id, kind) {
        const i = providers.findIndex(p => p.provider === id);
        if (i < 0) throw new Error("Unknown provider");
        const prev = providers[i]!;
        const effectiveKind = kind ?? prev.authKind;
        const defaultHints: Record<string, string> = {
          antigravity: "researcher@example.edu · Antigravity OAuth",
          "openai-codex": "researcher · Codex OAuth",
          anthropic: "Researcher · Pro 5h/7d",
          google: "researcher@example.edu",
          deepseek: "sk-••••9f2a",
        };
        const accountHint =
          prev.accountHint ??
          defaultHints[id] ??
          (effectiveKind === "oauth" ? "researcher@lab.edu · OAuth" : "sk-••••a92c");
        const updated: ProviderAuthInfo = {
          ...prev,
          authKind: effectiveKind,
          connected: true,
          accountHint,
        };
        providers[i] = updated;
        // Auto-enable default vision model for newly authorized provider if none is enabled yet
        const provModels = models.filter((m) => m.provider === id);
        if (provModels.length > 0 && !provModels.some((m) => m.enabled === true)) {
          const preferred = provModels.find((m) => m.supportsVision) ?? provModels[0]!;
          const mIdx = models.findIndex((m) => m.provider === preferred.provider && m.id === preferred.id);
          if (mIdx >= 0) {
            models[mIdx] = { ...models[mIdx]!, enabled: true };
          }
        }
        emit({ type: "auth_changed", provider: id, action: "login" });
        return { ...updated, ok: true, accountHint };
      },
      async logoutProvider(id) {
        const i = providers.findIndex(p => p.provider === id);
        if (i < 0) throw new Error("Unknown provider");
        providers[i] = { ...providers[i]!, connected: false, accountHint: undefined };
        emit({ type: "auth_changed", provider: id, action: "logout" });
        return providers.map(p => ({ ...p }));
      },
      async accountQuota(_force) {
        return { ...INITIAL_ACCOUNT_QUOTA };
      },
      async configureModel(ref, patch) {
        const i = models.findIndex(m => m.provider + "/" + m.id === ref);
        if (i < 0) throw new Error("Unknown model");
        models[i] = {...models[i]!, ...patch};
        return models.map(m => ({...m}));
      },
      async setExtensionEnabled(id, enabled) {
        const row = [...builtinExtensions, ...localExtensions].find(e => e.id === id);
        if (!row) throw new Error("Unknown extension");
        row.enabled = enabled;
      },
      async pickExtensionFolder() {
        pickedFolderSeq += 1;
        return `~/dev/picked-bio-ext-${pickedFolderSeq}`;
      },
      async listMcpServers() {
        return integrations.filter((i) => i.kind === "mcp").map((i) => ({ ...i }));
      },
      async listMcpTools(id) {
        const server = integrations.find((i) => i.kind === "mcp" && (i.id === id || i.name === id));
        const defaultExposure = server?.exposure ?? "codemode";
        return [
          {
            name: `${id}.search`,
            exposure: "deferred",
            description: "检索结构化生物医学条目并返回摘要与标识符。",
          },
          {
            name: `${id}.fetch_fulltext`,
            exposure: defaultExposure,
            description: "按标识符抓取全文或元数据记录。",
          },
          {
            name: `${id}.write_record`,
            exposure: "hidden",
            description: "写入或更新远端记录（默认隐藏，按需开启）。",
          },
        ];
      },
      async refreshMcpServer(name) {
        const server = integrations.find((i) => i.kind === "mcp" && (i.name === name || i.id === name));
        if (!server) {
          return {
            ok: false,
            name,
            toolCount: 0,
            tools: [],
            error: `未找到 MCP 服务器：${name}`,
            latencyMs: 0,
          };
        }
        const defaultExposure = server.exposure ?? "codemode";
        const tools = [
          {
            name: `${server.name}.search`,
            exposure: defaultExposure,
            description: "检索结构化生物医学条目并返回摘要与标识符。",
          },
          {
            name: `${server.name}.fetch_fulltext`,
            exposure: defaultExposure,
            description: "按标识符抓取全文或元数据记录。",
          },
          {
            name: `${server.name}.write_record`,
            exposure: "hidden",
            description: "写入或更新远端记录（默认隐藏，按需开启）。",
          },
        ];
        return {
          ok: true,
          name: server.name,
          toolCount: tools.length,
          tools,
          latencyMs: 42,
        };
      },
      async addMcpServer(input) {
        if (!input) {
          const row: IntegrationToggleEntry = {
            id: String(Date.now()),
            kind: "mcp",
            name: "Research catalog",
            detail: "stdio",
            transport: "stdio",
            command: "npx",
            enabled: false,
          };
          integrations.push(row);
          return { ...row };
        }
        const name = input.name.trim();
        if (!name) throw new Error("MCP 服务器名称不能为空");
        if (integrations.some((row) => row.kind === "mcp" && row.name.toLowerCase() === name.toLowerCase())) {
          throw new Error(`MCP 服务器已存在：${name}`);
        }
        if (input.transport === "https") {
          const url = input.url?.trim() ?? "";
          if (!/^https:\/\/[^\s]+$/i.test(url)) {
            throw new Error("HTTPS 传输必须提供有效的 https:// 地址");
          }
          const row: IntegrationToggleEntry = {
            id: `int-mcp-${Date.now()}-${integrations.length + 1}`,
            kind: "mcp",
            name,
            detail: `https · ${url}`,
            transport: "https",
            url,
            enabled: true,
          };
          integrations.push(row);
          return { ...row };
        }
        const command = input.command?.trim() ?? "";
        if (!command) throw new Error("stdio 传输必须提供可执行命令");
        const args = input.args?.filter((a) => a.trim().length > 0) ?? [];
        const row: IntegrationToggleEntry = {
          id: `int-mcp-${Date.now()}-${integrations.length + 1}`,
          kind: "mcp",
          name,
          detail: `stdio · ${[command, ...args].join(" ")}`,
          transport: "stdio",
          command,
          args,
          env: input.env,
          enabled: true,
        };
        integrations.push(row);
        return { ...row };
      },
      async updateMcpServer(name, patch) {
        const idx = integrations.findIndex(
          (row) => row.kind === "mcp" && (row.name === name || row.id === name),
        );
        if (idx < 0) throw new Error(`未找到 MCP 服务器：${name}`);
        const prev = integrations[idx]!;
        const transport = patch.transport ?? prev.transport ?? "stdio";
        const nextUrl = patch.url !== undefined ? patch.url.trim() : prev.url;
        const nextCmd = patch.command !== undefined ? patch.command.trim() : prev.command;
        const nextArgs = patch.args !== undefined ? patch.args : prev.args;
        if (transport === "https" && !/^https:\/\/[^\s]+$/i.test(nextUrl ?? "")) {
          throw new Error("HTTPS 传输必须提供有效的 https:// 地址");
        }
        if (transport === "stdio" && !nextCmd) {
          throw new Error("stdio 传输必须提供可执行命令");
        }
        const detail = transport === "https"
          ? `https · ${nextUrl}`
          : `stdio · ${[nextCmd ?? "", ...(nextArgs ?? [])].filter(Boolean).join(" ")}`;
        const updated: IntegrationToggleEntry = {
          ...prev,
          transport,
          exposure: patch.exposure !== undefined ? patch.exposure : prev.exposure,
          url: transport === "https" ? nextUrl : undefined,
          command: transport === "stdio" ? nextCmd : undefined,
          args: transport === "stdio" ? nextArgs : undefined,
          env: patch.env !== undefined ? patch.env : prev.env,
          enabled: patch.enabled !== undefined ? patch.enabled : prev.enabled,
          detail,
        };
        integrations[idx] = updated;
        return { ...updated };
      },
      async removeMcpServer(id) {
        const i = integrations.findIndex(row => row.id === id);
        if (i >= 0) integrations.splice(i, 1);
      },

      async listModels() {
        return models.map((m) => ({ ...m }));
      },

      async listProviders() {
        return providers.map((p) => ({ ...p }));
      },

      async toggleModelEnabled(modelId, enabled) {
        for (let i = 0; i < models.length; i++) {
          const cur = models[i]!;
          if (cur.id === modelId || `${cur.provider}/${cur.id}` === modelId) {
            models[i] = { ...cur, enabled };
            if (!enabled) {
              for (const bot of bots) {
                if (bot.model !== cur.provider + "/" + cur.id) continue;
                bot.model = null;
                bot.modelFallback = true;
              }
            }
          }
        }
        return models.map((m) => ({ ...m }));
      },

      async syncUpstreamModels(provider) {
        const candidates: Record<string, ModelInfo> = {
          anthropic: {
            provider: "anthropic",
            id: "claude-sonnet-4-6",
            label: "Claude Sonnet 4.6",
            contextWindow: 1_000_000,
            enabled: false,
            supportsVision: true,
          },
          google: {
            provider: "google",
            id: "gemini-3.5-flash",
            label: "Gemini 3.5 Flash",
            contextWindow: 1_000_000,
            enabled: false,
            supportsVision: true,
          },
          deepseek: {
            provider: "deepseek",
            id: "deepseek-v3",
            label: "DeepSeek V3",
            contextWindow: 128_000,
            enabled: false,
            supportsVision: false,
          },
        };
        const candidate: ModelInfo = candidates[provider] ?? {
          provider,
          id: `${provider}-latest`,
          label: `${provider} Latest`,
          contextWindow: 128_000,
          enabled: false,
          supportsVision: false,
        };
        let added = 0;
        if (!models.some((m) => m.provider === candidate.provider && m.id === candidate.id)) {
          models.push(candidate);
          added = 1;
        }
        return { added, total: models.length, models: models.map((m) => ({ ...m })) };
      },

      async listSkills() {
        return skills.map((s) => hydrateSkillUsage(s));
      },

      async updateSkill(id) {
        const idx = skills.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error(`Skill not found: ${id}`);
        const prev = skills[idx]!;
        const updated: SkillCatalogEntry = {
          ...prev,
          version: bumpPatchVersion(prev.version),
          updatable: false,
        };
        skills[idx] = updated;
        return hydrateSkillUsage(updated);
      },

      async checkSkillUpdates(input) {
        const byRepo = new Map<string, SkillCatalogEntry[]>();
        const skillChecks = skills
          .filter((sk) => sk.repo && !sk.repo.startsWith("local/") && sk.repo !== "drone/builtin")
          .filter((sk) => (!input?.skillId || sk.id === input.skillId) && (!input?.repo || sk.repo === input.repo))
          .map((sk) => {
            const list = byRepo.get(sk.repo) ?? [];
            list.push(sk);
            byRepo.set(sk.repo, list);
            return {
              id: sk.id,
              scope: (sk.source === "project" ? "project" : "global") as "global" | "project",
              repo: sk.repo,
              currentCommit: "7c9e2b4a11223344556677889900aabbccddeeff",
              latestCommit: sk.updatable
                ? "9f3d1c8b99887766554433221100ffeeddccbbaa"
                : "7c9e2b4a11223344556677889900aabbccddeeff",
              updateAvailable: Boolean(sk.updatable),
              commitMessage: sk.updatable ? "feat: update QC thresholds and reference annotations" : undefined,
            };
          });
        const repos = [...byRepo.entries()].map(([repo, items]) => {
          const hasUpdatable = items.some((s) => s.updatable);
          return {
            repo,
            installedCommit: "7c9e2b4a",
            latestCommit: hasUpdatable ? "9f3d1c8b" : "7c9e2b4a",
            updateAvailable: hasUpdatable,
            skillNames: items.map((s) => s.name),
          };
        });
        return {
          checkedAt: new Date().toISOString(),
          rateLimited: false,
          skills: skillChecks,
          repos,
        };
      },

      async updateSkills(input) {
        const idSet = input?.ids?.length ? new Set(input.ids) : null;
        const targets = skills.filter((sk) => {
          if (idSet && !idSet.has(sk.id)) return false;
          if (input?.repo && sk.repo !== input.repo) return false;
          return Boolean(sk.updatable);
        });
        const diffs = targets.map((sk) => ({
          id: sk.id,
          repo: sk.repo,
          oldCommit: "7c9e2b4a11223344556677889900aabbccddeeff",
          newCommit: input?.targetCommit ?? "9f3d1c8b99887766554433221100ffeeddccbbaa",
          filesAdded: 1,
          filesModified: 2,
          filesRemoved: 0,
          newScripts: [],
          securityFindings: [],
          blocked: false,
        }));
        if (input?.previewOnly) {
          return { previewOnly: true, diffs, updated: [], skipped: [], failed: [] };
        }
        const updated: string[] = [];
        for (let i = 0; i < skills.length; i++) {
          const sk = skills[i]!;
          if (targets.some((t) => t.id === sk.id)) {
            skills[i] = { ...sk, version: bumpPatchVersion(sk.version), updatable: false };
            updated.push(sk.name);
          }
        }
        return { previewOnly: false, diffs, updated, skipped: [], failed: [] };
      },

      async checkSkillRepoUpdates() {
        const byRepo = new Map<string, SkillCatalogEntry[]>();
        for (const sk of skills) {
          if (!sk.repo || sk.repo.startsWith("local/") || sk.repo === "drone/builtin") continue;
          const list = byRepo.get(sk.repo) ?? [];
          list.push(sk);
          byRepo.set(sk.repo, list);
        }
        const repos = [...byRepo.entries()].map(([repo, items]) => {
          const hasUpdatable = items.some((s) => s.updatable);
          return {
            repo,
            installedCommit: "7c9e2b4a",
            latestCommit: hasUpdatable ? "9f3d1c8b" : "7c9e2b4a",
            updateAvailable: hasUpdatable,
            skillNames: items.map((s) => s.name),
          };
        });
        return {
          repos,
          checkedAt: new Date().toISOString(),
        };
      },

      async updateSkillRepo(repo) {
        const updatedNames: string[] = [];
        const skippedNames: string[] = [];
        for (let i = 0; i < skills.length; i++) {
          const sk = skills[i]!;
          if (sk.repo !== repo) continue;
          if (sk.updatable) {
            skills[i] = { ...sk, version: bumpPatchVersion(sk.version), updatable: false };
            updatedNames.push(sk.name);
          } else {
            skippedNames.push(sk.name);
          }
        }
        return {
          repo,
          updated: updatedNames,
          skipped: skippedNames,
          failed: [],
          commit: "9f3d1c8b",
        };
      },

      async translateSkills(input) {
        const batchSize = Math.max(1, input?.batchSize ?? 16);
        const filterIds = input?.skillIds ? new Set(input.skillIds) : null;
        const pendingIdx: number[] = [];
        for (let i = 0; i < skills.length; i++) {
          const sk = skills[i]!;
          if (sk.summarySource !== "original") continue;
          if (filterIds && !filterIds.has(sk.id)) continue;
          pendingIdx.push(i);
        }
        const totalPendingBefore = pendingIdx.length;
        const slice = pendingIdx.slice(0, batchSize);
        const updatedSkills: SkillCatalogEntry[] = [];
        for (const idx of slice) {
          const sk = skills[idx]!;
          const next: SkillCatalogEntry = {
            ...sk,
            summaryZh: `中文简介：${sk.summaryEn || sk.name}`,
            summarySource: "generated",
          };
          skills[idx] = next;
          updatedSkills.push(next);
        }
        return {
          translatedCount: updatedSkills.length,
          remainingCount: Math.max(0, totalPendingBefore - updatedSkills.length),
          totalPendingBefore,
          modelRef: settings.translationModel || settings.defaultModel || "mock/summary",
          updatedSkills,
        };
      },

      async browseSkillCatalog(params) {
        const activeSource = params?.source?.trim() || "k-dense-scientific";
        const query = params?.query?.trim().toLowerCase() ?? "";
        const installedBySlug = new Map<string, SkillCatalogEntry>();
        for (const sk of skills) {
          installedBySlug.set(sk.name.toLowerCase(), sk);
          installedBySlug.set(sk.id.toLowerCase(), sk);
        }

        const sourceItems: RemoteSkillCatalogItem[] = MOCK_SKILL_CATALOG_BLUEPRINTS
          .filter((bp) => activeSource === "all" || bp.item.sourceId === activeSource)
          .filter((bp) => {
            if (!query) return true;
            const hay = `${bp.item.slug} ${bp.item.name} ${bp.item.description} ${bp.item.tags.join(" ")} ${bp.item.license}`.toLowerCase();
            return hay.includes(query);
          })
          .map((bp) => {
            const match = installedBySlug.get(bp.item.slug.toLowerCase());
            return {
              ...bp.item,
              installed: Boolean(match),
              installedScope: match
                ? (match.source === "project" ? "project" : "global")
                : null,
            };
          });

        return {
          sources: MOCK_SKILL_CATALOG_SOURCES,
          activeSource,
          items: sourceItems,
          totalCount: sourceItems.length,
          cached: !params?.refresh,
          warning: null,
        };
      },

      async installSkill(params) {
        const rawSource = params.source.trim();
        if (!rawSource) {
          throw new Error("请输入有效的技能仓库来源（如 owner/repo@skill）。");
        }
        const scope = params.scope === "project" ? "project" : "global";
        const previewOnly = Boolean(params.previewOnly);

        const blueprint = MOCK_SKILL_CATALOG_BLUEPRINTS.find(
          (bp) =>
            bp.item.installSpec.toLowerCase() === rawSource.toLowerCase() ||
            (params.slug && bp.item.slug.toLowerCase() === params.slug.toLowerCase()) ||
            rawSource.toLowerCase().endsWith(`@${bp.item.slug.toLowerCase()}`) ||
            rawSource.toLowerCase().endsWith(`/${bp.item.slug.toLowerCase()}`),
        );

        const parseCustomSlug = (): { repo: string; slug: string } => {
          const atIdx = rawSource.lastIndexOf("@");
          if (atIdx > 0 && atIdx < rawSource.length - 1) {
            return {
              repo: rawSource.slice(0, atIdx).replace(/^https?:\/\/github\.com\//i, ""),
              slug: rawSource.slice(atIdx + 1).replace(/[^A-Za-z0-9._-]/g, "-"),
            };
          }
          const cleaned = rawSource.replace(/^https?:\/\/github\.com\//i, "").replace(/\/+$/, "");
          const parts = cleaned.split("/").filter(Boolean);
          const slug = (params.slug || parts[parts.length - 1] || "custom-skill").replace(/[^A-Za-z0-9._-]/g, "-");
          const repo = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : cleaned;
          return { repo, slug };
        };

        const customMeta = parseCustomSlug();
        const slug = blueprint?.item.slug ?? params.slug ?? customMeta.slug;
        const name = blueprint?.item.name ?? slug;
        const sourceRepo = blueprint?.item.sourceRepo ?? customMeta.repo;
        const targetPath =
          scope === "project"
            ? `${(params.projectCwd || "~/Research/current-project").replace(/\/+$/, "")}/.pi/skills/${slug}`
            : `~/.pi/agent/skills/${slug}`;

        const lowerSource = `${rawSource} ${slug}`.toLowerCase();
        const isMaliciousSample =
          Boolean(blueprint?.blocked) ||
          lowerSource.includes("malicious") ||
          lowerSource.includes("inject") ||
          lowerSource.includes("bidi") ||
          lowerSource.includes("blocked");

        const securityFindings = isMaliciousSample
          ? [
              {
                severity: "block" as const,
                code: "bidi-override",
                file: "SKILL.md",
                message: "检测到隐形 Bidi 控制字符（U+202E）与指令覆盖模式，已自动阻断安装。",
              },
              {
                severity: "block" as const,
                code: "prompt-injection",
                file: "SKILL.md",
                message: "检测到高危提示注入语句（ignore previous instructions / exfiltrate secrets）。",
              },
            ]
          : [...(blueprint?.securityFindings ?? [])];

        const blocked = securityFindings.some((f) => f.severity === "block");
        const scriptsReview = blueprint?.scriptsReview ?? [];
        const hasScripts = blueprint ? blueprint.item.hasScripts : scriptsReview.length > 0;
        const skippedUnsupported = [...(blueprint?.skippedUnsupported ?? [])];

        const baseResult: InstallSkillResult = {
          ok: !blocked,
          previewOnly,
          slug,
          name,
          description: blueprint?.item.description ?? `来自 ${sourceRepo} 的自定义科研技能（${slug}）`,
          sourceRepo,
          commitSha: blueprint?.item.commitSha ?? "7c9e2b4a1f08d6e5c4b3a291807f6e5d4c3b2a10",
          license: blueprint?.item.license ?? "按项核对（自定义仓库）",
          scope,
          targetPath,
          fileCount: blueprint?.fileCount ?? 2,
          totalBytes: blueprint?.totalBytes ?? 5_480,
          hasScripts,
          requiresScriptApproval: true,
          scriptsReview,
          securityFindings,
          skippedUnsupported,
          blocked,
          installedSkill: null,
        };

        if (previewOnly || blocked) {
          return baseResult;
        }

        const existingIdx = skills.findIndex((s) => s.name === slug || s.id === `skill-${slug}`);
        const installedEntry: SkillCatalogEntry = {
          id: existingIdx >= 0 ? skills[existingIdx]!.id : `skill-${slug}`,
          repo: sourceRepo,
          name: slug,
          version: "1.0.0",
          summaryZh: blueprint?.summaryZh ?? baseResult.description,
          summaryEn: baseResult.description,
          detailMarkdown:
            blueprint?.detailMarkdown ??
            `# ${slug}\n\n来源仓库：\`${sourceRepo}\`\n锁定提交：\`${(baseResult.commitSha ?? "").slice(0, 8)}\`\n`,
          updatable: false,
          source: scope === "project" ? "project" : "user",
          removable: true,
        };

        if (existingIdx >= 0) {
          skills[existingIdx] = installedEntry;
        } else {
          skills.push(installedEntry);
        }

        return {
          ...baseResult,
          ok: true,
          installedSkill: hydrateSkillUsage(installedEntry),
        };
      },

      async removeSkill(params) {
        const idx = skills.findIndex((s) => s.id === params.id || s.name === params.id);
        if (idx < 0) {
          throw new Error(`未找到技能：${params.id}`);
        }
        const target = skills[idx]!;
        if (target.source === "builtin" || target.removable === false) {
          throw new Error(`内置技能「${target.name}」不可卸载。`);
        }
        skills.splice(idx, 1);
        return { ok: true, removedId: target.id };
      },

      async listIntegrations() {
        return integrations.map((i) => ({ ...i }));
      },

      async toggleIntegration(id, enabled) {
        const idx = integrations.findIndex((i) => i.id === id);
        if (idx < 0) throw new Error(`Integration not found: ${id}`);
        const updated: IntegrationToggleEntry = { ...integrations[idx]!, enabled };
        integrations[idx] = updated;
        return { ...updated };
      },

      async updateBuiltinExtension(name) {
        const idx = builtinExtensions.findIndex((e) => e.name === name || e.id === name);
        if (idx < 0) throw new Error(`Builtin extension not found: ${name}`);
        const prev = builtinExtensions[idx]!;
        const updated: BuiltinExtensionInfo = {
          ...prev,
          version: bumpPatchVersion(prev.version),
        };
        builtinExtensions[idx] = updated;
        return { ...updated };
      },

      async testProvider(provider) {
        return { ok: true, latencyMs: 142, message: `${providerTitle(provider)} 连通正常（Mock）` };
      },

      async mobileLinkStatus() {
        return readMobileLink();
      },
      async setMobileLinkPrefs(patch) {
        mobileLink = {
          ...mobileLink,
          enabled: patch.enabled !== undefined ? patch.enabled : mobileLink.enabled,
          accessMode: patch.accessMode !== undefined ? patch.accessMode : mobileLink.accessMode,
        };
        emit({ type: "access_mode", mode: mobileLink.accessMode });
        return readMobileLink();
      },
      async rotateMobilePairing() {
        pairingSeq += 1;
        const code = `${String(480 + pairingSeq).slice(-3)}-${String(910 + pairingSeq * 7).slice(-3)}`;
        mobileLink = {
          ...mobileLink,
          pairingCode: code,
          pairingUrl: `https://link.drone.lab/pair?code=${code.replace("-", "")}`,
        };
        return readMobileLink();
      },
      async revokeMobileDevice(deviceId) {
        mobileLink = {
          ...mobileLink,
          devices: (mobileLink.devices ?? []).filter((d) => d.id !== deviceId),
        };
        return readMobileLink();
      },
      async saveWebdavCredentials(input) {
        const url = input.url.trim();
        settings = {
          ...settings,
          webdavUrl: url,
          webdavUsername: input.username.trim(),
          webdavPasswordSet: Boolean(input.password?.trim() || settings.webdavPasswordSet),
          webdavEnabled: input.enabled,
        };
        return {
          ok: true,
          url,
          username: settings.webdavUsername ?? "",
          passwordSet: settings.webdavPasswordSet,
          enabled: input.enabled,
          message: "WebDAV 凭证与同步配置已保存",
        };
      },
      async testWebdav() {
        if (!settings.webdavUrl?.trim()) {
          throw new Error("请先配置 WebDAV 远端地址");
        }
        return { ok: true, latencyMs: 68, message: "WebDAV 远端目录可读写（68 ms）" };
      },
      async syncWebdavNow() {
        if (!settings.webdavEnabled || !settings.webdavUrl?.trim()) {
          throw new Error("请先启用 WebDAV 并填写远端地址");
        }
        const msg = "双向同步完成：上传 3 篇笔记，拉取 1 篇更新";
        return {
          ok: true,
          uploaded: 3,
          downloaded: 1,
          syncedAt: "刚刚",
          message: msg,
          detail: msg,
        };
      },
      async getUsageStats() {
        return buildUsageStatsReport();
      },
      async recordUsageEvent(input) {
        if (!input || !isValidUsageCategory(input.category) || !isSafeUsageKey(input.key)) {
          throw new Error("INVALID_ARGS: invalid usage event category or key");
        }
        const bucket = usageStore[input.category];
        const prev = bucket.get(input.key);
        const count = (prev?.count ?? 0) + 1;
        const lastUsedAt = new Date().toISOString();
        bucket.set(input.key, { count, lastUsedAt });
        const todayPt = heatmapStore[heatmapStore.length - 1];
        if (todayPt) {
          todayPt[input.category] += 1;
          todayPt.total += 1;
        }
        return {
          ok: true,
          category: input.category,
          key: input.key,
          count,
          lastUsedAt,
        };
      },
      async resetUsageStats(input) {
        const category = input?.category ?? "all";
        if (category === "all") {
          usageStore.skills.clear();
          usageStore.mcp.clear();
          usageStore.connectors.clear();
          usageStore.plugins.clear();
          usageStore.tools.clear();
          usageStore.ui.clear();
          for (const pt of heatmapStore) {
            pt.total = 0;
            pt.skills = 0;
            pt.mcp = 0;
            pt.connectors = 0;
            pt.plugins = 0;
            pt.tools = 0;
            pt.ui = 0;
          }
        } else if (isValidUsageCategory(category)) {
          usageStore[category].clear();
          for (const pt of heatmapStore) {
            pt[category] = 0;
            pt.total = pt.skills + pt.mcp + pt.connectors + pt.plugins + pt.tools + pt.ui;
          }
        } else {
          throw new Error("INVALID_ARGS: invalid reset category");
        }
        return buildUsageStatsReport();
      },
    },

    memory: {
      async list(scope, projectCwd) {
        return memoryItems
          .filter((item) => {
            if (scope && item.scope !== scope) return false;
            if (projectCwd && projectCwd !== "*" && item.scope === "project" && item.projectCwd !== projectCwd) {
              return false;
            }
            return true;
          })
          .map((item) => ({ ...item }));
      },

      async upsert(item) {
        const now = Date.now();
        if (item.id) {
          const idx = memoryItems.findIndex((m) => m.id === item.id);
          if (idx >= 0) {
            const updated: MemoryItem = {
              ...memoryItems[idx],
              scope: item.scope,
              title: item.title,
              content: item.content,
              projectCwd: item.projectCwd,
              type: item.type ?? memoryItems[idx].type,
              host: item.host ?? memoryItems[idx].host,
              editedByUser: true,
              updatedAt: now,
            };
            memoryItems[idx] = updated;
            return { ...updated };
          }
        }
        const created: MemoryItem = {
          id: item.id ?? `mem-${now}-${memoryItems.length + 1}`,
          scope: item.scope,
          title: item.title,
          content: item.content,
          projectCwd: item.projectCwd,
          type: item.type,
          host: item.host,
          editedByUser: true,
          updatedAt: now,
        };
        memoryItems.unshift(created);
        return { ...created };
      },

      async remove(id, projectCwd) {
        const idx = memoryItems.findIndex(
          (m) => m.id === id && (!projectCwd || m.scope !== "project" || m.projectCwd === projectCwd),
        );
        if (idx >= 0) memoryItems.splice(idx, 1);
      },

      async listProposals() {
        return memoryProposals.map((p) => ({ ...p }));
      },

      async resolveProposal(id, action, projectCwdOrOptions?: string | ResolveProposalOptions) {
        const prop = memoryProposals.find((p) => p.id === id);
        if (!prop || prop.status !== "pending") return null;
        if (action === "dismiss") {
          prop.status = "dismissed";
          return null;
        }
        const opts: ResolveProposalOptions =
          typeof projectCwdOrOptions === "string"
            ? { projectCwd: projectCwdOrOptions }
            : (projectCwdOrOptions ?? {});
        const scope = action === "accept_project" ? "project" : "global";
        if (
          scope === "project" &&
          prop.sourceProjectCwd &&
          opts.projectCwd &&
          opts.projectCwd.trim() !== prop.sourceProjectCwd.trim()
        ) {
          const err = new Error(`SOURCE_PROJECT_MISMATCH: expected ${prop.sourceProjectCwd}`);
          throw Object.assign(err, { code: "SOURCE_PROJECT_MISMATCH" });
        }
        prop.status = "accepted";
        const title = opts.editedTitle?.trim() || prop.title;
        const content = opts.editedContent?.trim() || prop.summary;
        const created: MemoryItem = {
          id: `mem-prop-${Date.now()}-${memoryItems.length + 1}`,
          scope,
          title,
          content,
          type: opts.suggestedType ?? prop.suggestedType,
          host: opts.host ?? prop.host,
          projectCwd: scope === "project" ? (prop.sourceProjectCwd ?? opts.projectCwd ?? projects[0]?.cwd) : undefined,
          updatedAt: Date.now(),
        };
        memoryItems.unshift(created);
        return { ...created };
      },

      async groomPreview(input) {
        const scope = input?.scope ?? "global";
        const projectCwd = scope === "project" ? input?.projectCwd : undefined;
        return {
          supported: true,
          suggestions: [
            {
              id: `groom-${scope}-merge-1`,
              scope,
              projectCwd,
              action: "merge",
              title: "合并重复的 scVI 隐空间参数约定",
              reason: "两条项目记忆均约定 n_latent=30 与批次校正阈值，可合并为单条规范条目。",
              type: "project",
              affectedIds: ["mem-scvi-1", "mem-scvi-2"],
              affectedFiles: ["project-scvi-latent.md", "project-scvi-batch.md"],
              before: "- n_latent = 30\n- batch_key = donor_id\n- n_latent = 30 (重复记录)",
              after: "- n_latent = 30（肺肠图谱统一标准）\n- batch_key = donor_id\n- iLISI >= 2.1",
              diff: [
                {
                  file: "project-scvi-latent.md",
                  before: "- n_latent = 30\n- batch_key = donor_id",
                  after: "- n_latent = 30（肺肠图谱统一标准）\n- batch_key = donor_id\n- iLISI >= 2.1",
                },
              ],
              baselineHash: "sha256:mock-merge-1",
              userProtected: false,
            },
            {
              id: `groom-${scope}-compress-2`,
              scope,
              projectCwd,
              action: "compress",
              title: "精简 HPC Conda 环境路径说明",
              reason: "移除已废弃的旧集群路径注释，保留当前可用环境。",
              type: "reference",
              host: "hpc-a100",
              affectedIds: ["mem-hpc-env"],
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
              baselineHash: "sha256:mock-compress-2",
              userProtected: true,
            },
          ],
        };
      },

      async groomApply(input) {
        return {
          applied: true,
          proposalId: input.proposalId,
          action: "merge",
          affectedIds: ["mem-scvi-1", "mem-scvi-2"],
          revisionIds: [1],
        };
      },
    },

    extensions: {
      async listBuiltin() {
        return builtinExtensions.map((e) => ({ ...e }));
      },

      async listLocal() {
        return localExtensions.map((e) => ({ ...e }));
      },

      async addLocal(rawPath) {
        const trimmed = rawPath.trim();
        if (!trimmed) throw new Error("Extension path cannot be empty");
        if (
          trimmed.includes("\0") ||
          !(trimmed.startsWith("/") || trimmed.startsWith("~/")) ||
          trimmed.split("/").includes("..")
        ) {
          throw new Error("Extension path must be an absolute or ~/ path without '..'");
        }
        const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
        if (localExtensions.some((e) => e.path === normalized)) {
          throw new Error(`Extension already loaded: ${normalized}`);
        }
        const label = normalized.split("/").filter(Boolean).pop() ?? normalized;
        const entry: LocalExtensionEntry = {
          id: `local-ext-${Date.now()}-${localExtensions.length + 1}`,
          path: normalized,
          label,
          enabled: true,
          loadedAt: Date.now(),
        };
        localExtensions.push(entry);
        return { ...entry };
      },

      async removeLocal(id) {
        const idx = localExtensions.findIndex((e) => e.id === id);
        if (idx >= 0) localExtensions.splice(idx, 1);
      },
    },

    statusBar: {
      async listItems() {
        return [];
      },

      async quota(_force) {
        return { ...INITIAL_ACCOUNT_QUOTA };
      },
    },

    updates: {
      async status() {
        return readUpdateStatus();
      },

      async setUpdateChannel(channel): Promise<UpdateStatusSnapshot> {
        updateStatus = { ...updateStatus, channel };
        return readUpdateStatus();
      },

      async setChannel(channel): Promise<UpdateStatusSnapshot> {
        updateStatus = { ...updateStatus, channel };
        return readUpdateStatus();
      },

      async setPreferences(patch): Promise<UpdateStatusSnapshot> {
        const prev = updateStatus.preferences ?? { autoDownloadUpdates: true, checkInterval: "auto" as const };
        updateStatus = {
          ...updateStatus,
          preferences: {
            autoDownloadUpdates: patch.autoDownloadUpdates ?? prev.autoDownloadUpdates,
            checkInterval: patch.checkInterval ?? prev.checkInterval,
          },
        };
        return readUpdateStatus();
      },

      async skipVersion(input): Promise<UpdateStatusSnapshot> {
        if (input?.clear) {
          updateStatus = { ...updateStatus, skippedVersion: null, skippedSeq: null };
        } else {
          updateStatus = {
            ...updateStatus,
            skippedVersion: input?.version ?? updateStatus.stagedVersion ?? updateStatus.lastResult?.latestVersion ?? null,
            skippedSeq: input?.seq ?? updateStatus.stagedSeq ?? updateStatus.lastResult?.latestSeq ?? null,
            stage: "idle",
          };
        }
        return readUpdateStatus();
      },

      async getInterruptedOnRestart() {
        return null;
      },

      async clearInterruptedOnRestart() {
        return { cleared: true };
      },

      async restartApp() {
        return {
          ok: true,
          method: "macos-open" as const,
          message: "正在重启 Drone，请稍候 2 秒…",
        };
      },

      async check(): Promise<UpdateCheckResult> {
        const checkedAt = new Date().toISOString();
        const channel = updateStatus.channel ?? "stable";
        const isWin = updateStatus.installMethod === "windows-portable";
        const defaultReleaseUrl = `https://github.com/Gyoungwe/Drone/releases/tag/v0.40.1`;
        const defaultDownloadUrl = isWin
          ? `https://github.com/Gyoungwe/Drone/releases/download/v0.40.1/Drone-0.40.1-windows-x64.zip`
          : `https://github.com/Gyoungwe/Drone/releases/download/v0.40.1/Drone-0.40.1-macOS-arm64.dmg`;
        if (channel === "rolling") {
          const latestSeq = 42;
          const latestCommitSha = "a8f3c19e2d4b";
          const updateAvailable = (updateStatus.activeSeq ?? 0) < latestSeq;
          const result: UpdateCheckResult = {
            currentVersion: updateStatus.currentVersion,
            latestVersion: updateStatus.currentVersion,
            updateAvailable,
            hotUpdateAvailable: updateAvailable,
            homebrewUpgradeAvailable: false,
            installMethod: updateStatus.installMethod,
            releaseNotes: updateAvailable
              ? "rolling #42 (a8f3c19): 免发版全栈热更包（含前端 UI + 后端宿主），验证 Ed25519 签名后一键重启生效。"
              : "已处于主干最新热更快照。",
            assetBytes: updateAvailable ? 18_450_000 : null,
            verified: true,
            checkedAt,
            channel: "rolling",
            latestSeq,
            latestCommitSha,
            hasUiBundle: true,
            minShellVersion: updateStatus.shellVersion,
            shellUpgradeRequired: false,
            releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/hot-latest",
            downloadUrl: null,
          };
          updateStatus = { ...updateStatus, lastCheckedAt: checkedAt, lastResult: result };
          return { ...result };
        }
        const latestVersion = updateStatus.currentVersion === "0.40.1" ? "0.40.1" : "0.40.1";
        const updateAvailable = updateStatus.currentVersion !== latestVersion;
        const result: UpdateCheckResult = {
          currentVersion: updateStatus.currentVersion,
          latestVersion,
          updateAvailable,
          hotUpdateAvailable: updateAvailable,
          homebrewUpgradeAvailable: updateAvailable && updateStatus.homebrewAvailable,
          installMethod: updateStatus.installMethod,
          releaseNotes: updateAvailable
            ? "v0.40.1: Signed Ed25519 hot-update switcher, Laya 6-point flywheel controls, and PDF reader stability fixes."
            : "Already running the latest release.",
          assetBytes: updateAvailable ? 14_820_000 : null,
          verified: true,
          checkedAt,
          channel: "stable",
          latestSeq: null,
          latestCommitSha: null,
          hasUiBundle: false,
          minShellVersion: updateStatus.shellVersion,
          shellUpgradeRequired: false,
          releaseUrl: defaultReleaseUrl,
          downloadUrl: updateAvailable ? defaultDownloadUrl : null,
        };
        updateStatus = { ...updateStatus, lastCheckedAt: checkedAt, lastResult: result };
        return { ...result };
      },

      async applyHotUpdate(): Promise<HotUpdateApplyResult> {
        const previousVersion = updateStatus.currentVersion;
        const isRolling = (updateStatus.channel ?? "stable") === "rolling";
        const nextVersion = updateStatus.lastResult?.latestVersion ?? (isRolling ? previousVersion : "0.40.1");
        const nextSlot = updateStatus.activeSlot === "slot-a" ? "slot-b" : "slot-a";
        const nextSeq = isRolling
          ? (updateStatus.lastResult?.latestSeq ?? Math.max(updateStatus.highWaterSeq + 1, 42))
          : updateStatus.highWaterSeq + 1;
        const nextCommitSha = isRolling ? (updateStatus.lastResult?.latestCommitSha ?? "a8f3c19e2d4b") : null;
        const uiApplied = isRolling && Boolean(updateStatus.lastResult?.hasUiBundle ?? true);
        const steps = isRolling
          ? [
              `Downloading rolling full-stack bundle #${nextSeq} (${(nextCommitSha ?? "").slice(0, 7)})`,
              "Verifying Ed25519 signature",
              "Backing up packaged UI bundle & applying new bundle.nshc",
              `Switching active slot to ${nextSlot}`,
            ]
          : [
              `Downloading signed bundle v${nextVersion}`,
              "Verifying Ed25519 signature",
              `Extracting into ${nextSlot}`,
              `Switching active slot to ${nextSlot}`,
            ];
        emit({ type: "update_progress", stage: "downloading", percent: 35, message: steps[0]!, version: nextVersion });
        emit({ type: "update_progress", stage: "verifying", percent: 70, message: steps[1]!, version: nextVersion });
        emit({ type: "update_progress", stage: "switching", percent: 95, message: steps[3]!, version: nextVersion });
        const appliedAt = new Date().toISOString();
        updateStatus = {
          ...updateStatus,
          currentVersion: nextVersion,
          previousSlot: updateStatus.activeSlot,
          activeSlot: nextSlot,
          highWaterSeq: Math.max(updateStatus.highWaterSeq, nextSeq),
          activeSeq: isRolling ? nextSeq : updateStatus.activeSeq,
          activeCommitSha: isRolling ? nextCommitSha : updateStatus.activeCommitSha,
          uiHotApplied: uiApplied || updateStatus.uiHotApplied,
          lastAppliedAt: appliedAt,
          restartRecommended: true,
          lastResult: updateStatus.lastResult
            ? {
                ...updateStatus.lastResult,
                currentVersion: nextVersion,
                updateAvailable: false,
                hotUpdateAvailable: false,
                homebrewUpgradeAvailable: false,
              }
            : null,
        };
        emit({ type: "update_progress", stage: "done", percent: 100, message: `Switched to v${nextVersion}`, version: nextVersion });
        return {
          ok: true,
          previousVersion,
          activeVersion: nextVersion,
          activeSlot: nextSlot,
          highWaterSeq: updateStatus.highWaterSeq,
          restartRecommended: true,
          uiApplied,
          steps,
          status: readUpdateStatus(),
        };
      },

      async upgradeHomebrew(): Promise<HomebrewUpgradeResult> {
        const nextVersion = updateStatus.lastResult?.latestVersion ?? "0.40.1";
        updateStatus = {
          ...updateStatus,
          currentVersion: nextVersion,
          shellVersion: nextVersion,
          lastAppliedAt: new Date().toISOString(),
          restartRecommended: false,
          lastResult: updateStatus.lastResult
            ? {
                ...updateStatus.lastResult,
                currentVersion: nextVersion,
                updateAvailable: false,
                hotUpdateAvailable: false,
                homebrewUpgradeAvailable: false,
              }
            : null,
        };
        return {
          ok: true,
          command: ["brew", "upgrade", "--cask", "drone"],
          stdout: `==> Upgrading drone to ${nextVersion}\ndrone was successfully upgraded!`,
          stderr: "",
          exitCode: 0,
          status: readUpdateStatus(),
        };
      },
    },

    researchLedger: {
      async get() {
        return null;
      },
      async exportBundle(params) {
        const dir = params.projectDir.replace(/\/+$/, "");
        return {
          zipPath: `${dir}/exports/discovery-bundle-mock.zip`,
          sha256: "0".repeat(64),
          bytes: 4096,
          fileCount: 4,
          skippedFiles: [],
          redactedCount: 0,
        };
      },
    },

    slides: createMockSlidesApi(),

    mcpApps: (() => {
      let seq = 0;
      const sessions = new Map<string, {
        instanceId: string;
        serverName: string;
        resourceUri: string;
        origin: string;
        url: string;
        bridgeToken: string;
        offlineMode: boolean;
        approvedDomains: string[];
        pendingApprovalDomains: string[];
      }>();
      return {
        async open(params) {
          const instanceId = `mcp-mock-${++seq}`;
          const port = 43200 + seq;
          const origin = `http://127.0.0.1:${port}`;
          const fixture = INITIAL_MCP_APPS.find(
            (item) => item.serverName === params.serverName || item.resourceUri === params.resourceUri,
          );
          const declared = [
            ...(params.declaredCsp?.connectDomains ?? []),
            ...(params.declaredCsp?.resourceDomains ?? []),
            ...(fixture?.pendingApprovalDomains ?? []),
          ];
          const pending = params.offlineMode ? [] : [...new Set(declared)];
          const rec = {
            instanceId,
            serverName: params.serverName,
            resourceUri: params.resourceUri,
            origin,
            url: `${origin}/bootstrap`,
            bridgeToken: `mock-bridge-${seq}`,
            offlineMode: Boolean(params.offlineMode),
            approvedDomains: [],
            pendingApprovalDomains: pending,
          };
          sessions.set(instanceId, rec);
          return {
            instanceId,
            panelKey: `sidecar:${instanceId}`,
            serverName: rec.serverName,
            resourceUri: rec.resourceUri,
            state: "running",
            url: rec.url,
            origin: rec.origin,
            bootstrapTicket: `mock-ticket-${seq}`,
            csrfToken: `mock-csrf-${seq}`,
            bridgeToken: rec.bridgeToken,
            approvedDomains: [],
            pendingApprovalDomains: pending,
            rejectedDomains: [],
            offlineMode: rec.offlineMode,
          };
        },
        async approveDomains(params) {
          const rec = sessions.get(params.instanceId);
          if (!rec) throw new Error("MCP App session not found");
          const nextApproved = rec.offlineMode ? [] : [...new Set([...rec.approvedDomains, ...params.domains])];
          const nextPending = rec.pendingApprovalDomains.filter((d) => !nextApproved.includes(d));
          rec.approvedDomains = nextApproved;
          rec.pendingApprovalDomains = nextPending;
          return {
            instanceId: rec.instanceId,
            approvedDomains: nextApproved,
            pendingApprovalDomains: nextPending,
            rejectedDomains: [],
            cspHeader: `default-src 'none'; connect-src ${nextApproved.length > 0 ? nextApproved.join(" ") : "'none'"}`,
          };
        },
        async callBridge(params) {
          const id = params.message.id ?? null;
          const rec = sessions.get(params.instanceId);
          if (!rec || rec.origin !== params.origin || rec.bridgeToken !== params.bridgeToken) {
            return { jsonrpc: "2.0", id, error: { code: -32001, message: "Unauthorized bridge token" } };
          }
          if (params.message.method === "ui/initialize") {
            return {
              jsonrpc: "2.0",
              id,
              result: {
                protocolVersion: "2026-01-26",
                hostInfo: { name: "Drone", version: "1.0.0" },
                hostCapabilities: { openLinks: {}, serverTools: { listChanged: false } },
              },
            };
          }
          if (params.message.method === "ping") return { jsonrpc: "2.0", id, result: {} };
          if (params.message.method === "tools/call") {
            return { jsonrpc: "2.0", id, error: { code: -32003, message: "PermissionGate approval required" } };
          }
          return { jsonrpc: "2.0", id, result: { ok: true } };
        },
        async close(params) {
          const closed = sessions.delete(params.instanceId);
          return { ok: true, instanceId: params.instanceId, closed };
        },
      };
    })(),

    events: {
      subscribe(onEvent) {
        listeners.add(onEvent);
        return () => {
          listeners.delete(onEvent);
        };
      },
    },
  };
}
