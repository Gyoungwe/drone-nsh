import type { McpReloadReceipt } from "../../client";
import { sanitizeErrorSnippet } from "./approval-mcp";

const UNKNOWN_LICENSE_RE = /^(?:unknown|unspecified|unverified|none|null|undefined|n\/a|tbd|-+|—+|待核验|待确认|未知)$/i;
const SAFE_HEX_DIGEST_RE = /^(?:sha256:)?([a-f0-9]{8,64})$/i;
const JARGON_REPLACEMENTS: readonly (readonly [RegExp, string, string])[] = [
  [/\bstdio\b/gi, "本地运行", "local runtime"],
  [/\bnsh\b/gi, "桌面端", "desktop"],
  [/\bjson-?rpc\b|\brpc\b/gi, "后台服务", "host service"],
  [/\bjsonl\b/gi, "结构化记录", "structured log"],
];

function asOptStr(raw: unknown): string | undefined {
  return typeof raw === "string" ? raw : undefined;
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

/** Deduplicate repeated runtime tokens and normalize punctuation to consistent `·` separators. */
export function normalizeRuntimeBadge(raw: string | undefined, isZh: boolean): string | undefined {
  let clean = sanitizeProposalText(raw, isZh, 80);
  if (!clean) return undefined;
  if (isZh) {
    clean = clean
      .replace(/本地运行\s*隔离\s*[·,，]?\s*本地运行\s*已就绪/g, "本地隔离运行 · 已就绪")
      .replace(/本地运行\s*隔离/g, "本地隔离运行")
      .replace(/本地运行\s*[（(]已就绪[）)]/g, "本地运行 · 已就绪")
      .replace(/\b(?:uvx|uv|npx)\s*[（(]已就绪[）)]/gi, "本地运行 · 已就绪")
      .replace(/本地\s*(?:uvx|uv|npx)\s*[（(]已就绪[）)]/gi, "本地运行 · 已就绪")
      .replace(/需安装\s*(?:uvx|uv|npx)\b/gi, "需准备本地运行环境")
      .replace(/\s*·\s*/g, " · ");
  } else {
    clean = clean
      .replace(/local runtime\s+isolated\s*[·,]?\s*local runtime\s+ready/gi, "Isolated local runtime · Ready")
      .replace(/local runtime\s*\(ready\)/gi, "Local runtime · Ready")
      .replace(/\b(?:uvx|uv|npx)\s*\(ready\)/gi, "Local runtime · Ready")
      .replace(/\s*·\s*/g, " · ");
  }
  return clean.trim() || undefined;
}

/** Normalizes license honestly: missing/unknown/unspecified displays 待核验 (never defaults to MIT). */
export function normalizeProposalLicense(raw: unknown, isZh: boolean): { readonly label: string; readonly unverified: boolean } {
  const clean = sanitizeProposalText(asOptStr(raw), isZh, 40);
  if (!clean || UNKNOWN_LICENSE_RE.test(clean)) {
    return { label: isZh ? "待核验" : "Unverified", unverified: true };
  }
  return { label: clean, unverified: false };
}

/** Extracts restrained, jargon-free single-line source origin & scope metadata (no raw hash in primary row). */
export function extractProposalMetadataSummary(
  metadata: Readonly<Record<string, string>> | undefined,
  isZh: boolean,
): string | undefined {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined;
  const parts: string[] = [];
  const origin = asOptStr(metadata.sourceOrigin)?.trim().toLowerCase();
  if (origin === "bundled") parts.push(isZh ? "内置离线快照" : "Bundled snapshot");
  else if (origin === "local_ag") parts.push(isZh ? "本机快照同步" : "Local snapshot");
  else if (origin === "upstream") parts.push(isZh ? "锁定上游源" : "Pinned upstream");
  else if (origin === "local_and_bundled") parts.push(isZh ? "本机与内置快照" : "Local + bundled");

  const scope = asOptStr(metadata.scope)?.trim().toLowerCase();
  if (scope === "project") parts.push(isZh ? "作用域：当前项目" : "Scope: project");
  else if (scope === "global") parts.push(isZh ? "作用域：全部项目" : "Scope: global");
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** Extracts short verification digest for collapsible details (never exposed as raw jargon in primary row). */
export function extractProposalDigestSummary(
  metadata: Readonly<Record<string, string>> | undefined,
  isZh: boolean,
): string | undefined {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined;
  const rawDigest =
    asOptStr(metadata.effectiveConfigDigest) ??
    asOptStr(metadata.bundleSha256) ??
    asOptStr(metadata.upstreamCommit);
  const digestMatch = rawDigest ? SAFE_HEX_DIGEST_RE.exec(rawDigest.trim()) : null;
  if (!digestMatch?.[1]) return undefined;
  const shortHash = digestMatch[1].slice(0, 8).toLowerCase();
  return isZh ? `配置校验摘要：${shortHash}` : `Verification digest: ${shortHash}`;
}

export function isDeferredReloadReceipt(receipt: ResourceProposalApplyReceipt | null | undefined): boolean {
  return Boolean(
    receipt &&
      (receipt.pendingReload === true || (receipt.mcpReloadReceipt?.deferred ?? 0) > 0),
  );
}

/** Removes contradictory "立即生效 / activate" wording from option labels when reload is deferred. */
export function formatDeferredOptionLabel(label: string, isZh: boolean): string {
  if (isZh) {
    return label
      .replace(/并立即生效/g, "（任务结束后生效）")
      .replace(/并立即升级/g, "（任务结束后升级）")
      .replace(/立即生效/g, "任务结束后生效")
      .replace(/立即可用/g, "任务结束后可用");
  }
  return label
    .replace(/\s*&\s*activate\b/gi, " (applies after task)")
    .replace(/\bupdate now\b/gi, "update after task")
    .replace(/\bimmediately\b/gi, "after current task");
}

export interface ResourceProposalFailedItem {
  readonly name: string;
  readonly error: string;
}

export interface ResourceProposalApplyReceipt {
  readonly applied?: boolean;
  readonly reloaded?: boolean;
  readonly pendingReload?: boolean;
  readonly reloadError?: string;
  readonly error?: string;
  readonly message?: string;
  readonly cancelled?: boolean;
  readonly requiresRePreview?: boolean;
  readonly failedItems?: readonly ResourceProposalFailedItem[];
  readonly mcpReloadReceipt?: McpReloadReceipt;
}

export interface FormattedProposalReceipt {
  readonly tone: "ok" | "warn" | "err" | "info";
  readonly title: string;
  readonly detail?: string;
}

function formatFailedItemsList(items: readonly ResourceProposalFailedItem[] | undefined, isZh: boolean): string | undefined {
  if (!Array.isArray(items) || items.length === 0) return undefined;
  const parts: string[] = [];
  for (const item of items.slice(0, 4)) {
    if (!item || typeof item !== "object") continue;
    const name = sanitizeErrorSnippet(typeof item.name === "string" ? item.name : "").slice(0, 48);
    const err = sanitizeErrorSnippet(typeof item.error === "string" ? item.error : "").slice(0, 96);
    if (name && err) parts.push(`${name}: ${err}`);
    else if (name) parts.push(name);
    else if (err) parts.push(err);
  }
  if (parts.length === 0) return undefined;
  const extra = items.length > 4 ? (isZh ? ` 等 ${items.length} 项` : ` (+${items.length - 4} more)`) : "";
  return `${parts.join("；")}${extra}`;
}

/**
 * Formats a backend proposal/plugin apply receipt honestly:
 * - Never claims hot-reloaded when `pendingReload: true` or reload failed
 * - Explicitly surfaces `APPROVAL_BINDING_DRIFT` and `APPLY_FAILED` / `failedItems`
 */
export function formatProposalApplyReceipt(
  receipt: ResourceProposalApplyReceipt | null | undefined,
  isZh: boolean,
): FormattedProposalReceipt | null {
  if (!receipt || typeof receipt !== "object") return null;
  const code = typeof receipt.error === "string" ? receipt.error.trim().toUpperCase() : "";
  const failedDetail = formatFailedItemsList(receipt.failedItems, isZh);

  if (code === "APPROVAL_BINDING_DRIFT" || receipt.requiresRePreview === true) {
    return {
      tone: "warn",
      title: isZh ? "目标配置已变化，请重新预览后再确认" : "Target configuration changed; re-preview before confirming",
      detail: receipt.message ? sanitizeErrorSnippet(receipt.message).slice(0, 160) || undefined : undefined,
    };
  }
  if (code === "CANCELLED" || receipt.cancelled === true) {
    return {
      tone: "info",
      title: isZh ? "已取消本次变更，未修改配置" : "Change cancelled; no configuration was modified",
    };
  }
  if (receipt.applied === false || Boolean(code)) {
    const rawDetail = failedDetail ?? (receipt.message ? sanitizeErrorSnippet(receipt.message).slice(0, 160) : undefined);
    return {
      tone: "err",
      title: isZh ? "变更未能生效，请检查失败项后重试" : "Change did not take effect; review failed items and retry",
      detail: rawDetail || undefined,
    };
  }

  const mcpFailed = receipt.mcpReloadReceipt?.failed ?? [];
  const hasMcpFailures = Array.isArray(mcpFailed) && mcpFailed.length > 0;
  const reloadErrorClean = receipt.reloadError ? sanitizeErrorSnippet(receipt.reloadError).slice(0, 160) : "";
  const deferredCount = receipt.mcpReloadReceipt?.deferred ?? 0;
  const isDeferred = receipt.pendingReload === true || deferredCount > 0;
  if (failedDetail || hasMcpFailures || (!isDeferred && Boolean(reloadErrorClean))) {
    const mcpDetail = hasMcpFailures
      ? formatFailedItemsList(mcpFailed.map((f) => ({ name: f.sessionId, error: f.error })), isZh)
      : undefined;
    return {
      tone: "err",
      title: isZh ? "配置已写入，但部分项目或重载未生效" : "Configuration saved, but some items or reloads failed",
      detail: failedDetail ?? mcpDetail ?? (reloadErrorClean || undefined),
    };
  }

  if (isDeferred) {
    return {
      tone: "info",
      title: isZh ? "配置已保存，当前任务结束后自动重载生效" : "Configuration saved; will reload automatically after the current task",
      detail: reloadErrorClean || undefined,
    };
  }

  if (receipt.reloaded === true) {
    return {
      tone: "ok",
      title: isZh ? "已热重载生效" : "Hot-reloaded and active",
    };
  }

  const reloadedCount = receipt.mcpReloadReceipt?.reloaded ?? 0;
  if (reloadedCount > 0) {
    return {
      tone: "ok",
      title: isZh ? "已热重载生效" : "Hot-reloaded and active",
    };
  }

  if (receipt.applied === true) {
    return {
      tone: "info",
      title: isZh ? "配置已保存" : "Configuration saved",
    };
  }
  return null;
}

/** Converts a plugin install/update result's optional reload metadata into an honest status suffix. */
export function formatPluginSyncReloadStatus(
  result: {
    readonly reloaded?: boolean;
    readonly pendingReload?: boolean;
    readonly reloadReceipt?: McpReloadReceipt;
    readonly failedItems?: readonly ResourceProposalFailedItem[];
    readonly reloadError?: string;
  } | null | undefined,
  isZh: boolean,
): FormattedProposalReceipt {
  const formatted = formatProposalApplyReceipt(
    result
      ? {
          applied: true,
          reloaded: result.reloaded,
          pendingReload: result.pendingReload,
          reloadError: result.reloadError,
          failedItems: result.failedItems,
          mcpReloadReceipt: result.reloadReceipt,
        }
      : { applied: true },
    isZh,
  );
  return formatted ?? { tone: "info", title: isZh ? "配置已保存" : "Configuration saved" };
}
