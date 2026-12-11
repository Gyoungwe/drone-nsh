import { language } from "../../i18n";

const ZH = {
  "conv.ready": "就绪",
  "conv.streaming": "流式生成中",
  "conv.tokens": "tok",
  "conv.emptyTitle": "开启一段科研对话",
  "conv.emptyHint": "支持 Markdown、RaTeX 数学公式与 Python/R 代码高亮。",
  "conv.you": "研究员",
  "conv.copy": "复制",
  "conv.copied": "已复制",
  "conv.resend": "重发",
  "conv.stageRunning": "阶段进行中",
  "conv.stageDone": "已完成阶段",
  "conv.stageError": "阶段已中止",
  "conv.askTitle": "需要您的确认",
  "conv.askSingle": "单选",
  "conv.askMulti": "多选",
  "conv.askNotePlaceholder": "补充说明（可选）…",
  "conv.askSubmit": "提交答复",
  "conv.askSubmitted": "已提交答复",
  "conv.permTitleLow": "低风险操作确认",
  "conv.permTitleMedium": "中风险操作审批",
  "conv.permTitleHigh": "高风险操作审批",
  "conv.permRiskLow": "低风险",
  "conv.permRiskMedium": "中风险",
  "conv.permRiskHigh": "高风险",
  "conv.permDeny": "拒绝",
  "conv.permOnce": "仅本次允许",
  "conv.permSession": "本会话允许",
  "conv.permAlways": "始终允许",
  "conv.permResolved": "审批已完成：{decision}",
  "conv.queueTitle": "待发送队列",
  "conv.queueFull": "队列已满（最多 {max} 条），请先插话或移除",
  "conv.queueSteer": "插话优先",
  "conv.queueRecall": "取回编辑",
  "conv.queueRemove": "移除",
  "conv.inputPlaceholder": "输入科研问题、公式或代码分析指令（Enter 发送，Shift+Enter 换行）…",
  "conv.inputPlaceholderRunning": "正在生成中，继续输入可排入待发队列（最多 {max} 条）…",
  "conv.send": "发送",
  "conv.enqueue": "加入队列",
  "conv.stop": "停止生成",
  "conv.attach": "挂载附件",
  "conv.errorTitle": "发送或流式响应失败",
  "conv.retry": "重试",
  "conv.stressButton": "200 轮压测",
  "conv.stressBadge": "压测 {count} 条 · {ms} ms",
  "conv.batchTelemetry": "{chunks} 块 → {batches} 批",
} as const;

export type ConvStringKey = keyof typeof ZH;

const EN: Record<ConvStringKey, string> = {
  "conv.ready": "Ready",
  "conv.streaming": "Streaming",
  "conv.tokens": "tok",
  "conv.emptyTitle": "Start a research conversation",
  "conv.emptyHint": "Supports Markdown, native RaTeX math, and Tree-sitter Python/R code blocks.",
  "conv.you": "Researcher",
  "conv.copy": "Copy",
  "conv.copied": "Copied",
  "conv.resend": "Resend",
  "conv.stageRunning": "Stage running",
  "conv.stageDone": "Stage completed",
  "conv.stageError": "Stage halted",
  "conv.askTitle": "Confirmation required",
  "conv.askSingle": "Single",
  "conv.askMulti": "Multi",
  "conv.askNotePlaceholder": "Additional note (optional)…",
  "conv.askSubmit": "Submit answers",
  "conv.askSubmitted": "Answers submitted",
  "conv.permTitleLow": "Low-risk action confirmation",
  "conv.permTitleMedium": "Medium-risk action approval",
  "conv.permTitleHigh": "High-risk action approval",
  "conv.permRiskLow": "Low",
  "conv.permRiskMedium": "Medium",
  "conv.permRiskHigh": "High",
  "conv.permDeny": "Deny",
  "conv.permOnce": "Allow once",
  "conv.permSession": "Allow session",
  "conv.permAlways": "Always allow",
  "conv.permResolved": "Decision recorded: {decision}",
  "conv.queueTitle": "Pending queue",
  "conv.queueFull": "Queue full (max {max}). Steer or remove an item first.",
  "conv.queueSteer": "Steer now",
  "conv.queueRecall": "Recall",
  "conv.queueRemove": "Remove",
  "conv.inputPlaceholder": "Ask a research question or analysis task (Enter to send, Shift+Enter for newline)…",
  "conv.inputPlaceholderRunning": "Generating… type to enqueue up to {max} follow-ups…",
  "conv.send": "Send",
  "conv.enqueue": "Enqueue",
  "conv.stop": "Stop",
  "conv.attach": "Attach",
  "conv.errorTitle": "Send or stream failed",
  "conv.retry": "Retry",
  "conv.stressButton": "200-Turn Stress",
  "conv.stressBadge": "Stress {count} msgs · {ms} ms",
  "conv.batchTelemetry": "{chunks} chunks → {batches} batches",
};

/**
 * Local reactive bilingual translator for ConversationScreen.
 * Automatically tracks the global `language()` signal without modifying `src/i18n/**`.
 */
export function ct(
  key: ConvStringKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const lang = language();
  const template = lang === "en" ? EN[key] : ZH[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const val = vars[name];
    return val === undefined ? `{${name}}` : String(val);
  });
}
