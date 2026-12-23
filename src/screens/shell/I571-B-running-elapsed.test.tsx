import { expect, test } from "nsh/test";
import type { SessionSummary } from "../../client";
import {
  createSessionRunningTracker,
  getSessionRunStartedAt,
  isPendingCreateSessionId,
  mergeSessionsWithLocalRunning,
  readActiveRunId,
  readRunStartedAt,
  resetSessionRunClock,
  setSessionRunning,
  subscribeSessionRunStartedAt,
} from "../../app/session-running-state";
import {
  formatRunningElapsed,
  getRunningClockSubscriberCount,
  isRunningClockActive,
  resetRunningClockForTests,
  setRunningClockDriverForTests,
  setRunningClockPaused,
  subscribeRunningClock,
} from "./RunningElapsed";

function makeSession(
  id: string,
  running: boolean,
  extra?: Partial<SessionSummary> & { runStartedAt?: number; activeRunId?: string },
): SessionSummary {
  return {
    id,
    title: `Session ${id}`,
    cwd: "/tmp/proj",
    botId: "bee",
    updatedAt: 1_765_500_000_000,
    messageCount: 1,
    running,
    ...extra,
  } as SessionSummary;
}

interface FakeTimerTask {
  readonly id: number;
  readonly dueAt: number;
  readonly fn: () => void;
  cancelled: boolean;
}

function createFakeClock(initialMs: number) {
  let nowMs = initialMs;
  let nextId = 1;
  const tasks = new Map<number, FakeTimerTask>();

  const driver = {
    now: () => nowMs,
    setTimeout(fn: () => void, ms: number) {
      const id = nextId++;
      tasks.set(id, { id, dueAt: nowMs + Math.max(0, ms), fn, cancelled: false });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout(handle: ReturnType<typeof setTimeout>) {
      const id = handle as unknown as number;
      const task = tasks.get(id);
      if (task) {
        task.cancelled = true;
        tasks.delete(id);
      }
    },
  };

  const advanceBy = (ms: number) => {
    const target = nowMs + ms;
    while (true) {
      let earliest: FakeTimerTask | null = null;
      for (const task of tasks.values()) {
        if (!task.cancelled && task.dueAt <= target) {
          if (!earliest || task.dueAt < earliest.dueAt) earliest = task;
        }
      }
      if (!earliest) break;
      nowMs = earliest.dueAt;
      tasks.delete(earliest.id);
      earliest.fn();
    }
    nowMs = target;
  };

  const jumpTo = (targetMs: number) => {
    nowMs = targetMs;
  };

  return {
    driver,
    now: () => nowMs,
    pendingCount: () => tasks.size,
    nextDelayMs: () => {
      let earliest: FakeTimerTask | null = null;
      for (const task of tasks.values()) {
        if (!earliest || task.dueAt < earliest.dueAt) earliest = task;
      }
      return earliest ? earliest.dueAt - nowMs : null;
    },
    advanceBy,
    jumpTo,
  };
}

test("formatRunningElapsed formats seconds, minutes, hours and clamps negatives", () => {
  expect(formatRunningElapsed(-5_000)).toBe("0s");
  expect(formatRunningElapsed(Number.NaN)).toBe("0s");
  expect(formatRunningElapsed(0)).toBe("0s");
  expect(formatRunningElapsed(999)).toBe("0s");
  expect(formatRunningElapsed(12_400)).toBe("12s");
  expect(formatRunningElapsed(59_999)).toBe("59s");
  expect(formatRunningElapsed(60_000)).toBe("1m 00s");
  expect(formatRunningElapsed(84_000)).toBe("1m 24s");
  expect(formatRunningElapsed(725_000)).toBe("12m 05s");
  expect(formatRunningElapsed(3_599_999)).toBe("59m 59s");
  expect(formatRunningElapsed(3_600_000)).toBe("1h 00m");
  expect(formatRunningElapsed(3_720_000)).toBe("1h 02m");
  expect(formatRunningElapsed(36_000_000)).toBe("10h 00m");
});

test("shared clock aligns to second boundaries across 59s -> 1m 00s -> 1h 00m", () => {
  const startedAt = 1_765_500_000_000;
  // Mount at 58.350s elapsed -> first tick must align to 650ms (59.000s)
  const fake = createFakeClock(startedAt + 58_350);
  setRunningClockDriverForTests(fake.driver);

  const seen: string[] = [];
  const unsub = subscribeRunningClock((ts) => {
    seen.push(formatRunningElapsed(ts - startedAt));
  });

  try {
    expect(getRunningClockSubscriberCount()).toBe(1);
    expect(isRunningClockActive()).toBe(true);
    expect(fake.pendingCount()).toBe(1);
    expect(fake.nextDelayMs()).toBe(650);

    fake.advanceBy(650); // 59.000s
    expect(seen).toEqual(["59s"]);
    expect(fake.nextDelayMs()).toBe(1000);

    fake.advanceBy(1000); // 60.000s
    expect(seen).toEqual(["59s", "1m 00s"]);

    fake.advanceBy(1000); // 61.000s
    expect(seen).toEqual(["59s", "1m 00s", "1m 01s"]);

    // Background sleep across 1h boundary, then wake -> immediately recomputes from wall clock
    setRunningClockPaused(true);
    expect(isRunningClockActive()).toBe(false);
    expect(fake.pendingCount()).toBe(0);

    fake.jumpTo(startedAt + 3_599_200);
    setRunningClockPaused(false);
    expect(seen[seen.length - 1]).toBe("59m 59s");
    expect(fake.nextDelayMs()).toBe(800);

    fake.advanceBy(800); // 3600.000s -> 1h 00m
    expect(seen[seen.length - 1]).toBe("1h 00m");
  } finally {
    unsub();
    resetRunningClockForTests();
  }
});

test("20 concurrent subscribers share a single timer and stop cleanly at zero", () => {
  const fake = createFakeClock(1_765_500_000_250);
  setRunningClockDriverForTests(fake.driver);

  const counts = new Array<number>(20).fill(0);
  const unsubs: Array<() => void> = [];

  try {
    for (let i = 0; i < 20; i += 1) {
      unsubs.push(
        subscribeRunningClock(() => {
          counts[i] = counts[i]! + 1;
        }),
      );
    }

    expect(getRunningClockSubscriberCount()).toBe(20);
    expect(fake.pendingCount()).toBe(1);
    expect(fake.nextDelayMs()).toBe(750);

    fake.advanceBy(750);
    expect(counts.every((c) => c === 1)).toBe(true);

    // Unsubscribe 19 rows -> still exactly 1 timer active
    for (let i = 0; i < 19; i += 1) unsubs[i]!();
    expect(getRunningClockSubscriberCount()).toBe(1);
    expect(fake.pendingCount()).toBe(1);

    fake.advanceBy(1000);
    expect(counts[19]).toBe(2);
    expect(counts[0]).toBe(1);

    // Unsubscribe last row -> zero timers, zero idle wakeups
    unsubs[19]!();
    expect(getRunningClockSubscriberCount()).toBe(0);
    expect(isRunningClockActive()).toBe(false);
    expect(fake.pendingCount()).toBe(0);
  } finally {
    resetRunningClockForTests();
  }
});

test("tracker handles cold/warm start, authoritative runStartedAt override, cross-tool stability, and optimistic sessions", () => {
  let clock = 1_765_500_010_000;
  resetSessionRunClock();
  const tracker = createSessionRunningTracker({ now: () => clock, publish: true });
  const notifications: Array<number | undefined> = [];
  const unsubClock = subscribeSessionRunStartedAt("s-warm", () => {
    notifications.push(getSessionRunStartedAt("s-warm"));
  });

  try {
    expect(readRunStartedAt({ runStartedAt: 12345 })).toBe(12345);
    expect(readRunStartedAt({ runStartedAt: -1 })).toBeUndefined();
    expect(readActiveRunId({ activeRunId: "run-9" })).toBe("run-9");
    expect(readActiveRunId({ activeRunId: "" })).toBeUndefined();
    expect(isPendingCreateSessionId("optimistic-123-1")).toBe(true);
    expect(isPendingCreateSessionId("sess-real")).toBe(false);

    // Cold start hydration: s-cold carries authoritative runStartedAt, s-no-ts falls back to first-seen
    const coldToken = tracker.beginRefresh();
    const hydrated = tracker.commitRefresh(coldToken, [
      makeSession("s-cold", true, { runStartedAt: 1_765_500_002_000, activeRunId: "run-cold" }),
      makeSession("s-no-ts", true),
      makeSession("s-warm", false),
      makeSession("optimistic-99-1", true),
    ])!;
    expect(tracker.getRunStartedAt("s-cold")).toBe(1_765_500_002_000);
    expect(tracker.getRunStartedAt("s-no-ts")).toBe(1_765_500_010_000);
    expect(tracker.getRunStartedAt("optimistic-99-1")).toBeUndefined();
    expect(getSessionRunStartedAt("optimistic-99-1")).toBeUndefined();

    // Warm start without remote runStartedAt uses local first-seen timestamp
    let list = tracker.record(hydrated, "s-warm", true, "m-1");
    expect(tracker.getRunStartedAt("s-warm")).toBe(1_765_500_010_000);
    expect(getSessionRunStartedAt("s-warm")).toBe(1_765_500_010_000);

    // Cross-tool events in the same turn must NOT reset startedAt
    clock = 1_765_500_025_000;
    const sameRef = list;
    list = tracker.record(list, "s-warm", true, "m-1");
    expect(list).toBe(sameRef);
    expect(tracker.getRunStartedAt("s-warm")).toBe(1_765_500_010_000);

    // Remote authoritative runStartedAt overrides local fallback and notifies subscriber
    list = tracker.record(list, "s-warm", true, "m-1", {
      runStartedAt: 1_765_500_006_000,
      activeRunId: "run-warm-1",
    });
    expect(tracker.getRunStartedAt("s-warm")).toBe(1_765_500_006_000);
    expect(tracker.getActiveRunId("s-warm")).toBe("run-warm-1");
    expect(notifications).toEqual([1_765_500_010_000, 1_765_500_006_000]);

    // Subsequent chunk without runStartedAt preserves authoritative timestamp
    clock = 1_765_500_040_000;
    list = tracker.record(list, "s-warm", true, "m-1");
    expect(tracker.getRunStartedAt("s-warm")).toBe(1_765_500_006_000);

    // Optimistic session marked running stays excluded from run clock
    tracker.record(list, "optimistic-99-1", true, "m-opt", { runStartedAt: 1_765_500_001_000 });
    expect(tracker.getRunStartedAt("optimistic-99-1")).toBeUndefined();
    expect(getSessionRunStartedAt("optimistic-99-1")).toBeUndefined();

    // Refresh without runStartedAt does NOT reset s-cold
    clock = 1_765_500_050_000;
    const reconnectToken = tracker.beginRefresh();
    tracker.commitRefresh(reconnectToken, [
      makeSession("s-cold", true),
      makeSession("s-no-ts", true),
      makeSession("s-warm", true),
    ]);
    expect(tracker.getRunStartedAt("s-cold")).toBe(1_765_500_002_000);
    expect(tracker.getRunStartedAt("s-no-ts")).toBe(1_765_500_010_000);
    expect(tracker.getRunStartedAt("s-warm")).toBe(1_765_500_006_000);
  } finally {
    unsubClock();
    tracker.reset();
    resetSessionRunClock();
  }
});

test("late done events cannot kill a newer run (by activeRunId or superseded messageId)", () => {
  let clock = 1_765_500_000_000;
  const tracker = createSessionRunningTracker({ now: () => clock });
  let list = [makeSession("s-1", false)];

  // Turn 1 finishes cleanly with m-1 / run-1
  list = tracker.record(list, "s-1", true, "m-1", { activeRunId: "run-1", runStartedAt: clock });
  list = tracker.record(list, "s-1", false, "m-1", { activeRunId: "run-1" });
  expect(list[0]?.running).toBe(false);
  expect(tracker.getRunStartedAt("s-1")).toBeUndefined();

  // Turn 2 starts with m-2 / run-2
  clock += 30_000;
  list = tracker.record(list, "s-1", true, "m-2", { activeRunId: "run-2", runStartedAt: clock });
  expect(list[0]?.running).toBe(true);
  expect(tracker.getRunStartedAt("s-1")).toBe(clock);

  // Late done for run-1 or m-1 must NOT stop run-2
  const stableRef = list;
  list = tracker.record(list, "s-1", false, "m-1", { activeRunId: "run-1" });
  expect(list).toBe(stableRef);
  expect(list[0]?.running).toBe(true);
  expect(tracker.getRunStartedAt("s-1")).toBe(clock);

  // Late done for unknown older runId while run-2 is active must NOT stop run-2
  list = tracker.record(list, "s-1", false, "m-old", { activeRunId: "run-0" });
  expect(list).toBe(stableRef);
  expect(list[0]?.running).toBe(true);

  // Late done matching superseded m-1 without activeRunId must NOT stop m-2
  list = tracker.record(list, "s-1", false, "m-1");
  expect(list).toBe(stableRef);
  expect(list[0]?.running).toBe(true);

  // Matching stale refresh carrying run-1 timestamp must NOT overwrite run-2 startedAt
  const token = tracker.beginRefresh();
  list = tracker.record(list, "s-1", true, "m-2", { activeRunId: "run-2", runStartedAt: clock });
  tracker.commitRefresh(token, [
    makeSession("s-1", true, { activeRunId: "run-1", runStartedAt: 1_765_499_999_000 }),
  ]);
  expect(tracker.getRunStartedAt("s-1")).toBe(clock);

  // Proper done for run-2 stops cleanly
  list = tracker.record(list, "s-1", false, "m-2", { activeRunId: "run-2" });
  expect(list[0]?.running).toBe(false);
  expect(tracker.getRunStartedAt("s-1")).toBeUndefined();
});

test("O(1) index stays accurate and referentially stable across 1,000 sessions", () => {
  const tracker = createSessionRunningTracker({ now: () => 1_765_500_000_000 });
  const initial: SessionSummary[] = [];
  for (let i = 0; i < 1000; i += 1) {
    initial.push(makeSession(`s-${i}`, false));
  }

  // Flip last session (index 999) false -> true
  let list = tracker.record(initial, "s-999", true, "m-999");
  expect(list).not.toBe(initial);
  expect(list[999]?.running).toBe(true);
  expect(list[0]?.running).toBe(false);
  expect(tracker.getIndexedCount()).toBe(1000);

  // Repeated streaming chunks on already-running s-999 keep exact array ref
  const steadyRef = list;
  for (let i = 0; i < 500; i += 1) {
    list = tracker.record(list, "s-999", true, "m-999");
  }
  expect(list).toBe(steadyRef);

  // mergeSessionsWithLocalRunning preserves newer overrides in a single O(S) pass
  const overrides = new Map([
    ["s-0", { running: true, version: 5 }],
    ["s-500", { running: true, version: 1 }],
    ["s-999", { running: true, version: 6 }],
  ]);
  const merged = mergeSessionsWithLocalRunning(initial, overrides, 2);
  expect(merged[0]?.running).toBe(true);
  expect(merged[500]?.running).toBe(false);
  expect(merged[999]?.running).toBe(true);

  // Pure helper remains backward-compatible
  expect(setSessionRunning(initial, "s-999", false)).toBe(initial);
  expect(setSessionRunning(initial, "s-999", true)[999]?.running).toBe(true);
});

test("regression: throwing clock subscriber cannot kill shared clock, and stale terminated run cannot poison a newer run", () => {
  resetRunningClockForTests();
  const fake = createFakeClock(1_765_500_000_000);
  setRunningClockDriverForTests(fake.driver);
  try {
    let healthyTicks = 0;
    const unsubBad = subscribeRunningClock(() => {
      throw new Error("boom");
    });
    const unsubGood = subscribeRunningClock(() => {
      healthyTicks += 1;
    });
    fake.advanceBy(1000);
    expect(healthyTicks).toBe(1);
    expect(isRunningClockActive()).toBe(true);
    fake.advanceBy(1000);
    expect(healthyTicks).toBe(2);
    unsubBad();
    unsubGood();
    expect(isRunningClockActive()).toBe(false);
  } finally {
    resetRunningClockForTests();
  }

  let now = 1000;
  const tracker = createSessionRunningTracker({ now: () => now });
  let list: SessionSummary[] = [makeSession("s1", false)];
  list = tracker.record(list, "s1", true, "m1", { activeRunId: "run-1", runStartedAt: 1000 });
  const staleToken = tracker.beginRefresh();
  list = tracker.record(list, "s1", false, "m1", { activeRunId: "run-1" });
  now = 5000;
  list = tracker.record(list, "s1", true, "m2");
  tracker.commitRefresh(staleToken, [makeSession("s1", true, { activeRunId: "run-1", runStartedAt: 1000 })]);
  expect(tracker.getRunStartedAt("s1")).toBe(5000);
  expect(tracker.getActiveRunId("s1")).toBeUndefined();
  list = tracker.record(list, "s1", false, "m2", { activeRunId: "run-2" });
  expect(list[0]?.running).toBe(false);
});
