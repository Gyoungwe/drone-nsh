import { batch, signal, type Signal } from "nsh";
import type { ProjectSpace, SessionSummary, WorkspaceEntry } from "../client";

/**
 * Focused-session → project workspace binding (Item #544, bug: right inspector "workspace files"
 * kept showing the previous project's files after switching to another project's session).
 *
 * Root causes this module removes:
 * 1. A switch never cleared the old file list, and a failed or slow `listFiles` kept the previous
 *    project's snapshot on screen ("keep last snapshot on transient errors").
 * 2. Session cwd strings that differ in form from the project cwd (trailing separators, a
 *    sub-folder of the project) never resolved to the owning project.
 * 3. Focusing a session docked side by side (or in its own window) did not move the inspector.
 *
 * Every switch bumps an epoch; only the newest request may write `workspaceFiles`.
 */

export function normalizeWorkspaceCwd(cwd: string | null | undefined): string {
  const trimmed = (cwd ?? "").trim();
  if (!trimmed || trimmed === "/" || /^[A-Za-z]:[\\/]?$/.test(trimmed)) return trimmed;
  return trimmed.replace(/[\\/]+$/, "");
}

function isInside(child: string, parent: string): boolean {
  return Boolean(parent) && (child.startsWith(`${parent}/`) || child.startsWith(`${parent}\\`));
}

/**
 * The real project folder a session belongs to: its registered project (exact or enclosing folder,
 * longest match wins), else its own cwd; sessions without any cwd keep `fallbackCwd`.
 */
export function resolveSessionProjectCwd(
  session: Pick<SessionSummary, "cwd"> | null | undefined,
  projects: readonly Pick<ProjectSpace, "cwd" | "archived">[],
  fallbackCwd: string,
): string {
  const own = normalizeWorkspaceCwd(session?.cwd);
  if (!own) return fallbackCwd;
  let best: string | null = null;
  for (const project of projects) {
    if (project.archived) continue;
    const pcwd = normalizeWorkspaceCwd(project.cwd);
    if (!pcwd) continue;
    if (pcwd === own || isInside(own, pcwd)) {
      if (best === null || pcwd.length > normalizeWorkspaceCwd(best).length) best = project.cwd;
    }
  }
  return best ?? session!.cwd;
}

/**
 * The active project folder signal: any write that moves to a different project clears the
 * workspace file list synchronously, before any read for the new folder is issued, so no writer
 * (session switch, project picker, hydration) can ever leave the previous project's files visible.
 */
export function createProjectScopedCwd(initial: string, workspaceFiles: Signal<WorkspaceEntry[]>): Signal<string> {
  const raw = signal<string>(initial);
  const set = (next: string) => {
    if (normalizeWorkspaceCwd(next) !== normalizeWorkspaceCwd(raw())) workspaceFiles.set([]);
    raw.set(next);
  };
  return Object.assign(() => raw(), { set, update: (fn: (value: string) => string) => set(fn(raw())) });
}

export interface WorkspaceFocusDeps {
  readonly activeCwd: Signal<string>;
  readonly workspaceFiles: Signal<WorkspaceEntry[]>;
  readonly listFiles: (cwd: string) => Promise<WorkspaceEntry[]>;
}

export interface WorkspaceFocusController {
  /** Switch the active project folder: clears stale files at once, then loads the new folder (latest wins). */
  readonly switchCwd: (cwd: string) => Promise<void>;
  /** Current request epoch (exposed for tests and diagnostics). */
  readonly epoch: () => number;
}

export function createWorkspaceFocus(deps: WorkspaceFocusDeps): WorkspaceFocusController {
  let epoch = 0;
  const switchCwd = (cwd: string): Promise<void> => {
    const mine = ++epoch;
    const changed = normalizeWorkspaceCwd(deps.activeCwd()) !== normalizeWorkspaceCwd(cwd);
    batch(() => {
      if (changed || deps.activeCwd() !== cwd) deps.activeCwd.set(cwd);
      if (changed) deps.workspaceFiles.set([]);
    });
    if (!cwd.trim()) {
      deps.workspaceFiles.set([]);
      return Promise.resolve();
    }
    const isLatest = () => mine === epoch && deps.activeCwd() === cwd;
    return deps.listFiles(cwd).then(
      (entries) => {
        if (isLatest()) deps.workspaceFiles.set(entries);
      },
      () => {
        if (isLatest() && changed) deps.workspaceFiles.set([]);
      },
    );
  };
  return { switchCwd, epoch: () => epoch };
}
