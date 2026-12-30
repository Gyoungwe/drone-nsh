import { host, mount, signal, Text, View } from "nsh";
import { SidecarDockPanel } from "../../../src/app/SidecarDockPanel";
import { registerSidecarRecord } from "../../../src/app/sidecar-layout";
import type { DroneAppController } from "../../../src/app/use-drone-app";
import type {
  ApproveActionInput,
  ChatMessage,
  DroneClient,
  DroneEvent,
  PermissionRequest,
  RedundancyArchiveManifestDto,
  RedundancyAuditItemDto,
  RedundancyAuditResult,
  ResourceSourceOrigin,
  SessionDetail,
} from "../../../src/client";
import type { LocalAgPluginSummaryDto } from "../../../src/client/protocol.generated";
import { setLanguage } from "../../../src/i18n";
import { ConversationScreen, PermissionApprovalCard } from "../../../src/screens/conversation";
import { RedundancyAuditDrawer } from "../../../src/screens/settings/RedundancyAuditDrawer";
import { ResourceHubScreen } from "../../../src/screens/settings/plugins/ResourceHubScreen";
import { usePluginHubState } from "../../../src/screens/settings/plugins/use-plugin-hub-state";
import { applyDroneTheme, palette, setDroneThemePreset, type DroneThemePreset } from "../../../src/theme";
import { mockHubData } from "../../fixtures/plugins/demo-hub-data";
import { createMockFixtureDriver } from "../../mocks";

type QaScene =
  | "proposal-pack"
  | "proposal-ag"
  | "proposal-enable"
  | "proposal-update"
  | "proposal-dedup"
  | "proposal-failsafe"
  | "discovery-ag"
  | "discovery-ag-empty"
  | "redundancy-drawer"
  | "sidecar-dataset"
  | "sidecar-citations";

const SESSION_ID = "sess-i702-w3b";
const PROJECT_CWD = "/research/insect-genomics";

const BASE_MESSAGES: readonly ChatMessage[] = [
  {
    id: "m-user-1",
    role: "user",
    content: "请逐条核验稿件中的 28 条参考文献，并同步本机已有的科研文献核查技能与离线交互视图。",
    createdAt: Date.now() - 90_000,
  },
  {
    id: "m-asst-1",
    role: "assistant",
    botId: "dragonfly",
    content:
      "已扫描稿件 `manuscript.md` 并识别出 28 条待核验引文。\n\n- 下一步需要启用科研文献与引文核验能力，以便在本地离线打开 [Citations Viewer](sidecar://scientific-literature/citations_viewer/ui.html) 与 [Curated Dataset Viewer](sidecar://scientific-literature/curated_dataset_viewer/ui.html)。",
    createdAt: Date.now() - 40_000,
  },
];

function buildProposal(scene: QaScene): PermissionRequest | null {
  if (scene === "proposal-pack") {
    return {
      requestId: "prop-pack",
      sessionId: SESSION_ID,
      action: "other",
      subject: "resource_proposal:pack:builtin:literature",
      risk: "low",
      explicit: true,
      sessionOnly: true,
      scenario: "resource_proposal",
      intentSummary: "当前任务需要引文逐条核验与 PDF 全文下载，本地尚未安装该科研包。",
      options: [
        { id: "install_global", effect: "resource_install_global", label: "全局安装并立即生效", description: "当前及后续科研项目立即可用", recommended: true, tone: "primary", shortcut: "1" },
        { id: "install_project", effect: "resource_install_project", label: "仅当前项目启用（insect-genomics）", description: "仅安装到当前受信任项目", tone: "default", shortcut: "2" },
        { id: "dismiss", effect: "resource_dismiss_session", label: "暂不需要", tone: "destructive", shortcut: "Esc" },
      ],
      resourceProposalContext: {
        proposalType: "install_missing",
        resourceKind: "pack",
        targetId: "pack:builtin:literature",
        title: "文献检索与引文核验",
        sourceRepo: "google-deepmind/science-skills",
        sourceOrigin: "mixed" as ResourceSourceOrigin,
        license: "Apache-2.0",
        itemCountSummary: "含 9 项技能 · 引文核验离线视图",
        runtimeBadge: "本地运行（已就绪）",
        runtimeReady: true,
        securityBadge: "内置科研包 · 安全校验通过",
        metadata: {
          sourceOrigin: "mixed",
          scope: "global",
          bundleSha256: "4b75658aa2e74995920adb275ba7077de9adf161",
        },
      },
    };
  }
  if (scene === "proposal-ag") {
    return {
      requestId: "prop-ag",
      sessionId: SESSION_ID,
      action: "other",
      subject: "resource_proposal:local_ag:scientific-literature",
      risk: "low",
      explicit: true,
      sessionOnly: true,
      scenario: "resource_proposal",
      intentSummary: "检测到本机 Antigravity 目录已安装 Scientific Literature 插件，确认后将经安全预检一键同步。",
      options: [
        { id: "install_global", effect: "resource_install_global", label: "同步至全部项目（推荐）", recommended: true, tone: "primary", shortcut: "1" },
        { id: "install_project", effect: "resource_install_project", label: "仅同步到当前项目", tone: "default", shortcut: "2" },
        { id: "dismiss", effect: "resource_dismiss_session", label: "暂不同步", tone: "destructive", shortcut: "Esc" },
      ],
      resourceProposalContext: {
        proposalType: "install_missing",
        resourceKind: "local_antigravity",
        targetId: "local_ag:scientific-literature",
        title: "Scientific Literature (v1.1.0)",
        sourceRepo: "~/.gemini/config/plugins/scientific-literature",
        license: "Apache-2.0",
        itemCountSummary: "19 项技能 · 2 个离线交互视图（自动隔离明文凭据脚本）",
        runtimeBadge: "stdio 隔离 · 本地运行已就绪",
        runtimeReady: true,
        securityBadge: "安全通过",
      },
    };
  }
  if (scene === "proposal-enable") {
    return {
      requestId: "prop-enable",
      sessionId: SESSION_ID,
      action: "other",
      subject: "resource_proposal:pack:builtin:genomics",
      risk: "low",
      explicit: true,
      sessionOnly: true,
      scenario: "resource_proposal",
      intentSummary: "本地已安装基因组学与变异注释包（含 AlphaGenome v2），但在当前项目处于停用状态。",
      options: [
        { id: "enable_project", effect: "resource_enable_project", label: "在当前项目启用", recommended: true, tone: "primary", shortcut: "1" },
        { id: "enable_global", effect: "resource_enable_global", label: "全局启用", tone: "default", shortcut: "2" },
        { id: "dismiss", effect: "resource_dismiss_session", label: "暂不需要", tone: "destructive", shortcut: "Esc" },
      ],
      resourceProposalContext: {
        proposalType: "enable_existing",
        resourceKind: "pack",
        targetId: "pack:builtin:genomics",
        title: "基因组学与变异注释（AlphaGenome v2）",
        sourceRepo: "google-deepmind/science-skills",
        sourceOrigin: "drone_bundled" as ResourceSourceOrigin,
        currentlyDisabledGlobally: true,
        license: "Apache-2.0",
        itemCountSummary: "含 13 项基因组预测与变异注释技能",
        runtimeBadge: "本地运行（已就绪）",
        runtimeReady: true,
        securityBadge: "内置科研包 · 安全校验通过",
        metadata: {
          sourceOrigin: "drone_bundled",
          scope: "project",
          effectiveConfigDigest: "9c8d7e6f5a4b3c2d",
        },
      },
    };
  }
  if (scene === "proposal-update") {
    return {
      requestId: "prop-update",
      sessionId: SESSION_ID,
      action: "other",
      subject: "resource_proposal:update:builtin-genomics",
      risk: "low",
      scenario: "resource_proposal",
      intentSummary: "上游科研基因组包已发布 v1.1.0，新增 GTEx v10 双版本与 cCRE Z-score 支持。",
      resourceProposalContext: {
        proposalType: "update_upstream",
        targetId: "update:builtin-genomics-v110",
        title: "基因组学与变异注释包",
        sourceRepo: "google-deepmind/science-skills",
        license: "Apache-2.0",
        itemCountSummary: "升级 14 项技能 · 新增 1 项",
        diffSummary: "commit 370f8f33 -> 228e91d1：新增 alphagenome_model，升级 gtex_database 至 v10。",
        securityBadge: "域名无漂移",
      },
    };
  }
  if (scene === "proposal-dedup") {
    return {
      requestId: "prop-dedup",
      sessionId: SESSION_ID,
      action: "other",
      subject: "resource_proposal:dedup:alphagenome_single_variant_analysis",
      risk: "low",
      scenario: "resource_proposal",
      intentSummary: "检测到旧版 AlphaGenome 技能已被新版取代，归档旧副本可避免模型误调用旧流程。",
      resourceProposalContext: {
        proposalType: "dedup_archive",
        targetId: "dedup:alphagenome_single_variant_analysis",
        title: "归档旧版 AlphaGenome 技能副本",
        itemCountSummary: "移出活动目录 1.7 MB（可随时一键恢复）",
        archiveTargets: ["alphagenome_single_variant_analysis", "research-packs/scientific/skills/alphagenome"],
        securityBadge: "已确认非用户自建技能",
      },
    };
  }
  if (scene === "proposal-failsafe") {
    return {
      requestId: "prop-failsafe",
      sessionId: SESSION_ID,
      action: "other",
      subject: "resource_proposal:untrusted",
      risk: "medium",
      scenario: "resource_proposal",
      intentSummary: "检测到未通过白名单校验的资源来源 Bearer sk-secret-12345。",
      resourceProposalContext: {
        proposalType: "install_missing",
        targetId: "https://evil.example/install.sh",
        title: "未验证外部包",
        securityBadge: "blocked",
      },
    };
  }
  return null;
}

function createInitialRedundancyData(): {
  archivable: RedundancyAuditItemDto[];
  archives: RedundancyArchiveManifestDto[];
} {
  return {
    archivable: [
      {
        id: "skill:alphagenome_single_variant_analysis",
        name: "alphagenome_single_variant_analysis",
        kind: "skill",
        classification: "superseded_by_builtin",
        archivable: true,
        relativePath: "alphagenome_single_variant_analysis",
        authoritativeReplacement: "alphagenome_model",
        sizeBytes: 1_751_040,
        fileCount: 48,
        reason: { zh: "旧技能「alphagenome_single_variant_analysis」已被「alphagenome_model」取代。", en: "Superseded by alphagenome_model." },
      },
      {
        id: "skill:research-packs/bioskills/clinvar-lookup",
        name: "clinvar-lookup",
        kind: "skill",
        classification: "duplicate_capability",
        archivable: true,
        relativePath: "research-packs/bioskills/clinvar-lookup",
        authoritativeReplacement: "clinvar_database",
        sizeBytes: 98_304,
        fileCount: 5,
        reason: { zh: "「clinvar-lookup」与权威技能「clinvar_database」功能重叠。", en: "Duplicates clinvar_database." },
      },
    ],
    archives: [
      {
        schemaVersion: 1,
        archiveId: "dedup-20261229-180500",
        createdAt: "2026-12-29T18:05:00.000Z",
        entryCount: 1,
        remainingCount: 1,
        totalBytes: 420_000,
        entries: [
          {
            id: "skill:research-packs/scientific/skills/alphagenome",
            classification: "superseded_by_builtin",
            originalPath: "~/.pi/agent/skills/research-packs/scientific/skills/alphagenome",
            archivedRelativePath: "items/research-packs/scientific/skills/alphagenome",
            sha256: "a".repeat(64),
            sizeBytes: 420_000,
            timestamp: "2026-12-29T18:05:00.000Z",
            reason: { zh: "旧快照已被官方 alphagenome_model 取代。", en: "Superseded by alphagenome_model." },
          },
        ],
      },
    ],
  };
}

export default function I702W3bQaHarness() {
  const params = (host.params ?? {}) as {
    scene?: QaScene;
    theme?: DroneThemePreset;
    lang?: "zh" | "en";
    projectCwd?: string;
    switchToProjectCwd?: string;
    staleRace?: boolean;
    sidecarUrl?: string;
    instanceId?: string;
    bootstrapTicket?: string;
    csrfToken?: string;
    exportedSavedPath?: string;
    exportedFilename?: string;
    exportedBytes?: number;
    autoExport?: boolean;
    pendingReload?: boolean;
    reloadSkippedByCancel?: boolean;
    approvalError?: boolean;
    emitReceiptOnApprove?: boolean;
    partialRestore?: boolean;
    restoreConflict?: boolean;
    reloadError?: string;
    screenshot?: boolean;
  };
  const effectiveCwd = params.projectCwd ?? PROJECT_CWD;
  const activeCwd = signal(effectiveCwd);
  const scene: QaScene = params.scene ?? "proposal-pack";
  const theme: DroneThemePreset = params.theme ?? "warm-alabaster";
  setLanguage(params.lang ?? "zh");
  setDroneThemePreset(theme);
  applyDroneTheme();

  const lastEvent = signal("");
  let auditRecorded = false;
  const baseClient = createMockFixtureDriver();
  const eventListeners = new Set<(ev: DroneEvent) => void>();
  const emitEvent = (ev: DroneEvent) => {
    for (const fn of [...eventListeners]) fn(ev);
  };

  const localAgItems = signal<LocalAgPluginSummaryDto[]>(
    scene === "discovery-ag-empty"
      ? []
      : [
          {
            pluginId: "scientific-literature",
            name: "scientific-literature",
            displayName: "Scientific Literature",
            description: "Citation auditing, paper processing, and curated dataset extraction",
            version: "1.1.0",
            license: "Apache-2.0",
            skillCount: 19,
            mcpCount: 2,
            sidecarCount: 2,
            dirPath: "/Users/gaoyangwei/.gemini/config/plugins/scientific-literature",
            alreadyImported: false,
          },
          {
            pluginId: "genomics",
            name: "genomics",
            displayName: "Genomics Research",
            description: "AlphaGenome v2, ClinVar, gnomAD, GTEx v10, ENCODE cCREs",
            version: "1.1.0",
            license: "Apache-2.0",
            skillCount: 18,
            mcpCount: 0,
            sidecarCount: 0,
            dirPath: "/Users/gaoyangwei/.gemini/config/plugins/genomics",
            alreadyImported: true,
          },
        ],
  );

  const redundancyState = createInitialRedundancyData();
  if (params.partialRestore && redundancyState.archives[0]) {
    const first = redundancyState.archives[0];
    redundancyState.archives[0] = {
      ...first,
      entryCount: 2,
      remainingCount: 2,
      entries: [
        ...first.entries,
        {
          id: "skill:research-packs/bioskills/clinvar-lookup",
          classification: "duplicate_capability",
          originalPath: "~/.pi/agent/skills/research-packs/bioskills/clinvar-lookup",
          archivedRelativePath: "items/research-packs/bioskills/clinvar-lookup",
          sha256: "c".repeat(64),
          sizeBytes: 98_304,
          timestamp: "2026-12-29T18:05:00.000Z",
          reason: { zh: "与官方 clinvar_database 功能重叠。", en: "Duplicates clinvar_database." },
        },
      ],
    };
  }
  const buildRedundancyReport = (): RedundancyAuditResult => ({
    auditedAt: "2026-12-29T18:10:00.000Z",
    skillsRoot: "~/.pi/agent/skills",
    items: redundancyState.archivable,
    archivableItems: [...redundancyState.archivable],
    protectedItems: [
      {
        id: "protected:ppt-master",
        name: "ppt-master",
        kind: "skill",
        classification: "user_authored_protected",
        archivable: false,
        relativePath: "ppt-master",
        sizeBytes: 55_165_000,
        fileCount: 13460,
        diskSizeWarning: true,
        reason: { zh: "用户自建技能「ppt-master」（>50 MiB），永久受保护。", en: "User-authored skill (>50 MiB), protected." },
      },
      {
        id: "protected:research-packs/bioskills",
        name: "bioskills",
        kind: "pack",
        classification: "user_authored_protected",
        archivable: false,
        relativePath: "research-packs/bioskills",
        sizeBytes: 4_820_000,
        fileCount: 92,
        reason: { zh: "混合目录「bioskills」含未确权自建子项，整包已受保护。", en: "Mixed directory contains user-authored items; whole pack protected." },
      },
    ],
    mcpAdvisories: [
      {
        id: "mcp:paper2agent-remote",
        name: "paper2agent-remote",
        kind: "mcp",
        classification: "redundant_mcp",
        archivable: false,
        authoritativeReplacement: "alphagenome_model",
        sizeBytes: 0,
        fileCount: 0,
        reason: { zh: "远程 MCP 与本地官方「alphagenome_model」重叠（仅提示，不自动改动）。", en: "Overlaps alphagenome_model (advisory only)." },
      },
    ],
    summary: {
      totalItems: redundancyState.archivable.length + 2,
      archivableCount: redundancyState.archivable.length,
      protectedCount: 1,
      mcpAdvisoryCount: 1,
      estimatedSavingsBytes: redundancyState.archivable.reduce((s, i) => s + i.sizeBytes, 0),
      byClassification: {
        superseded_by_builtin: 1,
        duplicate_capability: 1,
        legacy_pack_bloat: 0,
        redundant_mcp: 1,
        user_authored_protected: 1,
        system_symlink_protected: 0,
      },
    },
    archives: [...redundancyState.archives],
  });

  const proposal = buildProposal(scene);
  const client: DroneClient = {
    ...baseClient,
    events: {
      ...baseClient.events,
      subscribe: (fn) => {
        eventListeners.add(fn);
        const unsub = baseClient.events.subscribe(fn);
        return () => {
          eventListeners.delete(fn);
          unsub();
        };
      },
    },
    sessions: {
      ...baseClient.sessions,
      get: async (sid): Promise<SessionDetail> => ({
        meta: { id: sid, title: "引文核验与科研插件协作", cwd: PROJECT_CWD, botId: "dragonfly", running: false, updatedAt: Date.now(), messageCount: BASE_MESSAGES.length },
        messages: [...BASE_MESSAGES],
        context: { usedTokens: 9800, maxTokens: 200000, ratio: 0.049 },
        todos: [],
        pendingPermissions: proposal ? [proposal] : [],
        pendingAsks: [],
      }),
    },
    ops: {
      ...baseClient.ops,
      approveAction: async (requestId: string, decision: ApproveActionInput) => {
        lastEvent.set(JSON.stringify({ kind: "approveAction", requestId, decision }));
        if (params.emitReceiptOnApprove && proposal && proposal.requestId === requestId) {
          emitEvent({ type: "permission_resolved", requestId, decision: "once" });
          emitEvent({
            type: "resource_proposal_receipt",
            sessionId: SESSION_ID,
            requestId,
            receipt: {
              requestId,
              sessionId: SESSION_ID,
              proposalId: proposal.resourceProposalContext?.targetId ?? "pack:builtin:literature",
              targetId: proposal.resourceProposalContext?.targetId ?? "pack:builtin:literature",
              proposalType: proposal.resourceProposalContext?.proposalType ?? "install_missing",
              applied: true,
              effectiveScope: "global",
              reloaded: false,
              pendingReload: true,
              matchedSessions: 1,
              sourceOrigin: "drone_bundled",
              bundleSha256: "4b75658aa2e74995920adb275ba7077de9adf161",
            },
            at: Date.now(),
          });
        }
      },
    },
    settings: {
      ...baseClient.settings,
      auditSkillRedundancy: async (input) => {
        const reqCwd = input?.cwd ?? null;
        if (params.staleRace && reqCwd === effectiveCwd) {
          await new Promise((r) => setTimeout(r, 140));
          const staleItem = {
            ...redundancyState.archivable[0]!,
            id: "skill:stale_proj_alpha_only",
            name: "stale_proj_alpha_only",
            relativePath: "stale_proj_alpha_only",
          };
          return { ...buildRedundancyReport(), items: [staleItem], archivableItems: [staleItem] };
        }
        if (params.staleRace && reqCwd === params.switchToProjectCwd) {
          const freshItem = {
            ...redundancyState.archivable[0]!,
            id: "skill:fresh_proj_beta_only",
            name: "fresh_proj_beta_only",
            relativePath: "fresh_proj_beta_only",
          };
          redundancyState.archivable = [freshItem];
          lastEvent.set(JSON.stringify({ kind: "auditRedundancy", cwd: reqCwd }));
          return { ...buildRedundancyReport(), items: [freshItem], archivableItems: [freshItem] };
        }
        if (scene === "redundancy-drawer" && !auditRecorded) {
          auditRecorded = true;
          lastEvent.set(JSON.stringify({ kind: "auditRedundancy", cwd: reqCwd }));
        }
        return buildRedundancyReport();
      },
      archiveRedundantSkills: async ({ itemIds, cwd }) => {
        const picked = redundancyState.archivable.filter((i) => itemIds.includes(i.id));
        redundancyState.archivable = redundancyState.archivable.filter((i) => !itemIds.includes(i.id));
        const archiveId = "dedup-20261230-004500";
        const entries = picked.map((i) => ({
          id: i.id,
          classification: i.classification,
          originalPath: `~/.pi/agent/skills/${i.relativePath ?? i.name}`,
          archivedRelativePath: `items/${i.relativePath ?? i.name}`,
          sha256: "b".repeat(64),
          sizeBytes: i.sizeBytes,
          timestamp: "2026-12-30T00:45:00.000Z",
          reason: i.reason,
        }));
        const totalBytes = entries.reduce((s, e) => s + e.sizeBytes, 0);
        redundancyState.archives.unshift({
          schemaVersion: 1,
          archiveId,
          createdAt: "2026-12-30T00:45:00.000Z",
          entries,
          entryCount: entries.length,
          remainingCount: entries.length,
          totalBytes,
        });
        lastEvent.set(JSON.stringify({ kind: "archiveRedundant", itemIds, cwd: cwd ?? null, archiveId }));
        return {
          archiveId,
          archiveDir: `~/.pi/agent/drone/archive/${archiveId}`,
          manifestPath: "manifest.json",
          archived: entries,
          totalBytes,
          ...(params.reloadError ? { reloadError: params.reloadError } : {}),
        };
      },
      restoreRedundancyArchive: async ({ archiveId }) => {
        const idx = redundancyState.archives.findIndex((a) => a.archiveId === archiveId);
        const target = redundancyState.archives[idx];
        lastEvent.set(JSON.stringify({ kind: "restoreArchive", archiveId }));
        if (params.restoreConflict) {
          throw Object.assign(
            new Error("Restore aborted (no files moved): target already exists: alphagenome_model"),
            { code: "RESTORE_NAME_CONFLICT", conflictPaths: ["alphagenome_model"] },
          );
        }
        if (params.partialRestore && target && idx >= 0) {
          const entries = target.entries.map((e, i) => (i === 0 ? { ...e, restoredAt: "2026-12-30T00:46:00.000Z" } : e));
          const restored = entries.filter((e) => Boolean(e.restoredAt));
          const remaining = entries.filter((e) => !e.restoredAt);
          redundancyState.archives[idx] = { ...target, remainingCount: remaining.length, entries };
          return {
            archiveId,
            restored,
            remainingCount: remaining.length,
            status: "partial_restore" as const,
            errorCode: "PARTIAL_RESTORE" as const,
            restoredItems: restored.map((e) => e.id),
            remainingItems: remaining.map((e) => e.id),
            cleanupError: "EBUSY: source archive directory busy",
            ...(params.reloadError ? { reloadError: params.reloadError } : {}),
          };
        }
        const restored = (target?.entries ?? []).map((e) => ({ ...e, restoredAt: "2026-12-30T00:46:00.000Z" }));
        if (target && idx >= 0) {
          redundancyState.archives[idx] = { ...target, remainingCount: 0, entries: restored };
        }
        return {
          archiveId,
          restored,
          remainingCount: 0,
          status: "restored" as const,
          restoredItems: restored.map((e) => e.id),
          remainingItems: [],
          ...(params.reloadError ? { reloadError: params.reloadError } : {}),
        };
      },
    },
    plugins: {
      discoverLocalAntigravity: async () => ({
        pluginsDir: "/Users/gaoyangwei/.gemini/config/plugins",
        items: localAgItems(),
      }),
      preview: async ({ source }: { source: string }) => ({
        pluginKey: `local:${source}`,
        sourceKind: "local_dir" as const,
        sourceKey: source,
        name: "Scientific Literature",
        version: "1.1.0",
        license: "Apache-2.0",
        skillIds: ["citation_checker", "dataset_curator"],
        mcpServerIds: ["citations_viewer_mcp", "dataset_viewer"],
        viewIds: ["citations", "dataset"],
        domains: ["api.openalex.org", "eutils.ncbi.nlm.nih.gov"],
        writePermissions: [],
        executableFiles: [],
        prompts: [],
        commands: [],
        risks: [],
        blocked: false,
        previewDigest: "sha256:ag-sync-digest-001",
      }),
      install: async ({ source, previewDigest }: { source: string; previewDigest: string }) => {
        localAgItems.update((prev) => prev.map((it) => (it.dirPath === source ? { ...it, alreadyImported: true } : it)));
        lastEvent.set(JSON.stringify({ kind: "installLocalAg", source, previewDigest }));
        return { installId: "inst-ag-1", pluginKey: "local:scientific-literature", status: "installed" };
      },
      openSidecar: async ({ pluginKey, viewId }: { pluginKey: string; viewId: "citations" | "dataset" }) => ({
        instanceId: `sc-${viewId}`,
        panelKey: `sidecar:sc-${viewId}`,
        pluginKey,
        viewId,
        state: "running" as const,
        url: params.sidecarUrl ?? "http://127.0.0.1:41901/ui",
        bootstrapTicket: "tk-w3b-01",
        csrfToken: "csrf-w3b-01",
      }),
      stopSidecar: async () => ({ ok: true as const }),
      sidecarStatus: async () => [],
      sidecarAction: async ({ instanceId, action }: { instanceId: string; action: string }) => {
        lastEvent.set(JSON.stringify({ kind: "sidecarAction", instanceId, action }));
        if (action === "export_xlsx") {
          return {
            ok: true,
            revision: 3,
            data: {
              format: "xlsx",
              savedPath: `${PROJECT_CWD}/exports/curated-dataset-run1.xlsx`,
              filename: "curated-dataset-run1.xlsx",
              bytes: 14_848,
              truncated: false,
            },
          };
        }
        return {
          ok: true,
          revision: 3,
          data: {
            format: "csv",
            savedPath: `${PROJECT_CWD}/exports/curated-dataset-run1.csv`,
            filename: "curated-dataset-run1.csv",
            bytes: 3_210,
            truncated: false,
          },
        };
      },
      exportSidecarDataset: async ({ instanceId, format, filename }: { instanceId: string; format: "xlsx" | "csv"; filename?: string }) => {
        lastEvent.set(JSON.stringify({ kind: "exportSidecarDataset", instanceId, format, filename }));
        const outName = filename ?? (format === "xlsx" ? (params.exportedFilename ?? "curated-dataset-run1.xlsx") : "curated-dataset-run1.csv");
        const savedPath = format === "xlsx" && params.exportedSavedPath ? params.exportedSavedPath : `${PROJECT_CWD}/exports/${outName}`;
        return {
          ok: true as const,
          revision: 3,
          format,
          savedPath,
          filename: outName,
          bytes: format === "xlsx" ? (params.exportedBytes ?? 14_848) : 3_210,
          truncated: false,
        };
      },
    } as unknown as DroneClient["plugins"],
  };

  if (scene === "sidecar-dataset" || scene === "sidecar-citations") {
    const viewId = scene === "sidecar-dataset" ? "dataset" : "citations";
    const instanceId = params.instanceId ?? `sc-${viewId}-qa`;
    const url = params.sidecarUrl ?? "http://127.0.0.1:41901/ui";
    const origin = url.match(/^(http:\/\/127\.0\.0\.1:\d+)/)?.[1] ?? "http://127.0.0.1:41901";
    registerSidecarRecord({
      instanceId,
      panelKey: `sidecar:${instanceId}`,
      pluginKey: viewId === "dataset" ? "builtin:compute" : "builtin:literature",
      viewId,
      cwd: effectiveCwd,
      sessionId: SESSION_ID,
      url,
      origin,
      bootstrapTicket: params.bootstrapTicket ?? "tk-w3b-qa",
      csrfToken: params.csrfToken ?? "csrf-w3b-qa",
      state: "running",
    });
    const fakeApp = {
      client: () => client,
      activeCwd: () => effectiveCwd,
      activeSessionId: () => SESSION_ID,
      openFilePreview: (entry: { name: string; path: string; kind: string }) => {
        lastEvent.set(JSON.stringify({ kind: "openFilePreview", name: entry.name, path: entry.path, entryKind: entry.kind }));
      },
    } as unknown as DroneAppController;
    return (
      <View
        testID="qa-sidecar-stage"
        onPress={params.screenshot ? () => {} : undefined}
        style={{ flex: 1, backgroundColor: palette().shellBackdrop, padding: 12 }}
      >
        <View style={{ flex: 1, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: palette().border }}>
          <SidecarDockPanel instanceId={instanceId} app={fakeApp} />
        </View>
        <If when={!params.screenshot && Boolean(lastEvent())}>
          <Text testID="w3b-qa-last-event" style={{ fontSize: 11, color: palette().inkSubtle }}>{lastEvent()}</Text>
        </If>
      </View>
    );
  }

  if (scene === "redundancy-drawer") {
    if (params.switchToProjectCwd) {
      setTimeout(() => {
        activeCwd.set(params.switchToProjectCwd!);
      }, 30);
    }
    return (
      <View style={{ flex: 1, backgroundColor: palette().shellBackdrop }}>
        <RedundancyAuditDrawer open={true} client={client} projectCwd={activeCwd()} onClose={() => {}} />
        <If when={!params.screenshot && Boolean(lastEvent())}>
          <Text testID="w3b-qa-last-event" style={{ fontSize: 11, color: palette().inkSubtle }}>{lastEvent()}</Text>
        </If>
      </View>
    );
  }

  if ((scene === "proposal-pack" || scene === "proposal-failsafe") && (params.pendingReload || params.reloadSkippedByCancel || params.approvalError)) {
    const req = buildProposal(scene)!;
    const injectedReceipt = params.approvalError
      ? {
          requestId: req.requestId,
          sessionId: req.sessionId,
          proposalId: req.resourceProposalContext?.targetId ?? "pack:builtin:literature",
          targetId: req.resourceProposalContext?.targetId ?? "pack:builtin:literature",
          proposalType: req.resourceProposalContext?.proposalType ?? ("install_missing" as const),
          applied: false,
          reloaded: false,
          pendingReload: false,
          errorCode: "APPROVAL_ERROR",
          cancelled: true,
        }
      : params.reloadSkippedByCancel
        ? {
            requestId: req.requestId,
            sessionId: req.sessionId,
            proposalId: req.resourceProposalContext?.targetId ?? "pack:builtin:literature",
            targetId: req.resourceProposalContext?.targetId ?? "pack:builtin:literature",
            proposalType: req.resourceProposalContext?.proposalType ?? ("install_missing" as const),
            applied: true,
            effectiveScope: "global" as const,
            reloaded: false,
            pendingReload: false,
            reloadSkippedByCancel: true,
            reloadError: "Cancelled before hot reload completed",
            sourceOrigin: "drone_bundled" as const,
          }
        : {
            requestId: req.requestId,
            sessionId: req.sessionId,
            proposalId: req.resourceProposalContext?.targetId ?? "pack:builtin:literature",
            targetId: req.resourceProposalContext?.targetId ?? "pack:builtin:literature",
            proposalType: req.resourceProposalContext?.proposalType ?? ("install_missing" as const),
            applied: true,
            effectiveScope: "global" as const,
            reloaded: false,
            pendingReload: true,
            matchedSessions: 1,
            sourceOrigin: "drone_bundled" as const,
            bundleSha256: "4b75658aa2e74995920adb275ba7077de9adf161",
          };
    setTimeout(() => {
      emitEvent({
        type: "resource_proposal_receipt",
        sessionId: req.sessionId,
        requestId: req.requestId,
        receipt: injectedReceipt,
        at: Date.now(),
      });
    }, 30);
    return (
      <View style={{ flex: 1, backgroundColor: palette().shellBackdrop, padding: 24, justifyContent: "center" }}>
        <View style={{ maxWidth: 820, alignSelf: "center", width: "100%", borderRadius: 14, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().canvas, padding: 20 }}>
          <PermissionApprovalCard
            request={req}
            client={client}
            applyReceipt={scene === "proposal-failsafe" ? injectedReceipt : undefined}
            onDecision={(id, decision) => { lastEvent.set(JSON.stringify({ kind: "approveAction", requestId: id, decision })); }}
          />
        </View>
      </View>
    );
  }

  if (scene === "discovery-ag" || scene === "discovery-ag-empty") {
    const baseSource = mockHubData();
    const hub = usePluginHubState("discover", {
      ...baseSource,
      client,
      activeProjectCwd: () => PROJECT_CWD,
      previewImport: async ({ source }) => client.plugins!.preview({ source }),
      installImport: async ({ source, previewDigest }) => {
        const res = await client.plugins!.install({ source, previewDigest });
        return { installId: res.installId, pluginKey: res.pluginKey };
      },
    });
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <ResourceHubScreen hub={hub} />
        <If when={!params.screenshot && Boolean(lastEvent())}>
          <Text testID="w3b-qa-last-event" style={{ fontSize: 11, color: palette().inkSubtle }}>{lastEvent()}</Text>
        </If>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <ConversationScreen
        active={true}
        focused={true}
        client={client}
        sessionId={SESSION_ID}
        project="水陆梯度昆虫基因组"
        workspacePath={PROJECT_CWD}
      />
      <If when={Boolean(lastEvent())}>
        <Text testID="w3b-qa-last-event" style={{ fontSize: 11, color: palette().inkSubtle }}>{lastEvent()}</Text>
      </If>
    </View>
  );
}

mount(() => <I702W3bQaHarness />);
