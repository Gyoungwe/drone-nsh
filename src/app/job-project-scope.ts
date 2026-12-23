import type { ComputeJob, ProjectSpace, SessionSummary } from "../client/types";
import { normalizeScopePath as normalizeScopePathBase } from "../lib/format";

export type JobProjectScope = "current" | "other" | "unscoped";

export interface PartitionedJobs {
  readonly current: ComputeJob[];
  readonly other: ComputeJob[];
  readonly unscoped: ComputeJob[];
}

/**
 * Normalize a rooted local project or workspace path into a deterministic comparison key
 * (preserves POSIX case without folding `/private/*`; folds Windows drive & UNC paths).
 */
export function normalizeScopePath(raw: string | null | undefined): string {
  return normalizeScopePathBase(raw, { foldMacPrivate: false });
}

/** Exact identity comparison for two resolved project directory keys (fail-closed on invalid paths). */
export function isSameProjectScope(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const keyA = normalizeScopePath(a);
  const keyB = normalizeScopePath(b);
  return Boolean(keyA && keyB && keyA === keyB);
}

/** Directory containment check (`candidate === dir` or `candidate` resides inside `dir/`). */
export function matchesProjectScope(
  candidate: string | null | undefined,
  projectDir: string | null | undefined,
): boolean {
  const target = normalizeScopePath(projectDir);
  const value = normalizeScopePath(candidate);
  if (!target || !value) return false;
  if (value === target) return true;
  const prefix = target.endsWith("/") ? target : `${target}/`;
  return value.startsWith(prefix);
}

/** Resolve the longest non-archived registered project enclosing `rawCwd`, else `rawCwd` trimmed. */
function resolveEnclosingProjectCwd(
  rawCwd: string,
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[],
): string {
  const trimmed = rawCwd.trim();
  if (!normalizeScopePath(trimmed)) return "";
  let best: string | null = null;
  let bestLen = -1;
  for (const project of projects) {
    if (project.archived) continue;
    const norm = normalizeScopePath(project.cwd);
    if (!norm) continue;
    if (matchesProjectScope(trimmed, project.cwd) && norm.length > bestLen) {
      best = project.cwd.trim();
      bestLen = norm.length;
    }
  }
  return best ?? trimmed;
}

/**
 * Resolve the owning local project directory for a compute job:
 * 1. Explicit `job.projectDir` (preferred, distinct from remote execution `cwd`; never falls back).
 * 2. Owning session's project directory via `job.sessionId` (unresolved `sessionId` fails closed -> `null`).
 * 3. `job.cwd` only when running on `hostId === "local"` (and no `projectDir` / `sessionId` was present).
 * 4. Otherwise `null` (`unscoped`, fail-closed).
 */
export function resolveJobProjectDir(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): string | null {
  if (job.projectDir && job.projectDir.trim()) {
    return normalizeScopePath(job.projectDir) ? job.projectDir.trim() : null;
  }
  if (job.sessionId && job.sessionId.trim()) {
    const sid = job.sessionId.trim();
    const owner = sessions.find((s) => s.id === sid);
    if (!owner?.cwd?.trim()) return null;
    const resolved = resolveEnclosingProjectCwd(owner.cwd, projects);
    return resolved || null;
  }
  if (job.hostId === "local" && job.cwd && job.cwd.trim()) {
    const resolved = resolveEnclosingProjectCwd(job.cwd, projects);
    return resolved || null;
  }
  return null;
}

/**
 * Classify a job relative to `activeCwd` by EXACT resolved project identity:
 * - `/work/child` explicitly belongs to `/work/child`, NOT `/work`.
 * - Missing/invalid `owner` or `activeCwd` strictly classifies as `"unscoped"` (fail-closed).
 */
export function classifyJobScope(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  activeCwd: string | null | undefined,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): JobProjectScope {
  const owner = resolveJobProjectDir(job, sessions, projects);
  if (!owner || !normalizeScopePath(owner)) return "unscoped";
  if (!normalizeScopePath(activeCwd)) return "unscoped";
  return isSameProjectScope(owner, activeCwd) ? "current" : "other";
}

export function isJobInProject(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  activeCwd: string | null | undefined,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): boolean {
  return classifyJobScope(job, activeCwd, sessions, projects) === "current";
}

export function partitionJobsByProject(
  jobs: readonly ComputeJob[],
  activeCwd: string | null | undefined,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): PartitionedJobs {
  const current: ComputeJob[] = [];
  const other: ComputeJob[] = [];
  const unscoped: ComputeJob[] = [];
  for (const job of jobs) {
    const scope = classifyJobScope(job, activeCwd, sessions, projects);
    if (scope === "current") current.push(job);
    else if (scope === "other") other.push(job);
    else unscoped.push(job);
  }
  return { current, other, unscoped };
}

/** Strict fail-closed filter: returns only jobs explicitly owned by `activeCwd`. */
export function filterJobsForProject(
  jobs: readonly ComputeJob[],
  activeCwd: string | null | undefined,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): ComputeJob[] {
  if (!normalizeScopePath(activeCwd)) return [];
  return partitionJobsByProject(jobs, activeCwd, sessions, projects).current;
}

/**
 * Filter sessions belonging to `activeCwd` using resolved enclosing project identity.
 * When `activeCwd` is empty/invalid, returns `[]` on scoped views or callers decide explicitly.
 */
export function filterSessionsForProject(
  sessions: readonly SessionSummary[],
  activeCwd: string | null | undefined,
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): SessionSummary[] {
  if (!normalizeScopePath(activeCwd)) return [...sessions];
  return sessions.filter((s) => {
    const resolved = resolveEnclosingProjectCwd(s.cwd, projects);
    return Boolean(resolved && isSameProjectScope(resolved, activeCwd));
  });
}

/** Resolve a human-readable owning project name for a job, or `null` if unscoped. */
export function resolveJobProjectLabel(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "name" | "archived">[] = [],
): string | null {
  const owner = resolveJobProjectDir(job, sessions, projects);
  if (!owner || !normalizeScopePath(owner)) return null;
  const matched = projects.find((p) => !p.archived && isSameProjectScope(owner, p.cwd));
  if (matched?.name?.trim()) return matched.name.trim();
  const tail = owner.replace(/[/\\]+$/, "").split(/[/\\]/).pop();
  return tail || owner;
}
