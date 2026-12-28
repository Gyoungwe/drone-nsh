import { cleanup, effect, signal } from "nsh";
import type { DroneEvent, SessionActivityKind, SessionLiveActivity, SessionSummary } from "../client";
import { taskLabel } from "../i18n/feedback";
import { stripInlineMarkdown } from "../lib/strip-markdown";
import { defaultActivityLabel } from "../motion";
import { isPendingCreateSessionId, toolStageIndicatesRunning } from "./session-running-state";

export const ACTIVITY_TOOL_DWELL_MS = 220;
export const ACTIVITY_DONE_RETENTION_MS = 3000;

export interface SessionActivityClock {
  readonly now: () => number;
  readonly setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
}
export interface PriorityRailActivity {
  readonly session: SessionSummary;
  readonly activity: SessionLiveActivity;
  readonly activeCount: number;
}
interface ActivitySlot {
  activity: SessionLiveActivity;
  committedAt: number;
  pending?: SessionLiveActivity;
  dwellTimer?: ReturnType<typeof setTimeout>;
  doneTimer?: ReturnType<typeof setTimeout>;
  transientDone?: boolean;
}

const DEFAULT_CLOCK: SessionActivityClock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) };
const HIGH_PRIORITY_KINDS: ReadonlySet<SessionActivityKind> = new Set(["waiting_user", "error", "done"]);
let clock: SessionActivityClock = DEFAULT_CLOCK;
let localVersion = 0;
const slots = new Map<string, ActivitySlot>();
const sessionListeners = new Map<string, Set<() => void>>();
const anyListeners = new Set<() => void>();
const permissionRequestSessions = new Map<string, string>();
const pendingWaitIds = new Map<string, Set<string>>();
const localMutations = new Map<string, number>();
const locallyCleared = new Set<string>();

export function setSessionActivityClockForTests(driver?: SessionActivityClock): void { clock = driver ?? DEFAULT_CLOCK; }

function markLocalMutation(sessionId: string): void {
  localVersion += 1;
  localMutations.set(sessionId, localVersion);
}

function hasPendingWaits(sessionId: string): boolean {
  return (pendingWaitIds.get(sessionId)?.size ?? 0) > 0;
}

function addPendingWait(sessionId: string, waitKey: string): void {
  let set = pendingWaitIds.get(sessionId);
  if (!set) { set = new Set(); pendingWaitIds.set(sessionId, set); }
  set.add(waitKey);
}

function removePendingWait(sessionId: string, waitKey: string): void {
  const set = pendingWaitIds.get(sessionId);
  if (!set) return;
  set.delete(waitKey);
  if (set.size === 0) pendingWaitIds.delete(sessionId);
}

function clearPendingWaits(sessionId: string): void {
  pendingWaitIds.delete(sessionId);
  for (const [reqId, sid] of permissionRequestSessions) {
    if (sid === sessionId) permissionRequestSessions.delete(reqId);
  }
}

function isNonRunningValidActivity(activity: SessionLiveActivity): boolean {
  return activity.kind === "waiting_user" || activity.kind === "error";
}

function sanitizeActivity(activity: SessionLiveActivity): SessionLiveActivity {
  const label = stripInlineMarkdown(activity.label) || defaultActivityLabel(activity.kind);
  return label === activity.label ? activity : { ...activity, label };
}

function notify(sessionId: string): void {
  for (const fn of Array.from(sessionListeners.get(sessionId) ?? [])) { try { fn(); } catch { /* isolate */ } }
  for (const fn of Array.from(anyListeners)) { try { fn(); } catch { /* isolate */ } }
}

function cancelTimers(slot: ActivitySlot | undefined): void {
  if (!slot) return;
  if (slot.dwellTimer !== undefined) { clock.clearTimeout(slot.dwellTimer); slot.dwellTimer = undefined; }
  if (slot.doneTimer !== undefined) { clock.clearTimeout(slot.doneTimer); slot.doneTimer = undefined; }
  slot.pending = undefined;
}

function commitNow(sessionId: string, next: SessionLiveActivity, opts?: { transientDone?: boolean; local?: boolean }): void {
  if (!sessionId || isPendingCreateSessionId(sessionId)) return;
  const prev = slots.get(sessionId);
  cancelTimers(prev);
  locallyCleared.delete(sessionId);
  if (opts?.local) markLocalMutation(sessionId);
  const changed = !prev || prev.activity.kind !== next.kind || prev.activity.label !== next.label;
  const transientDone = Boolean(opts?.transientDone);
  const slot: ActivitySlot = { activity: next, committedAt: clock.now(), transientDone };
  if (transientDone) {
    slot.doneTimer = clock.setTimeout(() => {
      if (slots.get(sessionId) === slot) {
        slots.delete(sessionId);
        locallyCleared.add(sessionId);
        markLocalMutation(sessionId);
        notify(sessionId);
      }
    }, ACTIVITY_DONE_RETENTION_MS);
  }
  slots.set(sessionId, slot);
  if (changed) notify(sessionId);
}

function scheduleActivity(sessionId: string, next: SessionLiveActivity): void {
  if (!sessionId || isPendingCreateSessionId(sessionId)) return;
  const prev = slots.get(sessionId);
  if (HIGH_PRIORITY_KINDS.has(next.kind) || !prev || HIGH_PRIORITY_KINDS.has(prev.activity.kind)) { commitNow(sessionId, next, { local: true }); return; }
  if (prev.activity.kind === next.kind && prev.activity.label === next.label && !prev.pending) return;
  const elapsed = clock.now() - prev.committedAt;
  if (elapsed >= ACTIVITY_TOOL_DWELL_MS) { commitNow(sessionId, next, { local: true }); return; }
  prev.pending = next;
  markLocalMutation(sessionId);
  if (prev.dwellTimer !== undefined) return;
  prev.dwellTimer = clock.setTimeout(() => {
    const cur = slots.get(sessionId);
    if (!cur) return;
    cur.dwellTimer = undefined;
    const queued = cur.pending;
    cur.pending = undefined;
    if (queued) commitNow(sessionId, queued, { local: true });
  }, Math.max(0, ACTIVITY_TOOL_DWELL_MS - elapsed));
}

export function beginSessionActivityRefresh(): number { return localVersion; }

export function getSessionActivity(sessionId: string | null | undefined): SessionLiveActivity | null {
  return !sessionId || isPendingCreateSessionId(sessionId) ? null : (slots.get(sessionId)?.activity ?? null);
}

/** Single-source display resolver for sidebar, icon rail, and dock tabs (never resurrects stale finished snapshots). */
export function resolveSessionDisplayActivity(
  session: SessionSummary | null | undefined,
  liveActivity?: SessionLiveActivity | null,
): SessionLiveActivity | null {
  if (!session || session.archived || isPendingCreateSessionId(session.id)) return null;
  const live = liveActivity !== undefined ? liveActivity : getSessionActivity(session.id);
  if (live) return sanitizeActivity(live);
  if (locallyCleared.has(session.id)) return null;
  if (session.liveActivity && (session.running || isNonRunningValidActivity(session.liveActivity))) return sanitizeActivity(session.liveActivity);
  return session.running ? { kind: "thinking", label: defaultActivityLabel("thinking") } : null;
}

export function subscribeSessionActivity(sessionId: string, fn: () => void): () => void {
  let set = sessionListeners.get(sessionId);
  if (!set) { set = new Set(); sessionListeners.set(sessionId, set); }
  set.add(fn);
  return () => { const cur = sessionListeners.get(sessionId); if (cur) { cur.delete(fn); if (cur.size === 0) sessionListeners.delete(sessionId); } };
}

export function subscribeAnySessionActivity(fn: () => void): () => void {
  anyListeners.add(fn);
  return () => { anyListeners.delete(fn); };
}

/** Reactive per-session activity accessor; only triggers subscribers for `sessionId` (zero effect writes). */
export function useSessionActivity(sessionId: () => string | null | undefined): () => SessionLiveActivity | null {
  const version = signal(0);
  effect(() => {
    const sid = sessionId();
    if (sid) cleanup(subscribeSessionActivity(sid, () => version.update((n) => n + 1)));
  });
  return () => {
    version();
    return getSessionActivity(sessionId());
  };
}

export function clearSessionActivity(sessionId: string, opts?: { local?: boolean }): void {
  if (!sessionId) return;
  const local = opts?.local ?? true;
  const prev = slots.get(sessionId);
  const wasCleared = locallyCleared.has(sessionId);
  clearPendingWaits(sessionId);
  if (local) { locallyCleared.add(sessionId); markLocalMutation(sessionId); }
  else locallyCleared.delete(sessionId);
  if (prev) {
    cancelTimers(prev);
    slots.delete(sessionId);
    notify(sessionId);
  } else if (local && !wasCleared) {
    notify(sessionId);
  }
}

/** Cancel the 3000ms `done` retention timer when the user focuses/opens a background session. */
export function clearTransientDoneActivity(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  if (slots.get(sessionId)?.transientDone) clearSessionActivity(sessionId, { local: true });
}

export function resetSessionActivities(): void {
  localVersion = 0;
  permissionRequestSessions.clear();
  pendingWaitIds.clear();
  localMutations.clear();
  locallyCleared.clear();
  if (slots.size === 0) return;
  const affected = Array.from(slots.keys());
  for (const slot of slots.values()) cancelTimers(slot);
  slots.clear();
  for (const sid of affected) notify(sid);
}

export function hydrateSessionActivities(sessions: readonly SessionSummary[], sinceVersion?: number): void {
  const present = new Set<string>();
  for (const s of sessions) {
    if (isPendingCreateSessionId(s.id)) continue;
    if (s.archived) { clearSessionActivity(s.id, { local: false }); localMutations.delete(s.id); continue; }
    present.add(s.id);
    if (sinceVersion !== undefined && (localMutations.get(s.id) ?? 0) > sinceVersion) continue;
    const prev = slots.get(s.id);
    const snap = s.liveActivity && (s.running || isNonRunningValidActivity(s.liveActivity)) ? sanitizeActivity(s.liveActivity) : null;
    if (prev?.transientDone && !s.running && snap?.kind !== "waiting_user") continue;
    if (prev?.activity.kind === "waiting_user" && hasPendingWaits(s.id) && snap?.kind !== "waiting_user") continue;
    if (prev?.activity.updatedAt !== undefined && snap?.updatedAt !== undefined && prev.activity.updatedAt > snap.updatedAt) continue;
    if (prev?.dwellTimer !== undefined && (!snap?.updatedAt || (prev.activity.updatedAt !== undefined && snap.updatedAt <= prev.activity.updatedAt))) continue;
    locallyCleared.delete(s.id);
    if (snap) commitNow(s.id, snap, { local: false });
    else if (s.running) { if (!prev || prev.transientDone) commitNow(s.id, { kind: "thinking", label: defaultActivityLabel("thinking") }, { local: false }); }
    else if (prev && !prev.transientDone) clearSessionActivity(s.id, { local: false });
  }
  for (const sid of Array.from(slots.keys())) {
    if (present.has(sid)) continue;
    if (sinceVersion !== undefined && (localMutations.get(sid) ?? 0) > sinceVersion) continue;
    clearSessionActivity(sid, { local: false });
    localMutations.delete(sid);
  }
  for (const sid of Array.from(pendingWaitIds.keys())) {
    if (!present.has(sid) && !(sinceVersion !== undefined && (localMutations.get(sid) ?? 0) > sinceVersion)) clearPendingWaits(sid);
  }
  for (const sid of Array.from(locallyCleared)) {
    if (!present.has(sid) && !(sinceVersion !== undefined && (localMutations.get(sid) ?? 0) > sinceVersion)) locallyCleared.delete(sid);
  }
}

export function ingestDroneActivityEvent(event: DroneEvent, activeSessionId?: string | null): void {
  const now = clock.now();
  if (event.type === "permission_request" && event.request.sessionId) {
    permissionRequestSessions.set(event.request.requestId, event.request.sessionId);
    addPendingWait(event.request.sessionId, `perm:${event.request.requestId}`);
    commitNow(event.request.sessionId, { kind: "waiting_user", label: defaultActivityLabel("waiting_user"), updatedAt: now }, { local: true });
  } else if (event.type === "permission_resolved") {
    const sid = permissionRequestSessions.get(event.requestId);
    permissionRequestSessions.delete(event.requestId);
    if (sid) {
      removePendingWait(sid, `perm:${event.requestId}`);
      if (!hasPendingWaits(sid) && slots.get(sid)?.activity.kind === "waiting_user") {
        commitNow(sid, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now }, { local: true });
      }
    }
  } else if (event.type === "ask_request" && event.request.sessionId) {
    addPendingWait(event.request.sessionId, `ask:${event.request.requestId}`);
    commitNow(event.request.sessionId, { kind: "waiting_user", label: defaultActivityLabel("waiting_user"), updatedAt: now }, { local: true });
  } else if (event.type === "ask_resolved") {
    removePendingWait(event.sessionId, `ask:${event.requestId}`);
    if (!hasPendingWaits(event.sessionId) && slots.get(event.sessionId)?.activity.kind === "waiting_user") {
      commitNow(event.sessionId, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now }, { local: true });
    }
  } else if (event.type === "tool_stage") {
    if (event.phase === "error" || event.activityKind === "error") {
      commitNow(event.sessionId, { kind: "error", label: stripInlineMarkdown(event.activityLabel ?? "") || defaultActivityLabel("error"), updatedAt: now }, { local: true });
    } else if (event.activityKind === "waiting_user") {
      commitNow(event.sessionId, { kind: "waiting_user", label: stripInlineMarkdown(event.activityLabel ?? "") || defaultActivityLabel("waiting_user"), updatedAt: now }, { local: true });
    } else if (toolStageIndicatesRunning(event)) {
      if (hasPendingWaits(event.sessionId)) return;
      const kind: SessionActivityKind = event.activityKind ?? "thinking";
      const label =
        stripInlineMarkdown(event.activityLabel ?? "") ||
        (event.stage ? stripInlineMarkdown(taskLabel(event.stage)) : "") ||
        defaultActivityLabel(kind);
      scheduleActivity(event.sessionId, { kind, label, updatedAt: now });
    } else if (!event.handoff && event.phase === "done") {
      if (event.activityKind === "done") {
        clearPendingWaits(event.sessionId);
        if (event.sessionId && event.sessionId !== activeSessionId) {
          commitNow(event.sessionId, { kind: "done", label: stripInlineMarkdown(event.activityLabel ?? "") || defaultActivityLabel("done"), updatedAt: now }, { transientDone: true, local: true });
        } else {
          clearSessionActivity(event.sessionId, { local: true });
        }
      } else if (!hasPendingWaits(event.sessionId)) {
        const kind: SessionActivityKind = event.activityKind ?? "thinking";
        const label = stripInlineMarkdown(event.activityLabel ?? "") || defaultActivityLabel(kind);
        scheduleActivity(event.sessionId, { kind, label, updatedAt: now });
      }
    }
  } else if (event.type === "stream_delta") {
    if (event.done) {
      clearPendingWaits(event.sessionId);
      if (event.sessionId && event.sessionId !== activeSessionId) {
        commitNow(event.sessionId, { kind: "done", label: defaultActivityLabel("done"), updatedAt: now }, { transientDone: true, local: true });
      } else {
        clearSessionActivity(event.sessionId, { local: true });
      }
    } else if (typeof event.delta === "string" && event.delta.length > 0) {
      if (hasPendingWaits(event.sessionId)) return;
      const cur = slots.get(event.sessionId)?.activity.kind;
      if (!cur || cur === "done" || cur === "error") {
        commitNow(event.sessionId, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now }, { local: true });
      }
    }
  }
}

const activityPriority = (kind: SessionActivityKind): number =>
  kind === "waiting_user" ? 4 : kind === "error" ? 3 : kind === "thinking" ? 1 : kind === "done" ? 0 : 2;

/** Pick highest-priority session for the 52px collapsed icon rail: `waiting_user > error > tool > thinking`. */
export function resolvePriorityRailActivity(sessions: readonly SessionSummary[] | undefined): PriorityRailActivity | null {
  if (!sessions?.length) return null;
  let best: { session: SessionSummary; activity: SessionLiveActivity; score: number } | null = null;
  let activeCount = 0;
  for (const session of sessions) {
    const activity = resolveSessionDisplayActivity(session);
    if (!activity) continue;
    if (activity.kind !== "done") activeCount += 1;
    const score = activityPriority(activity.kind);
    if (!best || score > best.score) best = { session, activity, score };
  }
  return best ? { session: best.session, activity: best.activity, activeCount } : null;
}
