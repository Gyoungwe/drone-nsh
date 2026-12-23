import type { DroneEvent, SessionSummary } from "../client";

export type ToolStageEvent = Extract<DroneEvent, { type: "tool_stage" }>;
export type StreamDeltaEvent = Extract<DroneEvent, { type: "stream_delta" }>;

const PENDING_CREATE_PREFIX = "optimistic-";
const MAX_TERMINATED_IDS = 16;

export interface RunningEventMeta {
  readonly runStartedAt?: number;
  readonly activeRunId?: string;
}

export interface RunningStateOverride {
  readonly running: boolean;
  readonly version: number;
  readonly startedAt?: number;
  readonly activeRunId?: string;
  readonly authoritative?: boolean;
}

interface RunningEntry {
  running: boolean;
  version: number;
  startedAt?: number;
  activeRunId?: string;
  authoritative: boolean;
}

export interface SessionsRefreshToken {
  readonly seq: number;
  readonly sinceVersion: number;
}

export interface SessionRunningTrackerOptions {
  /** Override wall-clock source for deterministic tests. */
  readonly now?: () => number;
  /** Publish live `startedAt` changes to the shared module-level run-clock store. */
  readonly publish?: boolean;
}

/** Optimistic placeholder sessions are "creating", not actively running turns. */
export function isPendingCreateSessionId(sessionId: string | null | undefined): boolean {
  return typeof sessionId === "string" && sessionId.startsWith(PENDING_CREATE_PREFIX);
}

/** Safely reads optional protocol field `runStartedAt` without requiring generated types. */
export function readRunStartedAt(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = (value as { runStartedAt?: unknown }).runStartedAt;
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

/** Safely reads optional protocol field `activeRunId` without requiring generated types. */
export function readActiveRunId(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = (value as { activeRunId?: unknown }).activeRunId;
  return typeof raw === "string" && raw.length > 0 ? raw : undefined;
}

/** Extracts optional run-clock metadata from any session summary or drone event. */
export function readRunningEventMeta(value: unknown): RunningEventMeta | undefined {
  const runStartedAt = readRunStartedAt(value);
  const activeRunId = readActiveRunId(value);
  return runStartedAt === undefined && activeRunId === undefined
    ? undefined
    : { runStartedAt, activeRunId };
}

// --- Module-level per-session run-clock store (subscribed only by RunningElapsed) ---

const publishedRunStartedAt = new Map<string, number>();
const runClockListeners = new Map<string, Set<() => void>>();

function notifyRunClock(sessionId: string): void {
  const set = runClockListeners.get(sessionId);
  if (!set) return;
  for (const listener of Array.from(set)) {
    try {
      listener();
    } catch {
      // Isolate run-clock subscriber failures so session state updates never abort.
    }
  }
}

function publishRunClockValue(sessionId: string, startedAt: number | undefined): void {
  if (startedAt !== undefined && !isPendingCreateSessionId(sessionId)) {
    if (publishedRunStartedAt.get(sessionId) === startedAt) return;
    publishedRunStartedAt.set(sessionId, startedAt);
    notifyRunClock(sessionId);
  } else if (publishedRunStartedAt.delete(sessionId)) {
    notifyRunClock(sessionId);
  }
}

/** Stable O(1) lookup for a session's active `runStartedAt` epoch ms. */
export function getSessionRunStartedAt(sessionId: string | null | undefined): number | undefined {
  if (!sessionId || isPendingCreateSessionId(sessionId)) return undefined;
  return publishedRunStartedAt.get(sessionId);
}

/** Subscribe to `runStartedAt` changes for a single session ID (zero list re-renders). */
export function subscribeSessionRunStartedAt(sessionId: string, listener: () => void): () => void {
  let set = runClockListeners.get(sessionId);
  if (!set) {
    set = new Set();
    runClockListeners.set(sessionId, set);
  }
  set.add(listener);
  return () => {
    const current = runClockListeners.get(sessionId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) runClockListeners.delete(sessionId);
  };
}

/** Clears published run-clock timestamps (disconnect / reset / tests). */
export function resetSessionRunClock(): void {
  if (publishedRunStartedAt.size === 0) return;
  const affected = Array.from(publishedRunStartedAt.keys());
  publishedRunStartedAt.clear();
  for (const sessionId of affected) notifyRunClock(sessionId);
}

function recordBoundedId(map: Map<string, Set<string>>, sessionId: string, id: string): void {
  let set = map.get(sessionId);
  if (!set) {
    set = new Set();
    map.set(sessionId, set);
  }
  if (set.has(id)) return;
  if (set.size >= MAX_TERMINATED_IDS) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(id);
}

function applySummaryRunningAt(list: SessionSummary[], index: number, running: boolean): SessionSummary[] {
  if (index === -1 || Boolean(list[index]!.running) === running) return list;
  const next = list.slice();
  next[index] = { ...list[index]!, running };
  return next;
}

/** Pure, referentially-stable updater for a session's `running` flag. */
export function setSessionRunning(list: SessionSummary[], sessionId: string, running: boolean): SessionSummary[] {
  return applySummaryRunningAt(list, list.findIndex((s) => s.id === sessionId), running);
}

/** Pure subagent `handoff` mirror events (no running parent steps) must not re-light a session. */
export function toolStageIndicatesRunning(event: ToolStageEvent): boolean {
  const hasRunningStep = Boolean(event.steps?.some((step) => step.status === "running"));
  if (event.handoff && !hasRunningStep) return false;
  return event.phase === "running" || hasRunningStep;
}

/** `done` -> false, non-empty `delta` -> true, empty non-done patch -> null. */
export function streamDeltaRunningUpdate(event: StreamDeltaEvent): boolean | null {
  if (event.done) return false;
  return typeof event.delta === "string" && event.delta.length > 0 ? true : null;
}

/** Single-pass O(S) merge of local running-state transitions recorded after `sinceVersion`. */
export function mergeSessionsWithLocalRunning(
  remoteList: SessionSummary[],
  overrides: ReadonlyMap<string, RunningStateOverride>,
  sinceVersion: number,
): SessionSummary[] {
  if (overrides.size === 0 || remoteList.length === 0) return remoteList;
  let next = remoteList;
  for (let i = 0; i < remoteList.length; i += 1) {
    const session = remoteList[i]!;
    const override = overrides.get(session.id);
    if (!override || override.version <= sinceVersion || Boolean(session.running) === override.running) continue;
    if (next === remoteList) next = remoteList.slice();
    next[i] = { ...session, running: override.running };
  }
  return next;
}

/**
 * Tracks monotonic `sessions.list()` refresh sequences, an O(1) `Map<sessionId, index>`
 * lookup cache for streaming chunks, per-session run timing (`startedAt` / `activeRunId`),
 * and late-event / late-done guards.
 */
export function createSessionRunningTracker(options?: SessionRunningTrackerOptions) {
  const now = options?.now ?? (() => Date.now());
  const shouldPublish = Boolean(options?.publish);
  let refreshSeq = 0;
  let eventVersion = 0;
  const entries = new Map<string, RunningEntry>();
  const terminatedMessageIds = new Map<string, Set<string>>();
  const terminatedRunIds = new Map<string, Set<string>>();
  let indexedListRef: SessionSummary[] | null = null;
  const listIndex = new Map<string, number>();

  const syncListIndex = (list: SessionSummary[]): void => {
    if (list === indexedListRef) return;
    indexedListRef = list;
    listIndex.clear();
    for (let i = 0; i < list.length; i += 1) listIndex.set(list[i]!.id, i);
  };

  const publish = (sessionId: string, startedAt: number | undefined): void => {
    if (shouldPublish) publishRunClockValue(sessionId, startedAt);
  };

  const resolveStart = (prev: RunningEntry | undefined, meta: RunningEventMeta | undefined) => {
    const remoteStartedAt = meta?.runStartedAt;
    const remoteRunId = meta?.activeRunId;
    const isNewRun =
      remoteRunId !== undefined && prev?.activeRunId !== undefined && remoteRunId !== prev.activeRunId;
    if (remoteStartedAt !== undefined) {
      return { startedAt: remoteStartedAt, activeRunId: remoteRunId ?? (isNewRun ? undefined : prev?.activeRunId), authoritative: true };
    }
    if (prev?.running && prev.startedAt !== undefined && !isNewRun) {
      return { startedAt: prev.startedAt, activeRunId: remoteRunId ?? prev.activeRunId, authoritative: prev.authoritative };
    }
    return { startedAt: now(), activeRunId: remoteRunId ?? (isNewRun ? undefined : prev?.activeRunId), authoritative: false };
  };

  const upsertEntry = (sessionId: string, running: boolean, startedAt?: number, activeRunId?: string, authoritative = false): RunningEntry => {
    eventVersion += 1;
    const prev = entries.get(sessionId);
    if (prev) {
      prev.running = running;
      prev.version = eventVersion;
      prev.startedAt = startedAt;
      prev.activeRunId = activeRunId;
      prev.authoritative = authoritative;
      return prev;
    }
    const created: RunningEntry = { running, version: eventVersion, startedAt, activeRunId, authoritative };
    entries.set(sessionId, created);
    return created;
  };

  return {
    record(list: SessionSummary[], sessionId: string, running: boolean, messageId?: string, meta?: RunningEventMeta): SessionSummary[] {
      const pendingCreate = isPendingCreateSessionId(sessionId);
      const prev = entries.get(sessionId);
      const runId = meta?.activeRunId;

      if (running) {
        if (messageId && terminatedMessageIds.get(sessionId)?.has(messageId)) return list;
        if (runId && terminatedRunIds.get(sessionId)?.has(runId)) return list;
        if (pendingCreate) {
          upsertEntry(sessionId, true);
          publish(sessionId, undefined);
        } else {
          if (runId && prev?.activeRunId && runId !== prev.activeRunId) {
            recordBoundedId(terminatedRunIds, sessionId, prev.activeRunId);
          }
          const timing = resolveStart(prev, meta);
          upsertEntry(sessionId, true, timing.startedAt, timing.activeRunId, timing.authoritative);
          publish(sessionId, timing.startedAt);
        }
      } else {
        // Late `done` guards: never let an older run or already-terminated message kill a newer run.
        if (runId && terminatedRunIds.get(sessionId)?.has(runId)) return list;
        if (runId && prev?.running && prev.activeRunId && runId !== prev.activeRunId) {
          recordBoundedId(terminatedRunIds, sessionId, runId);
          return list;
        }
        if (messageId && prev?.running && terminatedMessageIds.get(sessionId)?.has(messageId)) return list;
        if (messageId) recordBoundedId(terminatedMessageIds, sessionId, messageId);
        if (runId) recordBoundedId(terminatedRunIds, sessionId, runId);
        else if (prev?.activeRunId) recordBoundedId(terminatedRunIds, sessionId, prev.activeRunId);
        upsertEntry(sessionId, false);
        publish(sessionId, undefined);
      }

      syncListIndex(list);
      const next = applySummaryRunningAt(list, listIndex.get(sessionId) ?? -1, running);
      if (next !== list) indexedListRef = next;
      return next;
    },

    beginRefresh(): SessionsRefreshToken {
      refreshSeq += 1;
      return { seq: refreshSeq, sinceVersion: eventVersion };
    },

    commitRefresh(token: SessionsRefreshToken, remoteList: SessionSummary[]): SessionSummary[] | null {
      if (token.seq !== refreshSeq) return null;
      let next = remoteList;
      const present = new Set<string>();
      const newIndex = new Map<string, number>();

      for (let i = 0; i < remoteList.length; i += 1) {
        const session = remoteList[i]!;
        const sid = session.id;
        present.add(sid);
        newIndex.set(sid, i);

        const entry = entries.get(sid);
        const pendingCreate = isPendingCreateSessionId(sid);
        if (entry && entry.version > token.sinceVersion) {
          if (Boolean(session.running) !== entry.running) {
            if (next === remoteList) next = remoteList.slice();
            next[i] = { ...session, running: entry.running };
          }
          if (entry.running && !pendingCreate && session.running) {
            const remoteStartedAt = readRunStartedAt(session);
            const remoteRunId = readActiveRunId(session);
            const staleTerminatedRun = Boolean(remoteRunId && terminatedRunIds.get(sid)?.has(remoteRunId));
            const sameRun = !staleTerminatedRun && (!entry.activeRunId || !remoteRunId || entry.activeRunId === remoteRunId);
            if (remoteStartedAt !== undefined && sameRun) {
              entry.startedAt = remoteStartedAt;
              entry.authoritative = true;
              if (remoteRunId) entry.activeRunId = remoteRunId;
              publish(sid, remoteStartedAt);
            }
          }
          continue;
        }

        if (session.running && !pendingCreate) {
          const timing = resolveStart(entry, readRunningEventMeta(session));
          entries.set(sid, {
            running: true,
            version: entry?.version ?? token.sinceVersion,
            startedAt: timing.startedAt,
            activeRunId: timing.activeRunId,
            authoritative: timing.authoritative,
          });
          publish(sid, timing.startedAt);
        } else if (entry) {
          entries.delete(sid);
          publish(sid, undefined);
        }
      }

      for (const [sid, entry] of entries) {
        if (!present.has(sid) && entry.version <= token.sinceVersion) {
          entries.delete(sid);
          publish(sid, undefined);
        }
      }
      for (const sid of terminatedMessageIds.keys()) if (!present.has(sid)) terminatedMessageIds.delete(sid);
      for (const sid of terminatedRunIds.keys()) if (!present.has(sid)) terminatedRunIds.delete(sid);

      indexedListRef = next;
      listIndex.clear();
      for (const [sid, idx] of newIndex) listIndex.set(sid, idx);
      return next;
    },

    getRunStartedAt(sessionId: string | null | undefined): number | undefined {
      if (!sessionId || isPendingCreateSessionId(sessionId)) return undefined;
      const entry = entries.get(sessionId);
      return entry?.running ? entry.startedAt : undefined;
    },

    getActiveRunId(sessionId: string | null | undefined): string | undefined {
      if (!sessionId || isPendingCreateSessionId(sessionId)) return undefined;
      const entry = entries.get(sessionId);
      return entry?.running ? entry.activeRunId : undefined;
    },

    getIndexedCount: () => listIndex.size,

    reset() {
      refreshSeq += 1;
      eventVersion = 0;
      if (shouldPublish) for (const sid of entries.keys()) publishRunClockValue(sid, undefined);
      entries.clear();
      terminatedMessageIds.clear();
      terminatedRunIds.clear();
      indexedListRef = null;
      listIndex.clear();
    },
  };
}
