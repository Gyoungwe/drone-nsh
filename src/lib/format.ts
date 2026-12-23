/** Shared pure formatters and path helpers used across client, app, and screen modules. */

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Pads an integer to at least two digits with leading zeros (e.g. `5 -> "05"`). */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Formats an elapsed duration in milliseconds for dashboard metrics (`0s`, `4.2s`, `45s`, `2m 5s`, `1h 15m`).
 */
export function formatElapsedDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 60) return remSec > 0 ? `${totalMin}m ${remSec}s` : `${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
}

export interface PathBasenameOptions {
  /** Strip trailing `/` or `\` separators before extracting the final segment (default: `true`). */
  readonly stripTrailing?: boolean;
  /** Value returned when no non-empty segment remains (e.g. `"/"` or `""`): `"input"` (default) or `"empty"`. */
  readonly fallback?: "input" | "empty";
}

/**
 * Extracts the final segment (basename) from a POSIX or Windows path.
 * Default behavior strips trailing separators and falls back to the input when empty.
 */
export function pathBasename(filePath: string, options: PathBasenameOptions = {}): string {
  const { stripTrailing = true, fallback = "input" } = options;
  const cleaned = stripTrailing ? filePath.replace(/[\\/]+$/, "") : filePath;
  const slashIdx = Math.max(cleaned.lastIndexOf("/"), cleaned.lastIndexOf("\\"));
  const tail = slashIdx >= 0 ? cleaned.slice(slashIdx + 1) : cleaned;
  if (tail) return tail;
  return fallback === "empty" ? "" : filePath;
}

export interface NormalizeScopePathOptions {
  /** Fold macOS `/private/var`, `/private/tmp`, `/private/etc` aliases to `/var`, `/tmp`, `/etc`. */
  readonly foldMacPrivate?: boolean;
  /** Force lowercase output even for POSIX paths. */
  readonly caseInsensitive?: boolean;
}

const SCOPE_CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const SCOPE_WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const SCOPE_WIN_UNC_RE = /^\\\\[^\\/]+[\\/][^\\/]+/;

/**
 * Normalizes a rooted local project/workspace path into a deterministic comparison key:
 * - Rejects empty strings, control chars, `~`/`~/...` display paths, bare/relative drives, incomplete UNC, and root-escaping `..`.
 * - Windows drive / UNC paths unify separators to `/`, resolve `.`/`..`, strip trailing `/`, and lowercase.
 * - POSIX paths collapse duplicate `/`, resolve `.`/`..`, preserve case (unless `caseInsensitive`), and optionally fold `/private/*`.
 */
export function normalizeScopePath(
  raw: string | null | undefined,
  options: NormalizeScopePathOptions = {},
): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || SCOPE_CONTROL_CHAR_RE.test(trimmed)) return "";
  if (trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\")) return "";

  const isWinDrive = SCOPE_WIN_DRIVE_RE.test(trimmed);
  const isWinUnc = SCOPE_WIN_UNC_RE.test(trimmed);
  if (trimmed.startsWith("\\") && !isWinUnc) return "";

  let root = "";
  let rest = "";
  let foldCase = Boolean(options.caseInsensitive);

  if (isWinUnc) {
    const m = /^(\/\/[^/]+\/[^/]+)(\/.*)?$/.exec(trimmed.replace(/\\/g, "/"));
    if (!m) return "";
    root = m[1]!.toLowerCase();
    rest = m[2] ?? "";
    foldCase = true;
  } else if (isWinDrive) {
    const m = /^([A-Za-z]:)(\/.*)?$/.exec(trimmed.replace(/\\/g, "/"));
    if (!m) return "";
    root = `${m[1]!.toLowerCase()}/`;
    rest = m[2] ?? "";
    foldCase = true;
  } else if (trimmed.startsWith("/")) {
    root = "/";
    rest = trimmed.slice(1);
  } else {
    return "";
  }

  const stack: string[] = [];
  for (const seg of rest.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) return "";
      stack.pop();
      continue;
    }
    stack.push(seg);
  }

  let out =
    stack.length === 0
      ? root
      : root === "/"
        ? `/${stack.join("/")}`
        : root.endsWith("/")
          ? `${root}${stack.join("/")}`
          : `${root}/${stack.join("/")}`;
  if (options.foldMacPrivate && /^\/private\/(?:var|tmp|etc)(?:\/|$)/.test(out)) {
    out = out.slice("/private".length);
  }
  return foldCase ? out.toLowerCase() : out;
}
