import { language } from "../../i18n";

const AUTH_STRINGS = {
  waitingTitle: {
    zh: "正在浏览器中完成授权",
    en: "Completing sign-in in your browser",
  },
  waitingSubtitle: {
    zh: "请在弹出的系统浏览器中选择账号并点击允许，完成后将自动返回并刷新模型与额度。",
    en: "Choose your account and click Allow in the browser window that opened. Drone will automatically return and refresh your models and quota.",
  },
  switchAccountHint: {
    zh: "将清除当前账号登录态并在浏览器中重新选择账号。",
    en: "Your current session will be cleared so you can choose an account in your browser.",
  },
  switchAccountBtn: {
    zh: "切换账号",
    en: "Switch account",
  },
  cancelAuthBtn: {
    zh: "取消授权",
    en: "Cancel",
  },
  browserFallbackLead: {
    zh: "浏览器未自动打开？",
    en: "Browser didn't open?",
  },
  openLinkBtn: {
    zh: "点击打开链接",
    en: "Open link",
  },
  copyLinkBtn: {
    zh: "复制链接",
    en: "Copy link",
  },
  copiedLinkBtn: {
    zh: "已复制",
    en: "Copied",
  },
  openLinkFailed: {
    zh: "未能自动打开系统浏览器，请点击「复制链接」并在浏览器地址栏打开。",
    en: "Could not open your browser automatically. Copy the link and open it in your browser.",
  },
  promptTitle: {
    zh: "手动完成授权（无头/远程模式）",
    en: "Manual sign-in (headless / remote)",
  },
  promptDefaultMessage: {
    zh: "当前环境无法自动接收浏览器回调，请粘贴授权完成后页面显示的授权码或完整回调链接。",
    en: "Automatic browser callback is unavailable here. Paste the authorization code or full callback URL shown after signing in.",
  },
  promptPlaceholder: {
    zh: "粘贴授权码或回调链接…",
    en: "Paste authorization code or callback URL…",
  },
  promptSubmitBtn: {
    zh: "提交授权码",
    en: "Submit code",
  },
  promptSubmittingBtn: {
    zh: "验证中…",
    en: "Verifying…",
  },
  promptEmptyErr: {
    zh: "请先粘贴有效的授权码或完整回调链接。",
    en: "Paste a valid authorization code or callback URL first.",
  },
  promptUnsupportedErr: {
    zh: "当前后台暂不支持手动提交授权码，请在桌面端重新发起浏览器授权。",
    en: "Manual code submission is unavailable in this host. Retry browser sign-in on desktop.",
  },
  authCancelledNotice: {
    zh: "已取消本次授权。",
    en: "Authorization cancelled.",
  },
  authTimeoutErr: {
    zh: "浏览器授权已超时，请重新点击登录并在浏览器中完成允许。",
    en: "Browser sign-in timed out. Click Sign in again to retry.",
  },
  googleVerificationErr: {
    zh: "Google 账号需要完成验证或确认订阅资格后才能使用 Antigravity。请在浏览器中登录 Google 完成验证后重试。",
    en: "Your Google account requires verification or an eligible subscription before using Antigravity. Complete verification in your browser and try again.",
  },
  modelsConfigErr: {
    zh: "本地模型配置文件（models.json）读取或格式有误，请检查配置内容后重试。",
    en: "Could not read or parse the local models.json configuration file. Check the file format and try again.",
  },
  switchConfirmLabel: {
    zh: "当前账号将退出并重新授权",
    en: "Current account will sign out first",
  },
} as const;

export type AuthStringKey = keyof typeof AUTH_STRINGS;

export function authT(key: AuthStringKey, vars?: Record<string, string | number>): string {
  const entry = AUTH_STRINGS[key];
  let text: string = language() === "zh" ? entry.zh : entry.en;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
