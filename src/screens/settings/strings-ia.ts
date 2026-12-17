import { language } from "../../i18n";

/** Copy for the six-domain settings layout (#544 round 8). */
const ZH = {
  navAppearance: "外观",
  navAppearanceShort: "外观",
  navModels: "模型",
  navModelsShort: "模型",
  navUsage: "使用统计",
  navUsageShort: "统计",
  navSync: "互联与同步",
  navSyncShort: "互联",
  navCustomize: "自定义",
  navCustomizeShort: "自定义",
  navAbout: "关于",
  navAboutShort: "关于",

  appearanceTitle: "外观与桌面",
  appearanceSubtitle: "主题、字号与语言即时生效，无需重启。",
  sessionTitle: "会话偏好",

  aboutAssistTitle: "决策模型版本与更新",

  linkGroup: "互联",
  linkGroupHint: "手机远程连接、访问模式与已配对设备。",
  syncGroup: "同步",
  syncGroupHint: "知识库目录通过 WebDAV 双向同步。",

  modelsDefaultsTitle: "默认模型",
  providersTitle: "模型供应商",
  quotaRefresh: "刷新",
  quotaRefreshing: "刷新中",
  quotaRefreshFailed: "额度刷新失败，请稍后再试",
  quotaUpdatedAt: "更新于 {time}",
  quotaFiveHour: "5 小时",
  quotaSevenDay: "7 天",
  quotaRemaining: "剩余",
  quotaOtherTitle: "其他订阅额度",

  customizeTitle: "自定义",
  customizeSubtitle: "按执行顺序查看并微调助手的科研工作流；系统内置基准与安全保护一目了然。",
} as const;

type StringKey = keyof typeof ZH;

const EN: Record<StringKey, string> = {
  navAppearance: "Appearance",
  navAppearanceShort: "Look",
  navModels: "Models",
  navModelsShort: "Models",
  navUsage: "Usage Stats",
  navUsageShort: "Usage",
  navSync: "Link & Sync",
  navSyncShort: "Link",
  navCustomize: "Customize",
  navCustomizeShort: "Custom",
  navAbout: "About",
  navAboutShort: "About",

  appearanceTitle: "Appearance & Desktop",
  appearanceSubtitle: "Theme, font size, and language apply instantly.",
  sessionTitle: "Session Preferences",

  aboutAssistTitle: "Decision Model Version & Updates",

  linkGroup: "Link",
  linkGroupHint: "Remote phone access, access mode, and paired devices.",
  syncGroup: "Sync",
  syncGroupHint: "Two-way WebDAV sync for the knowledge folder.",

  modelsDefaultsTitle: "Default Models",
  providersTitle: "Model Providers",
  quotaRefresh: "Refresh",
  quotaRefreshing: "Refreshing",
  quotaRefreshFailed: "Could not refresh quota, try again later",
  quotaUpdatedAt: "Updated {time}",
  quotaFiveHour: "5 hours",
  quotaSevenDay: "7 days",
  quotaRemaining: "left",
  quotaOtherTitle: "Other Subscription Quotas",

  customizeTitle: "Customize",
  customizeSubtitle: "Review and fine-tune the assistant's research workflow in execution order; built-in baselines and safety protections stay in view.",
};

export function iaT(key: StringKey, vars?: Record<string, string | number>): string {
  let text: string = language() === "zh" ? ZH[key] : EN[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}
