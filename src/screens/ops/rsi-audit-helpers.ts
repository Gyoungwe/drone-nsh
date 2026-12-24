import {
  isRsiMethodNotFound,
  type RsiApplyProposalInput,
  type RsiProposalCard,
  type ScheduleRunUpdatedEvent,
} from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { droneToast } from "../../primitives/ToastHost";

export interface RsiProposalErrorInfo {
  readonly conflict: boolean;
  readonly text: string;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const SAFE_CASE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const WIN_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const LAYA_QUESTIONS = new Set(["bot-dispatch.v1", "recall-gate.v1", "memory-write-gate.v1"]);

const UNSAFE_CONTROL_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const INTERNAL_TRANSPORT_RE =
  /\b(?:nsh(?:m|[-_]\w+)?|stdio|stdin|stdout|stderr|node(?:\.js|js|:\w+|_modules)?|hostpipe|rustpipedriver|ndjson)\b|(?:invalid\s+)?pipe\s+(?:invoke|disconnected|closed|hello|welcome|event|request|response)/i;
const MAX_SUMMARY_CHARS = 240;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stripUnsafeChars(text: string): string {
  return text.replace(UNSAFE_CONTROL_RE, "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

export function redactScheduleSecrets(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi, "[REDACTED]")
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [REDACTED]")
    .replace(/((?:https?):\/\/)([^/\s@]+)@/gi, "$1[REDACTED]@")
    .replace(
      /([?&]?\\?["']?(?:access_token|refresh_token|id_token|client_secret|client_assertion|code_verifier|device_code|session_token|api_key|apikey|authorization_code|authorization|oauth_code|auth_code|user_code|cookie|token|secret|password)\\?["']?\s*[:=]\s*)(?:\\"(?:(?!\\").)*\\"|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"'&,;}{\\]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]")
    .replace(
      /(?<![A-Za-z0-9_])(?:AIza[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|ya29\.[^\s"'&;]+|hf_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9_-]{12,}|[rp]k_live_[A-Za-z0-9_-]{12,})/g,
      "[REDACTED]",
    );
}

export function sanitizeScheduleSummary(summary: string | undefined): string | undefined {
  if (!summary) return undefined;
  const cleaned = stripUnsafeChars(summary);
  if (!cleaned || INTERNAL_TRANSPORT_RE.test(cleaned)) return undefined;
  const redacted = redactScheduleSecrets(cleaned);
  return redacted.length > MAX_SUMMARY_CHARS ? `${redacted.slice(0, MAX_SUMMARY_CHARS - 1)}…` : redacted;
}

export function formatScheduleUiError(err: unknown, zhFallback: string, enFallback: string): string {
  if (err instanceof Error && err.message) {
    const cleaned = stripUnsafeChars(err.message);
    if (!cleaned || INTERNAL_TRANSPORT_RE.test(cleaned)) {
      return formatRsiActionError(err, zhFallback, enFallback);
    }
    const redacted = redactScheduleSecrets(cleaned);
    return redacted.length > MAX_SUMMARY_CHARS ? `${redacted.slice(0, MAX_SUMMARY_CHARS - 1)}…` : redacted;
  }
  return language() === "zh" ? zhFallback : enFallback;
}

export function formatRsiActionError(err: unknown, zhFallback: string, enFallback: string): string {
  const zh = language() === "zh";
  if (isRsiMethodNotFound(err)) {
    return zh ? "当前版本暂不支持该巡检功能，请更新工作台后重试。" : "This audit feature is unavailable in the current version.";
  }
  const code = err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
    ? (err as { code: string }).code : "";
  if (code === "BOT_UNAPPROVED") {
    return zh ? "审核助手尚未完成安全确认，请先检查其权限后再启用。" : "Review assistant requires approval before enabling this template.";
  }
  return actionError(err, zhFallback, enFallback);
}

export function formatRsiProposalError(err: unknown, zh: boolean): RsiProposalErrorInfo {
  const code = err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
    ? (err as { code: string }).code : "";
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (code === "BASELINE_HASH_MISMATCH" || raw.includes("BASELINE_HASH_MISMATCH")) {
    return {
      conflict: true,
      text: zh
        ? "配置基线已发生变化（BASELINE_HASH_MISMATCH），已中止写入以防覆盖最新修改，请刷新周报后重试。"
        : "Baseline changed concurrently (BASELINE_HASH_MISMATCH). Refresh the report and retry.",
    };
  }
  if (code === "SHA256_MISMATCH" || raw.includes("SHA256_MISMATCH")) {
    return {
      conflict: true,
      text: zh
        ? "Skill 草案内容校验哈希不一致（SHA256_MISMATCH），已中止安装，请刷新周报后重试。"
        : "Skill draft digest mismatch (SHA256_MISMATCH). Refresh the report and retry.",
    };
  }
  if (code === "CONCURRENT_MODIFICATION" || code === "ALREADY_RESOLVED") {
    return {
      conflict: true,
      text: zh
        ? "目标提案或文件已发生并发变更，请刷新周报以查看最新状态。"
        : "Target proposal or file changed concurrently. Refresh the report to view the latest state.",
    };
  }
  if (code === "SKILL_ALREADY_EXISTS") {
    return { conflict: false, text: zh ? "同名 Skill 已存在，已拦截以防止静默覆写。" : "A Skill with the same name already exists; overwrite was blocked." };
  }
  if (code === "PROJECT_UNTRUSTED" || code === "PROJECT_MISMATCH") {
    return { conflict: false, text: zh ? "当前项目未受信任或与巡检项目不匹配，已阻断写入。" : "Project is untrusted or does not match the audited project; write blocked." };
  }
  if (code === "REGRESSION_GATE_BLOCKED" || code === "SKILL_VALIDATION_FAILED") {
    return { conflict: false, text: zh ? "该提案未通过安全或 0 退化门禁校验，已阻断生效。" : "Proposal failed safety or 0-regression gate validation; blocked." };
  }
  if (code === "INVALID_PROPOSAL" || code === "INVALID_PARAMS") {
    return { conflict: false, text: zh ? "提案校验信息不完整，请刷新周报后重试。" : "Proposal payload is incomplete. Refresh the report and retry." };
  }
  return { conflict: false, text: formatRsiActionError(err, "应用该提案失败，请稍后重试。", "Failed to apply proposal. Please retry.") };
}

function isValidLayaSample(sample: unknown): boolean {
  if (!isPlainObject(sample)) return false;
  const id = typeof sample.id === "string" ? sample.id : "";
  if (!SAFE_CASE_ID_RE.test(id) || WIN_RESERVED_RE.test(id)) return false;
  if (typeof sample.question !== "string" || !LAYA_QUESTIONS.has(sample.question)) return false;
  return isPlainObject(sample.input) && isPlainObject(sample.expected);
}

export function buildRsiApplyPayload(
  runId: string,
  card: RsiProposalCard | undefined,
  projectDir?: string,
  zh = language() === "zh",
): { readonly ok: true; readonly input: RsiApplyProposalInput } | { readonly ok: false; readonly error: RsiProposalErrorInfo } {
  const cleanRunId = typeof runId === "string" ? runId.trim() : "";
  const cleanId = typeof card?.id === "string" ? card.id.trim() : "";
  if (!cleanRunId || !cleanId) {
    return { ok: false, error: { conflict: false, text: zh ? "提案标识不完整，已阻断提交。" : "Incomplete proposal identifier; blocked." } };
  }
  if (!card || card.status !== "pending") {
    return { ok: false, error: { conflict: true, text: zh ? "提案状态已变更，请刷新周报。" : "Proposal status changed. Refresh the report." } };
  }
  if (card.kind === "harness_patch") {
    const baseHash = card.harnessPatch?.baseHash?.trim() ?? "";
    if (!SHA256_HEX_RE.test(baseHash)) {
      return {
        ok: false,
        error: {
          conflict: true,
          text: zh
            ? "配置基线哈希（baseHash）缺失或格式非法，已阻断提交，请刷新周报后重试。"
            : "Missing or invalid baseline hash (baseHash). Submission blocked; refresh and retry.",
        },
      };
    }
    if (!isPlainObject(card.harnessPatch?.patch)) {
      return { ok: false, error: { conflict: false, text: zh ? "补丁内容结构无效，已阻断提交。" : "Invalid harness patch payload; blocked." } };
    }
    if (!card.regressionGate || card.regressionGate.status !== "passed" || card.regressionGate.regressions !== 0) {
      return { ok: false, error: { conflict: false, text: zh ? "该补丁缺少或未通过 0 退化门禁，已阻断提交。" : "Patch missing or failed 0-regression gate; blocked." } };
    }
    const cwd = projectDir ?? card.harnessPatch?.projectCwd;
    return { ok: true, input: { runId: cleanRunId, proposalId: cleanId, expectedSha256: baseHash.toLowerCase(), ...(cwd ? { projectCwd: cwd } : {}) } };
  }
  if (card.kind === "skill_draft") {
    const draft = card.skillDraft;
    const expectedSha256 = draft?.expectedSha256?.trim() ?? "";
    if (!SHA256_HEX_RE.test(expectedSha256)) {
      return {
        ok: false,
        error: {
          conflict: true,
          text: zh
            ? "Skill 草案校验哈希（expectedSha256）缺失或格式非法，已阻断安装，请刷新周报后重试。"
            : "Missing or invalid Skill digest (expectedSha256). Installation blocked; refresh and retry.",
        },
      };
    }
    if (draft?.staticChecksPassed !== true || draft.reviewVerdict === "fail" || !draft.slug?.trim() || !draft.content?.trim()) {
      return { ok: false, error: { conflict: false, text: zh ? "该 Skill 草案未通过静态安全校验或内容不完整，已阻断安装。" : "Skill draft failed static safety checks or is incomplete; blocked." } };
    }
    const cwd = projectDir ?? draft.projectCwd;
    return {
      ok: true,
      input: {
        runId: cleanRunId,
        proposalId: cleanId,
        expectedSha256: expectedSha256.toLowerCase(),
        ...(draft.targetLayer ? { targetLayer: draft.targetLayer } : {}),
        ...(cwd ? { projectCwd: cwd } : {}),
      },
    };
  }
  if (card.kind === "laya_regression") {
    const cases = card.layaRegression?.cases;
    if (!Array.isArray(cases) || cases.length === 0 || !cases.every(isValidLayaSample)) {
      return { ok: false, error: { conflict: false, text: zh ? "回归用例数据缺失或结构非法，已阻断提交。" : "Missing or malformed regression cases; blocked." } };
    }
    return { ok: true, input: { runId: cleanRunId, proposalId: cleanId, ...(projectDir ? { projectCwd: projectDir } : {}) } };
  }
  return { ok: false, error: { conflict: false, text: zh ? "未知的提案类型，已阻断提交。" : "Unknown proposal kind; blocked." } };
}

export function pushScheduleRunToast(
  event: ScheduleRunUpdatedEvent,
  onOpenAuditReport: (runId: string) => void,
): void {
  const rid = event.auditRunId?.trim();
  if (!rid || (event.outcome !== "passed" && event.outcome !== "failed" && event.outcome !== "skipped")) return;
  const zh = language() === "zh";
  const count = event.proposalCount ?? 0;
  const safeSummary = sanitizeScheduleSummary(event.summary);
  const title =
    event.outcome === "passed"
      ? zh ? "本周工作台进化巡检已完成" : "Weekly workbench audit completed"
      : event.outcome === "skipped"
        ? zh ? "本周工作台进化巡检已跳过（0 Token）" : "Weekly workbench audit skipped (0 tokens)"
        : zh ? "本周工作台进化巡检未完成" : "Weekly workbench audit failed";
  const fallbackDesc =
    event.outcome === "skipped"
      ? zh ? "近 7 天无新增会话，已触发空周短路" : "No new sessions this week; skipped with 0 tokens"
      : count > 0
        ? zh ? `发现 ${count} 条高杠杆改进建议` : `${count} proposals ready for review`
        : undefined;
  droneToast.push({
    id: `rsi-audit-${rid}`,
    title,
    description: safeSummary ?? fallbackDesc,
    tone: event.outcome === "passed" ? "success" : event.outcome === "skipped" ? "info" : "warn",
    durationMs: 7000,
    action: { label: zh ? "查看周报" : "View Report", onPress: () => onOpenAuditReport(rid) },
  });
}
