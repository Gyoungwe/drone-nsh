import { cleanup, effect, signal } from "nsh";
import type { DroneEvent, SessionActivityKind, SessionLiveActivity, SessionSummary } from "../client";
import { taskLabel } from "../i18n/feedback";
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
const slots = new Map<string, ActivitySlot>();
const sessionListeners = new Map<string, Set<() => void>>();
const anyListeners = new Set<() => void>();
const permissionRequestSessions = new Map<string, string>();

export function setSessionActivityClockForTests(driver?: SessionActivityClock): void { clock = driver ?? DEFAULT_CLOCK; }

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

function commitNow(sessionId: string, next: SessionLiveActivity, transientDone = false): void {
  const prev = slots.get(sessionId);
  cancelTimers(prev);
  const changed = !prev || prev.activity.kind !== next.kind || prev.activity.label !== next.label;
  const slot: ActivitySlot = { activity: next, committedAt: clock.now(), transientDone };
  if (transientDone) {
    slot.doneTimer = clock.setTimeout(() => {
      if (slots.get(sessionId) === slot) { slots.delete(sessionId); notify(sessionId); }
    }, ACTIVITY_DONE_RETENTION_MS);
  }
  slots.set(sessionId, slot);
  if (changed) notify(sessionId);
}

function scheduleActivity(sessionId: string, next: SessionLiveActivity): void {
  if (!sessionId || isPendingCreateSessionId(sessionId)) return;
  const prev = slots.get(sessionId);
  if (HIGH_PRIORITY_KINDS.has(next.kind) || !prev || HIGH_PRIORITY_KINDS.has(prev.activity.kind)) { commitNow(sessionId, next); return; }
  if (prev.activity.kind === next.kind && prev.activity.label === next.label && !prev.pending) return;
  const elapsed = clock.now() - prev.committedAt;
  if (elapsed >= ACTIVITY_TOOL_DWELL_MS) { commitNow(sessionId, next); return; }
  prev.pending = next;
  if (prev.dwellTimer !== undefined) return;
  prev.dwellTimer = clock.setTimeout(() => {
    const cur = slots.get(sessionId);
    if (!cur) return;
    cur.dwellTimer = undefined;
    const queued = cur.pending;
    cur.pending = undefined;
    if (queued) commitNow(sessionId, queued);
  }, Math.max(0, ACTIVITY_TOOL_DWELL_MS - elapsed));
}

export function getSessionActivity(sessionId: string | null | undefined): SessionLiveActivity | null {
  return !sessionId || isPendingCreateSessionId(sessionId) ? null : (slots.get(sessionId)?.activity ?? null);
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

export function clearSessionActivity(sessionId: string): void {
  const prev = slots.get(sessionId);
  if (!prev) return;
  cancelTimers(prev);
  slots.delete(sessionId);
  notify(sessionId);
}

export function resetSessionActivities(): void {
  permissionRequestSessions.clear();
  if (slots.size === 0) return;
  const affected = Array.from(slots.keys());
  for (const slot of slots.values()) cancelTimers(slot);
  slots.clear();
  for (const sid of affected) notify(sid);
}

export function hydrateSessionActivities(sessions: readonly SessionSummary[]): void {
  for (const s of sessions) {
    if (s.archived || isPendingCreateSessionId(s.id)) continue;
    if (s.liveActivity) commitNow(s.id, s.liveActivity);
    else if (s.running) { if (!slots.has(s.id)) commitNow(s.id, { kind: "thinking", label: defaultActivityLabel("thinking") }); }
    else if (slots.get(s.id) && !slots.get(s.id)!.transientDone) clearSessionActivity(s.id);
  }
}

export function ingestDroneActivityEvent(event: DroneEvent, activeSessionId?: string | null): void {
  const now = clock.now();
  if (event.type === "permission_request" && event.request.sessionId) {
    permissionRequestSessions.set(event.request.requestId, event.request.sessionId);
    commitNow(event.request.sessionId, { kind: "waiting_user", label: defaultActivityLabel("waiting_user"), updatedAt: now });
  } else if (event.type === "permission_resolved") {
    const sid = permissionRequestSessions.get(event.requestId);
    permissionRequestSessions.delete(event.requestId);
    if (sid && slots.get(sid)?.activity.kind === "waiting_user") commitNow(sid, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now });
  } else if (event.type === "ask_request" && event.request.sessionId) {
    commitNow(event.request.sessionId, { kind: "waiting_user", label: defaultActivityLabel("waiting_user"), updatedAt: now });
  } else if (event.type === "ask_resolved" && slots.get(event.sessionId)?.activity.kind === "waiting_user") {
    commitNow(event.sessionId, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now });
  } else if (event.type === "tool_stage") {
    if (event.phase === "error") commitNow(event.sessionId, { kind: "error", label: event.activityLabel ?? defaultActivityLabel("error"), updatedAt: now });
    else if (toolStageIndicatesRunning(event)) {
      const kind: SessionActivityKind = event.activityKind ?? "thinking";
      const label = event.activityLabel?.trim() || (event.stage ? taskLabel(event.stage) : defaultActivityLabel(kind));
      scheduleActivity(event.sessionId, { kind, label, updatedAt: now });
    } else if (!event.handoff && event.phase === "done") {
      scheduleActivity(event.sessionId, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now });
    }
  } else if (event.type === "stream_delta") {
    if (event.done) {
      if (event.sessionId && event.sessionId !== activeSessionId) commitNow(event.sessionId, { kind: "done", label: defaultActivityLabel("done"), updatedAt: now }, true);
      else clearSessionActivity(event.sessionId);
    } else if (typeof event.delta === "string" && event.delta.length > 0) {
      const cur = slots.get(event.sessionId)?.activity.kind;
      if (!cur || cur === "done" || cur === "error") commitNow(event.sessionId, { kind: "thinking", label: defaultActivityLabel("thinking"), updatedAt: now });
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
    if (session.archived || isPendingCreateSessionId(session.id)) continue;
    const activity = getSessionActivity(session.id) ?? session.liveActivity ?? (session.running ? { kind: "thinking" as const, label: defaultActivityLabel("thinking") } : null);
    if (!activity) continue;
    if (activity.kind !== "done") activeCount += 1;
    const score = activityPriority(activity.kind);
    if (!best || score > best.score) best = { session, activity, score };
  }
  return best ? { session: best.session, activity: best.activity, activeCount } : null;
}
