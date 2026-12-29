import { language } from "../../i18n";
import type { BioContextDirectionId } from "../../client";

type Pair = readonly [string, string];

const LABELS = {
  // BioContext directions & filters
  dirAll: ["全部", "All"],
  dirGenomics: ["基因组与变异", "Genomics & Variants"],
  dirSingleCell: ["单细胞与空间", "Single-Cell & Spatial"],
  dirLiteratureClinical: ["文献与临床", "Literature & Clinical"],
  dirProteinDrug: ["蛋白与药物", "Protein & Drug"],
  dirPathwayKg: ["通路与知识图谱", "Pathways & KG"],
  dirImagingWorkflow: ["成像与工作流", "Imaging & Workflows"],
  cloudOnlyToggle: ["仅看云端直连", "Cloud direct only"],
  syncLatestBtn: ["同步最新", "Sync latest"],
  syncingBtn: ["同步中…", "Syncing…"],
  lastSyncedPrefix: ["上次同步 ", "Synced "],
  offlineFallbackNotice: ["当前处于离线模式，正在展示精选生物医学服务目录。", "Offline mode: showing curated biomedical directory."],
  catalogLoading: ["正在加载 BioContext 科研 MCP 目录…", "Loading BioContext biomedical MCP catalog…"],
  catalogEmpty: ["当前筛选条件下暂无匹配的 BioContext 科研服务。", "No matching BioContext biomedical servers."],
  catalogUnavailable: ["当前后台连接暂不支持 BioContext 目录，请升级后台后重试。", "BioContext catalog is unavailable on this host connection."],
  // BioContext status badges & card actions
  badgeCloudDirect: ["云端直连", "Cloud direct"],
  badgeLocalRun: ["本地运行", "Local run"],
  badgeManualReview: ["需手动审阅", "Manual review"],
  badgeMetadataOnly: ["仅元数据", "Metadata only"],
  toolsCountSuffix: [" 个工具", " tools"],
  keyRequiredTag: ["需凭据", "Key needed"],
  viewToolsDetails: ["查看工具与详情", "Tools & details"],
  oneClickConnect: ["一键接入", "Connect"],
  missingRuntimeBtn: ["运行环境指引", "Runtime guide"],
  connectedLabel: ["已接入", "Connected"],
  viewSourceCode: ["查看源码 ↗", "View source ↗"],
  // BioContext detail drawer / confirm preview
  detailTitleFallback: ["服务详情与工具预览", "Server details & tools"],
  connectionPreviewHeading: ["接入方式预览", "Connection preview"],
  endpointCloudLabel: ["云端接口地址", "Cloud endpoint"],
  endpointLocalLabel: ["本机启动命令", "Local launch command"],
  exposureDeferredNote: ["采用按需延迟加载模式，不占用日常对话上下文额度。", "Uses deferred loading to keep everyday prompt context lean."],
  exposureCodemodeNote: ["超大规模工具集：自动启用代码沙盒按需调用模式。", "Large toolset: uses on-demand code-sandbox mode automatically."],
  runtimeMissingPython: ["此服务需要在本机安装轻量级 Python 工具运行器后才能启动，安装完成后即可一键接入。", "Requires a local Python tool runner before launching. Install it first to connect."],
  runtimeMissingJs: ["此服务需要在本机安装 JavaScript 命令行运行环境后才能启动，安装完成后即可一键接入。", "Requires a local JavaScript runtime before launching. Install it first to connect."],
  secretKeyNotice: ["此服务需要服务商凭据。密钥不会写入本地配置文件，接入后请前往「统一账号与授权」安全保存。", "Requires a provider credential. Secrets are never written to config files; store them in Accounts & Grants."],
  openAccountsBtn: ["前往账号与凭据 →", "Open accounts →"],
  toolsPreviewHeading: ["可用工具预览", "Available tools"],
  toolsLoading: ["正在读取工具摘要…", "Loading tool summaries…"],
  toolsEmpty: ["暂无已索引的工具摘要。", "No indexed tool summaries available."],
  toolsTruncatedHint: ["仅展示代表性工具摘要，完整工具将在接入后按需发现。", "Showing representative tools; full catalog loads on demand after connecting."],
  confirmConnectBtn: ["确认安全接入", "Confirm & connect"],
  connectingBtn: ["正在接入…", "Connecting…"],
  connectSuccessPrefix: ["已安全接入 ", "Connected "],
  connectFailedFallback: ["接入科研服务失败，请稍后重试。", "Failed to connect server. Please retry."],
  closeLabel: ["关闭", "Close"],
  // Champion Skill Sources
  skillSourcesHeading: ["科研技能源", "Research skill sources"],
  skillSourcesSubtitle: ["7 个开源宽松许可科研技能精选源，按需预览并安全安装", "7 open-license research skill champion sources with security preview"],
  archivedSnapshotBadge: ["MIT 稳定快照", "MIT snapshot"],
  browseSourceBtn: ["浏览技能", "Browse skills"],
  importCustomGithubBtn: ["导入自定义 GitHub 仓库", "Import custom GitHub repo"],
  globalSearchSkillsShBtn: ["全网检索 skills.sh", "Search skills.sh"],
  skillSourcesEmpty: ["没有匹配的科研技能源。", "No matching skill sources."],
  // Slim component page Discovery links
  goDiscoverySkillsLink: ["去发现页浏览科研技能源 →", "Browse skill sources in Discover →"],
  goDiscoveryBioContextLink: ["去发现页浏览 BioContext 科研 MCP →", "Browse BioContext MCP in Discover →"],
  // Skill Update Preview Modal
  skillUpdateModalTitle: ["技能更新差异预览", "Skill update preview"],
  skillUpdatePreviewLoading: ["正在比对上游版本与安全扫描…", "Checking upstream diff & security scan…"],
  skillUpdateNoChanges: ["所选技能已是最新版本，无需更新。", "Selected skills are already up to date."],
  skillUpdateCommitLabel: ["版本提交", "Commit"],
  skillUpdateFilesLabel: ["文件变更", "File changes"],
  skillUpdateNewScriptsWarn: ["检测到新增可执行脚本，请确认来源可信后再更新：", "New executable scripts detected; review before updating:"],
  skillUpdateBlockedChip: ["已阻断", "Blocked"],
  skillUpdateBlockedBanner: ["安全扫描已阻断此次更新，本地现有版本已完整保留。", "Update blocked by security scanner; your existing local version is untouched."],
  skillUpdateConfirmBtn: ["确认安全更新", "Apply update"],
  skillUpdateApplyingBtn: ["正在更新…", "Updating…"],
  skillUpdateRateLimited: ["已触达上游速率上限，当前展示上次缓存结果，稍后可重试。", "Upstream rate limit reached; showing cached status. Retry later."],
  skillUpdateAllBtn: ["预览并更新全部", "Preview all updates"],
} as const satisfies Record<string, Pair>;

export type BioContextStringKey = keyof typeof LABELS;

export function bioT(key: BioContextStringKey): string {
  const pair = LABELS[key];
  return language() === "zh" ? pair[0] : pair[1];
}

export const BIOCONTEXT_DIRECTION_ORDER: readonly BioContextDirectionId[] = [
  "genomics",
  "single-cell",
  "literature-clinical",
  "protein-drug",
  "pathway-kg",
  "imaging-workflow",
];

export function bioDirectionLabel(id: BioContextDirectionId | "all"): string {
  switch (id) {
    case "genomics": return bioT("dirGenomics");
    case "single-cell": return bioT("dirSingleCell");
    case "literature-clinical": return bioT("dirLiteratureClinical");
    case "protein-drug": return bioT("dirProteinDrug");
    case "pathway-kg": return bioT("dirPathwayKg");
    case "imaging-workflow": return bioT("dirImagingWorkflow");
    default: return bioT("dirAll");
  }
}

export function formatSyncClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}
