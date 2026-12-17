import { language } from "../../i18n";

const WAVE_C3_STRINGS = {
  // Composite plugin preview card
  bundleTitle: {
    zh: "复合包双落盘清单",
    en: "Composite Plugin Dual-Write Plan",
  },
  bundleSubtitle: {
    zh: "一次确认同步写入科研技能与 MCP 连接器",
    en: "Confirm once to install research skills and register MCP connectors",
  },
  bundleCompositeBadge: {
    zh: "复合插件包",
    en: "Composite Plugin",
  },
  bundleSkillsSection: {
    zh: "待安装的科研技能",
    en: "Research Skills to Install (skills/)",
  },
  bundleSkillFiles: {
    zh: "{count} 个文件",
    en: "{count} files",
  },
  bundleMcpSection: {
    zh: "待接入的 MCP 服务",
    en: "MCP Connectors to Register (.mcp.json)",
  },
  bundleSyncMcpLabel: {
    zh: "同步写入 MCP 配置",
    en: "Sync MCP configuration",
  },
  bundleExposureLabel: {
    zh: "默认调用方式",
    en: "Default Exposure",
  },
  bundleExposureDeferred: {
    zh: "按需调用",
    en: "On demand",
  },
  bundleExposureCodemode: {
    zh: "代码模式",
    en: "Code mode",
  },
  bundleExposureHint: {
    zh: "零信任策略仅支持按需调用或代码模式，禁止直连注入",
    en: "Zero-trust policy allows only on-demand calls or code mode (no direct injection)",
  },
  bundleMcpBlockedFallback: {
    zh: "安全闸门已拦截",
    en: "Blocked by security gate",
  },
  bundleTransportLocal: {
    zh: "本机命令",
    en: "Local Command",
  },
  bundleMcpInstalledBadge: {
    zh: "已接入",
    en: "Installed",
  },
  bundleMcpSkippedBadge: {
    zh: "未写入",
    en: "Not synced",
  },
  bundleMcpWillSkipBadge: {
    zh: "将跳过写入",
    en: "Will skip",
  },
  bundleSkippedHeader: {
    zh: "已自动跳过的 Claude 专有钩子 / 指令",
    en: "Automatically skipped Claude-specific hooks / commands",
  },
  bundleSkippedHooksLabel: {
    zh: "钩子",
    en: "Hooks",
  },
  bundleSkippedCommandsLabel: {
    zh: "指令",
    en: "Commands",
  },
  bundleSkippedToggleShow: {
    zh: "展开详情",
    en: "Show details",
  },
  bundleSkippedToggleHide: {
    zh: "收起",
    en: "Hide",
  },
  bundleReceiptTitle: {
    zh: "双落盘安装完成",
    en: "Dual-Write Install Complete",
  },
  bundleReceiptSummary: {
    zh: "已写入 {skills} 个科研技能，接入 {mcps} 个 MCP 连接器。",
    en: "Installed {skills} research skill(s) and registered {mcps} MCP connector(s).",
  },
  bundleReceiptDoneBtn: {
    zh: "完成",
    en: "Done",
  },

  // Idle capability cleanup card
  idleCleanupTitle: {
    zh: "闲置能力清理建议",
    en: "Idle Capability Cleanup",
  },
  idleCleanupSubtitle: {
    zh: "零调用或超过 30 天未使用的外部技能与 MCP 服务",
    en: "External skills and MCP servers with 0 calls or 30+ days inactive",
  },
  idleCleanupCountTag: {
    zh: "{count} 项可清理",
    en: "{count} idle",
  },
  idleDisableBtn: {
    zh: "停用",
    en: "Disable",
  },
  idleRemoveBtn: {
    zh: "移除",
    en: "Remove",
  },
  idleConfirmRemoveBtn: {
    zh: "确认移除",
    en: "Confirm Remove",
  },
  idleCancelBtn: {
    zh: "取消",
    en: "Cancel",
  },
  idleDisabledNotice: {
    zh: "已停用 {name}",
    en: "Disabled {name}",
  },
  idleRemovedNotice: {
    zh: "已移除 {name}",
    en: "Removed {name}",
  },
  idleCleanupFailed: {
    zh: "清理操作失败，请稍后重试。",
    en: "Cleanup action failed. Please try again.",
  },
  idleDisabledTag: {
    zh: "已停用",
    en: "Disabled",
  },
  idleUnremovableHint: {
    zh: "受保护 · 不可移除",
    en: "Protected · non-removable",
  },
  idleSourceGlobal: {
    zh: "全局",
    en: "Global",
  },
  idleSourceProject: {
    zh: "项目",
    en: "Project",
  },
  idleSourceMcpConfig: {
    zh: "MCP 配置",
    en: "MCP Config",
  },

  // Usage badges
  usageIdleZero: {
    zh: "闲置 · 0 次",
    en: "Idle · 0 calls",
  },
  usageCountOnly: {
    zh: "{count} 次",
    en: "{count} calls",
  },
  usageCountToday: {
    zh: "{count} 次 · 今天",
    en: "{count} calls · today",
  },
  usageCountDaysAgo: {
    zh: "{count} 次 · {days} 天前",
    en: "{count} calls · {days}d ago",
  },
  usageIdleDaysOnly: {
    zh: "闲置 · {days} 天未用",
    en: "Idle · {days}d unused",
  },

  // Capability governance proposals (right inspector)
  govEntry: { zh: "治理提案 · {count} 条待处理 →", en: "Governance · {count} pending →" },
  govTitle: { zh: "能力治理与清理提案", en: "Capability Governance" },
  govSubtitle: { zh: "闲置能力清理与低频优化建议，处理后热力图自动刷新", en: "Idle cleanup and low-use tuning; the dashboard refreshes after each action" },
  govRecTitle: { zh: "低频优化建议", en: "Low-use Suggestions" },
  govRecIgnore: { zh: "忽略", en: "Ignore" },
  govEmpty: { zh: "暂无待处理的治理提案", en: "No pending governance proposals" },
  govLoading: { zh: "正在载入治理提案…", en: "Loading proposals…" },
  govClose: { zh: "关闭", en: "Close" },
  govLoadFailed: { zh: "治理提案载入失败", en: "Failed to load proposals" },
} as const;

export type WaveC3StringKey = keyof typeof WAVE_C3_STRINGS;

export function waveC3T(
  key: WaveC3StringKey,
  vars?: Record<string, string | number>,
): string {
  const entry = WAVE_C3_STRINGS[key];
  const raw: string = language() === "zh" ? entry.zh : entry.en;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : `{${k}}`,
  );
}
