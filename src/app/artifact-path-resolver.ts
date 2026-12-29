import { Clipboard } from "nsh";
import { language } from "../i18n";
import { pathBasename } from "../lib/format";
import { droneToast } from "../primitives/ToastHost";
import { isBlockedSensitivePath } from "../screens/conversation/chat-path-links";
import { matchesProjectScope } from "./job-project-scope";
import { parseSidecarOrMcpAppUrl } from "./sidecar-link";

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const POSIX_ABS_RE = /^\/(?![\\/])/;
const DOUBLE_SLASH_PREFIX_RE = /^[\\/]{2}/;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const TILDE_PATH_RE = /^~(?:[\\/]|$)/;
const EXPLICIT_HTTP_RE = /^https?:\/\//i;
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export interface ArtifactPathRoots {
  readonly sessionCwd?: string | null;
  readonly activeCwd?: string | null;
}

export interface ResolvedArtifactPath {
  readonly ok: boolean;
  readonly path: string;
  readonly candidates: readonly string[];
  readonly wasAbsolute: boolean;
  readonly reason?: string;
}

export interface WorkspaceRelativeDisplayPath {
  readonly path: string;
  readonly isRelative: boolean;
}

export type MarkdownLinkTarget =
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "sidecar"; readonly url: string }
  | { readonly kind: "local"; readonly path: string }
  | { readonly kind: "blocked"; readonly reason: string };

function hasTraversalSegment(value: string): boolean {
  return value.split(/[\\/]/).some((seg) => seg === "..");
}

function stripOuterQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith("<") && trimmed.endsWith(">"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeRootCwd(cwd: string | null | undefined): string {
  const trimmed = (cwd ?? "").trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return "";
  if (trimmed === "/" || /^[A-Za-z]:[\\/]?$/.test(trimmed)) return trimmed;
  return trimmed.replace(/[\\/]+$/, "");
}

function joinRootAndRelative(root: string, rel: string): string {
  const sep = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  const cleanRoot = root === "/" || /^[A-Za-z]:[\\/]$/.test(root) ? root.replace(/[\\/]+$/, sep) : root.replace(/[\\/]+$/, "");
  const cleanRel = rel.replace(/^(?:\.[\\/])+/, "").replace(/^[\\/]+/, "");
  if (!cleanRel) return root;
  const normalizedRel = sep === "\\" ? cleanRel.replace(/\//g, "\\") : cleanRel.replace(/\\/g, "/");
  return cleanRoot.endsWith(sep) ? `${cleanRoot}${normalizedRel}` : `${cleanRoot}${sep}${normalizedRel}`;
}

export function basenameOfPath(filePath: string): string {
  return pathBasename(filePath);
}

function hasUncPrefix(value: string): boolean {
  return DOUBLE_SLASH_PREFIX_RE.test(value);
}

/**
 * Validates that a local path is absolute (POSIX `/...`, Windows `C:\...` / `C:/...`)
 * or home-relative (`~/...`), rejecting remote UNC shares, control/bidi chars, and `..` traversal.
 */
export function isAbsoluteOrTildeLocalPath(path: string): boolean {
  if (typeof path !== "string" || !path || CONTROL_CHAR_RE.test(path)) return false;
  if (hasUncPrefix(path) || hasTraversalSegment(path)) return false;
  return (
    POSIX_ABS_RE.test(path) ||
    WINDOWS_DRIVE_RE.test(path) ||
    TILDE_PATH_RE.test(path)
  );
}

function hasUnsafeDoubleEncodedPayload(decoded: string): boolean {
  if (!/%[0-9A-Fa-f]{2}/.test(decoded)) return false;
  if (/%(?:2e|2f|5c|00|25)/i.test(decoded)) return true;
  let cur = decoded;
  for (let round = 0; round < 3; round += 1) {
    if (!/%[0-9A-Fa-f]{2}/.test(cur)) break;
    try {
      const next = decodeURIComponent(cur);
      if (
        CONTROL_CHAR_RE.test(next) ||
        hasTraversalSegment(next) ||
        hasUncPrefix(next) ||
        /^file:/i.test(next.trim()) ||
        isBlockedSensitivePath(next)
      ) {
        return true;
      }
      if (next === cur) break;
      cur = next;
    } catch {
      return true;
    }
  }
  return /%(?:2e|2f|5c|00|25)/i.test(cur);
}

/**
 * Safely unwraps local `file:///` or `file://localhost/` URIs (UTF-8 percent-decoding,
 * rejecting remote hosts, UNC/multi-slash paths, malformed encodings, control/bidi chars, and `..` traversal).
 */
export function unwrapLocalFileUri(
  rawInput: string,
): { readonly ok: true; readonly path: string; readonly wasFileUri: boolean } | { readonly ok: false; readonly reason: string } {
  if (typeof rawInput !== "string") return { ok: false, reason: "empty" };
  if (CONTROL_CHAR_RE.test(rawInput)) return { ok: false, reason: "control-char" };
  let raw = stripOuterQuotes(rawInput);
  if (!raw) return { ok: false, reason: "empty" };

  if (/^file:/i.test(raw)) {
    if (!/^file:\/\/(?:localhost)?\/(?![\\/])/i.test(raw)) {
      return { ok: false, reason: "unsafe-file-uri" };
    }
    let body = raw.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "");
    const hashOrQuery = body.search(/[?#]/);
    if (hashOrQuery >= 0) body = body.slice(0, hashOrQuery);
    try {
      body = decodeURIComponent(body);
    } catch {
      return { ok: false, reason: "malformed-percent-encoding" };
    }
    if (!body || CONTROL_CHAR_RE.test(body)) return { ok: false, reason: "control-char" };
    if (/^\/[A-Za-z]:[\\/]/.test(body)) body = body.slice(1);
    if (
      hasUncPrefix(body) ||
      hasTraversalSegment(body) ||
      hasUnsafeDoubleEncodedPayload(body) ||
      !isAbsoluteOrTildeLocalPath(body)
    ) {
      return { ok: false, reason: "path-traversal" };
    }
    return { ok: true, path: body, wasFileUri: true };
  }

  // Unescape Finder-style shell-escaped spaces/punctuation without corrupting Windows paths.
  if (raw.includes("\\") && !WINDOWS_DRIVE_RE.test(raw) && !hasUncPrefix(raw)) {
    raw = raw.replace(/\\([ ()[\]{}&'#$@!,;])/g, "$1");
  }
  if (CONTROL_CHAR_RE.test(raw)) return { ok: false, reason: "control-char" };
  return { ok: true, path: raw, wasFileUri: false };
}

/**
 * Unified local artifact path resolver:
 * - Decodes safe local `file:///` & `file://localhost/` URIs
 * - Preserves POSIX `/...`, Windows `C:\...`/`C:/...`, and `~/...` without double-prepending cwd
 * - Resolves relative paths against `sessionCwd` first and falls back to `activeCwd` only when
 *   `sessionCwd` is absent or belongs to the same enclosing/nested workspace tree (blocking cross-project reads).
 */
export function resolveReadableArtifactPath(
  rawPath: string,
  roots: ArtifactPathRoots = {},
): ResolvedArtifactPath {
  const unwrapped = unwrapLocalFileUri(rawPath);
  if (!unwrapped.ok) {
    return { ok: false, path: "", candidates: [], wasAbsolute: false, reason: unwrapped.reason };
  }
  const decoded = unwrapped.path;
  if (unwrapped.wasFileUri) {
    return { ok: true, path: decoded, candidates: [decoded], wasAbsolute: true };
  }
  if (isAbsoluteOrTildeLocalPath(decoded)) {
    return { ok: true, path: decoded, candidates: [decoded], wasAbsolute: true };
  }
  if (URI_SCHEME_RE.test(decoded) && !WINDOWS_DRIVE_RE.test(decoded)) {
    return { ok: false, path: "", candidates: [], wasAbsolute: false, reason: "unsupported-scheme" };
  }
  if (hasUncPrefix(decoded) || hasTraversalSegment(decoded)) {
    return { ok: false, path: "", candidates: [], wasAbsolute: false, reason: "path-traversal" };
  }

  const cleanRel = decoded.replace(/^(?:\.[\\/])+/, "");
  if (!cleanRel) {
    return { ok: false, path: "", candidates: [], wasAbsolute: false, reason: "empty" };
  }

  const sessionNorm = normalizeRootCwd(roots.sessionCwd);
  const activeNorm = normalizeRootCwd(roots.activeCwd);
  const orderedRoots: string[] = [];
  if (sessionNorm) {
    orderedRoots.push(sessionNorm);
    if (
      activeNorm &&
      activeNorm.replace(/\\/g, "/") !== sessionNorm.replace(/\\/g, "/") &&
      (matchesProjectScope(sessionNorm, activeNorm) || matchesProjectScope(activeNorm, sessionNorm))
    ) {
      orderedRoots.push(activeNorm);
    }
  } else if (activeNorm) {
    orderedRoots.push(activeNorm);
  }

  if (orderedRoots.length === 0) {
    return { ok: true, path: cleanRel, candidates: [cleanRel], wasAbsolute: false };
  }

  const candidates = orderedRoots.map((root) => joinRootAndRelative(root, cleanRel));
  return { ok: true, path: candidates[0]!, candidates, wasAbsolute: false };
}

/**
 * Computes a POSIX `/` workspace-relative path for copying/display.
 * Falls back to the normalized original path with `isRelative: false` when outside `workspaceCwd`.
 */
export function toWorkspaceRelativeDisplayPath(
  rawPath: string,
  workspaceCwd?: string | null,
): WorkspaceRelativeDisplayPath {
  const unwrapped = unwrapLocalFileUri(rawPath);
  const cleanPath = unwrapped.ok ? unwrapped.path : rawPath.trim();
  if (!cleanPath) return { path: "", isRelative: false };

  if (!isAbsoluteOrTildeLocalPath(cleanPath)) {
    if (hasTraversalSegment(cleanPath) || hasUncPrefix(cleanPath)) {
      return { path: cleanPath, isRelative: false };
    }
    const rel = cleanPath.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
    return { path: rel, isRelative: true };
  }

  const cleanRoot = normalizeRootCwd(workspaceCwd);
  if (!cleanRoot) return { path: cleanPath, isRelative: false };

  const posixPath = cleanPath.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  const posixRoot = cleanRoot.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  const caseInsensitive = WINDOWS_DRIVE_RE.test(posixRoot) && WINDOWS_DRIVE_RE.test(posixPath);
  const cmpPath = caseInsensitive ? posixPath.toLowerCase() : posixPath;
  const cmpRoot = caseInsensitive ? posixRoot.toLowerCase() : posixRoot;

  if (cmpPath === cmpRoot) return { path: ".", isRelative: true };
  const prefix = cmpRoot === "/" ? "/" : `${cmpRoot}/`;
  if (cmpPath.startsWith(prefix)) {
    return { path: posixPath.slice(prefix.length), isRelative: true };
  }
  return { path: cleanPath, isRelative: false };
}

/** Classifies a clicked Markdown link target as external `http(s)`, local file/relative path, or blocked. */
export function classifyMarkdownLinkTarget(rawUrl: string): MarkdownLinkTarget {
  if (typeof rawUrl !== "string" || CONTROL_CHAR_RE.test(rawUrl)) {
    return { kind: "blocked", reason: "control-char" };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("#") || hasUncPrefix(trimmed)) {
    return { kind: "blocked", reason: "unsupported-target" };
  }
  if (EXPLICIT_HTTP_RE.test(trimmed)) {
    if (/\s/u.test(trimmed)) return { kind: "blocked", reason: "whitespace-in-url" };
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !parsed.hostname || parsed.username || parsed.password) {
        return { kind: "blocked", reason: "invalid-http-url" };
      }
      return { kind: "external", url: parsed.toString() };
    } catch {
      return { kind: "blocked", reason: "invalid-http-url" };
    }
  }
  if (/^(?:sidecar|ui):\/\//i.test(trimmed)) {
    const parsedUrl = parseSidecarOrMcpAppUrl(trimmed);
    return parsedUrl
      ? { kind: "sidecar", url: parsedUrl }
      : { kind: "blocked", reason: "invalid-sidecar-url" };
  }
  if (/^file:/i.test(trimmed)) {
    const unwrapped = unwrapLocalFileUri(trimmed);
    return unwrapped.ok
      ? { kind: "local", path: unwrapped.path }
      : { kind: "blocked", reason: unwrapped.reason };
  }
  const withoutLineColon = trimmed.replace(/(\.[A-Za-z0-9]{1,12}):\d+(?::\d+)?$/, "$1");
  if (URI_SCHEME_RE.test(withoutLineColon) && !WINDOWS_DRIVE_RE.test(withoutLineColon)) {
    return { kind: "blocked", reason: "dangerous-scheme" };
  }
  const withoutFragment = withoutLineColon.split(/[?#]/, 1)[0] ?? "";
  let decoded = withoutFragment;
  if (/%[0-9A-Fa-f]{2}/.test(decoded)) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      return { kind: "blocked", reason: "malformed-percent-encoding" };
    }
  }
  if (
    !decoded ||
    decoded !== decoded.trim() ||
    CONTROL_CHAR_RE.test(decoded) ||
    hasUncPrefix(decoded) ||
    /^file:/i.test(decoded) ||
    (URI_SCHEME_RE.test(decoded) && !WINDOWS_DRIVE_RE.test(decoded)) ||
    hasTraversalSegment(decoded) ||
    hasUnsafeDoubleEncodedPayload(decoded)
  ) {
    return { kind: "blocked", reason: "invalid-local-path" };
  }
  return { kind: "local", path: decoded };
}

/** Routes a Markdown link press to external browser (`http(s)`) or right-rail local artifact preview. */
export function dispatchConversationLink(
  rawUrl: string,
  opts: {
    readonly sessionId?: string | null;
    readonly sessionCwd?: string | null;
    readonly activeCwd?: string | null;
    readonly openExternalUrl: (url: string) => void;
    readonly openLocalArtifact: (path: string, name: string, sessionId?: string | null) => void;
    readonly openSidecarLink?: (url: string) => void;
  },
): "external" | "local" | "sidecar" | "blocked" {
  const target = classifyMarkdownLinkTarget(rawUrl);
  if (target.kind === "external") {
    opts.openExternalUrl(target.url);
    return "external";
  }
  if (target.kind === "sidecar") {
    if (!opts.openSidecarLink) return "blocked";
    opts.openSidecarLink(target.url);
    return "sidecar";
  }
  if (target.kind === "local") {
    if (isBlockedSensitivePath(target.path)) return "blocked";
    const resolved = resolveReadableArtifactPath(target.path, {
      sessionCwd: opts.sessionCwd,
      activeCwd: opts.activeCwd,
    });
    if (!resolved.ok || !resolved.path || isBlockedSensitivePath(resolved.path)) return "blocked";
    opts.openLocalArtifact(resolved.path, basenameOfPath(resolved.path), opts.sessionId);
    return "local";
  }
  return "blocked";
}

/** Copies a relative (default) or absolute path to clipboard with unified `droneToast` feedback. */
export function copyArtifactPathWithToast(
  rawPath: string,
  mode: "relative" | "absolute",
  workspaceCwd?: string | null,
  zh = language() === "zh",
): string {
  const target =
    mode === "relative"
      ? toWorkspaceRelativeDisplayPath(rawPath, workspaceCwd)
      : {
          path: resolveReadableArtifactPath(rawPath, { activeCwd: workspaceCwd }).path || rawPath,
          isRelative: false,
        };
  if (!target.path) return "";
  try {
    void Clipboard.writeText(target.path);
  } catch {
    // Ignore clipboard unavailability in headless tests
  }
  if (mode === "relative") {
    droneToast.push({
      title: target.isRelative
        ? (zh ? `已复制相对路径：${target.path}` : `Copied relative path: ${target.path}`)
        : (zh ? "已复制路径（工作区外）" : "Path copied (outside workspace)"),
      description: target.isRelative ? undefined : target.path,
      tone: "success",
    });
  } else {
    droneToast.push({
      title: zh ? "已复制绝对路径" : "Absolute path copied",
      description: target.path,
      tone: "success",
    });
  }
  return target.path;
}
