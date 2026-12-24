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

const INTERNAL_TRANSPORT_RE =
  /\b(?:nsh|stdio|node(?:\.js|:\w+)?)\b|pipe\s+(?:invoke|disconnected|closed|hello|request|response)|ndjson/i;
const UNSAFE_CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

export function sanitizeScheduleSummary(summary: string | undefined): string | undefined {
  if (!summary) return undefined;
  const cleaned = summary.replace(UNSAFE_CONTROL_RE, "").trim();
  if (!cleaned || INTERNAL_TRANSPORT_RE.test(cleaned)) return undefined;
  return cleaned;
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

export function buildRsiApplyPayload(
  runId: string,
  card: RsiProposalCard | undefined,
  projectDir?: string,
  zh = language() === "zh",
): { readonly ok: true; readonly input: RsiApplyProposalInput } | { readonly ok: false; readonly error: RsiProposalErrorInfo } {
  if (!card || card.status !== "pending") {
    return { ok: false, error: { conflict: true, text: zh ? "提案状态已变更，请刷新周报。" : "Proposal status changed. Refresh the report." } };
  }
  if (card.kind === "harness_patch") {
    const baseHash = card.harnessPatch?.baseHash?.trim() ?? "";
    if (!baseHash) {
      return {
        ok: false,
        error: {
          conflict: true,
          text: zh
            ? "缺少配置基线哈希（baseHash），已阻断提交以防覆盖最新修改，请刷新周报后重试。"
            : "Missing baseline hash (baseHash). Submission blocked; refresh the report and retry.",
        },
      };
    }
    if (card.regressionGate && card.regressionGate.status !== "passed") {
      return { ok: false, error: { conflict: false, text: zh ? "该补丁未通过 0 退化门禁，已阻断提交。" : "Patch did not pass the 0-regression gate; blocked." } };
    }
    const cwd = projectDir ?? card.harnessPatch?.projectCwd;
    return { ok: true, input: { runId, proposalId: card.id, expectedSha256: baseHash, ...(cwd ? { projectCwd: cwd } : {}) } };
  }
  if (card.kind === "skill_draft") {
    const expectedSha256 = card.skillDraft?.expectedSha256?.trim() ?? "";
    if (!expectedSha256) {
      return {
        ok: false,
        error: {
          conflict: true,
          text: zh
            ? "缺少 Skill 草案校验哈希（expectedSha256），已阻断安装，请刷新周报后重试。"
            : "Missing Skill draft digest (expectedSha256). Installation blocked; refresh the report and retry.",
        },
      };
    }
    if (!card.skillDraft?.staticChecksPassed) {
      return { ok: false, error: { conflict: false, text: zh ? "该 Skill 草案未通过静态安全校验，已阻断安装。" : "Skill draft failed static safety checks; blocked." } };
    }
    const cwd = projectDir ?? card.skillDraft.projectCwd;
    return {
      ok: true,
      input: {
        runId,
        proposalId: card.id,
        expectedSha256,
        ...(card.skillDraft.targetLayer ? { targetLayer: card.skillDraft.targetLayer } : {}),
        ...(cwd ? { projectCwd: cwd } : {}),
      },
    };
  }
  if (!card.layaRegression?.cases.length) {
    return { ok: false, error: { conflict: false, text: zh ? "缺少有效的回归用例数据，已阻断提交。" : "Missing valid regression cases; blocked." } };
  }
  return { ok: true, input: { runId, proposalId: card.id, ...(projectDir ? { projectCwd: projectDir } : {}) } };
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
