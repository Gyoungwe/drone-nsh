import type { DomainDriftDiff } from "../../../client/protocol.generated";

const ANSI_ESCAPE_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const ANY_CONTROL_OR_SPACE_RE = /[\s\x00-\x1F\x7F]/;
const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SUBPACKAGE_SEG_RE = /^[A-Za-z0-9._-]{1,80}$/;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const URI_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const SECRET_PATTERN_RE = /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{6,}|(?:ghp|gho|ghu|ghs|ghr|sk|pk)_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{8,})\b/gi;
const KV_SECRET_RE = /\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*[^\s,;]+/gi;
const UNIX_ABS_PATH_RE = /(?:~\/|\/(?:Users|home|private|var|tmp|etc|opt|root)\/)[^\s'",;)\]]+/g;
const WIN_ABS_PATH_RE = /\b[A-Za-z]:\\[^\s'",;)\]]+/g;

export const MAX_SKILL_DOC_CHARS = 64_000;

/** Canonical URL-parser validation: strictly allows `https:` with non-empty host and no embedded credentials or control chars. */
export function parseSafeHttpsUrl(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || ANY_CONTROL_OR_SPACE_RE.test(trimmed)) return null;
  if (trimmed.startsWith("//")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname || parsed.hostname.startsWith(".")) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Validates GitHub plugin source: strictly allows `https://github.com/<owner>/<repo>[.git]` or `owner/repo` shorthand. */
export function validateGithubPluginSource(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || ANY_CONTROL_OR_SPACE_RE.test(trimmed)) return null;
  if (trimmed.startsWith("-") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("..") || trimmed.includes("\\") || trimmed.includes("@")) return null;

  if (trimmed.includes(":")) {
    const safeUrl = parseSafeHttpsUrl(trimmed);
    if (!safeUrl) return null;
    try {
      const parsed = new URL(safeUrl);
      if (parsed.hostname.toLowerCase() !== "github.com") return null;
      if (parsed.port || parsed.search || parsed.hash) return null;
      const pathMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
      if (!pathMatch) return null;
      const owner = pathMatch[1]!;
      const repo = pathMatch[2]!.replace(/\.git$/i, "");
      if (!GITHUB_OWNER_RE.test(owner) || !GITHUB_REPO_RE.test(repo) || repo.startsWith("-") || repo === "." || repo === "..") return null;
      return `https://github.com/${owner}/${repo}`;
    } catch {
      return null;
    }
  }

  const parts = trimmed.split("/");
  if (parts.length !== 2) return null;
  const [owner, rawRepo] = parts;
  const repo = rawRepo!.replace(/\.git$/i, "");
  if (!owner || !GITHUB_OWNER_RE.test(owner) || !GITHUB_REPO_RE.test(repo) || repo.startsWith("-") || repo === "." || repo === "..") {
    return null;
  }
  return `https://github.com/${owner}/${repo}`;
}

/** Validates optional relative sub-package path inside a GitHub repo (no traversal, control chars, or flags). */
export function validateSubPackagePath(raw: string | undefined | null): { readonly ok: true; readonly value?: string } | { readonly ok: false } {
  if (typeof raw !== "string") return { ok: true, value: undefined };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (trimmed.length > 256 || /[\x00-\x1F\x7F\\]/.test(trimmed)) return { ok: false };
  if (trimmed.startsWith("/") || trimmed.startsWith("-") || trimmed.endsWith("/")) return { ok: false };
  const segs = trimmed.split("/");
  for (const seg of segs) {
    if (!seg || seg === "." || seg === ".." || !SUBPACKAGE_SEG_RE.test(seg)) return { ok: false };
  }
  return { ok: true, value: segs.join("/") };
}

/** Validates a local plugin directory path: non-empty, rooted/home path, no null bytes, control chars, URI schemes, or `..` traversal. */
export function validateLocalPluginDir(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  if (/[\x00-\x1F\x7F]/.test(trimmed)) return null;
  if (trimmed.startsWith("-")) return null;
  const isWinDrive = WINDOWS_DRIVE_RE.test(trimmed);
  if (!isWinDrive && URI_SCHEME_RE.test(trimmed)) return null;
  if (!trimmed.startsWith("/") && !trimmed.startsWith("~/") && !isWinDrive) return null;
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(trimmed)) return null;
  return trimmed;
}

/** Strips ANSI/control characters, stack frames, and secrets from user-facing error text. */
export function sanitizePluginError(
  err: unknown,
  fallback: string,
  secrets: readonly (string | undefined)[] = [],
): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  let clean = raw
    .replace(ANSI_ESCAPE_RE, "")
    .replace(CONTROL_CHARS_RE, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("at ")) ?? "";
  for (const s of secrets) {
    if (s && s.length >= 4) clean = clean.split(s).join("[REDACTED]");
  }
  clean = clean
    .replace(SECRET_PATTERN_RE, "[REDACTED]")
    .replace(KV_SECRET_RE, "$1=[REDACTED]")
    .replace(UNIX_ABS_PATH_RE, "[path]")
    .replace(WIN_ABS_PATH_RE, "[path]")
    .trim();
  if (!clean) return fallback;
  return clean.length > 220 ? `${clean.slice(0, 217)}...` : clean;
}

/** Safely formats a `DomainDriftDiff` with tolerance for missing/malformed arrays and control chars. */
export function formatSafeDriftDiff(
  diff: DomainDriftDiff | null | undefined,
  labels: { readonly addedDomains: string; readonly removedDomains: string },
): string {
  if (!diff || typeof diff !== "object") return "";
  const cleanList = (arr: unknown): string[] => {
    if (!Array.isArray(arr)) return [];
    const out: string[] = [];
    for (const item of arr) {
      if (typeof item !== "string") continue;
      const clean = item.replace(ANSI_ESCAPE_RE, "").replace(CONTROL_CHARS_RE, "").replace(/\s+/g, " ").trim();
      if (clean) out.push(clean.slice(0, 128));
      if (out.length >= 16) break;
    }
    return out;
  };
  const parts: string[] = [];
  const addedDomains = cleanList(diff.addedDomains);
  const removedDomains = cleanList(diff.removedDomains);
  const addedEnvKeys = cleanList(diff.addedEnvKeys);
  const removedEnvKeys = cleanList(diff.removedEnvKeys);
  if (addedDomains.length) parts.push(`${labels.addedDomains}: ${addedDomains.join(", ")}`);
  if (removedDomains.length) parts.push(`${labels.removedDomains}: ${removedDomains.join(", ")}`);
  if (addedEnvKeys.length) parts.push(`+env: ${addedEnvKeys.join(", ")}`);
  if (removedEnvKeys.length) parts.push(`-env: ${removedEnvKeys.join(", ")}`);
  return parts.join("   ·   ");
}

/** True when a plugin preview contains the `SCIENCE_SKILLS_OFFLINE` risk code. */
export function isScienceSkillsOfflinePreview(preview: { readonly risks?: ReadonlyArray<{ readonly code?: string }> } | null | undefined): boolean {
  return Boolean(preview?.risks?.some((r) => r.code === "SCIENCE_SKILLS_OFFLINE"));
}

/** True when an RPC error carries `SCIENCE_SKILLS_OFFLINE` in its code or message. */
export function isScienceSkillsOfflineError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === "object" && "code" in err && (err as { readonly code?: unknown }).code === "SCIENCE_SKILLS_OFFLINE") {
    return true;
  }
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return msg.includes("SCIENCE_SKILLS_OFFLINE");
}

/** Sanitizes SKILL.md text for safe plain-text `<Text>` rendering: strips ANSI/control chars and caps huge documents. */
export function sanitizeSkillDocText(raw: string | null | undefined): { readonly text: string; readonly truncated: boolean } {
  if (typeof raw !== "string") return { text: "", truncated: false };
  const cleaned = raw
    .replace(ANSI_ESCAPE_RE, "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARS_RE, "");
  if (!cleaned.trim()) return { text: "", truncated: false };
  if (cleaned.length > MAX_SKILL_DOC_CHARS) {
    return { text: `${cleaned.slice(0, MAX_SKILL_DOC_CHARS)}\n\n… (truncated)`, truncated: true };
  }
  return { text: cleaned, truncated: false };
}
