import type { RedundancyArchiveEntryDto, RedundancyAuditItemDto, RedundancyClassification } from "../../client";
import { sanitizePluginError } from "./plugins/plugin-security";

export function normalizeStorageUnitText(text: string): string {
  return text.replace(/\bMiB\b/g, "MB").replace(/\bKiB\b/g, "KB").replace(/\bGiB\b/g, "GB");
}

/** Extract concise leaf skill or pack directory name from an archive entry. */
export function extractArchiveEntryName(entry: RedundancyArchiveEntryDto): string {
  const fromPath = entry.originalPath.replace(/\/+$/, "").split("/").filter(Boolean).at(-1);
  if (fromPath) return fromPath;
  return entry.id.replace(/^(?:skill|pack|mcp):/i, "").split("/").filter(Boolean).at(-1) ?? entry.id;
}

/** Middle-truncate a long archive path while always keeping the trailing skill directory intact. */
export function middleTruncateSkillPath(rawPath: string, maxLen = 46): string {
  const clean = rawPath.trim();
  if (clean.length <= maxLen) return clean;
  const parts = clean.split("/").filter(Boolean);
  if (parts.length <= 2) return `…${clean.slice(-(maxLen - 1))}`;
  let tail = parts[parts.length - 1]!;
  for (let i = parts.length - 2; i >= 1; i--) {
    const candidate = `${parts[i]}/${tail}`;
    if (candidate.length + 2 > maxLen) break;
    tail = candidate;
  }
  return `…/${tail}`;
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
      return isZh ? "系统软链" : "System symlink";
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

function pathsOverlap(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/**
 * Toggle selection for an archivable redundancy item while preventing overlapping
 * parent/child directory paths (which backend `skills.archiveRedundant` rejects).
 */
export function toggleArchivableSelection(
  current: ReadonlySet<string>,
  target: RedundancyAuditItemDto,
  allArchivable: readonly RedundancyAuditItemDto[],
): Set<string> {
  const next = new Set(current);
  if (!target.archivable) return next;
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

export function formatRedundancyError(err: unknown, fallback: string): string {
  return sanitizePluginError(err, fallback);
}
