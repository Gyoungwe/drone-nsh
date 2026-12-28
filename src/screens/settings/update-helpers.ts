import type {
  AppRestartResult,
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  UpdateCheckResult,
} from "../../client";
import { redactAuthSecrets } from "./auth-helpers";
import { extractErrorMessage } from "./helpers";
import { stripControlAndAnsiText } from "./local-embed-model";
import { formatUpdateVersion } from "./UpdateChannelToggle";

const MAX_UPDATE_DIAG_SCAN_LEN = 4096;
const EXTRA_UPDATE_SECRET_RE = /\b(?:hf_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,})\b/g;
const URL_USERINFO_RE = /(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const LOCAL_ABS_PATH_RE = /(?:\\\\\?\\[A-Za-z]:\\[^\s"'`<>|]+|[A-Za-z]:\\(?:Users|Windows|Program Files|ProgramData|AppData)[^\s"'`<>|]*|\/(?:Users|home|private\/var|var\/folders|etc|root)\/[^\s"'`<>|]*)/g;

/**
 * Strips ANSI/OSC/CSI/C0/C1/DEL/BiDi control characters, redacts credentials/tokens/URL userinfo
 * and local filesystem paths, and enforces a strict display length cap.
 */
export function sanitizeUpdateDiagnosticText(
  raw: unknown,
  maxLen = 200,
  preserveNewlines = false,
): string {
  const text = raw instanceof Error ? raw.message : typeof raw === "string" ? raw : "";
  if (!text) return "";
  const head = text.length > MAX_UPDATE_DIAG_SCAN_LEN ? text.slice(0, MAX_UPDATE_DIAG_SCAN_LEN) : text;
  let cleaned = stripControlAndAnsiText(head, preserveNewlines).replace(/\p{Cf}/gu, "");
  if (!cleaned) return "";
  cleaned = redactAuthSecrets(cleaned)
    .replace(EXTRA_UPDATE_SECRET_RE, "[REDACTED]")
    .replace(URL_USERINFO_RE, "$1[REDACTED]@")
    .replace(LOCAL_ABS_PATH_RE, "<local-path>");
  if (maxLen > 0 && cleaned.length > maxLen) {
    return `${cleaned.slice(0, Math.max(1, maxLen - 1))}…`;
  }
  return cleaned;
}

export const OFFICIAL_RELEASE_PREFIX = "https://github.com/Gyoungwe/Drone/releases/";

export interface UpdateBannerCopy {
  readonly tone: "ok" | "warn" | "err" | "info";
  readonly title: string;
  readonly detail?: string;
  readonly showDownloadFallback?: boolean;
}

interface ParsedSemver {
  readonly major: bigint;
  readonly minor: bigint;
  readonly patch: bigint;
  readonly prerelease: readonly string[];
}

const STRICT_NUM_RE = /^(?:0|[1-9]\d*)$/;
const BUILD_META_RE = /^[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*$/;

function parseSemver(raw: string | null | undefined): ParsedSemver | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^v/i, "");
  const plusIdx = trimmed.indexOf("+");
  const withoutBuild = plusIdx >= 0 ? trimmed.slice(0, plusIdx) : trimmed;
  if (plusIdx >= 0 && !BUILD_META_RE.test(trimmed.slice(plusIdx + 1))) return null;
  const dashIdx = withoutBuild.indexOf("-");
  const core = dashIdx >= 0 ? withoutBuild.slice(0, dashIdx) : withoutBuild;
  const preRaw = dashIdx >= 0 ? withoutBuild.slice(dashIdx + 1) : null;
  const parts = core.split(".");
  if (parts.length !== 3 || parts.some((p) => !STRICT_NUM_RE.test(p))) return null;
  const [major, minor, patch] = parts.map((p) => BigInt(p));
  let prerelease: string[] = [];
  if (preRaw !== null) {
    if (!preRaw) return null;
    prerelease = preRaw.split(".");
    for (const id of prerelease) {
      if (!id || !/^[0-9A-Za-z-]+$/.test(id)) return null;
      if (/^\d+$/.test(id) && !STRICT_NUM_RE.test(id)) return null;
    }
  }
  return { major: major!, minor: minor!, patch: patch!, prerelease };
}

export function compareSemver(a: string | null | undefined, b: string | null | undefined): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ia = pa.prerelease[i];
    const ib = pb.prerelease[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const na = STRICT_NUM_RE.test(ia);
    const nb = STRICT_NUM_RE.test(ib);
    if (na && nb) {
      const ba = BigInt(ia);
      const bb = BigInt(ib);
      if (ba !== bb) return ba < bb ? -1 : 1;
    } else if (na !== nb) {
      return na ? -1 : 1;
    } else if (ia !== ib) {
      return ia < ib ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Strict forward-only update guard.
 * - Rejects any target version strictly lower than the running version (never downgrade).
 * - For equal semver, permits only rolling builds with a strictly higher positive seq.
 */
export function isValidForwardUpdate(
  runningVer: string | null | undefined,
  runningSeq: number | null | undefined,
  targetVer: string | null | undefined,
  targetSeq: number | null | undefined,
  isRolling: boolean,
): boolean {
  const toVer = targetVer?.trim();
  if (!toVer) return false;
  const fromVer = runningVer?.trim();
  if (!fromVer) return compareSemver(toVer, toVer) !== null;
  const cmp = compareSemver(toVer, fromVer);
  if (cmp === null || cmp < 0) return false;
  if (cmp > 0) return true;
  const toSeq = typeof targetSeq === "number" && Number.isFinite(targetSeq) ? targetSeq : 0;
  const fromSeq = typeof runningSeq === "number" && Number.isFinite(runningSeq) ? runningSeq : 0;
  return Boolean(isRolling && toSeq > 0 && toSeq > fromSeq);
}

/** Resolves the highest known currently running version floor (shellVersion vs runningVersion vs currentVersion). */
export function resolveRunningFloorVersion(
  runningVersion: string | null | undefined,
  shellVersion: string | null | undefined,
  currentVersion: string | null | undefined,
): string | null {
  const candidates = [runningVersion, shellVersion, currentVersion]
    .map((v) => v?.trim() || null)
    .filter((v): v is string => Boolean(v));
  let best: string | null = null;
  for (const cand of candidates) {
    if (!best) {
      best = cand;
      continue;
    }
    const cmp = compareSemver(cand, best);
    if (cmp !== null && cmp > 0) best = cand;
  }
  return best;
}

const SAFE_RELEASE_PATH_SEGMENT_RE = /^[A-Za-z0-9._+-]+$/;

/**
 * Strictly allows only official Drone GitHub release HTTPS URLs.
 * Rejects redirects, query/hash params, credentials, non-HTTPS schemes,
 * control chars, backslashes, percent-encoding, traversal, and other hosts/repos.
 */
export function validateOfficialReleaseUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw) return null;
  if (/[\u0000-\u001f\u007f-\u009f\s]/u.test(raw) || !/^[\x21-\x7e]+$/.test(raw)) return null;
  if (/[\\@?#%]/.test(raw) || raw.includes("..") || raw.includes("/./") || raw.endsWith("/.")) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (parsed.search || parsed.hash) return null;
  if (parsed.hostname.toLowerCase() !== "github.com") return null;
  if (!parsed.pathname.startsWith("/Gyoungwe/Drone/releases/")) return null;
  const rest = parsed.pathname.slice("/Gyoungwe/Drone/releases/".length);
  if (rest) {
    if (rest.includes("//")) return null;
    const segments = rest.split("/");
    if (segments.some((seg) => !seg || seg === "." || seg === ".." || !SAFE_RELEASE_PATH_SEGMENT_RE.test(seg))) {
      return null;
    }
  }
  if (!parsed.href.startsWith(OFFICIAL_RELEASE_PREFIX)) return null;
  return parsed.href;
}

/**
 * True only for an official stable cold release that publishes no signed hot-update
 * manifest (B2). Never matches unverified hot-update manifests or tampered payloads
 * that carry assetBytes, latestSeq, latestCommitSha, hasUiBundle, or shell gates.
 */
export function isOfficialColdReleaseWithoutHotManifest(result: UpdateCheckResult | null): boolean {
  if (!result) return false;
  if (!result.updateAvailable || result.hotUpdateAvailable || result.verified) return false;
  if (result.shellUpgradeRequired || result.minShellVersion) return false;
  if (result.assetBytes != null || result.latestSeq != null || result.latestCommitSha || result.hasUiBundle) {
    return false;
  }
  return (
    validateOfficialReleaseUrl(result.downloadUrl) !== null ||
    validateOfficialReleaseUrl(result.releaseUrl) !== null
  );
}

/**
 * Determines whether the user must perform a full client (cold-shell) upgrade
 * before signed hot updates can be enabled.
 */
export function isShellUpgradeRequired(
  result: UpdateCheckResult | null,
  shellVersion?: string | null,
): boolean {
  if (!result || result.verified === false) return false;
  if (result.shellUpgradeRequired === true) return true;
  if (!result.minShellVersion) return false;
  const cmp = compareSemver(shellVersion, result.minShellVersion);
  return cmp !== null && cmp < 0;
}

/** Clear bilingual guidance when the current client shell is too old for hot updates. */
export function formatShellUpgradeBanner(
  result: UpdateCheckResult,
  shellVersion: string | null | undefined,
  isZh: boolean,
): { title: string; detail: string } {
  const cur = formatUpdateVersion(shellVersion ?? result.currentVersion);
  const min = result.minShellVersion ? formatUpdateVersion(result.minShellVersion) : null;
  const target = formatUpdateVersion(result.latestVersion);
  if (isZh) {
    return {
      title: min
        ? `当前版本 ${cur} 需要先升级至新版客户端（最低要求 ${min}），再启用免发版热更新`
        : `当前客户端版本 ${cur} 较旧，请先升级至新版客户端（${target}），再启用免发版热更新`,
      detail:
        result.reason?.trim() ||
        "完成客户端升级并重启后，即可继续使用一键签名热更新。",
    };
  }
  return {
    title: min
      ? `Current version ${cur} must upgrade to a newer client (requires ${min}) before enabling hot updates`
      : `Current client ${cur} is too old; please upgrade to ${target} before enabling hot updates`,
    detail:
      result.reason?.trim() ||
      "Once the client is upgraded and restarted, one-click hot updates will resume.",
  };
}

/** Maps common network, timeout, rate-limit, and verification failures to friendly copy. */
export function formatUpdateError(
  err: unknown,
  fallbackZh: string,
  fallbackEn: string,
  isZh: boolean,
): string {
  const cleaned = sanitizeUpdateDiagnosticText(err, 220);
  if (!cleaned) return isZh ? fallbackZh : fallbackEn;

  if (/rate[\s_-]*limit|x-ratelimit|\b403\b|too many requests|\b429\b/i.test(cleaned)) {
    return isZh
      ? "GitHub 接口请求过于频繁（已触发限流），请稍后再试或切换网络后重试。"
      : "GitHub API rate limit reached. Please wait a moment or try another network.";
  }
  if (/timeout|timed out|etimedout|pipe invoke timeout/i.test(cleaned)) {
    return isZh
      ? "连接更新服务超时，请确认网络稳定后重试。"
      : "Update request timed out. Please check your connection and try again.";
  }
  if (/enotfound|econnrefused|econnreset|eai_again|fetch failed|network|offline|socket hang up/i.test(cleaned)) {
    return isZh
      ? "网络连接不可用，无法连接更新服务器，请检查网络或代理设置后重试。"
      : "Network unavailable. Could not reach the update server; check your connection or proxy and retry.";
  }
  if (/ed25519|signature|sha[-_\s]?256|验签|签名/i.test(cleaned)) {
    return isZh
      ? "更新包签名或完整性校验未通过，出于安全考虑已取消操作。"
      : "Update signature or integrity verification failed; the operation was cancelled for safety.";
  }
  return extractErrorMessage(cleaned, fallbackZh, fallbackEn);
}

/** Clears stale update/hot-update flags after an upgrade succeeds. */
export function clearAppliedCheckResult(
  raw: UpdateCheckResult | null,
  activeVersion: string,
): UpdateCheckResult | null {
  if (!raw) return null;
  return {
    ...raw,
    currentVersion: activeVersion,
    updateAvailable: false,
    hotUpdateAvailable: false,
    shellUpgradeRequired: false,
    reason: undefined,
  };
}

export const HOT_UPDATE_AUTO_RESTART_DELAY_MS = 800;

export function shouldAutoRestartAfterHotUpdate(res: HotUpdateApplyResult): boolean {
  return Boolean(
    res.ok &&
      res.restartRecommended &&
      (res.status ? res.status.restartRecommended : true) &&
      !res.uiSkippedReason?.trim(),
  );
}

export function buildHotUpdateBanner(
  res: HotUpdateApplyResult,
  isZh: boolean,
  autoRestarting = false,
): UpdateBannerCopy {
  if (!res.ok) {
    return {
      tone: "err",
      title: formatUpdateError(res.reason, "签名热更新未能完成", "Signed hot update did not complete", isZh),
    };
  }
  const skippedReason = sanitizeUpdateDiagnosticText(res.uiSkippedReason, 180);
  if (skippedReason) {
    return {
      tone: "warn",
      title: isZh
        ? "后端已更新，界面包因占用暂跳过，请重启后复查"
        : "Backend updated; UI bundle was skipped while in use. Restart to retry.",
      detail: isZh
        ? `${skippedReason} · 请点击「立即重启生效」启用新核心。`
        : `${skippedReason} · Click Restart Now to activate the updated backend.`,
    };
  }
  const ver = formatUpdateVersion(res.activeVersion);
  if (autoRestarting) {
    return {
      tone: "ok",
      title: isZh
        ? `热更新已就绪（${ver}），正在自动重启生效…`
        : `Hot update ready (${ver}), restarting automatically…`,
      detail: isZh
        ? "新版本资源已验证并写入磁盘，应用即将自动重启。"
        : "The verified bundle is saved on disk. Drone will restart automatically.",
    };
  }
  return {
    tone: "ok",
    title: isZh
      ? `热更新已切换至 ${ver}`
      : `Hot update switched to ${ver}`,
    detail: res.restartRecommended
      ? isZh ? "重启应用后将完整启用新版本资源。" : "Restart the app to complete loading the updated bundle."
      : undefined,
  };
}

export function buildRestartResultBanner(res: AppRestartResult, isZh: boolean): UpdateBannerCopy {
  const message = sanitizeUpdateDiagnosticText(res.message, 200);
  const reason = sanitizeUpdateDiagnosticText(res.reason, 200);
  if (res.ok) {
    return {
      tone: "ok",
      title: isZh ? "正在重启 Drone…" : "Restarting Drone...",
      detail: message || undefined,
    };
  }
  return {
    tone: "warn",
    title:
      message ||
      (isZh
        ? "当前环境不支持自动重启，请点击「立即重启生效」重试或手动重启应用。"
        : "Automatic restart is unavailable; click Restart Now to retry or restart Drone manually."),
    detail: reason || undefined,
  };
}

export function buildHomebrewBanner(res: HomebrewUpgradeResult, isZh: boolean): UpdateBannerCopy {
  if (res.ok) {
    return {
      tone: "ok",
      title: isZh
        ? `Homebrew 升级完成（${formatUpdateVersion(res.status?.currentVersion)}）`
        : `Homebrew upgrade complete (${formatUpdateVersion(res.status?.currentVersion)})`,
    };
  }
  return {
    tone: "err",
    title: res.reason
      ? formatUpdateError(res.reason, "Homebrew 升级失败", "Homebrew upgrade failed", isZh)
      : isZh ? `Homebrew 升级失败（退出码 ${res.exitCode}）` : `Homebrew upgrade failed (exit ${res.exitCode})`,
  };
}
