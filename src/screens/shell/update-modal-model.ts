import type {
  UpdateChangelogEntry,
  UpdateCheckResult,
  UpdateLifecycleStage,
  UpdateStatusSnapshot,
} from "../../client";
import { sanitizeBotDocPreviewMarkdown } from "../ops/doc-preview";
import { stripControlAndAnsiText } from "../settings/local-embed-model";
import { compareSemver, isValidForwardUpdate, resolveRunningFloorVersion } from "../settings/update-helpers";
import { formatVersionTag, resolveTargetClientVersion } from "../settings/update-summary-model";

const MAX_CHANGELOG_CHARS = 16_000;
const MAX_ENTRY_CHARS = 6_000;

export interface UpdateChangelogGroup {
  readonly key: string;
  readonly versionTag: string;
  readonly seqLabel: string | null;
  readonly dateLabel: string | null;
  readonly kindLabel: string | null;
  readonly markdown: string;
}

export function sanitizeChangelogBody(raw: string, maxChars: number): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const capped = trimmed.length > maxChars ? `${trimmed.slice(0, maxChars - 1)}…` : trimmed;
  const cleaned = stripControlAndAnsiText(capped, true).replace(/\p{Cf}/gu, "");
  return sanitizeBotDocPreviewMarkdown(cleaned).trim();
}

export function fallbackChangelogMarkdown(isZh: boolean): string {
  return isZh
    ? "### 更新说明\n- 包含稳定性改进与体验优化。"
    : "### What's New\n- Includes stability improvements and experience refinements.";
}

export function formatChangelogDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface UpdateVersionArrowModel {
  readonly text: string;
  readonly isDowngradeBlocked: boolean;
}

/**
 * Formats the Hero version transition string (`v0.43.0 → v0.45.0` or rolling `#seq`).
 * Strictly blocks backward arrows: never renders a lower target version as an upgrade.
 */
export function buildUpdateVersionArrow(
  snap: UpdateStatusSnapshot | null,
  check: UpdateCheckResult | null,
  stage: UpdateLifecycleStage,
  isRolling: boolean,
): UpdateVersionArrowModel {
  const fromRaw = resolveRunningFloorVersion(snap?.runningVersion, snap?.shellVersion, snap?.currentVersion ?? check?.currentVersion);
  const fromVer = formatVersionTag(fromRaw);
  const runSeq = snap?.runningSeq ?? 0;

  const isCold = stage === "cold-update-available";
  const targetRaw = isCold
    ? (resolveTargetClientVersion(check) ?? check?.latestVersion ?? null)
    : stage === "ready" || stage === "restarting"
      ? (snap?.stagedVersion ?? resolveTargetClientVersion(check) ?? check?.latestVersion ?? null)
      : (resolveTargetClientVersion(check) ?? check?.latestVersion ?? snap?.stagedVersion ?? null);
  const toSeq = isCold ? 0 : (snap?.stagedSeq ?? check?.latestSeq ?? 0);

  if (!targetRaw || !isValidForwardUpdate(fromRaw, runSeq, targetRaw, toSeq, isRolling)) {
    return {
      text: isRolling && runSeq > 0 ? `${fromVer} (#${runSeq})` : fromVer,
      isDowngradeBlocked: Boolean(targetRaw),
    };
  }

  const toVer = formatVersionTag(targetRaw);
  const sameVer = compareSemver(targetRaw, fromRaw) === 0;
  if (isRolling && toSeq > 0 && (!isCold || sameVer)) {
    const left = runSeq > 0 ? `${fromVer} (#${runSeq})` : fromVer;
    return { text: `${left} → ${toVer} (#${toSeq})`, isDowngradeBlocked: false };
  }
  return { text: `${fromVer} → ${toVer}`, isDowngradeBlocked: false };
}

/**
 * Computes a semantically accurate update count badge:
 * - Cold-shell multi-version jumps distinguish client releases from rolling builds.
 * - Rolling hot updates show `含 N 次推送` / `N builds`.
 */
export function buildUpdateCountBadge(
  snap: UpdateStatusSnapshot | null,
  check: UpdateCheckResult | null,
  stage: UpdateLifecycleStage,
  isRolling: boolean,
  isZh: boolean,
): string | null {
  const entries = snap?.changelogEntries ?? check?.changelogEntries;
  const list = Array.isArray(entries) ? entries : [];
  const n = list.length;

  if (stage === "cold-update-available") {
    const distinctVersions = new Set(
      list.map((e) => e.version?.trim().replace(/^v/i, "")).filter(Boolean),
    );
    if (distinctVersions.size > 1) {
      return isZh
        ? `跨 ${distinctVersions.size} 个版本`
        : `${distinctVersions.size} versions`;
    }
    if (n > 1) {
      return isZh ? `客户端更新 · 含 ${n} 项记录` : `Client Update · ${n} entries`;
    }
    return isZh ? "客户端大版本更新" : "Client Update";
  }

  if (n <= 1) return null;
  return isRolling
    ? (isZh ? `含 ${n} 次推送` : `${n} builds`)
    : (isZh ? `含 ${n} 个版本` : `${n} releases`);
}

function compareEntriesNewestFirst(a: UpdateChangelogEntry, b: UpdateChangelogEntry): number {
  const verCmp = compareSemver(b.version, a.version);
  if (verCmp !== null && verCmp !== 0) return verCmp;
  const seqDiff = (b.seq ?? 0) - (a.seq ?? 0);
  if (seqDiff !== 0) return seqDiff;
  const ta = Date.parse(a.publishedAt || "");
  const tb = Date.parse(b.publishedAt || "");
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
  return 0;
}

/** Builds newest-first grouped changelog items when structured `changelogEntries` are present. */
export function resolveGroupedChangelogEntries(
  snap: UpdateStatusSnapshot | null,
  check: UpdateCheckResult | null,
  isZh: boolean,
): readonly UpdateChangelogGroup[] {
  const rawEntries = snap?.changelogEntries ?? check?.changelogEntries;
  if (!Array.isArray(rawEntries) || rawEntries.length === 0) return [];
  const sorted = [...rawEntries].sort(compareEntriesNewestFirst);
  const groups: UpdateChangelogGroup[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const entry = sorted[i]!;
    const rawMd = isZh
      ? (entry.notesZh || entry.notesEn || "")
      : (entry.notesEn || entry.notesZh || "");
    const markdown = sanitizeChangelogBody(rawMd, MAX_ENTRY_CHARS);
    if (!markdown) continue;
    const seq = typeof entry.seq === "number" && entry.seq > 0 ? entry.seq : 0;
    const isRollingEntry = entry.isRolling === true || seq > 0;
    groups.push({
      key: `${entry.version || "v"}-${seq}-${i}`,
      versionTag: formatVersionTag(entry.version),
      seqLabel: seq > 0 ? `#${seq}` : null,
      dateLabel: formatChangelogDate(entry.publishedAt),
      kindLabel: isRollingEntry
        ? (isZh ? "滚动推送" : "Rolling")
        : (isZh ? "正式发版" : "Release"),
      markdown,
    });
  }
  return groups;
}

/** Flat Markdown fallback used when `changelogEntries` is absent or empty. */
export function resolveFlatChangelogMarkdown(
  snap: UpdateStatusSnapshot | null,
  check: UpdateCheckResult | null,
  isZh: boolean,
): string {
  const preferred = isZh
    ? (snap?.notesZh || check?.notesZh || snap?.notesEn || check?.notesEn)
    : (snap?.notesEn || check?.notesEn || snap?.notesZh || check?.notesZh);
  const raw = (preferred || snap?.changelogMarkdown || check?.changelogMarkdown || check?.releaseNotes || "").trim();
  const sanitized = sanitizeChangelogBody(raw, MAX_CHANGELOG_CHARS);
  return sanitized || fallbackChangelogMarkdown(isZh);
}
