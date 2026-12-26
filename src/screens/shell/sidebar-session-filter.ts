import { signal } from "nsh";
import type { ProjectSpace, SessionSummary } from "../../client/types";

const STANDALONE_SLIDES_ROOT_RE = /(?:^|\/)Documents\/Drone\/Slides(?:\/|$)/i;
const WINDOWS_PATH_RE = /^(?:[A-Za-z]:[\\/]|\/\/|\\\\)/;

const standaloneSlideSessionIds = signal<ReadonlySet<string>>(new Set());

/**
 * Updates the reactive set of known standalone Slide Studio session IDs so the
 * left "Projects & Sessions" sidebar excludes them even in custom directories.
 */
export function syncStandaloneSlideSessionIds(sessionIds: Iterable<string>): void {
  const next = new Set<string>();
  for (const id of sessionIds) {
    const trimmed = id.trim();
    if (trimmed) next.add(trimmed);
  }
  standaloneSlideSessionIds.set(next);
}

export function getStandaloneSlideSessionIds(): ReadonlySet<string> {
  return standaloneSlideSessionIds();
}

/** Normalizes slashes and (for Windows paths) case so cross-platform CWD matching is consistent. */
export function canonicalizeFilterCwd(cwd: string | null | undefined): string {
  const trimmed = (cwd ?? "").trim();
  if (!trimmed) return "";
  const isWin = WINDOWS_PATH_RE.test(trimmed) || trimmed.includes("\\");
  const slashed = trimmed.replace(/\\/g, "/").replace(/\/+$/, "");
  return isWin ? slashed.toLowerCase() : slashed;
}

export function isDefaultStandaloneSlidesCwd(cwd: string | null | undefined): boolean {
  const norm = canonicalizeFilterCwd(cwd);
  return norm.length > 0 && STANDALONE_SLIDES_ROOT_RE.test(norm);
}

export function buildRegisteredProjectCwdSet(projects: readonly ProjectSpace[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const p of projects) {
    if (p.archived) continue;
    const norm = canonicalizeFilterCwd(p.cwd);
    if (norm) out.add(norm);
  }
  return out;
}

/** Excludes standalone Slide Studio sessions (by deck sessionId or default Slides root) from the research sidebar. */
export function isStandaloneSlideSession(
  session: Pick<SessionSummary, "id" | "cwd">,
  registeredProjectCwds: ReadonlySet<string>,
  extraExcludedIds?: ReadonlySet<string> | readonly string[],
): boolean {
  if (standaloneSlideSessionIds().has(session.id)) return true;
  if (extraExcludedIds && (Array.isArray(extraExcludedIds) ? extraExcludedIds.includes(session.id) : (extraExcludedIds as ReadonlySet<string>).has(session.id))) {
    return true;
  }
  const normCwd = canonicalizeFilterCwd(session.cwd);
  if (normCwd) {
    if (registeredProjectCwds.has(normCwd)) return false;
    for (const reg of registeredProjectCwds) {
      if (canonicalizeFilterCwd(reg) === normCwd) return false;
    }
  }
  return isDefaultStandaloneSlidesCwd(normCwd);
}
