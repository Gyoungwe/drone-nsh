import type { UpdateCheckResult } from "../../client";
import { extractErrorMessage } from "./helpers";
import { formatUpdateVersion } from "./UpdateChannelToggle";

export const OFFICIAL_RELEASE_PREFIX = "https://github.com/Gyoungwe/Drone/releases/";

interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

function parseCoreSemver(raw: string | null | undefined): ParsedSemver | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^v/i, "").split(/[+-]/)[0] ?? "";
  const parts = cleaned.split(".");
  if (parts.length !== 3) return null;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number.parseInt(p, 10) : Number.NaN));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return { major: nums[0]!, minor: nums[1]!, patch: nums[2]! };
}

export function compareSemver(a: string | null | undefined, b: string | null | undefined): number | null {
  const pa = parseCoreSemver(a);
  const pb = parseCoreSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

/**
 * Strictly allows only official Drone GitHub release HTTPS URLs.
 * Rejects redirects, credentials, non-HTTPS schemes, traversal, and other hosts/repos.
 */
export function validateOfficialReleaseUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /\s/u.test(trimmed) || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;
  if (trimmed.includes("\\") || trimmed.includes("..")) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (parsed.hostname.toLowerCase() !== "github.com") return null;
  if (/%2e|%2f|%5c/i.test(parsed.pathname)) return null;
  if (!parsed.pathname.startsWith("/Gyoungwe/Drone/releases/")) return null;
  if (!parsed.href.startsWith(OFFICIAL_RELEASE_PREFIX)) return null;
  return parsed.href;
}

/**
 * Determines whether the user must perform a full client (cold-shell) upgrade
 * before signed hot updates can be enabled.
 */
export function isShellUpgradeRequired(
  result: UpdateCheckResult | null,
  shellVersion?: string | null,
): boolean {
  if (!result) return false;
  if (result.shellUpgradeRequired === true) return true;
  if (!result.minShellVersion || result.hotUpdateAvailable || result.verified === false) return false;
  const cmp = compareSemver(shellVersion, result.minShellVersion);
  if (cmp !== null && cmp < 0) return true;
  return result.updateAvailable;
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
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = raw.trim();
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
