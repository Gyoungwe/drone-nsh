import type { ComputeJob, ProjectSpace, SessionSummary } from "../client/types";
import { resolveSessionProjectCwd } from "./session-workspace-focus";

export type JobProjectScope = "current" | "other" | "unscoped";

export interface PartitionedJobs {
  readonly current: ComputeJob[];
  readonly other: ComputeJob[];
  readonly unscoped: ComputeJob[];
}

/**
 * Normalize a project or workspace path for cross-platform scope comparison:
 * converts backslashes, trims whitespace/trailing slashes, and lowercases for
 * case-insensitive filesystem compatibility.
 */
export function normalizeScopePath(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const slashed = trimmed.replace(/\\/g, "/");
  if (slashed === "/" || /^[A-Za-z]:\/?$/.test(slashed)) {
    return slashed.length === 2 ? `${slashed.toLowerCase()}/` : slashed.toLowerCase();
  }
  return slashed.replace(/\/+$/, "").toLowerCase();
}

/** True when `candidate` equals `projectDir` or resides strictly inside it. */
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

/**
 * Resolve the owning local project directory for a compute job:
 * 1. Explicit `job.projectDir` (preferred, distinct from remote execution `cwd`).
 * 2. Owning session's project directory via `job.sessionId`.
 * 3. `job.cwd` only when running on `hostId === "local"`.
 * 4. Otherwise `null` (`unscoped`, fail-closed).
 */
export function resolveJobProjectDir(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): string | null {
  if (job.projectDir && job.projectDir.trim()) {
    return job.projectDir.trim();
  }
  if (job.sessionId && job.sessionId.trim()) {
    const owner = sessions.find((s) => s.id === job.sessionId);
    if (owner?.cwd && owner.cwd.trim()) {
      const resolved = resolveSessionProjectCwd(owner, projects, "");
      if (resolved.trim()) return resolved.trim();
    }
  }
  if (job.hostId === "local" && job.cwd && job.cwd.trim()) {
    const resolved = resolveSessionProjectCwd({ cwd: job.cwd }, projects, "");
    if (resolved.trim()) return resolved.trim();
  }
  return null;
}

/**
 * Classify a job relative to `activeCwd`:
 * - When `activeCwd` is empty, returns `"unscoped"` so callers can decide explicitly.
 * - Jobs with no resolvable local project directory strictly classify as `"unscoped"` (fail-closed).
 */
export function classifyJobScope(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  activeCwd: string | null | undefined,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): JobProjectScope {
  const owner = resolveJobProjectDir(job, sessions, projects);
  if (!owner) return "unscoped";
  if (!normalizeScopePath(activeCwd)) return "unscoped";
  return matchesProjectScope(owner, activeCwd) ? "current" : "other";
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
 * Filter sessions belonging to `activeCwd` (including enclosing project matches).
 * When `activeCwd` is empty, returns all sessions unchanged.
 */
export function filterSessionsForProject(
  sessions: readonly SessionSummary[],
  activeCwd: string | null | undefined,
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[] = [],
): SessionSummary[] {
  if (!normalizeScopePath(activeCwd)) return [...sessions];
  return sessions.filter((s) => {
    const resolved = resolveSessionProjectCwd(s, projects, "");
    return matchesProjectScope(resolved || s.cwd, activeCwd);
  });
}

/** Resolve a human-readable owning project name for a job, or `null` if unscoped. */
export function resolveJobProjectLabel(
  job: Pick<ComputeJob, "projectDir" | "sessionId" | "hostId" | "cwd">,
  sessions: readonly Pick<SessionSummary, "id" | "cwd">[] = [],
  projects: readonly Pick<ProjectSpace, "cwd" | "name" | "archived">[] = [],
): string | null {
  const owner = resolveJobProjectDir(job, sessions, projects);
  if (!owner) return null;
  const matched = projects.find((p) => !p.archived && matchesProjectScope(owner, p.cwd));
  if (matched?.name?.trim()) return matched.name.trim();
  const tail = owner.replace(/[/\\]+$/, "").split(/[/\\]/).pop();
  return tail || owner;
}
