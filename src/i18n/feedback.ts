import { language } from "./index";

/** Only present known, localised explanations. Host strings may contain diagnostics or credentials. */
export function actionError(error: unknown, zh: string, en: string): string {
  const chinese = language() === "zh";
  const code = (error as { code?: string } | null)?.code;
  if (code === "WORKSPACE_UNAVAILABLE") return chinese ? "原工作区不可访问。请确认文件夹存在并重新选择。" : "Check the original workspace and select it again.";
  if (code === "WORKSPACE_MISMATCH") return chinese ? "请选择创建此会话时使用的文件夹。" : "Choose the original workspace folder.";
  if (code === "SESSION_READ_ONLY") return chinese ? "此会话只读，请新建会话继续。" : "This session is read-only. Start a new conversation.";
  if (code === "MODEL_UNAVAILABLE") return chinese ? "模型不可用，请在设置中连接并启用模型。" : "Connect and enable a model in Settings.";
  if (code === "VISION_UNSUPPORTED") {
    return chinese
      ? "当前模型不支持图片识别，请先在顶部切换支持视觉的模型（如 Antigravity Gemini / Claude / GPT-5）后再发送。"
      : "The selected model does not support image input. Switch to a vision-capable model (e.g. Antigravity Gemini / Claude / GPT-5) and try again.";
  }
  if (code === "ATTACHMENT_UNREADABLE") return chinese ? "无法读取附件，请检查文件位置和权限，移除后重新选择。" : "Cannot read attachment. Check permissions and select it again.";
  if (code === "PICK_FAILED") return chinese ? "无法打开系统选择器，请稍后重试。" : "Could not open the system picker.";
  if (code === "BUSY") return chinese ? "当前任务较多，请稍后重试。" : "The workspace is busy. Try again shortly.";
  if (code === "PERMISSION_DENIED" || code === "FORBIDDEN") {
    return chinese ? "没有操作权限，请检查访问权限。" : "Check your access permissions and try again.";
  }
  if (code === "NOT_FOUND") return chinese ? "找不到所选内容，请刷新后再试。" : "This item is unavailable. Refresh and try again.";
  if (code === "TIMEOUT" || (error instanceof Error && /timeout|timed out/i.test(error.message))) {
    return chinese ? "等待时间过长，请稍后重试。" : "The request took too long. Try again shortly.";
  }
  return chinese ? zh : en;
}

/** Progress events carry a tool name rather than a display label. */
export function taskLabel(stage: string): string {
  if (/^[\w.:-]+$/.test(stage)) return language() === "zh" ? "处理研究任务" : "Research task";
  return stage;
}
