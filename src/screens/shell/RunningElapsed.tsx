import { effect, signal, Text } from "nsh";
import {
  getSessionRunStartedAt,
  subscribeSessionRunStartedAt,
} from "../../app/session-running-state";
import { language } from "../../i18n";
import { palette, TYPOGRAPHY } from "../../theme";

export interface RunningElapsedProps {
  readonly sessionId?: string;
  /** Explicit / authoritative start timestamp (epoch ms). Takes precedence over tracked state. */
  readonly startedAt?: number;
  /** When false (e.g. hidden/background pane), unsubscribes this row from the shared clock. */
  readonly active?: boolean;
  readonly testID?: string;
  readonly color?: string;
}

export interface RunningClockDriver {
  readonly now: () => number;
  readonly setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
}

const DEFAULT_CLOCK_DRIVER: RunningClockDriver = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Formats an active turn duration for compact monospace sidebar display:
 * - `< 60s`  -> `0s`..`59s`
 * - `1m..59m` -> `1m 00s`..`59m 59s`
 * - `>= 1h`  -> `1h 00m`..
 */
export function formatRunningElapsed(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m ${pad2(totalSeconds % 60)}s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  return `${hours}h ${pad2(totalMinutes % 60)}m`;
}

// ---------------------------------------------------------------------------
// Module-level ref-counted shared second-aligned clock (lives in shell/, NOT motion/)
// ---------------------------------------------------------------------------

type ClockListener = (nowMs: number) => void;

let activeDriver: RunningClockDriver = DEFAULT_CLOCK_DRIVER;
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let visibilityBound = false;
const listeners = new Set<ClockListener>();

function nextSecondDelayMs(nowMs: number): number {
  const mod = ((nowMs % 1000) + 1000) % 1000;
  return mod === 0 ? 1000 : 1000 - mod;
}

function clearScheduledTick(): void {
  if (timer !== null) {
    activeDriver.clearTimeout(timer);
    timer = null;
  }
}

function notifyListeners(nowMs: number): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(nowMs);
    } catch {
      // Isolate individual subscriber failures so the shared clock stays alive.
    }
  }
}

function scheduleNextTick(): void {
  if (timer !== null || paused || listeners.size === 0) return;
  const delay = nextSecondDelayMs(activeDriver.now());
  timer = activeDriver.setTimeout(() => {
    timer = null;
    if (paused || listeners.size === 0) return;
    try {
      notifyListeners(activeDriver.now());
    } finally {
      scheduleNextTick();
    }
  }, delay);
}

function handleVisibilityChange(): void {
  const doc = (globalThis as { document?: { hidden?: boolean } }).document;
  if (!doc) return;
  setRunningClockPaused(Boolean(doc.hidden));
}

function bindVisibilityOnce(): void {
  if (visibilityBound) return;
  const doc = (
    globalThis as {
      document?: {
        addEventListener?: (type: string, fn: () => void) => void;
        hidden?: boolean;
      };
    }
  ).document;
  if (doc && typeof doc.addEventListener === "function") {
    visibilityBound = true;
    paused = Boolean(doc.hidden);
    doc.addEventListener("visibilitychange", handleVisibilityChange);
  }
}

/** Pauses or resumes the shared clock; resuming immediately snaps subscribers to `now()`. */
export function setRunningClockPaused(nextPaused: boolean): void {
  if (paused === nextPaused) return;
  paused = nextPaused;
  if (paused) {
    clearScheduledTick();
    return;
  }
  if (listeners.size === 0) return;
  try {
    notifyListeners(activeDriver.now());
  } finally {
    scheduleNextTick();
  }
}

/**
 * Subscribes a listener to the single shared second-aligned clock.
 * Starts on first subscriber, stops cleanly when the last subscriber unsubscribes.
 */
export function subscribeRunningClock(listener: ClockListener): () => void {
  bindVisibilityOnce();
  listeners.add(listener);
  if (timer === null && !paused) {
    scheduleNextTick();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearScheduledTick();
    }
  };
}

export function getRunningClockSubscriberCount(): number {
  return listeners.size;
}

export function isRunningClockActive(): boolean {
  return timer !== null;
}

export function setRunningClockDriverForTests(driver: RunningClockDriver | null): void {
  clearScheduledTick();
  activeDriver = driver ?? DEFAULT_CLOCK_DRIVER;
  if (listeners.size > 0 && !paused) scheduleNextTick();
}

export function resetRunningClockForTests(): void {
  clearScheduledTick();
  listeners.clear();
  paused = false;
  activeDriver = DEFAULT_CLOCK_DRIVER;
}

/**
 * Self-contained live elapsed timer for a running sidebar session row.
 * Subscribes only its own text signal to the shared second-aligned clock so
 * ticking never re-renders or re-sorts the sidebar list.
 */
export function RunningElapsed(props: RunningElapsedProps) {
  const trackedStart = signal<number | undefined>(
    props.sessionId ? getSessionRunStartedAt(props.sessionId) : undefined,
  );
  const nowMs = signal<number>(activeDriver.now());

  effect(() => {
    const sid = props.sessionId;
    if (!sid) {
      trackedStart.set(undefined);
      return;
    }
    if (typeof props.startedAt === "number" && Number.isFinite(props.startedAt) && props.startedAt > 0) {
      return;
    }
    trackedStart.set(getSessionRunStartedAt(sid));
    return subscribeSessionRunStartedAt(sid, () => {
      trackedStart.set(getSessionRunStartedAt(sid));
      nowMs.set(activeDriver.now());
    });
  });

  const resolvedStart = (): number | undefined => {
    const explicit = props.startedAt;
    if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) {
      return explicit;
    }
    return trackedStart();
  };

  effect(() => {
    const start = resolvedStart();
    if (start === undefined || props.active === false) return;
    nowMs.set(activeDriver.now());
    return subscribeRunningClock((ts) => {
      nowMs.set(ts);
    });
  });

  const label = (): string => {
    const start = resolvedStart();
    if (start === undefined) {
      return language() === "zh" ? "运行中" : "Running";
    }
    return formatRunningElapsed(nowMs() - start);
  };

  return (
    <Text
      testID={props.testID ?? (props.sessionId ? `running-elapsed-${props.sessionId}` : "running-elapsed")}
      style={{
        color: props.color ?? palette().inkSubtle,
        fontSize: TYPOGRAPHY.fontSize.dense,
        fontFamily: "monospace",
        fontVariant: [...TYPOGRAPHY.tabularNums],
        numberOfLines: 1,
        textAlign: "right",
      }}
    >
      {label()}
    </Text>
  );
}
