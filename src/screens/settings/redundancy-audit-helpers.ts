import type { McpReloadReceipt, RedundancyArchiveEntryDto, RedundancyAuditItemDto, RedundancyClassification } from "../../client";
import { sanitizePluginError } from "./plugins/plugin-security";

export function normalizeStorageUnitText(text: string): string {
  return text.replace(/\bMiB\b/g, "MB").replace(/\bKiB\b/g, "KB").replace(/\bGiB\b/g, "GB");
}

/** Replaces engineering jargon with natural scientific Chinese and removes redundant repeated item names. */
export function formatConciseRedundancyReason(item: RedundancyAuditItemDto, isZh: boolean): string {
  const raw = normalizeStorageUnitText(isZh ? item.reason.zh : item.reason.en).trim();
  if (!isZh) {
    return raw
      .replace(/\bsymlink\b/gi, "local link")
      .replace(/\bMCP\b/g, "tool service");
  }
  if (item.classification === "user_authored_protected") {
    const isMixedDir = item.kind === "pack" || Boolean(item.relativePath?.startsWith("research-packs/"));
    if (isMixedDir) return "含自建内容，整包受保护；仅可勾选上方确认重复的单项技能。";
    const sizeNote = item.diskSizeWarning ? "（>50 MB）" : "";
    return `用户自建资产${sizeNote}，永久受保护且不支持勾选归档。`;
  }
  if (item.classification === "system_symlink_protected") {
    return "本地链接资产，默认受保护且不参与归档。";
  }
  if (item.classification === "superseded_by_builtin" && item.authoritativeReplacement) {
    return "旧版本已被上方主版本取代，可安全移出活动目录。";
  }
  if (item.classification === "duplicate_capability" && item.authoritativeReplacement) {
    return "与上方主版本功能重叠，可安全移出活动目录。";
  }
  return raw
    .replace(/远程\s*MCP\s*/gi, "远程工具服务")
    .replace(/\s*MCP\s*/gi, "工具服务")
    .replace(/系统软链|软链/g, "本地链接")
    .replace(/未确权自建子项/g, "自建内容")
    .replace(/冗余叶条目/g, "确认重复的单项技能");
}

/** Extract concise leaf skill or pack directory name from an archive entry (POSIX + Windows safe). */
export function extractArchiveEntryName(entry: RedundancyArchiveEntryDto): string {
  const rawOrig = typeof entry.originalPath === "string" ? entry.originalPath : "";
  const fromPath = rawOrig.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).at(-1);
  if (fromPath) return fromPath;
  const rawId = typeof entry.id === "string" ? entry.id : "";
  return rawId.replace(/^(?:skill|pack|mcp):/i, "").split(/[\\/]/).filter(Boolean).at(-1) ?? rawId;
}

/** Middle-truncate a long archive path while always keeping the trailing skill directory intact. */
export function middleTruncateSkillPath(rawPath: string | undefined | null, maxLen = 46): string {
  const clean = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!clean) return "—";
  if (clean.length <= maxLen) return clean;
  const sep = clean.includes("\\") && !clean.includes("/") ? "\\" : "/";
  const parts = clean.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) return `…${clean.slice(-(maxLen - 1))}`;
  let tail = parts[parts.length - 1]!;
  for (let i = parts.length - 2; i >= 1; i--) {
    const candidate = `${parts[i]}${sep}${tail}`;
    if (candidate.length + 2 > maxLen) break;
    tail = candidate;
  }
  return `…${sep}${tail}`;
}

export function formatRedundancyBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function formatArchiveTimestamp(iso: string): string {
  if (!iso) return "";
  const cleaned = iso.replace("T", " ").replace(/\.\d+Z?$/, "").replace(/Z$/, "");
  return cleaned.slice(0, 16);
}

export function classificationLabel(cls: RedundancyClassification, isZh: boolean): string {
  switch (cls) {
    case "superseded_by_builtin":
      return isZh ? "已由新版取代" : "Superseded";
    case "duplicate_capability":
      return isZh ? "重复副本" : "Duplicate";
    case "legacy_pack_bloat":
      return isZh ? "历史包冗余" : "Legacy pack";
    case "redundant_mcp":
      return isZh ? "重叠服务" : "Overlapping service";
    case "user_authored_protected":
      return isZh ? "自建受保护" : "User protected";
    case "system_symlink_protected":
      return isZh ? "本地链接" : "Local link";
  }
}

export function classificationTone(
  cls: RedundancyClassification,
): "default" | "accent" | "primary" | "warn" | "destructive" | "info" {
  switch (cls) {
    case "superseded_by_builtin":
    case "duplicate_capability":
      return "warn";
    case "legacy_pack_bloat":
      return "default";
    case "redundant_mcp":
      return "info";
    case "user_authored_protected":
    case "system_symlink_protected":
      return "primary";
  }
}

const PROTECTED_ID_PREFIX_RE = /^(?:protected|symlink):/i;
const PATH_CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const EXTRA_ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])|\u009b[0-?]*[ -/]*[@-~]/g;
const EXTRA_CTRL_OR_BIDI_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cf}]/gu;
const EXTENDED_QUOTED_PATH_RE =
  /(['"])(?:~[\\/]|\/(?:Users|home|private|var|tmp|etc|opt|root|Volumes|mnt|Library|Applications|srv|usr|bin|sbin|lib|data)\/|[A-Za-z]:[\\/])[^'"\r\n]+\1/gu;
const EXTENDED_ABS_PATH_RE =
  /(?:~[\\/]|\/(?:Users|home|private|var|tmp|etc|opt|root|Volumes|mnt|Library|Applications|srv|usr|bin|sbin|lib|data)\/|\b[A-Za-z]:[\\/])(?:[^\\/\r\n'",;)\]:]+[\\/])*[^\s'",;)\]:]*/gu;
const OUTER_QUOTE_PUNCT_RE = /^['"`(\[\s]+|['"`)\].;:\s]+$/g;

function normalizeRelPath(p: string | undefined): string | null {
  if (typeof p !== "string") return "";
  const trimmed = p.trim();
  if (!trimmed) return "";
  if (PATH_CONTROL_RE.test(trimmed)) return null;
  if (trimmed.startsWith("/") || trimmed.startsWith("\\") || /^[A-Za-z]:/.test(trimmed)) return null;
  const rawSegs = trimmed.replace(/\\/g, "/").split("/");
  const cleanSegs: string[] = [];
  for (const seg of rawSegs) {
    if (!seg || seg === ".") continue;
    if (seg === "..") return null;
    cleanSegs.push(seg);
  }
  return cleanSegs.join("/");
}

function pathsOverlap(a: string | undefined, b: string | undefined): boolean {
  const na = normalizeRelPath(a)?.toLowerCase();
  const nb = normalizeRelPath(b)?.toLowerCase();
  if (!na || !nb) return false;
  return na === nb || na.startsWith(`${nb}/`) || nb.startsWith(`${na}/`);
}

/**
 * Blocks whole-pack or parent directory archival whenever any protected/user-authored
 * asset resides inside or matches `item.relativePath`, as well as children inside a
 * protected skill/symlink or malformed traversal paths. Only verified redundant leaf items pass.
 */
export function isBlockedByProtectedAsset(
  item: RedundancyAuditItemDto,
  protectedItems: readonly RedundancyAuditItemDto[],
): boolean {
  const itemId = typeof item.id === "string" ? item.id.trim() : "";
  if (
    item.classification === "user_authored_protected" ||
    item.classification === "system_symlink_protected" ||
    !itemId ||
    PROTECTED_ID_PREFIX_RE.test(itemId)
  ) {
    return true;
  }
  const relRaw = normalizeRelPath(item.relativePath);
  if (relRaw === null) return true;
  const rel = relRaw.toLowerCase();
  const itemName = (item.name ?? "").trim().toLowerCase();
  for (const prot of protectedItems) {
    if ((typeof prot.id === "string" ? prot.id.trim() : "") === itemId) return true;
    const pRelRaw = normalizeRelPath(prot.relativePath);
    if (pRelRaw === null) continue;
    const pRel = pRelRaw.toLowerCase();
    if (!rel || !pRel) {
      if (itemName && (prot.name ?? "").trim().toLowerCase() === itemName) return true;
      continue;
    }
    if (pRel === rel || pRel.startsWith(`${rel}/`)) return true;
    if ((prot.kind !== "pack" || item.kind === "pack") && rel.startsWith(`${pRel}/`)) return true;
  }
  return false;
}

/**
 * Toggle selection for an archivable redundancy item while preventing overlapping
 * parent/child directory paths (which backend `skills.archiveRedundant` rejects)
 * and refusing protected assets.
 */
export function toggleArchivableSelection(
  current: ReadonlySet<string>,
  target: RedundancyAuditItemDto,
  allArchivable: readonly RedundancyAuditItemDto[],
  protectedItems: readonly RedundancyAuditItemDto[] = [],
): Set<string> {
  const next = new Set(current);
  if (!target.archivable || isBlockedByProtectedAsset(target, protectedItems)) return next;
  if (next.has(target.id)) {
    next.delete(target.id);
    return next;
  }
  if (target.relativePath) {
    for (const item of allArchivable) {
      if (item.id !== target.id && next.has(item.id) && pathsOverlap(item.relativePath, target.relativePath)) {
        next.delete(item.id);
      }
    }
  }
  next.add(target.id);
  return next;
}

export function computeSelectedSavingsBytes(
  selectedIds: ReadonlySet<string>,
  allArchivable: readonly RedundancyAuditItemDto[],
): number {
  let total = 0;
  for (const item of allArchivable) {
    if (selectedIds.has(item.id)) total += item.sizeBytes;
  }
  return total;
}

function extractRawErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === "string" && rec.message.trim()) return rec.message;
    if (typeof rec.error === "string" && rec.error.trim()) return rec.error;
    if (rec.error && typeof rec.error === "object") {
      const nested = rec.error as Record<string, unknown>;
      if (typeof nested.message === "string" && nested.message.trim()) return nested.message;
      if (typeof nested.error === "string" && nested.error.trim()) return nested.error;
    }
  }
  return "";
}

export function sanitizeRedundancyText(raw: unknown): string {
  const msg = extractRawErrorMessage(raw);
  if (!msg) return "";
  const redacted = msg
    .replace(EXTRA_ANSI_RE, "")
    .replace(EXTRA_CTRL_OR_BIDI_RE, "")
    .replace(EXTENDED_QUOTED_PATH_RE, "$1[path]$1")
    .replace(EXTENDED_ABS_PATH_RE, "[path]");
  const clean = sanitizePluginError(redacted, "");
  if (!clean) return "";
  return clean
    .replace(EXTENDED_QUOTED_PATH_RE, "$1[path]$1")
    .replace(EXTENDED_ABS_PATH_RE, "[path]")
    .replace(EXTRA_CTRL_OR_BIDI_RE, "")
    .trim();
}

export function formatRedundancyError(err: unknown, fallback: string): string {
  return sanitizeRedundancyText(err) || fallback;
}

function extractErrorCode(err: unknown): string {
  if (err && typeof err === "object") {
    const rec = err as Record<string, unknown>;
    const nested = rec.error && typeof rec.error === "object" ? (rec.error as Record<string, unknown>) : null;
    for (const candidate of [rec.code, rec.errorCode, nested?.code, nested?.errorCode]) {
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim().toUpperCase();
      }
    }
  }
  const msg = extractRawErrorMessage(err);
  const match = /\b(PARTIAL_RESTORE|RESTORE_NAME_CONFLICT|RESTORE_CONFLICT)\b/i.exec(msg);
  return match?.[1]?.toUpperCase() ?? "";
}

export function isPartialRestoreError(err: unknown): boolean {
  return extractErrorCode(err) === "PARTIAL_RESTORE";
}

export function isRestoreConflictError(err: unknown): boolean {
  const code = extractErrorCode(err);
  return code === "RESTORE_NAME_CONFLICT" || code === "RESTORE_CONFLICT";
}

/** Extracts sanitized, concise conflict paths from a `RESTORE_NAME_CONFLICT` error. */
export function formatRestoreNameConflictNotice(err: unknown, isZh: boolean): string {
  const rawPaths: string[] = [];
  const rec = err && typeof err === "object" ? (err as Record<string, unknown>) : null;
  const nested = rec?.error && typeof rec.error === "object" ? (rec.error as Record<string, unknown>) : null;
  const list = Array.isArray(rec?.conflictPaths) ? rec.conflictPaths : Array.isArray(nested?.conflictPaths) ? nested.conflictPaths : null;
  if (list) {
    for (const entry of list.slice(0, 3)) {
      if (typeof entry === "string" && entry.trim()) rawPaths.push(entry.trim());
    }
  }
  if (rawPaths.length === 0) {
    const msg = extractRawErrorMessage(err);
    const m = /target already exists:\s*([^\r\n]+)/i.exec(msg);
    if (m?.[1]) {
      for (const seg of m[1].split(",").slice(0, 3)) {
        if (seg.trim()) rawPaths.push(seg.trim());
      }
    }
  }
  const safeNames = rawPaths
    .map((raw) => {
      const cleaned = raw
        .replace(EXTRA_ANSI_RE, "")
        .replace(EXTRA_CTRL_OR_BIDI_RE, "")
        .trim()
        .replace(OUTER_QUOTE_PUNCT_RE, "");
      if (!cleaned) return "";
      const leaf = cleaned
        .split(/[\\/]/)
        .map((s) => s.trim().replace(OUTER_QUOTE_PUNCT_RE, ""))
        .filter((s) => Boolean(s) && s !== "." && s !== ".." && s !== "~" && !/^[A-Za-z]:$/.test(s))
        .at(-1) ?? "";
      if (!leaf) return "";
      return sanitizeRedundancyText(leaf.slice(0, 36));
    })
    .filter((p) => Boolean(p) && p !== "—" && p !== "[path]");
  const suffix = safeNames.length > 0
    ? (isZh ? `（冲突项：${safeNames.join("、")}）` : ` (conflicts: ${safeNames.join(", ")})`)
    : "";
  return isZh
    ? `目标位置存在同名技能冲突，本次还原已中止且未改动任何文件${suffix}`
    : `Restore aborted due to same-name skill conflict; no files were modified${suffix}`;
}

/** Extracts an honest reload error string from redundancy archive/restore RPC results. */
export function extractRedundancyReloadError(res: {
  readonly reloadError?: string;
  readonly reloadReceipt?: McpReloadReceipt;
} | null | undefined): string | undefined {
  if (!res || typeof res !== "object") return undefined;
  const direct = typeof res.reloadError === "string" ? res.reloadError.trim() : "";
  if (direct) return sanitizeRedundancyText(direct) || "reload failed";
  const failed = res.reloadReceipt?.failed;
  if (Array.isArray(failed) && failed.length > 0) {
    const parts: string[] = [];
    for (const f of failed.slice(0, 3)) {
      if (!f || typeof f !== "object") continue;
      const sid = typeof f.sessionId === "string" ? f.sessionId.trim() : "";
      const err = typeof f.error === "string" ? f.error.trim() : "";
      if (sid && err) parts.push(`${sid}: ${err}`);
      else if (err || sid) parts.push(err || sid);
    }
    const raw = parts.join("; ");
    if (raw) return sanitizeRedundancyText(raw) || "reload failed";
  }
  return undefined;
}

/** Formats an honest suffix when archiving or restoring succeeded on disk but session hot-reload failed. */
export function formatRedundancyReloadSuffix(reloadError: string | undefined, isZh: boolean): string {
  const clean = sanitizeRedundancyText(reloadError);
  if (!clean) return "";
  return isZh ? `（但会话热重载未完成：${clean}）` : ` (session hot-reload failed: ${clean})`;
}

/**
 * Formats an honest `PARTIAL_RESTORE` notice (cross-device restore succeeded on target
 * while original archive cleanup failed). Never mislabels it as a name conflict.
 */
export function formatPartialRestoreNotice(
  restoredCount: number,
  remainingCount: number,
  reloadError: string | undefined,
  isZh: boolean,
  cleanupError?: string,
): string {
  const safeRestored = Number.isFinite(restoredCount) && restoredCount > 0 ? Math.floor(restoredCount) : 0;
  const safeRemaining = Number.isFinite(remainingCount) && remainingCount > 0 ? Math.floor(remainingCount) : 0;
  const cleanErr = sanitizeRedundancyText(cleanupError);
  const cleanupSuffix = cleanErr
    ? (isZh ? `（清理详情：${cleanErr}）` : ` (cleanup detail: ${cleanErr})`)
    : "";
  const reloadSuffix = formatRedundancyReloadSuffix(reloadError, isZh);
  const remainingNote = safeRemaining > 0
    ? (isZh ? `，另有 ${safeRemaining} 项留在归档中` : `; ${safeRemaining} item(s) remain archived`)
    : "";
  if (safeRestored > 0) {
    return isZh
      ? `已还原 ${safeRestored} 项并尝试重载，但原归档目录清理未完成（已保留记录，可稍后清理${remainingNote}）${cleanupSuffix}${reloadSuffix}`
      : `Restored ${safeRestored} item(s) and attempted reload, but archive cleanup did not finish (record kept for later cleanup${remainingNote})${cleanupSuffix}${reloadSuffix}`;
  }
  return isZh
    ? `部分技能已还原，但原归档目录清理未完成（已保留记录，请重新扫描核对${remainingNote}）${cleanupSuffix}${reloadSuffix}`
    : `Restore partially completed, but archive cleanup did not finish (record kept; rescan to verify${remainingNote})${cleanupSuffix}${reloadSuffix}`;
}
