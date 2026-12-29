import { describe, expect, test } from "nsh/test";
import { signal } from "nsh";
import { createMockFixtureDriver } from "../../../tests/mocks";
import type { DroneClient, DroneEvent } from "../../client";
import {
  getSessionStoppingState, isAbortedStreamDelta, setSessionStoppingState,
  shouldSuppressStreamDelta, shouldSuppressToolStage, type AbortSuppressionRuntime,
} from "./abort-suppression";
import { createQueueActions } from "./conversation-queue-actions";
import { createConversationState } from "./conversation-state";
import { createTurnActions } from "./conversation-turn-actions";
import { type FlushedStreamBatch, StreamDeltaBatcher } from "./stream-buffer";
import { useConversationSession } from "./use-conversation-session";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function makeDeferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeEventfulClient(opts: { onAbort?: (sid: string) => Promise<void> } = {}) {
  const base = createMockFixtureDriver();
  const listeners = new Set<(ev: DroneEvent) => void>();
  let abortCalls = 0;
  let sendSeq = 0;
  const client: DroneClient = {
    ...base,
    events: { subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; } },
    sessions: {
      ...base.sessions,
      get: async (sid) => ({
        meta: { id: sid, title: "Instant Abort Test", cwd: "/tmp/proj", botId: "bee", running: false, messageCount: 0, createdAt: Date.now(), updatedAt: Date.now() },
        messages: [], context: { usedTokens: 120, maxTokens: 200_000, ratio: 0.0006 }, todos: [],
      }),
      send: async () => ({ messageId: `msg-${++sendSeq}` }),
      abort: async (sid) => { abortCalls += 1; if (opts.onAbort) return opts.onAbort(sid); },
      contextUsage: async () => ({ usedTokens: 240, maxTokens: 200_000, ratio: 0.0012 }),
    },
  };
  return { client, emit: (ev: DroneEvent) => { for (const fn of [...listeners]) fn(ev); }, getAbortCalls: () => abortCalls };
}

function mountSession(sid: string, client: DroneClient) {
  setSessionStoppingState(sid, null);
  const activeSid = signal(sid);
  const props = { get sessionId() { return activeSid(); }, client, active: true, flushIntervalMs: 50 };
  const state = createConversationState(props);
  const turn = createTurnActions(props, state);
  const actions = createQueueActions(props, state, turn);
  useConversationSession(props, state, turn);
  return { state, turn, actions, cleanup: () => { activeSid.set("opt-cleanup"); setSessionStoppingState(sid, null); } };
}

describe("Item #700 / T-W1d: StreamDeltaBatcher.dropPending & abort-suppression", () => {
  test("dropPending discards buffered chunks without invoking onFlush and resets leading-edge TTFT", async () => {
    const flushed: FlushedStreamBatch[] = [];
    const batcher = new StreamDeltaBatcher({
      adaptive: true,
      flushIntervalMs: 50,
      onFlush: (b) => flushed.push(b),
    });

    batcher.push({ sessionId: "s1", messageId: "m1", delta: "First" });
    expect(flushed.length).toBe(1);
    batcher.push({ sessionId: "s1", messageId: "m1", delta: "-pending-1" });
    batcher.push({ sessionId: "s1", messageId: "m1", delta: "-pending-2" });
    expect(batcher.getMetrics().pendingBuffers).toBe(1);

    expect(batcher.dropPending()).toBe(1);
    expect(batcher.getMetrics().pendingBuffers).toBe(0);
    expect(flushed.length).toBe(1);

    await wait(70);
    expect(flushed.length).toBe(1);

    batcher.push({ sessionId: "s1", messageId: "m1", delta: "FreshAfterStop" });
    expect(flushed.length).toBe(2);
    expect(flushed[1]!.delta).toBe("FreshAfterStop");
    batcher.dispose();
  });

  test("abort-suppression blocks all 3 resurrection vectors until next prompt and recognizes aborted terminal frame", () => {
    const rt: AbortSuppressionRuntime = {
      suppressUntilNextPrompt: true,
      streamTerminated: true,
      terminatedMessageId: "msg-1",
      abortGeneration: 1,
    };

    expect(shouldSuppressStreamDelta(rt, { type: "stream_delta", sessionId: "s1", messageId: "msg-1", delta: "tail" }, () => true)).toBe("drop");
    expect(shouldSuppressStreamDelta(rt, { type: "stream_delta", sessionId: "s1", messageId: "msg-brand-new", delta: "resurrect" }, () => false)).toBe("drop");

    const abortedFrame = {
      type: "stream_delta", sessionId: "s1", messageId: "msg-1", delta: "", done: true, aborted: true,
    } as DroneEvent & { type: "stream_delta" };
    expect(isAbortedStreamDelta(abortedFrame)).toBe(true);
    expect(shouldSuppressStreamDelta(rt, abortedFrame, () => true)).toBe("aborted_terminal");

    expect(shouldSuppressToolStage(rt, {
      type: "tool_stage", sessionId: "s1", messageId: "msg-brand-new", stage: "thinking", phase: "running",
      steps: [{ id: "st-1", kind: "thinking", label: "思考中", status: "running" }],
    })).toBe(true);
    expect(shouldSuppressToolStage(rt, {
      type: "tool_stage", sessionId: "s1", stage: "waiting_model", phase: "running",
    })).toBe(true);
  });
});

describe("Item #700 / T-W1d: High-frequency 5ms bombardment instant abort (<16ms, 0 flushNow, 0 resurrection)", () => {
  test("stops in <16ms with 0 sync flushNow, survives 500ms old-frame/heartbeat/new-messageId storm with 0 resurrections, and resumes on next prompt", async () => {
    const sid = "sess-instant-abort-storm";
    const abortDeferred = makeDeferred<void>();
    const env = makeEventfulClient({ onAbort: () => abortDeferred.promise });
    const { state, turn, actions, cleanup } = mountSession(sid, env.client);

    try {
      await wait(15);
      await turn.dispatchPrompt("run heavy analysis", []);
      expect(state.running()).toBe(true);
      expect(state.streamingMessageId()).toBe("msg-1");

      env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-1", delta: "Start " });
      for (let i = 0; i < 8; i++) {
        env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-1", delta: `tok-${i} ` });
      }

      let flushNowCalls = 0;
      const batcher = state.rt.activeBatcher!;
      const origFlushNow = batcher.flushNow.bind(batcher);
      batcher.flushNow = ((target?: { readonly sessionId: string; readonly messageId: string }) => {
        flushNowCalls += 1;
        return origFlushNow(target);
      }) as typeof batcher.flushNow;

      let stormTick = 0;
      const emitStormTick = () => {
        stormTick += 1;
        const msgId = stormTick % 3 === 0 ? `msg-stale-new-${stormTick}` : "msg-1";
        env.emit({ type: "stream_delta", sessionId: sid, messageId: msgId, delta: `storm-${stormTick} ` });
        env.emit({ type: "tool_stage", sessionId: sid, stage: "waiting_model", phase: "running" });
        env.emit({
          type: "tool_stage", sessionId: sid, messageId: `msg-step-new-${stormTick}`,
          stage: "bash", phase: "running",
          steps: [{ id: `s-${stormTick}`, kind: "tool", label: "bash", status: "running" }],
        });
      };
      const stormTimer = setInterval(emitStormTick, 5);

      try {
        const t0 = Date.now();
        const abortPromise = actions.handleAbort();
        const syncMs = Date.now() - t0;

        expect(syncMs).toBeLessThan(16);
        expect(flushNowCalls).toBe(0);
        expect(state.stopping()).toBe(true);
        expect(state.rt.suppressUntilNextPrompt).toBe(true);
        expect(getSessionStoppingState(sid)).toEqual({ stopping: true, timedOut: false });

        // Accidental double-click while stopping (before timeout) must be ignored
        await actions.handleAbort();
        expect(env.getAbortCalls()).toBe(1);

        abortDeferred.resolve();
        await abortPromise;
        await wait(35);

        expect(state.running()).toBe(false);
        expect(state.stopping()).toBe(false);
        expect(state.streamingMessageId()).toBeNull();
        expect(state.activeStage()).toBeNull();
        expect(getSessionStoppingState(sid)).toBeUndefined();
        expect(flushNowCalls).toBe(0);

        // Continue 5ms bombardment for >=500ms (supplemented per poll so coarse 15.6ms Windows /
        // coalesced CI VM timers still deliver >=40 adversarial storm ticks): running() MUST stay false!
        let resurrections = 0;
        const checkUntil = Date.now() + 500;
        while (Date.now() < checkUntil || stormTick < 40) {
          emitStormTick();
          emitStormTick();
          if (state.running()) resurrections += 1;
          await wait(20);
        }
        expect(stormTick).toBeGreaterThanOrEqual(40);
        expect(resurrections).toBe(0);
        expect(state.running()).toBe(false);
        expect(state.stopping()).toBe(false);
      } finally {
        clearInterval(stormTimer);
      }

      // Dispatch a brand-new prompt -> suppression lifts and normal streaming resumes!
      await turn.dispatchPrompt("fresh follow-up prompt", []);
      expect(state.rt.suppressUntilNextPrompt).toBe(false);
      expect(state.running()).toBe(true);
      expect(state.streamingMessageId()).toBe("msg-2");

      env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-2", delta: "Fresh answer ok", done: true });
      await wait(30);
      expect(state.running()).toBe(false);
      expect(state.messages().some((m) => m.id === "msg-2" && m.content.includes("Fresh answer ok"))).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("abort RPC rejection unlocks timeout force-reset so second click clears stopping state while keeping suppression armed", async () => {
    const sid = "sess-abort-force-reset";
    const env = makeEventfulClient({
      onAbort: async () => { throw new Error("Pipe invoke timeout: sessions.abort"); },
    });
    const { state, turn, actions, cleanup } = mountSession(sid, env.client);

    try {
      await wait(15);
      await turn.dispatchPrompt("stuck backend turn", []);
      expect(state.running()).toBe(true);

      await actions.handleAbort();
      expect(state.stopping()).toBe(true);
      expect(getSessionStoppingState(sid)).toEqual({ stopping: true, timedOut: true });
      expect(state.errorMessage()).not.toBeNull();

      await actions.handleAbort();
      expect(state.running()).toBe(false);
      expect(state.stopping()).toBe(false);
      expect(state.streamingMessageId()).toBeNull();
      expect(getSessionStoppingState(sid)).toBeUndefined();

      env.emit({ type: "tool_stage", sessionId: sid, stage: "waiting_model", phase: "running" });
      await wait(20);
      expect(state.running()).toBe(false);
    } finally {
      cleanup();
    }
  });

  test("explicit aborted:true terminal delta settles cleanly in single rAF while keeping suppression armed", async () => {
    const sid = "sess-abort-terminal-frame";
    const abortDeferred = makeDeferred<void>();
    const env = makeEventfulClient({ onAbort: () => abortDeferred.promise });
    const { state, turn, actions, cleanup } = mountSession(sid, env.client);

    try {
      await wait(15);
      await turn.dispatchPrompt("abort via terminal event", []);
      const abortPromise = actions.handleAbort();
      expect(state.stopping()).toBe(true);

      env.emit({
        type: "stream_delta", sessionId: sid, messageId: "msg-1", delta: "", done: true, aborted: true,
      } as DroneEvent);
      await wait(35);

      expect(state.running()).toBe(false);
      expect(state.stopping()).toBe(false);
      expect(state.streamingMessageId()).toBeNull();
      expect(state.rt.suppressUntilNextPrompt).toBe(true);

      env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-late", delta: "stale" });
      env.emit({ type: "tool_stage", sessionId: sid, stage: "waiting_model", phase: "running" });
      await wait(20);
      expect(state.running()).toBe(false);

      abortDeferred.resolve();
      await abortPromise;
    } finally {
      cleanup();
    }
  });

  test("late aborted:true / done:true / delta / tool_stage from Turn 1 never kills an immediately dispatched Turn 2", async () => {
    const sid = "sess-abort-immediate-reprompt";
    const env = makeEventfulClient();
    const { state, turn, actions, cleanup } = mountSession(sid, env.client);

    try {
      await wait(15);
      await turn.dispatchPrompt("turn 1 prompt", []);
      expect(state.streamingMessageId()).toBe("msg-1");
      env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-1", delta: "Turn 1 partial" });
      await wait(20);

      // Stop Turn 1 and wait for local settle
      await actions.handleAbort();
      await wait(35);
      expect(state.running()).toBe(false);
      expect(state.stopping()).toBe(false);

      // Immediately dispatch Turn 2 before backend finishes emitting Turn 1's delayed teardown frames
      await turn.dispatchPrompt("turn 2 prompt", []);
      expect(state.running()).toBe(true);
      expect(state.streamingMessageId()).toBe("msg-2");

      // Delayed Turn 1 frames arrive while Turn 2 is live
      env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-1", delta: " stale tail" });
      env.emit({
        type: "stream_delta", sessionId: sid, messageId: "msg-1", delta: "", done: true, aborted: true,
      } as DroneEvent);
      env.emit({
        type: "stream_delta", sessionId: sid, messageId: "msg-unseen-old", delta: "", done: true, aborted: true,
      } as DroneEvent);
      env.emit({
        type: "tool_stage", sessionId: sid, messageId: "msg-1", stage: "bash", phase: "running",
        steps: [{ id: "late-1", kind: "tool", label: "late-bash", status: "running" }],
      });
      await wait(30);

      // Turn 2 must remain alive and uncorrupted
      expect(state.running()).toBe(true);
      expect(state.streamingMessageId()).toBe("msg-2");
      expect(state.messages().some((m) => m.id === "msg-1" && m.content.includes("stale tail"))).toBe(false);
      expect(state.messages().some((m) => m.id === "msg-1" && (m.processSteps?.length ?? 0) > 0)).toBe(false);

      // Turn 2's own frames still flow normally and complete cleanly
      env.emit({ type: "stream_delta", sessionId: sid, messageId: "msg-2", delta: "Turn 2 real answer", done: true });
      await wait(30);
      expect(state.running()).toBe(false);
      expect(state.messages().some((m) => m.id === "msg-2" && m.content.includes("Turn 2 real answer"))).toBe(true);
    } finally {
      cleanup();
    }
  });
});
