import { Storage } from "nsh";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { pathTail } from "../../text";
import { isStandaloneSlideSession } from "./sidebar-session-filter";

export type ProjectSortMode = "recent" | "name" | "count" | "manual";

export interface SidebarProjectPrefs {
  readonly sort: ProjectSortMode;
  readonly collapsedCwds: readonly string[];
  readonly aliases: Readonly<Record<string, string>>;
  readonly hidden: Readonly<Record<string, number>>;
  /** Group keys in the order the user dragged them to (`sort: "manual"`). */
  readonly manualOrder?: readonly string[];
}

export interface SidebarProjectGroup {
  readonly key: string;
  readonly cwd: string;
  readonly label: string;
  readonly daily: boolean;
  readonly projectId?: string;
  readonly sessions: readonly SessionSummary[];
  readonly lastActiveAt: number;
}

export interface GroupSessionsResult {
  readonly groups: readonly SidebarProjectGroup[];
  readonly hiddenCount: number;
}

export const SIDEBAR_PROJECT_PREFS_KEY = "drone.sidebar.projectPrefs";
export const DAILY_GROUP_KEY = "__daily__";
export const DEFAULT_VISIBLE_SESSIONS_PER_PROJECT = 5;

export const DEFAULT_SIDEBAR_PROJECT_PREFS: SidebarProjectPrefs = {
  sort: "recent",
  collapsedCwds: [],
  aliases: {},
  hidden: {},
};

const VALID_SORTS: ReadonlySet<ProjectSortMode> = new Set(["recent", "name", "count", "manual"]);

export function normalizeProjectCwd(cwd: string | null | undefined): string {
  const trimmed = (cwd ?? "").trim();
  if (!trimmed) return "";
  if (trimmed === "/" || /^[A-Za-z]:[\\/]?$/.test(trimmed)) return trimmed;
  return trimmed.replace(/[\\/]+$/, "");
}

export function isDailyCwd(cwd: string | null | undefined): boolean {
  const norm = normalizeProjectCwd(cwd);
  if (!norm) return true;
  if (norm === "默认工作区" || norm === "Default workspace") return true;
  if (/(?:^|[\\/])\.drone-daily$/i.test(norm)) return true;
  if (/(?:^|[\\/])(?:nsh[-_]|tmp[\\/]|T[\\/]|nsh$)/i.test(norm)) return true;
  return false;
}

export function nextProjectSortMode(current: ProjectSortMode): ProjectSortMode {
  if (current === "recent") return "name";
  if (current === "name") return "count";
  if (current === "count") return "manual";
  return "recent";
}

function cleanRecord<V>(
  value: unknown,
  keep: (v: unknown) => v is V,
): Record<string, V> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, V> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const nk = normalizeProjectCwd(k) || k;
    if (nk && keep(v)) out[nk] = v;
  }
  return out;
}

export function parseSidebarProjectPrefs(raw: string | null): SidebarProjectPrefs {
  if (!raw) return DEFAULT_SIDEBAR_PROJECT_PREFS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_SIDEBAR_PROJECT_PREFS;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return DEFAULT_SIDEBAR_PROJECT_PREFS;
  }
  const rec = parsed as Record<string, unknown>;
  const sort: ProjectSortMode = VALID_SORTS.has(rec.sort as ProjectSortMode)
    ? (rec.sort as ProjectSortMode)
    : "recent";
  const collapsedCwds = Array.isArray(rec.collapsedCwds)
    ? [...new Set(
        rec.collapsedCwds
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => (item === DAILY_GROUP_KEY ? DAILY_GROUP_KEY : normalizeProjectCwd(item))),
      )]
    : [];
  const aliases = cleanRecord(
    rec.aliases,
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  const hidden = cleanRecord(
    rec.hidden,
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const manualOrder = Array.isArray(rec.manualOrder)
    ? [...new Set(rec.manualOrder.filter((item): item is string => typeof item === "string" && item.length > 0))]
    : [];
  return { sort, collapsedCwds, aliases, hidden, ...(manualOrder.length > 0 ? { manualOrder } : {}) };
}

export async function loadSidebarProjectPrefs(): Promise<SidebarProjectPrefs> {
  try {
    const raw = await Storage.getItem(SIDEBAR_PROJECT_PREFS_KEY);
    return parseSidebarProjectPrefs(raw);
  } catch {
    return DEFAULT_SIDEBAR_PROJECT_PREFS;
  }
}

export async function saveSidebarProjectPrefs(prefs: SidebarProjectPrefs): Promise<void> {
  try {
    await Storage.setItem(SIDEBAR_PROJECT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors in restricted environments.
  }
}

export function toggleCollapsedGroup(
  prefs: SidebarProjectPrefs,
  groupKey: string,
): SidebarProjectPrefs {
  const exists = prefs.collapsedCwds.includes(groupKey);
  return {
    ...prefs,
    collapsedCwds: exists
      ? prefs.collapsedCwds.filter((k) => k !== groupKey)
      : [...prefs.collapsedCwds, groupKey],
  };
}

export function setProjectAlias(
  prefs: SidebarProjectPrefs,
  cwd: string,
  name: string,
): SidebarProjectPrefs {
  const key = normalizeProjectCwd(cwd);
  if (!key) return prefs;
  const aliases = { ...prefs.aliases };
  const trimmed = name.trim();
  if (trimmed) aliases[key] = trimmed;
  else delete aliases[key];
  return { ...prefs, aliases };
}

export function hideProjectGroup(
  prefs: SidebarProjectPrefs,
  cwd: string,
  hiddenAt: number = Date.now(),
): SidebarProjectPrefs {
  const key = normalizeProjectCwd(cwd);
  if (!key) return prefs;
  return {
    ...prefs,
    hidden: { ...prefs.hidden, [key]: hiddenAt },
  };
}

export function restoreAllHiddenProjects(prefs: SidebarProjectPrefs): SidebarProjectPrefs {
  if (Object.keys(prefs.hidden).length === 0) return prefs;
  return { ...prefs, hidden: {} };
}

export function isProjectGroupExpanded(
  group: SidebarProjectGroup,
  prefs: Pick<SidebarProjectPrefs, "collapsedCwds">,
  options: { activeSessionId?: string | null; hasQuery: boolean },
): boolean {
  if (options.hasQuery) return true;
  if (options.activeSessionId && group.sessions.some((s) => s.id === options.activeSessionId)) {
    return true;
  }
  return !prefs.collapsedCwds.includes(group.key);
}

/**
 * Groups non-archived, non-running sessions by normalized project `cwd`:
 * - Daily / default workspace sessions are grouped into "日常空间" and pinned first.
 * - Registered non-archived `ProjectSpace` entries appear even with 0 sessions (unless hidden or filtered out).
 * - Unregistered historical session directories appear automatically under `pathTail(cwd)`.
 * - Hidden projects stay hidden unless they receive newer session activity (`lastActiveAt > hiddenAt`) or a search query is active.
 */
export function groupSessionsByProject(
  sessions: readonly SessionSummary[],
  projects: readonly ProjectSpace[],
  prefs: Pick<SidebarProjectPrefs, "sort" | "aliases" | "hidden"> & Partial<Pick<SidebarProjectPrefs, "manualOrder">>,
  options?: { query?: string; locale?: string; dailyLabel?: string; excludeSessionIds?: ReadonlySet<string> | readonly string[] },
): GroupSessionsResult {
  const q = (options?.query ?? "").trim().toLowerCase();
  const locale = options?.locale ?? "zh-CN";
  const dailyLabel = options?.dailyLabel ?? "日常空间";

  const bucketMap = new Map<
    string,
    {
      key: string;
      cwd: string;
      label: string;
      daily: boolean;
      projectId?: string;
      sessions: SessionSummary[];
    }
  >();

  // 1. Seed registered non-archived ProjectSpace entries
  for (const project of projects) {
    if (project.archived) continue;
    const norm = normalizeProjectCwd(project.cwd);
    if (!norm || isDailyCwd(norm)) continue;
    const alias = prefs.aliases[norm]?.trim();
    const label = alias || project.name.trim() || pathTail(norm) || norm;
    if (!bucketMap.has(norm)) {
      bucketMap.set(norm, {
        key: norm,
        cwd: norm,
        label,
        daily: false,
        projectId: project.id,
        sessions: [],
      });
    }
  }

  // 2. Place non-archived, non-running sessions into daily or project buckets
  const registeredCwds = new Set(bucketMap.keys());
  for (const session of sessions) {
    if (session.archived || session.running || isStandaloneSlideSession(session, registeredCwds, options?.excludeSessionIds)) continue;
    const norm = normalizeProjectCwd(session.cwd);
    if (isDailyCwd(norm)) {
      let dailyBucket = bucketMap.get(DAILY_GROUP_KEY);
      if (!dailyBucket) {
        dailyBucket = {
          key: DAILY_GROUP_KEY,
          cwd: norm,
          label: dailyLabel,
          daily: true,
          sessions: [],
        };
        bucketMap.set(DAILY_GROUP_KEY, dailyBucket);
      } else if (!dailyBucket.cwd && norm) {
        dailyBucket.cwd = norm;
      }
      dailyBucket.sessions.push(session);
      continue;
    }

    let bucket = bucketMap.get(norm);
    if (!bucket) {
      const alias = prefs.aliases[norm]?.trim();
      bucket = {
        key: norm,
        cwd: norm,
        label: alias || pathTail(norm) || norm,
        daily: false,
        sessions: [],
      };
      bucketMap.set(norm, bucket);
    }
    bucket.sessions.push(session);
  }

  // 3. Finalize groups, apply hidden filter & search filter
  let dailyGroup: SidebarProjectGroup | null = null;
  const projectGroups: SidebarProjectGroup[] = [];
  let hiddenCount = 0;

  for (const bucket of bucketMap.values()) {
    const sortedSessions = [...bucket.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
    const lastActiveAt = sortedSessions.reduce((max, s) => Math.max(max, s.updatedAt), 0);

    if (q) {
      const groupMatches =
        bucket.label.toLowerCase().includes(q) || bucket.cwd.toLowerCase().includes(q);
      const matchedSessions = groupMatches
        ? sortedSessions
        : sortedSessions.filter(
            (s) =>
              s.title.toLowerCase().includes(q) ||
              s.cwd.toLowerCase().includes(q),
          );
      if (matchedSessions.length === 0 && !(groupMatches && bucket.projectId)) {
        continue;
      }
      const group: SidebarProjectGroup = {
        key: bucket.key,
        cwd: bucket.cwd,
        label: bucket.label,
        daily: bucket.daily,
        projectId: bucket.projectId,
        sessions: matchedSessions,
        lastActiveAt: matchedSessions.reduce((max, s) => Math.max(max, s.updatedAt), 0),
      };
      if (bucket.daily) dailyGroup = group;
      else projectGroups.push(group);
      continue;
    }

    // No search query: apply hidden rule & skip empty daily group
    if (bucket.daily) {
      if (sortedSessions.length > 0) {
        dailyGroup = {
          key: bucket.key,
          cwd: bucket.cwd,
          label: bucket.label,
          daily: true,
          sessions: sortedSessions,
          lastActiveAt,
        };
      }
      continue;
    }

    const hiddenAt = prefs.hidden[bucket.key];
    if (hiddenAt !== undefined && lastActiveAt <= hiddenAt) {
      hiddenCount += 1;
      continue;
    }

    projectGroups.push({
      key: bucket.key,
      cwd: bucket.cwd,
      label: bucket.label,
      daily: false,
      projectId: bucket.projectId,
      sessions: sortedSessions,
      lastActiveAt,
    });
  }

  const byRecent = (a: SidebarProjectGroup, b: SidebarProjectGroup) =>
    b.lastActiveAt - a.lastActiveAt || a.label.localeCompare(b.label, locale);

  const compare: Record<
    ProjectSortMode,
    (a: SidebarProjectGroup, b: SidebarProjectGroup) => number
  > = {
    recent: byRecent,
    name: (a, b) => a.label.localeCompare(b.label, locale) || byRecent(a, b),
    count: (a, b) => b.sessions.length - a.sessions.length || byRecent(a, b),
    manual: byRecent,
  };

  projectGroups.sort(compare[prefs.sort]);
  const ordered = dailyGroup ? [dailyGroup, ...projectGroups] : projectGroups;

  return {
    groups: prefs.sort === "manual" ? applyManualProjectOrder(ordered, prefs.manualOrder ?? []) : ordered,
    hiddenCount,
  };
}

/** Stable-sort groups by the user's dragged order; groups not in it keep their place after those that are. */
export function applyManualProjectOrder(
  groups: readonly SidebarProjectGroup[],
  manualOrder: readonly string[],
): SidebarProjectGroup[] {
  const rank = new Map(manualOrder.map((key, i) => [key, i]));
  return groups
    .map((g, i) => ({ g, i, r: rank.get(g.key) ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r - b.r))
    .map((x) => x.g);
}

/** Move `dragKey` to slot `toIndex` of the remaining keys (the result is the new manual order). */
export function reorderProjectKeys(keys: readonly string[], dragKey: string, toIndex: number): string[] {
  const rest = keys.filter((k) => k !== dragKey);
  if (rest.length === keys.length) return [...keys];
  const at = Math.max(0, Math.min(rest.length, Math.round(toIndex)));
  return [...rest.slice(0, at), dragKey, ...rest.slice(at)];
}

/**
 * Slot a dragged project lands in: how many of the other rows' vertical midpoints lie above `pointerY`
 * (all in the list's coordinates). `rows` lists every row's top and height in display order.
 */
export function projectDropIndex(
  rows: readonly { readonly key: string; readonly y: number; readonly height: number }[],
  dragKey: string,
  pointerY: number,
): number {
  return rows.filter((r) => r.key !== dragKey && r.y + r.height / 2 < pointerY).length;
}
