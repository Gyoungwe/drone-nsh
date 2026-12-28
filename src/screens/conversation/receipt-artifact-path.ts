import { matchesProjectScope, normalizeScopePath } from "../../app/job-project-scope";

const ARTIFACT_CTRL_RE = /[\u0000-\u001f\u007f\p{Cf}]/u;
const ARTIFACT_URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ARTIFACT_WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;

/** Validate and resolve a receipt artifact path strictly within `cwd` (or enclosing `projectRoot`). */
export function resolveSafeReceiptArtifactPath(
  rawPath: string,
  cwd?: string,
  projectRoot?: string,
): string | null {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (!trimmed || ARTIFACT_CTRL_RE.test(trimmed)) return null;
  if (ARTIFACT_URI_SCHEME_RE.test(trimmed) && !ARTIFACT_WIN_DRIVE_RE.test(trimmed)) return null;
  const normCwd = normalizeScopePath(cwd);
  const normRoot = normalizeScopePath(projectRoot);
  const allowedRoot =
    normRoot && (!normCwd || matchesProjectScope(normCwd, normRoot)) ? normRoot : "";
  const isRooted =
    trimmed.startsWith("/") || ARTIFACT_WIN_DRIVE_RE.test(trimmed) || trimmed.startsWith("\\\\");
  const cleanRel = isRooted ? trimmed : trimmed.replace(/^(?:\.[\\/])+/, "");
  if (normCwd || allowedRoot) {
    const base = normCwd || allowedRoot;
    const candidate = isRooted
      ? cleanRel
      : `${base.replace(/\/+$/, "")}/${cleanRel.replace(/^\/+/, "")}`;
    const resolved = normalizeScopePath(candidate);
    if (!resolved) return null;
    if (normCwd && matchesProjectScope(resolved, normCwd)) return resolved;
    return allowedRoot && matchesProjectScope(resolved, allowedRoot) ? resolved : null;
  }
  if (isRooted || cleanRel.startsWith("~")) return null;
  const segments = cleanRel.replace(/\\/g, "/").split("/");
  if (segments.some((s) => s === "..")) return null;
  return segments.filter((s) => s && s !== ".").join("/") || null;
}
