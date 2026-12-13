import type { ProjectRunBatch, ProjectSpace, SessionSummary } from "../../client";
import { actionError } from "../../i18n/feedback";
import { palette } from "../../theme";

/** Tightened left project list width on wide screens (replaces 280px). */
export const PROJECT_LIST_WIDTH = 236;

/** Minimum center stage width required to show dual-pane project list + detail. */
export const PROJECT_WIDE_STAGE_MIN = 720;

export function validateWorkspacePath(
  raw: string,
): { ok: true; normalized: string } | { ok: false; reason: "empty" | "invalid" } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (
    trimmed.includes("\0") ||
    !/^(?:~?\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(trimmed) ||
    trimmed.split(/[\\/]/).includes("..")
  ) {
    return { ok: false, reason: "invalid" };
  }
  const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
  return { ok: true, normalized };
}

/** Count active (non-archived) sessions belonging to a project's working directory. */
export function activeSessionCountForProject(
  project: ProjectSpace,
  sessions: readonly SessionSummary[],
): number {
  return sessions.filter((s) => !s.archived && s.cwd === project.cwd).length;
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
