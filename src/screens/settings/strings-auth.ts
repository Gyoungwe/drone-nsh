import { language } from "../../i18n";

const AUTH_STRINGS = {
  inlineWaitingStatus: {
    zh: "正在等待浏览器授权，也可在下方直接粘贴回调地址完成登录",
    en: "Waiting for browser sign-in, or paste the callback URL below to finish",
  },
  inlineManualWaitingStatus: {
    zh: "已切换至手动授权码模式，请打开授权页并将授权码或回调地址粘在下方",
    en: "Manual code mode active. Open the sign-in page and paste the code or callback URL below",
  },
  inlineSubmittedWaitingStatus: {
    zh: "已提交授权信息，正在完成登录并刷新模型列表…",
    en: "Submitted. Finishing sign-in and refreshing models…",
  },
  switchAccountHint: {
    zh: "将清除当前账号登录态并在浏览器中重新选择账号。",
    en: "Your current session will be cleared so you can choose an account in your browser.",
  },
  switchAccountBtn: {
    zh: "切换账号",
    en: "Switch account",
  },
  inlineCancelBtn: {
    zh: "取消",
    en: "Cancel",
  },
  openAuthPageBtn: {
    zh: "打开授权页",
    en: "Open sign-in page",
  },
  copyAuthLinkBtn: {
    zh: "复制授权链接",
    en: "Copy sign-in link",
  },
  copiedLinkBtn: {
    zh: "已复制",
    en: "Copied",
  },
  openLinkFailed: {
    zh: "未能自动打开系统浏览器，请复制授权链接并在浏览器地址栏打开。",
    en: "Could not open your browser automatically. Copy the link and open it in your browser.",
  },
  openVerifyLinkFailed: {
    zh: "未能自动打开验证页面，请手动在浏览器中完成设备验证码验证。",
    en: "Could not open the verification page automatically. Complete device code verification in your browser.",
  },
  unsafeAuthUrlBlocked: {
    zh: "已拦截非安全的授权链接，请在下方直接粘贴回调地址或授权码完成登录。",
    en: "Blocked an unsafe authorization link. Paste the callback URL or code below to finish sign-in.",
  },
  deviceCodeLabel: {
    zh: "设备验证码",
    en: "Device code",
  },
  copyDeviceCodeBtn: {
    zh: "复制验证码",
    en: "Copy code",
  },
  openVerificationPageBtn: {
    zh: "打开验证页",
    en: "Open verification page",
  },
  inlineCallbackPromptDefault: {
    zh: "如果浏览器未自动跳回，请把跳转后的完整回调地址或授权码粘到这里：",
    en: "If your browser did not redirect back automatically, paste the full callback URL or code here:",
  },
  inlineCallbackPlaceholder: {
    zh: "粘贴 http://localhost:... 或授权码",
    en: "Paste http://localhost:... or authorization code",
  },
  completeLoginBtn: {
    zh: "完成登录",
    en: "Complete sign-in",
  },
  promptSubmittingBtn: {
    zh: "验证中…",
    en: "Verifying…",
  },
  switchToManualModeBtn: {
    zh: "本地端口受限？切换到手动授权码模式",
    en: "Local port blocked? Switch to manual code mode",
  },
  switchToAutoModeBtn: {
    zh: "切回自动回调模式",
    en: "Switch back to automatic callback",
  },
  promptEmptyErr: {
    zh: "请先粘贴有效的回调地址或授权码。",
    en: "Paste a valid callback URL or authorization code first.",
  },
  promptUnsupportedErr: {
    zh: "当前后台暂不支持手动提交回调地址或授权码。",
    en: "Manual callback submission is unavailable in this host.",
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
