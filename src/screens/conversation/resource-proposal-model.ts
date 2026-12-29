import type {
  ContextualApprovalOption,
  ContextualDecisionEffect,
  PermissionRequest,
  PermissionResourceProposalContext,
} from "../../client";
import type { ResourceProposalType } from "../../client/protocol.generated";
import type { UiIconName } from "../../primitives";
import { sanitizeErrorSnippet } from "./approval-mcp";

const VALID_PROPOSAL_TYPES = new Set<ResourceProposalType>([
  "install_missing",
  "enable_existing",
  "update_upstream",
  "dedup_archive",
]);

const ALLOWED_APPROVE_EFFECTS = new Set<ContextualDecisionEffect>([
  "resource_install_global",
  "resource_install_project",
  "resource_enable_project",
  "resource_enable_global",
  "resource_update",
  "resource_dedup_archive",
  "allow_once",
]);

const UNSAFE_TARGET_RE =
  /(?:^|\/)\.\.(?:\/|$)|\\|[\x00-\x1f\x7f]|^(?:https?|file|javascript|data|git\+):|^(?:protected|symlink):|augmented-nature|[;&|`$<>]/i;
const UNTRUSTED_SECURITY_RE =
  /\b(?:blocked|failed|untrusted|rejected|denied|unsafe|malicious|high[- ]?risk)\b|拦截|未通过|不安全|高危|拒绝/i;
const UNTRUSTED_REPO_RE = /augmented-nature|javascript:|data:|[^/\s]+:[^@\s]+@/i;
const JARGON_REPLACEMENTS: readonly (readonly [RegExp, string, string])[] = [
  [/\bstdio\b/gi, "本地运行", "local runtime"],
  [/\bnsh\b/gi, "桌面端", "desktop"],
  [/\bjson-?rpc\b|\brpc\b/gi, "后台服务", "host service"],
  [/\bjsonl\b/gi, "结构化记录", "structured log"],
];

export type ProposalEyebrowKind =
  | "install_pack"
  | "sync_local_ag"
  | "enable_existing"
  | "activate_skill"
  | "update_upstream"
  | "dedup_archive"
  | "untrusted";

export interface ValidatedResourceProposal {
  readonly trusted: boolean;
  readonly failReason?: string;
  readonly proposalType?: ResourceProposalType;
  readonly eyebrowKind: ProposalEyebrowKind;
  readonly eyebrowLabel: string;
  readonly icon: UiIconName;
  readonly title: string;
  readonly reason: string;
  readonly targetId: string;
  readonly sourceLabel?: string;
  readonly license?: string;
  readonly scopeSummary?: string;
  readonly runtimeLabel?: string;
  readonly runtimeReady?: boolean;
  readonly securityLabel?: string;
  readonly diffSummary?: string;
  readonly archiveTargets: readonly string[];
}

export interface ResolvedProposalOptions {
  readonly approveOptions: readonly ContextualApprovalOption[];
  readonly dismissOption: ContextualApprovalOption;
  readonly denyOption?: ContextualApprovalOption;
}

/** Strip secrets, control chars, and internal engineering jargon from user-facing proposal text. */
export function sanitizeProposalText(raw: string | undefined, isZh: boolean, maxLen = 240): string {
  if (typeof raw !== "string") return "";
  let text = sanitizeErrorSnippet(raw).replace(/\s+/g, " ").trim();
  for (const [pattern, zhRepl, enRepl] of JARGON_REPLACEMENTS) {
    text = text.replace(pattern, isZh ? zhRepl : enRepl);
  }
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function isLocalAntigravityContext(ctx: PermissionResourceProposalContext): boolean {
  const kind = (ctx.resourceKind ?? "").toLowerCase();
  const target = (ctx.targetId ?? "").toLowerCase();
  const repo = (ctx.sourceRepo ?? "").toLowerCase();
  return (
    kind === "local_antigravity" ||
    kind === "antigravity_sync" ||
    target.startsWith("local_ag:") ||
    target.startsWith("antigravity:") ||
    repo.includes(".gemini/config/plugins") ||
    repo.includes("antigravity")
  );
}

function isSkillContext(ctx: PermissionResourceProposalContext): boolean {
  const kind = (ctx.resourceKind ?? "").toLowerCase();
  const target = (ctx.targetId ?? "").toLowerCase();
  return kind === "skill" || target.startsWith("skill:");
}

function resolveEyebrow(
  ctx: PermissionResourceProposalContext,
  proposalType: ResourceProposalType,
  isZh: boolean,
): { readonly kind: ProposalEyebrowKind; readonly label: string; readonly icon: UiIconName } {
  if (isLocalAntigravityContext(ctx)) {
    return {
      kind: "sync_local_ag",
      label: isZh ? "同步本机 Antigravity" : "Sync local Antigravity",
      icon: "refresh-cw",
    };
  }
  if (proposalType === "enable_existing") {
    if (isSkillContext(ctx)) {
      return { kind: "activate_skill", label: isZh ? "激活技能" : "Activate skill", icon: "layers" };
    }
    return { kind: "enable_existing", label: isZh ? "启用已装能力" : "Enable installed capability", icon: "check-circle" };
  }
  if (proposalType === "update_upstream") {
    return { kind: "update_upstream", label: isZh ? "升级科研资源" : "Update research resource", icon: "refresh-cw" };
  }
  if (proposalType === "dedup_archive") {
    return { kind: "dedup_archive", label: isZh ? "归档重复技能" : "Archive duplicate skills", icon: "archive" };
  }
  if (isSkillContext(ctx)) {
    return { kind: "activate_skill", label: isZh ? "激活技能" : "Install skill", icon: "layers" };
  }
  return { kind: "install_pack", label: isZh ? "安装科研包" : "Install research pack", icon: "package" };
}

/** Fail-safe validator: rejects missing context, high risk, unsafe targetId, or failed security checks. */
export function validateResourceProposal(request: PermissionRequest, isZh: boolean): ValidatedResourceProposal {
  const ctx = request.resourceProposalContext;
  const fallbackTitle = sanitizeProposalText(ctx?.title ?? request.subject ?? ctx?.targetId, isZh, 120)
    || (isZh ? "未命名资源变更" : "Unnamed resource proposal");
  const fallbackReason = sanitizeProposalText(request.intentSummary ?? ctx?.summary ?? request.notes, isZh, 220);

  const fail = (failReason: string): ValidatedResourceProposal => ({
    trusted: false,
    failReason,
    eyebrowKind: "untrusted",
    eyebrowLabel: isZh ? "受限资源提案" : "Restricted proposal",
    icon: "alert-triangle",
    title: fallbackTitle,
    reason: fallbackReason,
    targetId: sanitizeProposalText(ctx?.targetId, isZh, 80),
    archiveTargets: [],
  });

  if (request.scenario !== "resource_proposal" || !ctx) {
    return fail(isZh ? "缺少受信任的资源提案上下文，已禁用一键授权。" : "Missing trusted resource proposal context; one-click approval is disabled.");
  }
  if (request.risk !== "low" && request.risk !== "medium") {
    return fail(isZh ? "高风险或未评级变更不提供一键授权，请先拒绝并手动核查。" : "High-risk or unrated proposals cannot be approved with one click.");
  }
  const proposalType = ctx.proposalType;
  if (!proposalType || !VALID_PROPOSAL_TYPES.has(proposalType)) {
    return fail(isZh ? "未识别的资源提案类型，已启用安全回退保护。" : "Unrecognized proposal type; safe fallback is active.");
  }
  const rawTarget = (ctx.targetId ?? "").trim();
  if (!rawTarget || UNSAFE_TARGET_RE.test(rawTarget)) {
    return fail(isZh ? "目标标识未通过受控白名单校验，已禁用一键授权。" : "Target identifier failed allowlist validation; one-click approval is disabled.");
  }
  if (ctx.securityBadge && UNTRUSTED_SECURITY_RE.test(ctx.securityBadge)) {
    return fail(isZh ? "安全预检未通过，已禁用一键授权。" : "Security check did not pass; one-click approval is disabled.");
  }
  if (ctx.sourceRepo && UNTRUSTED_REPO_RE.test(ctx.sourceRepo)) {
    return fail(isZh ? "来源地址不在受信任目录内，已禁用一键授权。" : "Source repository is not trusted; one-click approval is disabled.");
  }

  const eyebrow = resolveEyebrow(ctx, proposalType, isZh);
  const archiveTargets = Array.isArray(ctx.archiveTargets)
    ? ctx.archiveTargets.map((t) => sanitizeProposalText(t, isZh, 120)).filter(Boolean)
    : [];

  return {
    trusted: true,
    proposalType,
    eyebrowKind: eyebrow.kind,
    eyebrowLabel: eyebrow.label,
    icon: eyebrow.icon,
    title: fallbackTitle,
    reason: fallbackReason || (isZh ? "助手建议为当前科研任务补齐该能力，确认后将立即生效。" : "Assistant recommends enabling this capability for the current task."),
    targetId: sanitizeProposalText(rawTarget, isZh, 100),
    sourceLabel: sanitizeProposalText(ctx.sourceRepo, isZh, 100) || undefined,
    license: sanitizeProposalText(ctx.license, isZh, 40) || undefined,
    scopeSummary: sanitizeProposalText(ctx.itemCountSummary, isZh, 120) || undefined,
    runtimeLabel: sanitizeProposalText(ctx.runtimeBadge, isZh, 80) || undefined,
    runtimeReady: ctx.runtimeReady,
    securityLabel: sanitizeProposalText(ctx.securityBadge, isZh, 60) || undefined,
    diffSummary: sanitizeProposalText(ctx.diffSummary, isZh, 240) || undefined,
    archiveTargets,
  };
}

function buildFallbackApproveOptions(
  proposalType: ResourceProposalType,
  isZh: boolean,
): readonly ContextualApprovalOption[] {
  if (proposalType === "install_missing") {
    return [
      { id: "install_global", effect: "resource_install_global", label: isZh ? "全局安装并立即生效" : "Install globally & activate", recommended: true, tone: "primary", shortcut: "1" },
      { id: "install_project", effect: "resource_install_project", label: isZh ? "仅当前项目安装" : "Current project only", tone: "default", shortcut: "2" },
    ];
  }
  if (proposalType === "enable_existing") {
    return [
      { id: "enable_project", effect: "resource_enable_project", label: isZh ? "在当前项目启用" : "Enable in current project", recommended: true, tone: "primary", shortcut: "1" },
      { id: "enable_global", effect: "resource_enable_global", label: isZh ? "全局启用" : "Enable globally", tone: "default", shortcut: "2" },
    ];
  }
  if (proposalType === "update_upstream") {
    return [{ id: "update_now", effect: "resource_update", label: isZh ? "批准并立即升级" : "Approve & update now", recommended: true, tone: "primary", shortcut: "1" }];
  }
  return [{ id: "dedup_archive", effect: "resource_dedup_archive", label: isZh ? "批准归档旧重复项" : "Archive duplicate items", recommended: true, tone: "primary", shortcut: "1" }];
}

export function resolveResourceProposalOptions(
  request: PermissionRequest,
  proposalType: ResourceProposalType | undefined,
  isZh: boolean,
): ResolvedProposalOptions {
  const raw = Array.isArray(request.options) ? request.options : [];
  const seen = new Set<string>();
  const approveOptions: ContextualApprovalOption[] = [];
  let dismissOption: ContextualApprovalOption | undefined;
  let denyOption: ContextualApprovalOption | undefined;

  for (const opt of raw) {
    if (!opt || typeof opt.id !== "string" || !opt.id.trim() || seen.has(opt.id)) continue;
    seen.add(opt.id);
    if (opt.effect === "resource_dismiss_session") {
      if (!dismissOption) dismissOption = opt;
    } else if (opt.effect === "deny") {
      if (!denyOption) denyOption = opt;
    } else if (ALLOWED_APPROVE_EFFECTS.has(opt.effect)) {
      const cleanLabel = sanitizeProposalText(opt.label, isZh, 80) || opt.label;
      const dedupLabel = opt.recommended
        ? cleanLabel.replace(/\s*(?:（推荐）|\(recommended\))$/i, "").trim() || cleanLabel
        : cleanLabel;
      approveOptions.push({
        ...opt,
        label: dedupLabel,
        description: opt.description ? sanitizeProposalText(opt.description, isZh, 140) : undefined,
      });
    }
  }

  const finalApprove =
    approveOptions.length > 0
      ? approveOptions
      : proposalType
        ? buildFallbackApproveOptions(proposalType, isZh)
        : [];
  const finalDismiss: ContextualApprovalOption = dismissOption ?? {
    id: "dismiss",
    effect: "resource_dismiss_session",
    label: isZh ? "本会话不再提醒" : "Mute for session",
    tone: "destructive",
    shortcut: "Esc",
  };

  return { approveOptions: finalApprove, dismissOption: finalDismiss, denyOption };
}
