import type { ProjectRunBatch, ProjectSpace, SessionSummary } from "../../client";
import { actionError } from "../../i18n/feedback";
import { palette, resolveProjectEntityColor } from "../../theme";

/** Tightened left project list width on wide screens (replaces 280px). */
export const PROJECT_LIST_WIDTH = 236;

/** Minimum center stage width required to show dual-pane project list + detail. */
export const PROJECT_WIDE_STAGE_MIN = 720;

/** Default root directory displayed for newly created projects. */
export const DEFAULT_PROJECTS_ROOT_DISPLAY = "~/Documents/Drone/Projects";

const WINDOWS_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

/**
 * Sanitize a project name into a safe cross-platform single folder segment.
 * Preserves CJK, Latin letters, and digits; strips control chars and forbidden path chars;
 * trims leading/trailing dots, whitespace, and hyphens; collapses consecutive spaces/hyphens;
 * caps length at 80 characters; returns "" for empty, ".", "..", or Windows reserved names.
 */
export function sanitizeProjectFolderSegment(name: string): string {
  let cleaned = name
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[/\\:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "-")
    .replace(/^[\s.-]+|[\s.-]+$/g, "");
  if (cleaned.length > 80) {
    cleaned = cleaned.slice(0, 80).replace(/^[\s.-]+|[\s.-]+$/g, "");
  }
  if (!cleaned || cleaned === "." || cleaned === ".." || WINDOWS_RESERVED_DEVICE_RE.test(cleaned)) {
    return "";
  }
  return cleaned;
}

/** Build the default project working directory under ~/Documents/Drone/Projects/<segment>. */
export function buildDefaultProjectCwd(name: string): string {
  if (!name.trim()) return "";
  const segment = sanitizeProjectFolderSegment(name) || "project";
  return `${DEFAULT_PROJECTS_ROOT_DISPLAY}/${segment}`;
}

export function validateWorkspacePath(
  raw: string,
): { ok: true; normalized: string } | { ok: false; reason: "empty" | "invalid" } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (
    trimmed.includes("\0") ||
    !/^(?:~?[\\/]|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(trimmed) ||
    trimmed.split(/[\\/]/).includes("..")
  ) {
    return { ok: false, reason: "invalid" };
  }
  const normalized =
    trimmed === "/" || /^[A-Za-z]:[\\/]$/.test(trimmed)
      ? trimmed
      : trimmed.replace(/[\\/]+$/, "");
  return { ok: true, normalized };
}

/** Extract a workspace-relative subpath from a POSIX or Windows absolute/relative entry path. */
export function toWorkspaceRelativeSubPath(cwd: string, subPath: string): string {
  const cleanCwd = cwd.trim().replace(/[\\/]+$/, "");
  const rawSub = subPath.trim();
  if (!cleanCwd || !rawSub) return "";
  if (rawSub === cleanCwd) return "";
  if (rawSub.startsWith(`${cleanCwd}/`) || rawSub.startsWith(`${cleanCwd}\\`)) {
    return rawSub.slice(cleanCwd.length + 1).replace(/^[\\/]+/, "");
  }
  return rawSub.replace(/^[\\/]+/, "");
}

/** Join a workspace root and an entry path safely across POSIX, Windows drive, and UNC paths. */
export function resolveWorkspaceFilePath(cwd: string, entryPath: string): string {
  const raw = entryPath.trim();
  if (!raw) return cwd;
  if (/^(?:\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(raw) || !cwd.trim()) {
    return raw;
  }
  const cleanCwd = cwd.trim().replace(/[\\/]+$/, "");
  const sep = cleanCwd.includes("\\") && !cleanCwd.includes("/") ? "\\" : "/";
  const cleanRel = raw.replace(/^\.[\\/]/, "").replace(/^[\\/]+/, "");
  return cleanRel ? `${cleanCwd}${sep}${cleanRel}` : cleanCwd;
}

/** Count active (non-archived) sessions belonging to a project's working directory. */
export function activeSessionCountForProject(
  project: ProjectSpace,
  sessions: readonly SessionSummary[],
): number {
  return sessions.filter((s) => !s.archived && s.cwd === project.cwd).length;
}

/** Deterministic low-glare botanical/mineral swatch color for a project entity (shared with Sidebar). */
export function projectEntityColor(
  projectOrKey: Pick<ProjectSpace, "cwd" | "id" | "name"> | string,
): string {
  const key =
    typeof projectOrKey === "string"
      ? projectOrKey
      : projectOrKey.cwd?.trim() || projectOrKey.id || projectOrKey.name;
  return resolveProjectEntityColor(key);
}

export function batchDotColor(status: ProjectRunBatch["status"]): string {
  const p = palette();
  if (status === "running") return p.info;
  if (status === "done") return p.ok;
  return p.destructive;
}

export function batchStatusLabel(status: ProjectRunBatch["status"], zh: boolean): string {
  if (status === "running") return zh ? "运行中" : "Running";
  if (status === "done") return zh ? "已完成" : "Done";
  return zh ? "失败" : "Failed";
}

export function isUntrustedError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  if (/\bUNTRUSTED\b/i.test(msg)) return true;
  if (typeof err === "object" && "code" in err && String((err as { code?: unknown }).code) === "UNTRUSTED") {
    return true;
  }
  return false;
}

export function formatProjectSaveError(
  err: unknown,
  isZh: boolean,
  isBackgroundSave = false,
): string {
  if (isBackgroundSave && isUntrustedError(err)) {
    return isZh
      ? "请先开启受信任工作区后再保存项目背景"
      : "Enable trusted workspace before saving project context.";
  }
  return actionError(
    err,
    "项目未保存，请检查工作目录后重试。",
    "Check the project folder and try saving again.",
  );
}
