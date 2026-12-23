import { effect, signal } from "nsh";
import type { ComputeJob, DroneClient } from "../../client";

export interface SharedClockStats {
  readonly subscribers: number;
  readonly running: boolean;
  readonly visible: boolean;
  readonly ticks: number;
}

export interface SharedClock {
  now(): number;
  isVisible(): boolean;
  setVisible(visible: boolean): void;
  acquire(): () => void;
  stats(): SharedClockStats;
}

/**
 * Reference-counted shared 1Hz clock.
 * Collapses N active cards into a single `setInterval`, pauses immediately when
 * invisible or when subscriber count drops to 0 (zero idle wakeups).
 */
export function createSharedClock(
  intervalMs = 1000,
  nowFn: () => number = () => Date.now(),
): SharedClock {
  const tick = signal<number>(nowFn());
  const visible = signal<boolean>(true);
  let subscribers = 0;
  let ticks = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const start = () => {
    if (timer !== null || subscribers <= 0 || !visible()) return;
    timer = setInterval(() => {
      ticks += 1;
      tick.set(nowFn());
    }, intervalMs);
  };

  const setVisible = (next: boolean) => {
    if (visible() === next) return;
    visible.set(next);
    if (!next) {
      stop();
    } else if (subscribers > 0) {
      tick.set(nowFn());
      start();
    }
  };

  const acquire = () => {
    let released = false;
    subscribers += 1;
    if (subscribers === 1 && visible()) {
      start();
      queueMicrotask(() => {
        if (subscribers > 0 && visible()) tick.set(nowFn());
      });
    }
    return () => {
      if (released) return;
      released = true;
      subscribers = Math.max(0, subscribers - 1);
      if (subscribers === 0) stop();
    };
  };

  return {
    now: () => tick(),
    isVisible: () => visible(),
    setVisible,
    acquire,
    stats: () => ({
      subscribers,
      running: timer !== null,
      visible: visible(),
      ticks,
    }),
  };
}

export const sharedClock = createSharedClock(1000);

export function useSharedClockNow(
  active: () => boolean,
  clock: SharedClock = sharedClock,
): () => number {
  effect(() => {
    if (!active()) return;
    return clock.acquire();
  });
  return () => (active() ? clock.now() : Date.now());
}

export const LIVE_POLL_BASE_MS = 1500;
export const LIVE_POLL_MAX_MS = 6000;
const LIVE_TAIL_MAX_LINES = 40;
const LIVE_TAIL_MAX_CHARS = 4096;

export interface IncrementalLogChunk {
  readonly text: string;
  readonly offset?: number;
  readonly cursor?: string;
  readonly incremental?: boolean;
}

export interface LiveLogRequestOptions {
  readonly projectDir?: string;
  readonly offset?: number;
  readonly cursor?: string;
}

export interface LiveLogApplyResult {
  readonly changed: boolean;
  readonly fullText: string;
  readonly tailText: string;
  readonly nextDelayMs: number;
}

/**
 * Bounded O(1) tail extraction equivalent to
 * `raw.split("\n").slice(-40).join("\n").slice(-4096)` without splitting full logs.
 */
export function extractLogTail(raw: string): string {
  if (!raw) return "";
  const floor = Math.max(0, raw.length - LIVE_TAIL_MAX_CHARS);
  let newlines = 0;
  for (let i = raw.length - 1; i >= floor; i--) {
    if (raw.charCodeAt(i) === 10) {
      newlines += 1;
      if (newlines >= LIVE_TAIL_MAX_LINES) {
        return raw.slice(i + 1);
      }
    }
  }
  return floor === 0 ? raw : raw.slice(floor);
}

export function nextLivePollDelayMs(unchangedStreak: number): number {
  if (unchangedStreak <= 0) return LIVE_POLL_BASE_MS;
  if (unchangedStreak === 1) return 2500;
  if (unchangedStreak === 2) return 4000;
  return LIVE_POLL_MAX_MS;
}

/**
 * Incremental cursor/offset tracker for live job log polling.
 * Supports cursor-aware backends natively and avoids redundant re-renders/splits on legacy hosts.
 */
export function createLiveLogTracker() {
  let fullText = "";
  let tailText = "";
  let offset = 0;
  let cursor: string | undefined;
  let unchangedStreak = 0;

  const reset = () => {
    fullText = "";
    tailText = "";
    offset = 0;
    cursor = undefined;
    unchangedStreak = 0;
  };

  const buildRequestOptions = (projectDir?: string): LiveLogRequestOptions | undefined => {
    if (!projectDir && offset === 0 && cursor === undefined) return undefined;
    return {
      ...(projectDir ? { projectDir } : {}),
      ...(offset > 0 ? { offset } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
    };
  };

  const apply = (raw: string | IncrementalLogChunk): LiveLogApplyResult => {
    let changed = false;

    if (typeof raw === "string") {
      if (raw.length === offset && raw === fullText) {
        changed = false;
      } else if (offset > 0 && raw.length > offset && raw.startsWith(fullText)) {
        const delta = raw.slice(offset);
        fullText = raw;
        offset = raw.length;
        tailText = extractLogTail(tailText + delta);
        changed = delta.length > 0;
      } else {
        fullText = raw;
        offset = raw.length;
        tailText = extractLogTail(raw);
        changed = true;
      }
    } else {
      const chunk = raw.text ?? "";
      const isAppend = raw.incremental !== false && offset > 0;
      if (chunk.length > 0) {
        fullText = isAppend ? fullText + chunk : chunk;
        tailText = isAppend ? extractLogTail(tailText + chunk) : extractLogTail(chunk);
        changed = true;
      } else if (!isAppend && fullText.length > 0) {
        fullText = "";
        tailText = "";
        changed = true;
      }
      offset = raw.offset !== undefined ? raw.offset : fullText.length;
      if (raw.cursor !== undefined) cursor = raw.cursor;
    }

    unchangedStreak = changed ? 0 : unchangedStreak + 1;
    return {
      changed,
      fullText,
      tailText,
      nextDelayMs: nextLivePollDelayMs(unchangedStreak),
    };
  };

  return {
    reset,
    buildRequestOptions,
    apply,
    getOffset: () => offset,
    getCursor: () => cursor,
    getTail: () => tailText,
    getFullText: () => fullText,
  };
}

export interface JobOutputProps {
  readonly job: ComputeJob;
  readonly ops: DroneClient["ops"];
  readonly projectDir?: string;
}

const isJobActive = (job: ComputeJob) => job.state === "running" || job.state === "queued";

/** Incremental live log poller with offset/cursor tracking, adaptive backoff, and visibility pause. */
export function useJobOutput(
  props: JobOutputProps,
  expanded: () => boolean,
  visible: () => boolean,
) {
  const text = signal("");
  const tail = signal("");
  const cursor = signal<string | undefined>(undefined);
  const busy = signal(false);
  const error = signal(false);
  const tracker = createLiveLogTracker();
  let trackedKey = "";
  let revision = 0;

  const load = async (id: string, live: boolean, offset?: string): Promise<number> => {
    const request = ++revision;
    busy.set(true);
    error.set(false);
    try {
      const ops = props.ops;
      if (!live && ops.getJobPage) {
        const logOpts = props.projectDir ? { projectDir: props.projectDir } : undefined;
        const page = await ops.getJobPage(id, offset, logOpts);
        if (request !== revision) return 0;
        if (offset) {
          text.set(id.startsWith("direct-") ? `${page.text}${text()}` : `${text()}${page.text}`);
        } else {
          text.set(page.text);
        }
        cursor.set(page.cursor);
        return 0;
      }
      const liveOpts = live
        ? tracker.buildRequestOptions(props.projectDir)
        : (props.projectDir ? { projectDir: props.projectDir } : undefined);
      const raw = (await ops.getJobLog(id, liveOpts)) as string | IncrementalLogChunk;
      if (request !== revision) return 0;
      if (live) {
        const merged = tracker.apply(raw);
        if (merged.changed || !text()) {
          text.set(merged.fullText);
          tail.set(merged.tailText);
        }
        cursor.set(tracker.getCursor());
        return merged.nextDelayMs;
      }
      text.set(typeof raw === "string" ? raw : raw.text);
      cursor.set(undefined);
      return 0;
    } catch {
      if (request === revision) error.set(true);
      return 3000;
    } finally {
      if (request === revision) busy.set(false);
    }
  };

  effect(() => {
    const id = props.job.id;
    const live = isJobActive(props.job);
    const dir = props.projectDir ?? "";
    const key = `${id}\0${live ? 1 : 0}\0${dir}`;
    if (key !== trackedKey) {
      trackedKey = key;
      tracker.reset();
      text.set("");
      tail.set("");
      cursor.set(undefined);
    }
    if (!expanded() || !visible()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = async () => {
      const nextDelay = await load(id, live);
      if (!stopped && live && visible()) {
        timer = setTimeout(follow, nextDelay || LIVE_POLL_BASE_MS);
      }
    };
    void follow();
    return () => {
      stopped = true;
      revision++;
      if (timer !== undefined) clearTimeout(timer);
    };
  });

  return { text, tail, cursor, busy, error, load };
}
