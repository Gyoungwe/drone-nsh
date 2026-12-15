import type { DroneEvent, SessionSummary } from "../client";

export type ToolStageEvent = Extract<DroneEvent, { type: "tool_stage" }>;
export type StreamDeltaEvent = Extract<DroneEvent, { type: "stream_delta" }>;

export interface RunningStateOverride {
  readonly running: boolean;
  readonly version: number;
}

export interface SessionsRefreshToken {
  readonly seq: number;
  readonly sinceVersion: number;
}

/**
 * Pure, referentially-stable updater for a session's `running` flag.
 * Returns the exact input array reference when the session is absent or already
 * in the target state, preventing redundant signal updates and UI re-renders.
 */
export function setSessionRunning(
  list: SessionSummary[],
  sessionId: string,
  running: boolean,
): SessionSummary[] {
  const index = list.findIndex((session) => session.id === sessionId);
  if (index === -1 || Boolean(list[index]!.running) === running) {
    return list;
  }
  const next = list.slice();
  next[index] = { ...list[index]!, running };
  return next;
}

/**
 * A single `tool_stage` step finishing (`done` / `error`) does NOT mean the
 * whole session has finished — only a running phase or an active running step
 * positively indicates the session is running.
 * Pure subagent `handoff` mirror events (no running steps on the parent turn)
 * must not re-light a finished parent session.
 */
export function toolStageIndicatesRunning(event: ToolStageEvent): boolean {
  const hasRunningStep = Boolean(event.steps?.some((step) => step.status === "running"));
  if (event.handoff && !hasRunningStep) return false;
  return event.phase === "running" || hasRunningStep;
}

/**
 * Derives the session-level `running` transition from a `stream_delta` event:
 * - `done === true`: session finished -> `false`
 * - non-done with non-empty `delta`: actively streaming -> `true`
 * - non-done with empty `delta` (e.g. todos-only patch): no running-state change -> `null`
 */
export function streamDeltaRunningUpdate(event: StreamDeltaEvent): boolean | null {
  if (event.done) return false;
  if (typeof event.delta === "string" && event.delta.length > 0) return true;
  return null;
}

/**
 * Applies local running-state transitions recorded after `sinceVersion` onto a
 * newly arrived backend `sessions.list()` snapshot so in-flight refreshes never
 * regress fresher real-time events.
 */
export function mergeSessionsWithLocalRunning(
  remoteList: SessionSummary[],
  overrides: ReadonlyMap<string, RunningStateOverride>,
  sinceVersion: number,
): SessionSummary[] {
  let next = remoteList;
  for (const [sessionId, override] of overrides) {
    if (override.version > sinceVersion) {
      next = setSessionRunning(next, sessionId, override.running);
    }
  }
  return next;
}

/**
 * Tracks monotonic `sessions.list()` refresh sequence numbers, local real-time
 * running-state event versions, and per-session terminated message IDs to
 * prevent out-of-order response overwrites, stale-snapshot regressions, and
 * lagging events from re-lighting a finished turn.
 */
export function createSessionRunningTracker() {
  let refreshSeq = 0;
  let eventVersion = 0;
  const overrides = new Map<string, RunningStateOverride>();
  const terminatedMessageIds = new Map<string, string>();

  return {
    record(
      list: SessionSummary[],
      sessionId: string,
      running: boolean,
      messageId?: string,
    ): SessionSummary[] {
      if (running) {
        if (messageId && terminatedMessageIds.get(sessionId) === messageId) {
          return list;
        }
        terminatedMessageIds.delete(sessionId);
      } else if (messageId) {
        terminatedMessageIds.set(sessionId, messageId);
      }
      eventVersion += 1;
      overrides.set(sessionId, { running, version: eventVersion });
      return setSessionRunning(list, sessionId, running);
    },

    beginRefresh(): SessionsRefreshToken {
      refreshSeq += 1;
      return { seq: refreshSeq, sinceVersion: eventVersion };
    },

    commitRefresh(
      token: SessionsRefreshToken,
      remoteList: SessionSummary[],
    ): SessionSummary[] | null {
      if (token.seq !== refreshSeq) return null;
      const merged = mergeSessionsWithLocalRunning(remoteList, overrides, token.sinceVersion);
      for (const [sessionId, override] of overrides) {
        if (override.version <= token.sinceVersion) {
          overrides.delete(sessionId);
        }
      }
      if (terminatedMessageIds.size > 0) {
        const present = new Set(remoteList.map((s) => s.id));
        for (const sessionId of terminatedMessageIds.keys()) {
          if (!present.has(sessionId)) terminatedMessageIds.delete(sessionId);
        }
      }
      return merged;
    },

    reset() {
      refreshSeq += 1;
      eventVersion = 0;
      overrides.clear();
      terminatedMessageIds.clear();
    },
  };
}
