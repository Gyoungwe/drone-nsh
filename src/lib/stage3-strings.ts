import { language } from "../i18n";

export interface Stage3Strings {
  readonly citationsViewer: string;
  readonly citationsOpening: string;
  readonly citationsUnavailableNoProject: string;
  readonly citationsUnavailableHost: string;
  readonly citationsOpenFailed: string;
  readonly routingCardTitle: string;
  readonly routingSummaryDomains: (count: number) => string;
  readonly routingSummarySkills: (count: number) => string;
  readonly routingSummaryContexts: (count: number) => string;
  readonly routingSummaryErrors: (count: number) => string;
  readonly routingSectionCurrentTurn: string;
  readonly routingSectionDomains: string;
  readonly routingSectionSkills: string;
  readonly routingSectionTools: string;
  readonly routingSectionContextFiles: string;
  readonly routingEmptyTurn: string;
  readonly routingCollapseLabel: string;
  readonly routingExpandLabel: string;
  readonly groomSuggestedBanner: (count: number) => string;
  readonly groomOpenAction: string;
  readonly groomDismissLabel: string;
  readonly untrustedBannerMessage: string;
  readonly untrustedTrustAction: string;
  readonly untrustedTrusting: string;
  readonly untrustedTrustFailed: string;
  readonly untrustedDismissLabel: string;
}

const ZH: Stage3Strings = {
  citationsViewer: "引文核验视图",
  citationsOpening: "正在打开…",
  citationsUnavailableNoProject: "请先选择一个研究项目工作区，再打开引文核验视图。",
  citationsUnavailableHost: "当前环境暂未启用引文核验视图。",
  citationsOpenFailed: "未能打开引文核验视图，请稍后重试。",
  routingCardTitle: "路由与已加载能力",
  routingSummaryDomains: (n) => `${n} 能力域`,
  routingSummarySkills: (n) => `${n} 技能`,
  routingSummaryContexts: (n) => `${n} 上下文`,
  routingSummaryErrors: (n) => `${n} 异常`,
  routingSectionCurrentTurn: "本轮路由与能力",
  routingSectionDomains: "匹配学科域",
  routingSectionSkills: "已解锁技能",
  routingSectionTools: "已调用能力",
  routingSectionContextFiles: "已加载指令与上下文",
  routingEmptyTurn: "本轮尚未触发额外学科路由",
  routingCollapseLabel: "收起路由与已加载能力",
  routingExpandLabel: "展开路由与已加载能力",
  groomSuggestedBanner: (count) => `发现 ${count} 条可整理的共享记忆建议`,
  groomOpenAction: "打开记忆整理",
  groomDismissLabel: "忽略记忆整理建议",
  untrustedBannerMessage: "当前工作区尚未信任，记忆写入与研究账本已暂停。",
  untrustedTrustAction: "信任此工作区",
  untrustedTrusting: "正在信任…",
  untrustedTrustFailed: "信任设置未能保存，请重试。",
  untrustedDismissLabel: "暂时隐藏未信任工作区提示",
};

const EN: Stage3Strings = {
  citationsViewer: "Citations Viewer",
  citationsOpening: "Opening…",
  citationsUnavailableNoProject: "Select a research workspace before opening Citations Viewer.",
  citationsUnavailableHost: "Citations Viewer is not available in this environment.",
  citationsOpenFailed: "Could not open Citations Viewer. Try again shortly.",
  routingCardTitle: "Routing & Capabilities",
  routingSummaryDomains: (n) => `${n} ${n === 1 ? "domain" : "domains"}`,
  routingSummarySkills: (n) => `${n} ${n === 1 ? "skill" : "skills"}`,
  routingSummaryContexts: (n) => `${n} ${n === 1 ? "context" : "contexts"}`,
  routingSummaryErrors: (n) => `${n} ${n === 1 ? "issue" : "issues"}`,
  routingSectionCurrentTurn: "Current Turn Routing",
  routingSectionDomains: "Matched Domains",
  routingSectionSkills: "Unlocked Skills",
  routingSectionTools: "Active Capabilities",
  routingSectionContextFiles: "Loaded instructions & context",
  routingEmptyTurn: "No additional domain routing in this turn",
  routingCollapseLabel: "Collapse routing and loaded capabilities",
  routingExpandLabel: "Expand routing and loaded capabilities",
  groomSuggestedBanner: (count) => `${count} project memory ${count === 1 ? "suggestion is" : "suggestions are"} ready to review`,
  groomOpenAction: "Open Memory Grooming",
  groomDismissLabel: "Dismiss memory grooming suggestion",
  untrustedBannerMessage: "This workspace is untrusted. Memory and research ledger are paused until trusted.",
  untrustedTrustAction: "Trust this workspace",
  untrustedTrusting: "Trusting…",
  untrustedTrustFailed: "Could not save workspace trust. Try again.",
  untrustedDismissLabel: "Dismiss untrusted workspace notice",
};

export function s3(zh = language() === "zh"): Stage3Strings {
  return zh ? ZH : EN;
}
