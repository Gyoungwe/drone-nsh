import type {
  ContextualApprovalOption,
  ContextualDecisionEffect,
  PermissionRequest,
  PermissionResourceProposalContext,
} from "../../client";
import type { ResourceProposalType } from "../../client/protocol.generated";
import type { UiIconName } from "../../primitives";
import {
  extractProposalDigestSummary,
  extractProposalMetadataSummary,
  normalizeProposalLicense,
  normalizeRuntimeBadge,
  sanitizeProposalText,
} from "./proposal-reload-status";

export {
  extractProposalDigestSummary, extractProposalMetadataSummary,
  normalizeProposalLicense, normalizeRuntimeBadge, sanitizeProposalText,
};

const VALID_PROPOSAL_TYPES = new Set<ResourceProposalType>([
  "install_missing", "enable_existing", "update_upstream", "dedup_archive",
]);

const ALLOWED_APPROVE_EFFECTS_BY_TYPE: Readonly<Record<ResourceProposalType, ReadonlySet<ContextualDecisionEffect>>> = {
  install_missing: new Set(["resource_install_global", "resource_install_project"]),
  enable_existing: new Set(["resource_enable_project", "resource_enable_global"]),
  update_upstream: new Set(["resource_update"]),
  dedup_archive: new Set(["resource_dedup_archive"]),
};

const ALLOWED_ACTIONS = new Set(["other"]);
const ALLOWED_ASCII_TARGET_RE = /^[A-Za-z0-9._:/-]+$/;
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CONTROL_OR_FORMAT_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const ANSI_ESCAPE_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/;
const UNSAFE_TARGET_RE =
  /(?:https?:\/\/|git\+|ssh:\/\/|ftp:\/\/|file:\/\/|vbscript:|javascript:|data:|%|\.\.|\\|[\u0000-\u001f\u007f-\u009f\p{Cf}\s]|augmented-nature|[;&|`$<>'"!?*])/iu;
const UNTRUSTED_SECURITY_RE =
  /(?:^|[^a-z0-9])(?:blocked|failed|fail|untrusted|rejected|denied|unsafe|malicious|high[-_ ]?risk|manual[-_ ]?review|unverified|not[-_ ]?verified|bypass(?:ed)?)(?=$|[^a-z0-9])|拦截|未\s*通过|不\s*安全|高危|拒绝|未\s*验证|未\s*校验|需\s*人工\s*复核|待\s*核验/i;
const UNTRUSTED_REPO_RE =
  /augmented-nature|javascript:|data:|vbscript:|file:\/\/|http:\/\/|ssh:\/\/|ftp:\/\/|git\+|\\|^\/\/|\.\.|[\u0000-\u001f\u007f-\u009f\p{Cf}]|[^/\s]+:[^@\s]+@|^\/(?:private\/)?(?:etc|var|root|proc|sys)(?:\/|$)/iu;
const ESCALATED_OPTION_ID_RE =
  /(?:allow[-_ ]?(?:always|session|project|once)|remember|persist|^(?:always|session|once)$)/i;

function asOptString(raw: unknown): string | undefined {
  return typeof raw === "string" ? raw : undefined;
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isSafePlainRecord(raw: unknown): raw is Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.keys(raw)) {
    if (PROTOTYPE_KEYS.has(key)) return false;
  }
  return true;
}

function ownOptString(obj: Record<string, unknown>, key: string): string | undefined {
  return hasOwn(obj, key) ? asOptString(obj[key]) : undefined;
}

function isAllowedTargetForProposalType(proposalType: ResourceProposalType, targetId: string): boolean {
  if (!targetId || targetId.length > 200 || !ALLOWED_ASCII_TARGET_RE.test(targetId) || UNSAFE_TARGET_RE.test(targetId)) {
    return false;
  }
  const parts = targetId.split(/[:/]/);
  if (parts.some((p) => {
    const low = p.toLowerCase();
    return !p || p === "." || p === ".." || p.startsWith("-") || PROTOTYPE_KEYS.has(low) || low === "protected" || low === "symlink";
  })) {
    return false;
  }
  if (targetId.startsWith("skill:") && parts.some((p) => p.toLowerCase() === "credentials")) {
    return false;
  }
  if (proposalType === "install_missing") {
    return /^(?:pack:builtin:|skill:|mcp:biocontext:|local_ag:).+$/.test(targetId);
  }
  if (proposalType === "enable_existing") {
    return /^(?:pack:builtin:|mcp:biocontext:).+$/.test(targetId);
  }
  if (proposalType === "update_upstream") {
    return /^update:.+$/.test(targetId);
  }
  return /^dedup:.+$/.test(targetId);
}

function hasDisallowedRequestOptions(
  request: PermissionRequest,
  proposalType: ResourceProposalType,
): boolean {
  if (request.options === undefined) return false;
  if (!Array.isArray(request.options)) return true;
  if (request.options.length === 0) return false;
  const allowed = ALLOWED_APPROVE_EFFECTS_BY_TYPE[proposalType];
  let sawApproveCandidate = false;
  let validApproveCount = 0;
  for (const opt of request.options) {
    if (!isSafePlainRecord(opt)) return true;
    const id = ownOptString(opt, "id");
    const effect = ownOptString(opt, "effect") as ContextualDecisionEffect | undefined;
    if (!id || id !== id.trim() || CONTROL_OR_FORMAT_RE.test(id) || PROTOTYPE_KEYS.has(id.toLowerCase()) || !effect) {
      return true;
    }
    if (ESCALATED_OPTION_ID_RE.test(id)) return true;
    if (effect === "resource_dismiss_session" || effect === "deny") continue;
    sawApproveCandidate = true;
    if (!allowed.has(effect)) return true;
    validApproveCount += 1;
  }
  return sawApproveCandidate && validApproveCount === 0;
}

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
  readonly sourceOrigin?: string;
  readonly currentlyDisabledGlobally?: boolean;
  readonly license?: string;
  readonly licenseUnverified?: boolean;
  readonly metadataSummary?: string;
  readonly digestSummary?: string;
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

function isLocalAntigravityContext(ctx: PermissionResourceProposalContext): boolean {
  const kind = (asOptString(ctx.resourceKind) ?? "").toLowerCase();
  const target = (asOptString(ctx.targetId) ?? "").toLowerCase();
  const repo = (asOptString(ctx.sourceRepo) ?? "").toLowerCase();
  return (
    kind === "local_antigravity" ||
    kind === "antigravity_sync" ||
    target.startsWith("local_ag:") ||
    repo.includes(".gemini/config/plugins") ||
    repo.includes("antigravity")
  );
}

function isSkillContext(ctx: PermissionResourceProposalContext): boolean {
  const kind = (asOptString(ctx.resourceKind) ?? "").toLowerCase();
  const target = (asOptString(ctx.targetId) ?? "").toLowerCase();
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

/** Fail-safe validator: rejects missing/malformed context, high risk, unsafe targetId, escalated options, or failed security checks. */
export function validateResourceProposal(request: PermissionRequest, isZh: boolean): ValidatedResourceProposal {
  const rawCtx = request && typeof request === "object" && hasOwn(request, "resourceProposalContext")
    ? request.resourceProposalContext
    : undefined;
  const safeCtx = isSafePlainRecord(rawCtx) ? (rawCtx as Record<string, unknown>) : undefined;
  const ctx = safeCtx as PermissionResourceProposalContext | undefined;
  const fallbackTitle = sanitizeProposalText((safeCtx ? ownOptString(safeCtx, "title") : undefined) ?? asOptString(request.subject) ?? (safeCtx ? ownOptString(safeCtx, "targetId") : undefined), isZh, 120)
    || (isZh ? "未命名资源变更" : "Unnamed resource proposal");
  const fallbackReason = sanitizeProposalText(asOptString(request.intentSummary) ?? (safeCtx ? ownOptString(safeCtx, "summary") : undefined) ?? asOptString(request.notes), isZh, 220);

  const fail = (failReason: string): ValidatedResourceProposal => ({
    trusted: false,
    failReason,
    eyebrowKind: "untrusted",
    eyebrowLabel: isZh ? "受限资源提案" : "Restricted proposal",
    icon: "alert-triangle",
    title: fallbackTitle,
    reason: fallbackReason,
    targetId: sanitizeProposalText(safeCtx ? ownOptString(safeCtx, "targetId") : undefined, isZh, 80),
    archiveTargets: [],
  });

  if (!isSafePlainRecord(request) || request.scenario !== "resource_proposal" || !safeCtx || !ctx) {
    return fail(isZh ? "缺少受信任的资源提案上下文，已禁用一键授权。" : "Missing trusted resource proposal context; one-click approval is disabled.");
  }
  const rawAction = ownOptString(request, "action");
  if (!rawAction || !ALLOWED_ACTIONS.has(rawAction)) {
    return fail(isZh ? "请求操作类型与资源提案不匹配，已禁用一键授权。" : "Request action does not match a safe resource proposal.");
  }
  if (request.risk !== "low" && request.risk !== "medium") {
    return fail(isZh ? "高风险或未评级变更不提供一键授权，请先拒绝并手动核查。" : "High-risk or unrated proposals cannot be approved with one click.");
  }
  const proposalType = ownOptString(safeCtx, "proposalType") as ResourceProposalType | undefined;
  if (!proposalType || !VALID_PROPOSAL_TYPES.has(proposalType)) {
    return fail(isZh ? "未识别的资源提案类型，已启用安全回退保护。" : "Unrecognized proposal type; safe fallback is active.");
  }
  const rawTarget = ownOptString(safeCtx, "targetId") ?? "";
  if (!isAllowedTargetForProposalType(proposalType, rawTarget)) {
    return fail(isZh ? "目标标识未通过受控白名单校验，已禁用一键授权。" : "Target identifier failed allowlist validation; one-click approval is disabled.");
  }
  const rawSecurity = ownOptString(safeCtx, "securityBadge");
  if (
    !rawSecurity ||
    !rawSecurity.trim() ||
    CONTROL_OR_FORMAT_RE.test(rawSecurity) ||
    ANSI_ESCAPE_RE.test(rawSecurity) ||
    UNTRUSTED_SECURITY_RE.test(rawSecurity)
  ) {
    return fail(isZh ? "缺少有效安全预检凭证或预检未通过，已禁用一键授权。" : "Missing or failed security badge; one-click approval is disabled.");
  }
  const rawRepo = ownOptString(safeCtx, "sourceRepo");
  if (hasOwn(safeCtx, "sourceRepo") && safeCtx.sourceRepo !== undefined && (!rawRepo || !rawRepo.trim() || UNTRUSTED_REPO_RE.test(rawRepo))) {
    return fail(isZh ? "来源地址不在受信任目录内，已禁用一键授权。" : "Source repository is not trusted; one-click approval is disabled.");
  }
  if (hasOwn(safeCtx, "metadata") && safeCtx.metadata !== undefined) {
    if (!isSafePlainRecord(safeCtx.metadata) || Object.values(safeCtx.metadata).some((v) => typeof v !== "string")) {
      return fail(isZh ? "提案元数据格式异常，已禁用一键授权。" : "Malformed proposal metadata; one-click approval is disabled.");
    }
  }
  if (hasOwn(safeCtx, "archiveTargets") && safeCtx.archiveTargets !== undefined) {
    if (!Array.isArray(safeCtx.archiveTargets) || safeCtx.archiveTargets.some((t) => typeof t !== "string")) {
      return fail(isZh ? "归档目标列表格式异常，已禁用一键授权。" : "Malformed archive target list; one-click approval is disabled.");
    }
  }
  if (hasDisallowedRequestOptions(request, proposalType)) {
    return fail(isZh ? "授权选项包含越权或不匹配的动作，已禁用一键授权。" : "Approval options contain disallowed or mismatched effects.");
  }

  if (hasOwn(safeCtx, "sourceOrigin") && safeCtx.sourceOrigin !== undefined && typeof safeCtx.sourceOrigin !== "string") {
    return fail(isZh ? "提案来源标识异常，已禁用一键授权。" : "Malformed proposal sourceOrigin; one-click approval is disabled.");
  }
  const rawOrigin = ownOptString(safeCtx, "sourceOrigin");
  const eyebrow = resolveEyebrow(ctx, proposalType, isZh);
  const archiveTargets = Array.isArray(ctx.archiveTargets)
    ? ctx.archiveTargets.map((t) => sanitizeProposalText(asOptString(t), isZh, 120)).filter(Boolean)
    : [];
  const normLicense = normalizeProposalLicense(ctx.license, isZh);
  const metadataSummary = extractProposalMetadataSummary(ctx.metadata, isZh, rawOrigin);
  const digestSummary = extractProposalDigestSummary(ctx.metadata, isZh);

  return {
    trusted: true,
    proposalType,
    eyebrowKind: eyebrow.kind,
    eyebrowLabel: eyebrow.label,
    icon: eyebrow.icon,
    title: fallbackTitle,
    reason: fallbackReason || (isZh ? "助手建议为当前科研任务补齐该能力，确认后将生效。" : "Assistant recommends enabling this capability for the current task."),
    targetId: sanitizeProposalText(rawTarget, isZh, 100),
    sourceLabel: sanitizeProposalText(rawRepo, isZh, 100) || undefined,
    sourceOrigin: rawOrigin,
    currentlyDisabledGlobally: safeCtx.currentlyDisabledGlobally === true,
    license: normLicense.label,
    licenseUnverified: normLicense.unverified,
    metadataSummary,
    digestSummary,
    scopeSummary: sanitizeProposalText(asOptString(ctx.itemCountSummary), isZh, 120) || undefined,
    runtimeLabel: normalizeRuntimeBadge(asOptString(ctx.runtimeBadge), isZh),
    runtimeReady: typeof ctx.runtimeReady === "boolean" ? ctx.runtimeReady : undefined,
    securityLabel: sanitizeProposalText(rawSecurity, isZh, 60) || undefined,
    diffSummary: sanitizeProposalText(asOptString(ctx.diffSummary), isZh, 240) || undefined,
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
  const validType = proposalType && VALID_PROPOSAL_TYPES.has(proposalType) ? proposalType : undefined;
  const raw = Array.isArray(request.options) ? request.options : [];
  const allowedEffects = validType ? ALLOWED_APPROVE_EFFECTS_BY_TYPE[validType] : undefined;
  const seen = new Set<string>();
  const approveOptions: ContextualApprovalOption[] = [];
  let sawExplicitApproveCandidate = false;
  let dismissOption: ContextualApprovalOption | undefined;
  let denyOption: ContextualApprovalOption | undefined;

  for (const opt of raw) {
    if (!isSafePlainRecord(opt)) continue;
    const id = ownOptString(opt, "id");
    const effect = ownOptString(opt, "effect") as ContextualDecisionEffect | undefined;
    if (!id || id !== id.trim() || CONTROL_OR_FORMAT_RE.test(id) || seen.has(id) || !effect) continue;
    seen.add(id);
    const typedOpt = opt as unknown as ContextualApprovalOption;
    if (effect === "resource_dismiss_session") {
      if (!dismissOption) dismissOption = typedOpt;
    } else if (effect === "deny") {
      if (!denyOption) denyOption = typedOpt;
    } else {
      sawExplicitApproveCandidate = true;
      if (allowedEffects?.has(effect) && !ESCALATED_OPTION_ID_RE.test(id)) {
        const cleanLabel = sanitizeProposalText(ownOptString(opt, "label"), isZh, 80) || id;
        const dedupLabel = typedOpt.recommended
          ? cleanLabel.replace(/\s*(?:（推荐）|\(recommended\))$/i, "").trim() || cleanLabel
          : cleanLabel;
        approveOptions.push({
          ...typedOpt,
          label: dedupLabel,
          description: typedOpt.description ? sanitizeProposalText(ownOptString(opt, "description"), isZh, 140) : undefined,
        });
      }
    }
  }

  const finalApprove =
    approveOptions.length > 0
      ? approveOptions
      : !sawExplicitApproveCandidate && validType
        ? buildFallbackApproveOptions(validType, isZh)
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
