import type { ApprovalScenario, ApproveActionInput, AskRequest, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { sanitizeErrorSnippet } from "./approval-mcp";

export type Review = AskRequest | PermissionRequest;

export const reviewKey = (item: Review) => ("questions" in item ? "ask:" : "permission:") + item.requestId;

const BLOCKING_APPROVAL_SCENARIOS = new Set<string>([
  "bash_irreversible",
  "protected_write",
  "project_trust",
]);

const INLINE_APPROVAL_SCENARIOS = new Set<string>([
  "credential_grant",
  "mcp_read",
  "mcp_write",
  "bash_read",
  "bash_exec",
  "ssh_command",
  "path_outside",
  "bot_definition",
  "resource_proposal",
  "other",
]);

const KNOWN_APPROVAL_RISKS = new Set<string>(["low", "medium", "high"]);

/**
 * Explicit high-risk irreversible commands, protected writes, and project trust
 * prompts keep a blocking confirmation modal; unknown scenarios, missing/unknown
 * risk fields, and legacy explicit-confirmation prompts fail safe to blocking.
 * Known low/medium approvals, credential grants, and ask cards render non-blockingly
 * in `ConversationInlineDecisionDock`.
 */
export function isBlockingReviewRequest(item: Review): boolean {
  if ("questions" in item) return false;
  if (item.action === "project_trust") return true;
  const risk = typeof item.risk === "string" ? item.risk : "";
  if (!KNOWN_APPROVAL_RISKS.has(risk)) return true;
  if (item.scenario !== undefined) {
    if (BLOCKING_APPROVAL_SCENARIOS.has(item.scenario)) return true;
    if (!INLINE_APPROVAL_SCENARIOS.has(item.scenario)) return true;
    if (item.scenario === "resource_proposal" && risk === "high") return true;
    if (item.scenario === "other" && risk === "high" && item.explicit) return true;
    return false;
  }
  return Boolean(item.explicit);
}

export function shouldReconcileAfterDecision(request: PermissionRequest, decision: ApproveActionInput): boolean {
  if (typeof decision === "string") return decision === "session" || decision === "always";
  const matched = request.options?.find((o) => o.id === decision.optionId);
  if (matched) return matched.effect !== "deny" && matched.effect !== "allow_once" && matched.effect !== "resource_dismiss_session";
  return decision.optionId !== "deny" && decision.optionId !== "allow_once" && decision.optionId !== "dismiss";
}

const EXPLICIT_STALE_CODES = new Set([
  "APPROVAL_EXPIRED",
  "APPROVAL_NOT_FOUND",
  "ASK_EXPIRED",
  "ASK_NOT_FOUND",
  "ALREADY_RESOLVED",
]);

const STALE_APPROVAL_MSG_RE =
  /(?:^|[\s:(\[])(?:(?:approval|permission|ask)(?:\s+request)?\s+(?:(?:has|is)\s+)?(?:expired|not\s+found|already\s+(?:been\s+)?(?:resolved|handled|approved|denied|answered|settled))|(?:unknown|missing|expired|stale)\s+(?:permission|approval|ask)(?:\s+request)?)|(?:审批|授权|权限请求|确认请求|提问|询问)(?:请求)?(?:已失效|已过期|已处理|不存在)/i;

export function isStaleApprovalError(err: unknown): boolean {
  if (!err) return false;
  const obj = typeof err === "object" ? (err as { code?: unknown; status?: unknown; statusCode?: unknown }) : null;
  const status = typeof obj?.status === "number" ? obj.status : typeof obj?.statusCode === "number" ? obj.statusCode : undefined;
  if (status !== undefined && (status === 401 || status === 403 || status === 408 || status === 429 || status >= 500)) return false;
  const code = typeof obj?.code === "string" ? obj.code.trim().toUpperCase() : "";
  if (EXPLICIT_STALE_CODES.has(code)) return true;
  if (code && code !== "NOT_FOUND") return false;
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return Boolean(message && STALE_APPROVAL_MSG_RE.test(message));
}

export function formatReviewError(err: unknown, isZh = language() === "zh"): string {
  const rawCode = (err as { code?: unknown } | null)?.code;
  const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
  if (code === "APPROVAL_BINDING_DRIFT") {
    return isZh ? "目标配置已变化，请重新预览后再确认。" : "Target configuration changed. Re-preview before confirming.";
  }
  if (code === "APPLY_FAILED") {
    return isZh ? "配置应用失败，未能生效，请检查后重试。" : "Failed to apply configuration; nothing took effect.";
  }
  if (code === "TIMEOUT") return isZh ? "等待时间过长，请稍后重试。" : "The request took too long. Try again shortly.";
  if (code === "PERMISSION_DENIED" || code === "FORBIDDEN" || code === "UNAUTHORIZED") {
    return isZh ? "没有操作权限，请检查访问权限。" : "Check your access permissions and try again.";
  }
  if (code === "BUSY") return isZh ? "当前任务较多，请稍后重试。" : "The workspace is busy. Try again shortly.";
  if (code === "SERVICE_UNAVAILABLE") return isZh ? "后台服务暂不可用，请稍后重试。" : "Service temporarily unavailable. Try again shortly.";
  if (code === "NOT_FOUND") return isZh ? "找不到所选内容，请刷新后再试。" : "This item is unavailable. Refresh and try again.";
  if (isZh === (language() === "zh")) {
    const known = actionError(err, "", "");
    if (known) return known;
  }
  const rawMessage = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (/pipe disconnected|econnreset|econnrefused|socket hang up/i.test(rawMessage)) {
    return isZh ? "与后台连接已断开，请重连后再试。" : "Disconnected from backend. Reconnect and try again.";
  }
  if (/timeout|timed out/i.test(rawMessage)) {
    return isZh ? "等待时间过长，请稍后重试。" : "The request took too long. Try again shortly.";
  }
  const safe = sanitizeErrorSnippet(rawMessage);
  if (safe) {
    const snippet = safe.length > 140 ? `${safe.slice(0, 137)}...` : safe;
    return isZh ? `操作未完成：${snippet}` : `Action failed: ${snippet}`;
  }
  return isZh ? "操作未完成，请重试。" : "Action did not complete. Please retry.";
}
