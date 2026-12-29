import { host, mount } from "nsh";
import type { DroneClient, DroneEvent } from "../../../src/client";
import {
  MOCK_BIOCONTEXT_DIRECTIONS,
  MOCK_BIOCONTEXT_ITEMS,
  MOCK_BIOCONTEXT_RUNTIME,
  MOCK_BIOCONTEXT_TOOLS_BY_ID,
} from "../../mocks/mock-biocontext-catalog";
import { MOCK_SKILL_CATALOG_BLUEPRINTS, MOCK_SKILL_CATALOG_SOURCES } from "../../mocks/mock-skill-catalog";
import { INITIAL_INTEGRATIONS, INITIAL_SKILLS } from "../../mocks/mock-fixtures";
import type {
  AccountSummaryDto,
  GrantSummaryDto,
  PluginCatalogPackDto,
  PluginDetailDto,
  PluginInstalledSummaryDto,
  PluginPreviewResult,
  PluginsCatalogResult,
  PluginsListResult,
} from "../../../src/client/protocol.generated";
import { ResourceLibraryScreen, requestOpenDiscoverySection, resourceLibraryTab } from "../../../src/screens/settings/ResourceLibraryScreen";
import { setDroneThemePreset } from "../../../src/theme";
import { applyHarnessTheme } from "../shared/dark-palette";

const listeners = new Set<(e: DroneEvent) => void>();

const catalogPacks: PluginCatalogPackDto[] = [
  {
    packId: "literature",
    pluginKey: "builtin:literature",
    sourceKey: "google-deepmind/science-skills",
    name: ["文献检索与引文核验", "Literature Search & Citation Audit"],
    category: ["文献与引用", "Literature"],
    description: ["检索 PubMed / OpenAlex / Europe PMC 并核验稿件每处引文真伪。", "Search PubMed, OpenAlex & Europe PMC and audit manuscript citations."],
    version: "1.2.0",
    license: "Apache-2.0",
    iconIndex: 0,
    sourcesSummary: "PubMed · OpenAlex · Europe PMC · bioRxiv",
    prompts: [
      ["检索近三年肠道菌群与免疫治疗的纵向队列研究，整理为证据表", "Search longitudinal gut-microbiome immunotherapy cohorts"],
      ["核对当前稿件第 2 节的全部引用，并载入引文核验视图", "Audit all citations in Section 2 and load Citations Viewer"],
      ["追踪目标论文的被引网络并定位高影响后续研究", "Trace citation network for target paper"],
    ],
    commands: [
      { name: "/papers", task: ["多库文献检索", "Multi-database search"] },
      { name: "/citation-audit", task: ["稿件引文核验", "Citation audit"] },
    ],
    skillCount: 5,
    mcpCount: 1,
    viewCount: 1,
    requiresAccount: false,
    installed: true,
    installId: "inst-literature",
  },
  {
    packId: "genomics",
    pluginKey: "builtin:genomics",
    sourceKey: "google-deepmind/science-skills",
    name: ["基因组与变异分析", "Genomics & Variant Analysis"],
    category: ["基因与变异", "Genomics"],
    description: ["结合 AlphaGenome、ClinVar、gnomAD 与 Ensembl 评估非编码与编码变异效应。", "Evaluate coding and non-coding variants with AlphaGenome, ClinVar & gnomAD."],
    version: "1.4.0",
    license: "Apache-2.0",
    iconIndex: 1,
    sourcesSummary: "AlphaGenome · ClinVar · gnomAD · Ensembl · GTEx",
    prompts: [
      ["评估 rs12913832 的调控效应与组织特异 eQTL 证据", "Evaluate regulatory impact and tissue eQTLs for rs12913832"],
      ["对比候选非编码变异在 GTEx 与 ENCODE cCRE 的注释", "Compare candidate non-coding variants across GTEx and ENCODE cCREs"],
      ["批量注释候选 VCF 变异并导出结构化数据集视图", "Annotate candidate VCF variants and open dataset view"],
    ],
    commands: [{ name: "/variant-impact", task: ["变异功能影响评估", "Variant impact assessment"] }],
    skillCount: 13,
    mcpCount: 0,
    viewCount: 1,
    requiresAccount: true,
    installed: true,
    installId: "inst-genomics",
  },
  {
    packId: "workspace",
    pluginKey: "builtin:workspace",
    sourceKey: "drone-connectors",
    name: ["资料连接与协作", "Research Connectors"],
    category: ["资料连接", "Connectors"],
    description: ["连接 GitHub 仓库、Zotero 文献库与云端数据目录。", "Connect GitHub repositories, Zotero libraries, and cloud datasets."],
    version: "1.0.0",
    license: "MIT",
    iconIndex: 4,
    sourcesSummary: "GitHub · Zotero · Google Drive",
    prompts: [["同步课题组 Zotero 文献分组到当前研究项目", "Sync lab Zotero collection"]],
    commands: [{ name: "/sync-refs", task: ["同步外部文献库", "Sync references"] }],
    skillCount: 0,
    mcpCount: 4,
    viewCount: 0,
    requiresAccount: true,
    installed: false,
  },
];

let accounts: AccountSummaryDto[] = [
  { accountId: "acc-ncbi-lab", provider: "NCBI", label: "基因组课题组", maskedHint: "•••• 4821", method: "api_key", createdAt: "2026-12-28T00:00:00Z" },
  { accountId: "acc-ag-lab", provider: "AlphaGenome", label: "DeepMind 科研额度", maskedHint: "•••• 7390", method: "api_key", createdAt: "2026-12-28T00:00:00Z" },
  { accountId: "acc-ag-personal", provider: "AlphaGenome", label: "个人研究密钥", maskedHint: "•••• 9042", method: "api_key", createdAt: "2026-12-28T00:00:00Z" },
  { accountId: "acc-gh-org", provider: "github-remote", label: "BioLab 组织账号", maskedHint: "•••• 5512", method: "oauth", createdAt: "2026-12-28T00:00:00Z" },
];

let grants: GrantSummaryDto[] = [
  {
    grantId: "gr-lit-ncbi",
    accountId: "acc-ncbi-lab",
    provider: "NCBI",
    consumerKind: "plugin",
    consumerId: "builtin:literature",
    scope: "project",
    domains: ["eutils.ncbi.nlm.nih.gov"],
    domainsHash: "sha256:ncbi-v1",
    delivery: "env",
    envKeys: ["NCBI_API_KEY"],
    revision: "rev-1",
    status: "active",
    grantedAt: "2026-12-28T00:00:00Z",
  },
  {
    grantId: "gr-gen-ag",
    accountId: "acc-ag-lab",
    provider: "AlphaGenome",
    consumerKind: "plugin",
    consumerId: "builtin:genomics",
    scope: "project",
    domains: ["alphagenome.googleapis.com"],
    domainsHash: "sha256:ag-old",
    delivery: "env",
    envKeys: ["ALPHAGENOME_API_KEY"],
    revision: "rev-2",
    status: "paused_domain_drift",
    driftDiff: {
      previousDomainsHash: "sha256:ag-old",
      nextDomainsHash: "sha256:ag-new",
      addedDomains: ["batch.gdmscience.googleapis.com"],
      removedDomains: [],
      addedEnvKeys: [],
      removedEnvKeys: [],
    },
    grantedAt: "2026-12-28T00:00:00Z",
  },
];

const installedSet = new Set(["builtin:literature", "builtin:genomics"]);
const installedBioContext = new Set<string>();
const skillsState = INITIAL_SKILLS.map((s) => ({ ...s }));
const integrationsState = INITIAL_INTEGRATIONS.map((i) => ({ ...i }));
let pluginUpdateAvailable = true;

function buildDetail(pluginKey: string): PluginDetailDto {
  if (pluginKey === "builtin:genomics") {
    const p = catalogPacks[1]!;
    return {
      ...p,
      installId: "inst-genomics",
      revision: "a91c4d2e9910",
      availability: {
        installed: installedSet.has(pluginKey),
        enabledInProject: true,
        accountStatus: grants.some((g) => g.consumerId === pluginKey && g.status === "paused_domain_drift") ? "paused_drift" : "ready",
        health: "healthy",
      },
      providers: [
        {
          provider: "AlphaGenome",
          displayName: ["AlphaGenome 预测服务", "AlphaGenome"],
          domains: ["alphagenome.googleapis.com", "batch.gdmscience.googleapis.com"],
          method: "api_key",
          delivery: "env",
          envKeys: ["ALPHAGENOME_API_KEY"],
          required: true,
        },
        {
          provider: "github-remote",
          displayName: ["GitHub 科研代码库", "GitHub Remote"],
          domains: ["api.github.com"],
          method: "oauth",
          delivery: "bearer",
          envKeys: [],
          required: false,
        },
        {
          provider: "OpenAlex",
          displayName: ["OpenAlex 学术图谱", "OpenAlex"],
          domains: ["api.openalex.org"],
          method: "api_key",
          delivery: "env",
          envKeys: ["OPENALEX_API_KEY"],
          required: false,
        },
      ],
      accounts: accounts.filter((a) => a.provider === "AlphaGenome" || a.provider === "github-remote"),
      grants: grants.filter((g) => g.consumerId === pluginKey),
      skills: [
        { id: "alphagenome_model", name: "AlphaGenome 序列预测", description: "运行人/鼠基因组变异效应与单细胞表达调控预测", enabled: true, hasScripts: true, readableDoc: true },
        { id: "clinvar_database", name: "ClinVar 临床致病性查询", description: "检索人类变异的临床显著性与分级证据", enabled: true, hasScripts: false, readableDoc: true },
      ],
      mcpServers: [],
      permissions: [{ ruleId: "perm-gen-1", label: ["读取当前项目 VCF 文件", "Read project VCF files"], scope: "exclusive", action: "read", subject: "*.vcf", revocable: true }],
      permissionsMtimeMs: 1001,
      views: [{ id: "dataset", name: "Curated Dataset Viewer", ownerPluginKey: "builtin:compute", state: "idle", compatible: true }],
    };
  }
  const p = catalogPacks[0]!;
  return {
    ...p,
    installId: "inst-literature",
    revision: "370f8f33aa11",
    availability: { installed: installedSet.has(pluginKey), enabledInProject: true, accountStatus: "ready", health: "healthy" },
    providers: [
      {
        provider: "NCBI",
        displayName: ["NCBI E-utilities 检索接口", "NCBI E-utilities"],
        domains: ["eutils.ncbi.nlm.nih.gov"],
        method: "api_key",
        delivery: "env",
        envKeys: ["NCBI_API_KEY"],
        required: false,
      },
    ],
    accounts: accounts.filter((a) => a.provider === "NCBI"),
    grants: grants.filter((g) => g.consumerId === pluginKey),
    skills: [
      { id: "pubmed_database", name: "PubMed 生物医学文献检索", description: "通过 NCBI E-utilities 检索摘要、全文与基因/化合物关联", enabled: true, hasScripts: true, readableDoc: true },
      { id: "citation_checker", name: "稿件引文与论断核验", description: "抽取参考文献与归因论断，交叉核验 CrossRef/OpenAlex 与原文 PDF", enabled: true, hasScripts: true, readableDoc: true },
      { id: "literature_search_openalex", name: "OpenAlex 学术图谱检索", description: "按 DOI、作者、机构与被引指标聚合科研文献元数据", enabled: true, hasScripts: false, readableDoc: true },
      { id: "literature_search_europepmc", name: "Europe PMC 开放全文获取", description: "下载开放获取 XML/PDF 全文并解析引文网络", enabled: true, hasScripts: false, readableDoc: true },
      { id: "dataset_curator", name: "科研文献结构化数据抽取", description: "将多篇论文中的实验指标与测量值整理为严格 JSON/CSV 数据集", enabled: true, hasScripts: false, readableDoc: true },
    ],
    mcpServers: [
      { id: "citations_viewer", transport: "stdio", exposure: "deferred", state: "running", toolCount: 2, toolsLoaded: true, tools: ["load_audit", "get_state"] },
    ],
    permissions: [
      { ruleId: "perm-read", label: ["读取当前项目稿件 PDF", "Read project manuscripts"], scope: "exclusive", action: "read", subject: "*.pdf", revocable: true },
      { ruleId: "perm-shared", label: ["共享文献缓存只读", "Shared cache read-only"], scope: "shared", action: "read", subject: "cache", revocable: false },
    ],
    permissionsMtimeMs: 1002,
    views: [{ id: "citations", name: "Citations Viewer", ownerPluginKey: "builtin:literature", state: "idle", compatible: true }],
  };
}

const rpcClient = {
  plugins: {
    catalog: async (): Promise<PluginsCatalogResult> => ({
      catalogRevision: "rev-real-1",
      packs: catalogPacks.map((p) => ({ ...p, installed: installedSet.has(p.pluginKey) })),
    }),
    list: async (): Promise<PluginsListResult> => {
      const items: PluginInstalledSummaryDto[] = catalogPacks
        .filter((p) => installedSet.has(p.pluginKey))
        .map((p) => ({
          installId: p.installId!,
          pluginKey: p.pluginKey,
          sourceKey: p.sourceKey,
          sourceKind: "builtin_pack",
          name: p.name,
          category: p.category,
          description: p.description,
          version: p.version,
          license: p.license,
          revision: p.packId === "genomics" ? "a91c4d2e9910" : "370f8f33aa11",
          scope: "project",
          enabled: true,
          installedAt: "2026-12-28T00:00:00Z",
          updatedAt: "2026-12-28T00:00:00Z",
          availability: {
            installed: true,
            enabledInProject: true,
            accountStatus: grants.some((g) => g.consumerId === p.pluginKey && g.status === "paused_domain_drift")
              ? "paused_drift"
              : p.requiresAccount ? "ready" : "not_required",
            health: "healthy",
          },
          skillCount: p.skillCount,
          mcpCount: p.mcpCount,
          viewCount: p.viewCount,
        }));
      return { revision: 1, items, looseComponentCount: 0, summary: { total: items.length, ready: items.length, needsAttention: 0, disabled: 0 } };
    },
    getDetail: async (input: { pluginKey?: string }) => buildDetail(input.pluginKey ?? "builtin:literature"),
    preview: async (input: { source: string; subPackage?: string }): Promise<PluginPreviewResult> => ({
      previewDigest: "sha256:9f84c2e1b7a041d3c9f58a22",
      sourceKind: "github",
      sourceKey: input.source,
      pluginKey: "github:science-skills",
      name: ["DeepMind 科研技能包", "DeepMind Science Skills"],
      version: "1.5.0",
      license: "Apache-2.0",
      blocked: false,
      domains: ["eutils.ncbi.nlm.nih.gov", "api.openalex.org", "alphagenome.googleapis.com"],
      executableFiles: ["scripts/fetch_pubmed.py"],
      writePermissions: ["project:write(.drone/plugins)"],
      risks: [
        { severity: "warn", code: "HAS_EXECUTABLE_SCRIPTS", message: "包含 1 个受管 Python 检索脚本，仅在声明域名白名单内运行。" },
      ],
      prompts: [],
      commands: [],
      skillIds: ["pubmed_database", "citation_checker", "alphagenome_model"],
      mcpServerIds: ["citations_viewer"],
      viewIds: ["citations"],
    }),
    install: async () => ({ ok: true as const, installId: "inst-gh-1", pluginKey: "builtin:literature", revision: "r2", registryRevision: 2, summary: {} as never }),
    checkUpdates: async () => ({
      checkedAt: "2026-12-29T11:00:00.000Z",
      rateLimited: Boolean((host.params as { rateLimited?: boolean } | undefined)?.rateLimited),
      items: [
        {
          installId: "inst-literature",
          pluginKey: "builtin:literature",
          repo: "google-deepmind/science-skills",
          currentCommit: "370f8f33aa11223344556677889900aabbccddee",
          latestCommit: pluginUpdateAvailable ? "91e4c8d2ff00112233445566778899aabbccddee" : "370f8f33aa11223344556677889900aabbccddee",
          updateAvailable: pluginUpdateAvailable,
          commitMessage: "feat(literature): add CrossRef retry & Europe PMC XML parser fixes",
        },
      ],
    }),
    update: async () => {
      pluginUpdateAvailable = false;
      return {
        ok: true as const,
        installId: "inst-literature",
        pluginKey: "builtin:literature",
        revision: "91e4c8d2ff00",
        registryRevision: 4,
        previousCommit: "370f8f33aa11223344556677889900aabbccddee",
        newCommit: "91e4c8d2ff00112233445566778899aabbccddee",
        driftedGrantsFrozen: 1,
        summary: {} as never,
      };
    },
    remove: async (input: { installId: string }) => {
      for (const p of catalogPacks) if (p.installId === input.installId) installedSet.delete(p.pluginKey);
      return { ok: true as const, installId: input.installId, removedComponents: [], retainedSharedComponents: [], registryRevision: 3 };
    },
    toggle: async () => ({ ok: true as const, installId: "inst-literature", enabled: true, registryRevision: 3 }),
    readSkillDoc: async (_input: { skillId: string }) => ({
      pluginKey: "builtin:literature",
      skillId: _input.skillId,
      content: "# PubMed 生物医学文献检索\n\n通过 NCBI E-utilities 检索文献摘要、PMC 全文与关联基因。",
      truncated: false,
      totalBytes: 64,
    }),
    accounts: {
      list: async () => ({ revision: 1, accounts, grants }),
      connect: async (input: { provider: string; label?: string; consumerId?: string }) => {
        const id = `acc-${Date.now()}`;
        accounts = [...accounts, { accountId: id, provider: input.provider, label: input.label || "新账号", maskedHint: "•••• 3108", method: "api_key", createdAt: "2026-12-28T00:00:00Z" }];
        return { ok: true as const, account: accounts[accounts.length - 1]!, grant: undefined };
      },
      switch: async () => ({ ok: true as const, grant: grants[0]! }),
      revoke: async () => ({ ok: true as const }),
      resign: async (input: { grantId: string; expectedDomainsHash: string }) => {
        const g = grants.find((item) => item.grantId === input.grantId);
        if (!g || g.driftDiff?.nextDomainsHash !== input.expectedDomainsHash) {
          throw new Error("HASH_MISMATCH");
        }
        grants = grants.map((item) => item.grantId === input.grantId ? { ...item, status: "active", domainsHash: input.expectedDomainsHash, driftDiff: null } : item);
        return { ok: true as const, grant: grants.find((item) => item.grantId === input.grantId)! };
      },
      disconnectProvider: async () => ({ ok: true as const, removedAccountCount: 1, revokedGrantCount: 1 }),
      migrationPlan: async () => ({ planId: "p", generatedAt: "", items: [], totalSecrets: 0 }),
      runMigration: async () => ({ ok: true as const, migratedIds: [], skippedIds: [], failed: [] }),
    },
    listPermissions: async () => ({ mtimeMs: 1002, rules: [] }),
    revokePermission: async () => ({ ok: true as const, ruleId: "perm-read", mtimeMs: 1003 }),
    clearPermissions: async () => ({ ok: true as const, clearedCount: 1, mtimeMs: 1004 }),
    openSidecar: async () => ({ instanceId: "sc-1", pluginKey: "builtin:literature", viewId: "citations", panelKey: "sidecar:sc-1", state: "running", url: "http://127.0.0.1:43123/bootstrap" }),
    stopSidecar: async () => ({ ok: true as const }),
    sidecarStatus: async () => [],
    sidecarAction: async () => ({ ok: true }),
  },
  settings: {
    listSkills: async () => [...skillsState],
    listIntegrations: async () => [...integrationsState],
    listConnectors: async () => [],
    refreshMcpServer: async () => ({}) as never,
    browseSkillCatalog: async (params?: { source?: string; query?: string }) => {
      const src = params?.source?.trim() || "k-dense-scientific";
      const q = params?.query?.trim().toLowerCase() ?? "";
      const items = MOCK_SKILL_CATALOG_BLUEPRINTS
        .filter((b) => src === "all" || b.item.sourceId === src)
        .filter((b) => !q || `${b.item.name} ${b.item.description}`.toLowerCase().includes(q))
        .map((b) => ({ ...b.item, installed: false, installedScope: null }));
      return { sources: MOCK_SKILL_CATALOG_SOURCES, activeSource: src, items, totalCount: items.length, cached: true, warning: null };
    },
    installSkill: async (params: { source: string; slug?: string; previewOnly?: boolean }) => ({
      ok: true, previewOnly: Boolean(params.previewOnly), blocked: false,
      slug: params.slug ?? "bulk-rnaseq", name: params.slug ?? "bulk-rnaseq", scope: "global" as const,
      targetPath: "~/.pi/agent/skills/bulk-rnaseq", sourceUrl: params.source, sourceRepo: "K-Dense-AI/scientific-agent-skills",
      commitSha: "9f3c2a1b8e4d07c5a1b2c3d4e5f6a7b8c9d0e1f2", license: "MIT", fileCount: 3, totalBytes: 8400,
      hasScripts: false, requiresScriptApproval: false as const, scriptsReview: [], securityFindings: [], skippedUnsupported: [],
      installedSkill: null,
    }),
    browseBioContextCatalog: async (params?: { direction?: string; query?: string; cloudOnly?: boolean; refresh?: boolean }) => {
      const missingRuntime = Boolean((host.params as { missingRuntime?: boolean } | undefined)?.missingRuntime);
      const q = params?.query?.trim().toLowerCase() ?? "";
      const all = MOCK_BIOCONTEXT_ITEMS.map((it) => ({
        ...it,
        installed: installedBioContext.has(it.serverName),
        installedServerName: installedBioContext.has(it.serverName) ? it.serverName : null,
      }));
      const filtered = all.filter((it) => {
        if (params?.direction && params.direction !== "all" && it.direction !== params.direction) return false;
        if (params?.cloudOnly && it.installMode !== "cloud-https") return false;
        if (!q) return true;
        return `${it.name} ${it.serverName} ${it.description} ${it.license}`.toLowerCase().includes(q);
      });
      return {
        items: filtered, directions: MOCK_BIOCONTEXT_DIRECTIONS, totalCount: all.length,
        installableCount: all.filter((i) => i.installability === "installable").length,
        cloudCount: all.filter((i) => i.installMode === "cloud-https").length,
        cached: !params?.refresh, offlineFallback: false, fetchedAt: "2026-12-29T10:30:00.000Z", warning: null,
        runtimeAvailability: missingRuntime ? { uvx: false, uv: false, npx: false } : MOCK_BIOCONTEXT_RUNTIME,
      };
    },
    getBioContextServerTools: async (params: { id: string } | string) => {
      const id = typeof params === "string" ? params : params.id;
      const item = MOCK_BIOCONTEXT_ITEMS.find((i) => i.id === id || i.serverName === id);
      const tools = MOCK_BIOCONTEXT_TOOLS_BY_ID[item?.id ?? id] ?? [];
      return { id: item?.id ?? id, toolCount: item?.toolCount ?? tools.length, tools, truncated: (item?.toolCount ?? 0) > tools.length };
    },
    installCatalogConnector: async (params: { name: string; exposure?: "deferred" | "codemode" }) => {
      installedBioContext.add(params.name);
      return {
        ok: true as const, serverName: params.name, exposure: params.exposure ?? "deferred",
        entry: { id: `mcp-${params.name}`, kind: "mcp" as const, name: params.name, detail: "https", enabled: true },
      };
    },
    checkSkillUpdates: async () => ({
      checkedAt: "2026-12-29T11:05:00.000Z",
      rateLimited: false,
      skills: skillsState.filter((s) => s.updatable).map((s) => ({
        id: s.id, scope: "global" as const, repo: s.repo,
        currentCommit: "7c9e2b4a11223344", latestCommit: "9f3d1c8b99887766", updateAvailable: true,
      })),
      repos: [{ repo: "Gyoungwe/drone-plugins", installedCommit: "7c9e2b4a", latestCommit: "9f3d1c8b", updateAvailable: true, skillNames: ["scvi-batch-qc"] }],
    }),
    updateSkills: async (input?: { ids?: readonly string[]; previewOnly?: boolean }) => ({
      previewOnly: Boolean(input?.previewOnly),
      diffs: [{
        id: input?.ids?.[0] ?? "skill-drone-scvi-qc", repo: "Gyoungwe/drone-plugins",
        oldCommit: "7c9e2b4a11223344", newCommit: "9f3d1c8b99887766",
        filesAdded: 1, filesModified: 2, filesRemoved: 0, newScripts: [], securityFindings: [], blocked: false,
      }],
      updated: input?.previewOnly ? [] : [input?.ids?.[0] ?? "skill-drone-scvi-qc"],
      skipped: [], failed: [],
    }),
  },
  workspace: {
    pickProjectFolder: async () => "/Users/researcher/plugins/deepmind-science-skills",
  },
  events: {
    subscribe: (fn: (e: DroneEvent) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  },
} as unknown as DroneClient;

const harnessParams = (host.params ?? {}) as {
  theme?: "light" | "dark" | "light-glass";
  initialHubView?: "discover" | "installed" | "accounts" | "components";
  initialDiscoverySection?: "all" | "packs" | "skills" | "biocontext";
  initialShelf?: "skill" | "mcp" | "extensions" | "acp";
};
const initialTheme = harnessParams.theme ?? (globalThis as { __DRONE_TEST_THEME__?: string }).__DRONE_TEST_THEME__;
if (initialTheme === "light-glass") { setDroneThemePreset("light-glass"); applyHarnessTheme("light"); }
else if (initialTheme === "dark") { setDroneThemePreset("warm-alabaster"); applyHarnessTheme("dark"); }
else { setDroneThemePreset("warm-alabaster"); applyHarnessTheme("light"); }
if (harnessParams.initialDiscoverySection) requestOpenDiscoverySection(harnessParams.initialDiscoverySection);
if (harnessParams.initialShelf) resourceLibraryTab.set(harnessParams.initialShelf);

mount(() =>
  ResourceLibraryScreen({
    initialHubView: harnessParams.initialHubView,
    client: rpcClient,
    connectionState: "connected",
    activeProjectCwd: "/Users/researcher/single-cell-atlas",
  }),
);
