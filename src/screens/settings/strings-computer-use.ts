import { language, type Language } from "../../i18n";

const STRINGS = {
  zh: {
    cardTitle: "桌面操控（Computer Use）",
    cardSubtitle: "后台读取与操作桌面应用，写操作逐会话审批、不抢占前台焦点。",
    switchLabel: "启用桌面操控",
    badgeBundledReady: "内置就绪 v{version}",
    badgeManagedReady: "已就绪 v{version}",
    badgeMissing: "待下载 {size}",
    badgeDownloading: "下载中",
    badgeVerifying: "验签中…",
    badgeError: "引擎异常",
    badgeUnsupported: "暂不支持此平台",
    downloadingHint: "正在安全下载桌面操控引擎并校验完整性…",
    verifyingHint: "正在校验文件签名与完整性…",
    cancelDownloadBtn: "取消",
    retryDownloadBtn: "重试下载",
    retryLoadBtn: "重试",
    permissionsSectionLabel: "系统权限",
    permAccessibility: "辅助功能（Accessibility）",
    permScreenRecording: "屏幕录制（Screen Recording）",
    permGranted: "已授权",
    permDenied: "未授权",
    permUnknown: "无法确认",
    grantBtn: "去授权",
    refreshPermsBtn: "刷新权限",
    macosFocusRecheckHint: "授权后切回 Drone 自动复检；若状态无法确认请点击刷新权限或检查引擎。",
    winUiaReady: "Windows UI Automation 就绪",
    winUipiNote: "受系统 UIPI 保护，暂不支持操控管理员提权窗口。",
    safetySummary: "写操作默认弹审批卡，受污会话自动阻断，历史截图保留最近 3 帧。",
    testBtn: "检测连通性",
    testingBtn: "检测中…",
    testOkWithApps: "已连通 · 检测到 {apps} 个运行中应用 · {ms}ms",
    testOkPlain: "已连通 · {ms}ms",
    testFailGeneric: "连通性检测未通过，请确认引擎与系统权限状态。",
    mcpOverrideBanner: "检测到你在 mcp.json 中手工配置了 agent-desktop，当前以你的自定义配置为准（不会重复启动进程）。",
    loadErrorFallback: "读取桌面操控状态失败，请点击重试。",
    toggleErrorFallback: "更新桌面操控开关失败，请稍后重试。",
    downloadErrorFallback: "下载桌面操控引擎失败，请检查网络后重试。",
    openPermsErrorFallback: "无法打开系统隐私设置，请手动前往系统设置授权。",
  },
  en: {
    cardTitle: "Desktop Control (Computer Use)",
    cardSubtitle: "Inspect and operate desktop apps in the background with per-session write approval and zero focus stealing.",
    switchLabel: "Enable Desktop Control",
    badgeBundledReady: "Built-in ready v{version}",
    badgeManagedReady: "Ready v{version}",
    badgeMissing: "Download {size}",
    badgeDownloading: "Downloading",
    badgeVerifying: "Verifying…",
    badgeError: "Engine error",
    badgeUnsupported: "Unsupported platform",
    downloadingHint: "Securely downloading and verifying the desktop control engine…",
    verifyingHint: "Verifying file signature and integrity…",
    cancelDownloadBtn: "Cancel",
    retryDownloadBtn: "Retry download",
    retryLoadBtn: "Retry",
    permissionsSectionLabel: "System permissions",
    permAccessibility: "Accessibility",
    permScreenRecording: "Screen Recording",
    permGranted: "Granted",
    permDenied: "Not granted",
    permUnknown: "Unable to verify",
    grantBtn: "Grant",
    refreshPermsBtn: "Refresh",
    macosFocusRecheckHint: "Rechecks automatically on return; if status cannot be verified, click Refresh or check the engine.",
    winUiaReady: "Windows UI Automation ready",
    winUipiNote: "Protected by Windows UIPI; elevated administrator windows cannot be automated.",
    safetySummary: "Write actions require per-session approval, tainted sessions are blocked, and only the last 3 screenshots are kept.",
    testBtn: "Test connection",
    testingBtn: "Testing…",
    testOkWithApps: "Connected · {apps} running apps detected · {ms}ms",
    testOkPlain: "Connected · {ms}ms",
    testFailGeneric: "Connectivity check failed. Verify the engine and system permissions.",
    mcpOverrideBanner: "Custom agent-desktop configuration detected in mcp.json; your configuration takes precedence (no duplicate process).",
    loadErrorFallback: "Failed to load desktop control status. Please retry.",
    toggleErrorFallback: "Failed to update desktop control setting.",
    downloadErrorFallback: "Failed to download desktop control engine. Check your network and retry.",
    openPermsErrorFallback: "Unable to open system privacy settings automatically.",
  },
} as const;

export type ComputerUseStringKey = keyof (typeof STRINGS)["zh"];

export function computerUseT(
  key: ComputerUseStringKey,
  params?: Record<string, string | number>,
  lang: Language = language(),
): string {
  let text: string = STRINGS[lang][key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(`{${k}}`, String(v));
    }
  }
  return text;
}

export function formatDownloadSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "2.5 MB";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}
