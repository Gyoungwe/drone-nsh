import { afterEach, beforeEach, describe, expect, test } from "nsh/test";
import type { DroneEvent, SessionSummary } from "../client";
import {
  ACTIVITY_DONE_RETENTION_MS,
  ACTIVITY_TOOL_DWELL_MS,
  beginSessionActivityRefresh,
  clearSessionActivity,
  clearTransientDoneActivity,
  getSessionActivity,
  hydrateSessionActivities,
  ingestDroneActivityEvent,
  resetSessionActivities,
  resolvePriorityRailActivity,
  resolveSessionDisplayActivity,
  setSessionActivityClockForTests,
  subscribeSessionActivity,
} from "./session-activity-store";

interface FakeTimer {
  id: number;
  at: number;
  fn: () => void;
  cleared: boolean;
}

function createFakeClock(start = 10_000) {
  let now = start;
  let nextId = 1;
  const timers: FakeTimer[] = [];

  const driver = {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.push({ id, at: now + Math.max(0, ms), fn, cleared: false });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (id: ReturnType<typeof setTimeout>) => {
      const numeric = id as unknown as number;
      const hit = timers.find((t) => t.id === numeric);
      if (hit) hit.cleared = true;
    },
  };

  const advance = (ms: number) => {
    const target = now + ms;
    while (true) {
      const due = timers
        .filter((t) => !t.cleared && t.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.cleared = true;
      now = due.at;
      due.fn();
    }
    now = target;
  };

  const activeTimerCount = () => timers.filter((t) => !t.cleared).length;

  return { driver, advance, activeTimerCount };
}

function makeSession(overrides: Partial<SessionSummary> & { id: string }): SessionSummary {
  return {
    title: overrides.id,
    cwd: "/research/demo",
    updatedAt: 1000,
    botId: "bee",
    messageCount: 1,
    running: false,
    archived: false,
    ...overrides,
  };
}

describe("session-activity-store", () => {
  let fake: ReturnType<typeof createFakeClock>;

  beforeEach(() => {
    fake = createFakeClock();
    setSessionActivityClockForTests(fake.driver);
    resetSessionActivities();
  });

  afterEach(() => {
    resetSessionActivities();
    setSessionActivityClockForTests(undefined);
  });

  test("enforces 220ms minimum dwell debounce for rapid regular tool transitions", () => {
    ingestDroneActivityEvent(
      {
        type: "tool_stage",
        sessionId: "s1",
        messageId: "m1",
        stage: "bash",
        phase: "running",
        activityKind: "terminal",
        activityLabel: "执行终端命令",
      } as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("terminal");

    fake.advance(50);
    ingestDroneActivityEvent(
      {
        type: "tool_stage",
        sessionId: "s1",
        messageId: "m1",
        stage: "python",
        phase: "running",
        activityKind: "python",
        activityLabel: "运行 Python 分析",
      } as DroneEvent,
      "s1",
    );
    // Still dwelling on terminal before 220ms elapses
    expect(getSessionActivity("s1")?.kind).toBe("terminal");

    // Another rapid switch coalesces into the latest pending activity
    fake.advance(50);
    ingestDroneActivityEvent(
      {
        type: "tool_stage",
        sessionId: "s1",
        messageId: "m1",
        stage: "rscript",
        phase: "running",
        activityKind: "r_lang",
        activityLabel: "运行 R 统计脚本",
      } as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("terminal");

    // Advance remaining dwell time (total 220ms from initial commit)
    fake.advance(ACTIVITY_TOOL_DWELL_MS - 100);
    expect(getSessionActivity("s1")?.kind).toBe("r_lang");
    expect(getSessionActivity("s1")?.label).toBe("运行 R 统计脚本");
    expect(fake.activeTimerCount()).toBe(0);
  });

  test("high-priority states (waiting_user / error / done) preempt immediately with 0ms delay", () => {
    ingestDroneActivityEvent(
      {
        type: "tool_stage",
        sessionId: "s1",
        messageId: "m1",
        stage: "python",
        phase: "running",
        activityKind: "python",
        activityLabel: "运行 Python 分析",
      } as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("python");

    // Queue a debounced transition
    fake.advance(20);
    ingestDroneActivityEvent(
      {
        type: "tool_stage",
        sessionId: "s1",
        messageId: "m1",
        stage: "literature",
        phase: "running",
        activityKind: "literature",
        activityLabel: "检索文献",
      } as DroneEvent,
      "s1",
    );
    expect(fake.activeTimerCount()).toBe(1);

    // permission_request preempts with 0ms delay and cancels pending dwell timer
    ingestDroneActivityEvent(
      {
        type: "permission_request",
        request: {
          requestId: "req-1",
          sessionId: "s1",
          action: "write_file",
          subject: "report.md",
          risk: "medium",
        },
      },
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("waiting_user");
    expect(fake.activeTimerCount()).toBe(0);

    // permission_resolved transitions back to thinking
    ingestDroneActivityEvent({ type: "permission_resolved", requestId: "req-1", decision: "once" }, "s1");
    expect(getSessionActivity("s1")?.kind).toBe("thinking");

    // error preempts with 0ms delay
    ingestDroneActivityEvent(
      {
        type: "tool_stage",
        sessionId: "s1",
        messageId: "m1",
        stage: "python",
        phase: "error",
        activityLabel: "脚本执行失败",
      } as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("error");
    expect(getSessionActivity("s1")?.label).toBe("脚本执行失败");
  });

  test("non-focused session enters transient done for 3000ms then auto-clears; focused session clears immediately", () => {
    ingestDroneActivityEvent(
      { type: "stream_delta", sessionId: "bg", messageId: "m1", delta: "hello" },
      "focused",
    );
    expect(getSessionActivity("bg")?.kind).toBe("thinking");

    // Background session finishes -> transient done
    ingestDroneActivityEvent(
      { type: "stream_delta", sessionId: "bg", messageId: "m1", delta: "", done: true },
      "focused",
    );
    expect(getSessionActivity("bg")?.kind).toBe("done");
    expect(fake.activeTimerCount()).toBe(1);

    fake.advance(ACTIVITY_DONE_RETENTION_MS - 1);
    expect(getSessionActivity("bg")?.kind).toBe("done");

    fake.advance(1);
    expect(getSessionActivity("bg")).toBe(null);
    expect(fake.activeTimerCount()).toBe(0);

    // Focused session finishes -> clears immediately without transient done
    ingestDroneActivityEvent(
      { type: "stream_delta", sessionId: "focused", messageId: "m2", delta: "hi" },
      "focused",
    );
    expect(getSessionActivity("focused")?.kind).toBe("thinking");
    ingestDroneActivityEvent(
      { type: "stream_delta", sessionId: "focused", messageId: "m2", delta: "", done: true },
      "focused",
    );
    expect(getSessionActivity("focused")).toBe(null);
    expect(fake.activeTimerCount()).toBe(0);
  });

  test("resolvePriorityRailActivity ranks waiting_user > error > active tool > thinking and counts active sessions", () => {
    const sThinking = makeSession({ id: "s-think", running: true });
    const sPython = makeSession({
      id: "s-py",
      running: true,
      liveActivity: { kind: "python", label: "运行 Python 分析" },
    });
    const sError = makeSession({
      id: "s-err",
      running: false,
      liveActivity: { kind: "error", label: "执行失败" },
    });
    const sWait = makeSession({
      id: "s-wait",
      running: true,
      liveActivity: { kind: "waiting_user", label: "等待你的确认" },
    });
    const sArchived = makeSession({
      id: "s-arch",
      running: true,
      archived: true,
      liveActivity: { kind: "waiting_user", label: "等待你的确认" },
    });

    const p1 = resolvePriorityRailActivity([sThinking, sPython, sArchived]);
    expect(p1?.session.id).toBe("s-py");
    expect(p1?.activity.kind).toBe("python");
    expect(p1?.activeCount).toBe(2);

    const p2 = resolvePriorityRailActivity([sThinking, sPython, sError]);
    expect(p2?.session.id).toBe("s-err");
    expect(p2?.activity.kind).toBe("error");
    expect(p2?.activeCount).toBe(3);

    const p3 = resolvePriorityRailActivity([sThinking, sPython, sError, sWait]);
    expect(p3?.session.id).toBe("s-wait");
    expect(p3?.activity.kind).toBe("waiting_user");
    expect(p3?.activeCount).toBe(4);
  });

  test("per-session subscriptions are strictly isolated and hydration syncs liveActivity", () => {
    let callsA = 0;
    let callsB = 0;
    const unsubA = subscribeSessionActivity("sA", () => { callsA += 1; });
    const unsubB = subscribeSessionActivity("sB", () => { callsB += 1; });

    hydrateSessionActivities([
      makeSession({ id: "sA", running: true, liveActivity: { kind: "compute", label: "远端集群执行" } }),
      makeSession({ id: "sB", running: false }),
    ]);

    expect(callsA).toBe(1);
    expect(callsB).toBe(0);
    expect(getSessionActivity("sA")?.kind).toBe("compute");
    expect(getSessionActivity("sB")).toBe(null);

    clearSessionActivity("sA");
    expect(callsA).toBe(2);
    expect(callsB).toBe(0);

    unsubA();
    unsubB();
  });

  test("cancels 3000ms done timer on new turn, focus switch, archive, or deletion without wiping fresh state", () => {
    // 1) New turn starts within 3000ms -> old doneTimer cancelled, new turn survives past 3000ms
    ingestDroneActivityEvent({ type: "stream_delta", sessionId: "bg1", messageId: "m1", delta: "", done: true }, "focused");
    expect(getSessionActivity("bg1")?.kind).toBe("done");
    expect(fake.activeTimerCount()).toBe(1);

    fake.advance(1000);
    ingestDroneActivityEvent(
      { type: "tool_stage", sessionId: "bg1", messageId: "m2", stage: "python", phase: "running", activityKind: "python", activityLabel: "运行 Python 分析" } as DroneEvent,
      "focused",
    );
    expect(getSessionActivity("bg1")?.kind).toBe("python");
    expect(fake.activeTimerCount()).toBe(0);

    fake.advance(ACTIVITY_DONE_RETENTION_MS);
    expect(getSessionActivity("bg1")?.kind).toBe("python");

    // 2) Focus switch clears transient done and cancels its timer, while preserving non-transient active states
    ingestDroneActivityEvent({ type: "stream_delta", sessionId: "bg2", messageId: "m3", delta: "", done: true }, "focused");
    expect(getSessionActivity("bg2")?.kind).toBe("done");
    expect(fake.activeTimerCount()).toBe(1);

    clearTransientDoneActivity("bg2");
    expect(getSessionActivity("bg2")).toBe(null);
    expect(fake.activeTimerCount()).toBe(0);

    clearTransientDoneActivity("bg1"); // active python is NOT transient done -> preserved
    expect(getSessionActivity("bg1")?.kind).toBe("python");

    // 3) Archive / deletion via hydration prunes slot and cancels dangling 3000ms timer
    ingestDroneActivityEvent({ type: "stream_delta", sessionId: "bg3", messageId: "m4", delta: "", done: true }, "focused");
    ingestDroneActivityEvent({ type: "stream_delta", sessionId: "bg4", messageId: "m5", delta: "", done: true }, "focused");
    expect(fake.activeTimerCount()).toBe(2);

    hydrateSessionActivities([
      makeSession({ id: "bg1", running: true }),
      makeSession({ id: "bg3", running: false, archived: true }),
      // bg4 omitted (deleted)
    ]);
    expect(getSessionActivity("bg3")).toBe(null);
    expect(getSessionActivity("bg4")).toBe(null);
    expect(fake.activeTimerCount()).toBe(0);
  });

  test("preserves waiting_user across concurrent waits & parallel tool_stage, and honors tool_stage done activityKind", () => {
    ingestDroneActivityEvent(
      { type: "permission_request", request: { requestId: "p1", sessionId: "s1", action: "write_file", subject: "a.py", risk: "medium" } },
      "s1",
    );
    ingestDroneActivityEvent(
      { type: "ask_request", request: { requestId: "a1", sessionId: "s1", questions: [] } } as unknown as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("waiting_user");

    // Parallel tool running or finishing must NOT overwrite waiting_user
    ingestDroneActivityEvent(
      { type: "tool_stage", sessionId: "s1", messageId: "m1", stage: "bash", phase: "running", activityKind: "terminal", activityLabel: "执行终端命令" } as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")?.kind).toBe("waiting_user");

    // Resolving only p1 while a1 is still pending keeps waiting_user
    ingestDroneActivityEvent({ type: "permission_resolved", requestId: "p1", decision: "once" }, "s1");
    expect(getSessionActivity("s1")?.kind).toBe("waiting_user");

    // Resolving a1 leaves waiting_user -> thinking
    ingestDroneActivityEvent({ type: "ask_resolved", sessionId: "s1", requestId: "a1" }, "s1");
    expect(getSessionActivity("s1")?.kind).toBe("thinking");

    // Backend idle approval resolution emits tool_stage { phase: "done", activityKind: "done" } -> clears focused session instead of sticking in thinking
    ingestDroneActivityEvent(
      { type: "tool_stage", sessionId: "s1", messageId: "m1", stage: "已完成", phase: "done", activityKind: "done", activityLabel: "已完成" } as DroneEvent,
      "s1",
    );
    expect(getSessionActivity("s1")).toBe(null);

    // Parallel tool ending while python remains active honors activityKind: "python"
    ingestDroneActivityEvent(
      { type: "tool_stage", sessionId: "s2", messageId: "m2", stage: "read", phase: "done", activityKind: "python", activityLabel: "运行 Python 分析" } as DroneEvent,
      "s2",
    );
    expect(getSessionActivity("s2")?.kind).toBe("python");
  });

  test("hydrateSessionActivities protects fresher local state, transientDone, and never resurrects stale finished liveActivity", () => {
    const refreshVersion = beginSessionActivityRefresh();

    // Local live events arrive while sessions.list() is in flight
    ingestDroneActivityEvent(
      { type: "permission_request", request: { requestId: "p-live", sessionId: "s-live", action: "bash", subject: "rm", risk: "high" } },
      "s-live",
    );
    ingestDroneActivityEvent({ type: "stream_delta", sessionId: "s-done", messageId: "m1", delta: "", done: true }, "focused");
    ingestDroneActivityEvent({ type: "stream_delta", sessionId: "s-focused", messageId: "m2", delta: "", done: true }, "s-focused");

    // Stale sessions.list() returns with older python snapshots
    const staleFinished = makeSession({
      id: "s-focused",
      running: false,
      liveActivity: { kind: "python", label: "运行 Python 分析", updatedAt: 9_000 },
    });
    hydrateSessionActivities(
      [
        makeSession({ id: "s-live", running: true, liveActivity: { kind: "python", label: "运行 Python 分析", updatedAt: 9_000 } }),
        makeSession({ id: "s-done", running: false, liveActivity: { kind: "python", label: "运行 Python 分析", updatedAt: 9_000 } }),
        staleFinished,
      ],
      refreshVersion,
    );

    expect(getSessionActivity("s-live")?.kind).toBe("waiting_user");
    expect(getSessionActivity("s-done")?.kind).toBe("done");
    expect(getSessionActivity("s-focused")).toBe(null);
    expect(resolveSessionDisplayActivity(staleFinished)).toBe(null);

    // Even direct hydration without sinceVersion never destroys transientDone or resurrects running tool on idle session
    hydrateSessionActivities([
      makeSession({ id: "s-done", running: false }),
      staleFinished,
    ]);
    expect(getSessionActivity("s-done")?.kind).toBe("done");
    expect(getSessionActivity("s-focused")).toBe(null);
  });
});
