import { expect, test } from "nsh/test";
import type { DroneEvent, PipeTransport, SessionSummary } from "../client/types";
import {
  createSessionRunningTracker,
  setSessionRunning,
  streamDeltaRunningUpdate,
  toolStageIndicatesRunning,
} from "./session-running-state";
import { createDroneApp } from "./use-drone-app";

function makeSession(
  id: string,
  running: boolean,
  updatedAt = 1_765_500_000_000,
): SessionSummary {
  return {
    id,
    title: `Session ${id}`,
    cwd: "/tmp/proj",
    botId: "bee",
    updatedAt,
    messageCount: 2,
    running,
  };
}

interface PendingListRequest {
  readonly id: string;
  resolve(list: SessionSummary[]): void;
}

function createTestPipe(initialSessions: SessionSummary[]) {
  let pushLine: ((line: string) => void) | undefined;
  let seq = 0;
  let listCount = 0;
  let deferNextLists = false;
  let nextListSnapshot: SessionSummary[] = initialSessions;
  const pendingLists: PendingListRequest[] = [];

  const pipeFactory = (): PipeTransport => ({
    listen(onLine) {
      pushLine = onLine;
    },
    write(raw) {
      const frame = JSON.parse(raw) as { type: string; id?: string; method?: string };
      if (frame.type === "hello") {
        queueMicrotask(() => {
          pushLine?.(
            JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 4242 }),
          );
        });
        return;
      }
      if (frame.type !== "invoke" || !frame.id) return;
      const frameId = frame.id;

      if (frame.method === "sessions.list") {
        listCount += 1;
        if (listCount > 1 && deferNextLists) {
          pendingLists.push({
            id: frameId,
            resolve(list) {
              pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data: list }));
            },
          });
          return;
        }
        const payload = nextListSnapshot;
        queueMicrotask(() => {
          pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data: payload }));
        });
        return;
      }

      let data: unknown = [];
      if (frame.method === "sessions.contextUsage") {
        data = { usedTokens: 0, maxTokens: 200_000, ratio: 0 };
      } else if (frame.method === "settings.get") {
        data = { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" };
      } else if (frame.method === "settings.getFastBrain" || frame.method === "statusBar.quota") {
        data = null;
      }
      queueMicrotask(() => {
        pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data }));
      });
    },
    close() {},
  });

  return {
    pipeFactory,
    emit(event: DroneEvent) {
      pushLine?.(JSON.stringify({ type: "event", seq: ++seq, event }));
    },
    setNextListSnapshot(list: SessionSummary[]) {
      nextListSnapshot = list;
    },
    setDeferNextLists(defer: boolean) {
      deferNextLists = defer;
    },
    pendingLists,
  };
}

async function waitConnectedAndHydrated(app: ReturnType<typeof createDroneApp>) {
  for (let i = 0; i < 40 && (app.connectionState() !== "connected" || app.sessions().length === 0); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(app.connectionState()).toBe("connected");
  expect(app.sessions().length).toBeGreaterThan(0);
}

test("pure session-running helpers enforce idempotency and event semantics", () => {
  const initial = [makeSession("sess-a", false), makeSession("sess-b", true)];

  // Idempotent short-circuit: missing ID or unchanged state returns identical array ref
  expect(setSessionRunning(initial, "sess-missing", true)).toBe(initial);
  expect(setSessionRunning(initial, "sess-a", false)).toBe(initial);
  expect(setSessionRunning(initial, "sess-b", true)).toBe(initial);

  // Actual flip returns new array with only target session updated
  const flipped = setSessionRunning(initial, "sess-a", true);
  expect(flipped).not.toBe(initial);
  expect(flipped[0]?.running).toBe(true);
  expect(flipped[1]).toBe(initial[1]);

  // tool_stage running detection
  expect(
    toolStageIndicatesRunning({
      type: "tool_stage",
      sessionId: "sess-a",
      stage: "thinking",
      phase: "running",
    }),
  ).toBe(true);
  expect(
    toolStageIndicatesRunning({
      type: "tool_stage",
      sessionId: "sess-a",
      stage: "thinking",
      phase: "done",
    }),
  ).toBe(false);
  expect(
    toolStageIndicatesRunning({
      type: "tool_stage",
      sessionId: "sess-a",
      stage: "tool_execution",
      phase: "error",
    }),
  ).toBe(false);
  expect(
    toolStageIndicatesRunning({
      type: "tool_stage",
      sessionId: "sess-a",
      stage: "subagent",
      phase: "done",
      steps: [{ kind: "tool", label: "child", status: "running" }],
    }),
  ).toBe(true);

  // stream_delta running transitions: done -> false, text delta -> true, todos-only -> null
  expect(
    streamDeltaRunningUpdate({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "m1",
      delta: "",
      done: true,
    }),
  ).toBe(false);
  expect(
    streamDeltaRunningUpdate({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "m1",
      delta: "streaming text",
    }),
  ).toBe(true);
  expect(
    streamDeltaRunningUpdate({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "m1",
      delta: "",
      todos: [{ content: "step 1", status: "in_progress" }],
    }),
  ).toBeNull();
});

test("dual concurrent sessions stay zero-flicker across interleaved stages and single-session completion", async () => {
  const pipe = createTestPipe([makeSession("sess-a", false), makeSession("sess-b", false)]);
  const app = createDroneApp({ kind: "rust-pipe", pipeFactory: pipe.pipeFactory });

  try {
    await waitConnectedAndHydrated(app);

    const runningIds = () =>
      app
        .sessions()
        .filter((s) => !s.archived && s.running)
        .map((s) => s.id);

    // Todos-only patch on idle session must NOT mark it running
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "m-todo",
      delta: "",
      todos: [{ content: "prepare", status: "pending" }],
    });
    expect(runningIds()).toEqual([]);

    // Both sessions start running
    pipe.emit({ type: "tool_stage", sessionId: "sess-a", stage: "thinking_start", phase: "running" });
    pipe.emit({ type: "tool_stage", sessionId: "sess-b", stage: "thinking_start", phase: "running" });
    expect(runningIds()).toEqual(["sess-a", "sess-b"]);

    // Interleaved stage completions, tool runs, routing, context_recall, subagent, and text deltas
    const interleavedEvents: DroneEvent[] = [
      { type: "tool_stage", sessionId: "sess-a", stage: "thinking_end", phase: "done" },
      { type: "tool_stage", sessionId: "sess-b", stage: "thinking_end", phase: "done" },
      { type: "tool_stage", sessionId: "sess-a", stage: "tool_execution_start", phase: "running" },
      { type: "tool_stage", sessionId: "sess-b", stage: "tool_execution_start", phase: "running" },
      { type: "tool_stage", sessionId: "sess-a", stage: "tool_execution_end", phase: "done" },
      { type: "tool_stage", sessionId: "sess-b", stage: "tool_execution_end", phase: "error" },
      { type: "tool_stage", sessionId: "sess-a", stage: "routing", phase: "done" },
      { type: "tool_stage", sessionId: "sess-b", stage: "context_recall", phase: "done" },
      { type: "tool_stage", sessionId: "sess-a", stage: "subagent", phase: "done" },
      { type: "tool_stage", sessionId: "sess-b", stage: "subagent", phase: "done" },
      { type: "stream_delta", sessionId: "sess-a", messageId: "ma-1", delta: "Analyzing A..." },
      { type: "stream_delta", sessionId: "sess-b", messageId: "mb-1", delta: "Analyzing B..." },
    ];

    for (const event of interleavedEvents) {
      pipe.emit(event);
      expect(runningIds()).toEqual(["sess-a", "sess-b"]);
    }

    // Session A finishes -> immediately A=false, B=true; subsequent sessions.list keeps B=true
    pipe.setNextListSnapshot([makeSession("sess-a", false), makeSession("sess-b", true)]);
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "ma-1",
      delta: "",
      done: true,
    });
    expect(runningIds()).toEqual(["sess-b"]);

    await new Promise((r) => setTimeout(r, 20));
    expect(runningIds()).toEqual(["sess-b"]);
  } finally {
    app.dispose();
  }
});

test("high-frequency tool_stage(running) events keep sessions array reference strictly stable", async () => {
  const pipe = createTestPipe([makeSession("sess-a", true), makeSession("sess-b", true)]);
  const app = createDroneApp({ kind: "rust-pipe", pipeFactory: pipe.pipeFactory });

  try {
    await waitConnectedAndHydrated(app);
    const stableRef = app.sessions();

    for (let i = 0; i < 50; i += 1) {
      pipe.emit({
        type: "tool_stage",
        sessionId: i % 2 === 0 ? "sess-a" : "sess-b",
        stage: "thinking_delta",
        phase: "running",
      });
      expect(app.sessions()).toBe(stableRef);
    }

    // Also verify pure text stream_delta on already-running session preserves reference
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "ma-2",
      delta: "chunk",
    });
    expect(app.sessions()).toBe(stableRef);
  } finally {
    app.dispose();
  }
});

test("out-of-order refreshSessionsList responses cannot overwrite newer refresh or fresh local events", async () => {
  const pipe = createTestPipe([makeSession("sess-a", true), makeSession("sess-b", true)]);
  const app = createDroneApp({ kind: "rust-pipe", pipeFactory: pipe.pipeFactory });

  try {
    await waitConnectedAndHydrated(app);
    pipe.setDeferNextLists(true);

    // Trigger refresh #1 (slow) via session A finishing
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "ma-1",
      delta: "",
      done: true,
    });
    expect(pipe.pendingLists.length).toBe(1);
    const slowReq = pipe.pendingLists[0]!;

    // Trigger refresh #2 (fast) via session B finishing
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-b",
      messageId: "mb-1",
      delta: "",
      done: true,
    });
    expect(pipe.pendingLists.length).toBe(2);
    const fastReq = pipe.pendingLists[1]!;

    // Fast newer request resolves first: both A and B are false
    fastReq.resolve([makeSession("sess-a", false), makeSession("sess-b", false)]);
    await new Promise((r) => setTimeout(r, 15));
    expect(app.sessions().map((s) => s.running)).toEqual([false, false]);

    // Slow older request resolves late with stale B=true -> MUST be discarded
    slowReq.resolve([makeSession("sess-a", false), makeSession("sess-b", true)]);
    await new Promise((r) => setTimeout(r, 15));
    expect(app.sessions().map((s) => s.running)).toEqual([false, false]);

    // Also verify tracker preserves a local event arriving while a refresh is in flight
    const tracker = createSessionRunningTracker();
    const token = tracker.beginRefresh();
    const localAfterStart = tracker.record(
      [makeSession("sess-a", false), makeSession("sess-b", false)],
      "sess-b",
      true,
    );
    expect(localAfterStart[1]?.running).toBe(true);

    // Remote snapshot from before the local event still has B=false -> merged keeps B=true
    const merged = tracker.commitRefresh(token, [
      makeSession("sess-a", false),
      makeSession("sess-b", false),
    ]);
    expect(merged).not.toBeNull();
    expect(merged!.map((s) => s.running)).toEqual([false, true]);
  } finally {
    app.dispose();
  }
});

test("stream_delta(done) resists stale pre-settled sessions.list, lagging same-messageId events, and subagent handoff mirrors", async () => {
  const pipe = createTestPipe([makeSession("sess-a", true), makeSession("sess-b", true)]);
  const app = createDroneApp({ kind: "rust-pipe", pipeFactory: pipe.pipeFactory });

  try {
    await waitConnectedAndHydrated(app);

    // Backend sessions.list() still reports sess-a running=true (e.g. post-agent_end / pre-agent_settled window)
    pipe.setNextListSnapshot([makeSession("sess-a", true), makeSession("sess-b", true)]);
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "ma-done",
      delta: "",
      done: true,
    });
    expect(app.sessions().map((s) => s.running)).toEqual([false, true]);

    await new Promise((r) => setTimeout(r, 20));
    expect(app.sessions().map((s) => s.running)).toEqual([false, true]);

    // Lagging events with the exact same terminated messageId must NOT re-light sess-a
    const refAfterDone = app.sessions();
    pipe.emit({
      type: "tool_stage",
      sessionId: "sess-a",
      messageId: "ma-done",
      stage: "thinking_delta",
      phase: "running",
    });
    pipe.emit({
      type: "stream_delta",
      sessionId: "sess-a",
      messageId: "ma-done",
      delta: "lagging chunk",
    });
    expect(app.sessions()).toBe(refAfterDone);
    expect(app.sessions().map((s) => s.running)).toEqual([false, true]);

    // Pure subagent handoff-only tool_stage (steps: []) must NOT re-light a finished parent session
    pipe.emit({
      type: "tool_stage",
      sessionId: "sess-a",
      messageId: "ma-subagent",
      stage: "文献助手",
      phase: "running",
      steps: [],
      handoff: {
        childSessionId: "child-1",
        botId: "dragonfly",
        title: "文献助手",
        status: "blocked",
        summary: "waiting",
        stepCount: 1,
        childMessages: [],
      },
    });
    expect(app.sessions()).toBe(refAfterDone);
    expect(app.sessions().map((s) => s.running)).toEqual([false, true]);

    // A fresh turn with a brand-new messageId cleanly re-lights sess-a
    pipe.emit({
      type: "tool_stage",
      sessionId: "sess-a",
      messageId: "ma-next-turn",
      stage: "thinking_start",
      phase: "running",
    });
    expect(app.sessions().map((s) => s.running)).toEqual([true, true]);
  } finally {
    app.dispose();
  }
});

test("initial hydration sessions.list merges live events and cannot overwrite a newer refresh", async () => {
  let pushLine: ((line: string) => void) | undefined;
  let seq = 0;
  const pendingLists: PendingListRequest[] = [];

  const pipeFactory = (): PipeTransport => ({
    listen(onLine) {
      pushLine = onLine;
    },
    write(raw) {
      const frame = JSON.parse(raw) as { type: string; id?: string; method?: string };
      if (frame.type === "hello") {
        queueMicrotask(() => {
          pushLine?.(
            JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 4242 }),
          );
        });
        return;
      }
      if (frame.type !== "invoke" || !frame.id) return;
      const frameId = frame.id;
      if (frame.method === "sessions.list") {
        pendingLists.push({
          id: frameId,
          resolve(list) {
            pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data: list }));
          },
        });
        return;
      }
      const data =
        frame.method === "sessions.contextUsage"
          ? { usedTokens: 0, maxTokens: 200_000, ratio: 0 }
          : frame.method === "settings.get"
            ? { language: "zh", defaultModel: "", autoCompact: true, permissionMode: "default" }
            : frame.method === "settings.getFastBrain" || frame.method === "statusBar.quota"
              ? null
              : [];
      queueMicrotask(() => {
        pushLine?.(JSON.stringify({ type: "result", id: frameId, ok: true, data }));
      });
    },
    close() {},
  });

  const app = createDroneApp({ kind: "rust-pipe", pipeFactory });
  try {
    for (let i = 0; i < 40 && (app.connectionState() !== "connected" || pendingLists.length === 0); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(pendingLists.length).toBe(1);
    const hydrateReq = pendingLists[0]!;

    // While initial hydration sessions.list is still in flight, sess-a finishes and triggers refresh #2
    pushLine?.(
      JSON.stringify({
        type: "event",
        seq: ++seq,
        event: {
          type: "stream_delta",
          sessionId: "sess-a",
          messageId: "ma-boot",
          delta: "",
          done: true,
        },
      }),
    );
    expect(pendingLists.length).toBe(2);
    const newerReq = pendingLists[1]!;

    // Newer refresh resolves first with A=false, B=true
    newerReq.resolve([makeSession("sess-a", false), makeSession("sess-b", true)]);
    await new Promise((r) => setTimeout(r, 15));
    expect(app.sessions().map((s) => s.running)).toEqual([false, true]);

    // Stale initial hydration resolves late with A=true -> MUST NOT overwrite newer snapshot
    hydrateReq.resolve([makeSession("sess-a", true), makeSession("sess-b", true)]);
    await new Promise((r) => setTimeout(r, 15));
    expect(app.sessions().map((s) => s.running)).toEqual([false, true]);
  } finally {
    app.dispose();
  }
});
