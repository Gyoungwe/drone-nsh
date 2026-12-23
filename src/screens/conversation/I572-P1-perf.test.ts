import { describe, expect, test } from "nsh/test";
import type {
  ChatMessage,
  DroneEvent,
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client";
import type { HostToClientFrame } from "../../client/protocol.generated";
import { RustPipeDriver } from "../../client/rust-pipe-driver";
import {
  batchListener,
  createHostPipeTransport,
  type NativeHostPipe,
} from "../../client/rust-pipe-helpers";
import {
  createLiveLogTracker,
  createSharedClock,
  extractLogTail,
  LIVE_POLL_BASE_MS,
  LIVE_POLL_MAX_MS,
} from "../ops/shared-clock";
import { buildTicketTitleIndex, sortBoardPostsDesc } from "../research-plan/SwarmBoardFeed";
import { buildBlindIsolationIndex, buildLatestReceiptIndex } from "../research-plan/SwarmMembersView";
import { latestReceiptForMember } from "../research-plan/research-plan-receipts";
import { isMemberBlindIsolated } from "../research-plan/swarm-strings";
import { createMessageIndex, isVisibleMessage } from "./conversation-state";
import { filterVisibleMessages, selectActiveChildren } from "./conversation-screen-types";
import { type FlushedStreamBatch, StreamDeltaBatcher } from "./stream-buffer";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function makeMessages(count: number): ChatMessage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `m-${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    content: i === count - 1 ? "" : `message body ${i} `.repeat(6),
    tokens: 32,
    createdAt: 1_700_000_000_000 + i,
  }));
}

describe("I572-P1: Stream message index O(FM) -> O(F)", () => {
  test("preserves immutable snapshots, keeps structureVersion constant during text streaming, and materializes on finalize", () => {
    const index = createMessageIndex();
    const base = makeMessages(500);
    const v0 = index.read(base);
    expect(v0.positions.get("m-499")).toBe(499);
    expect(v0.visible.length).toBe(500);
    const sv0 = v0.structureVersion;

    const snap1 = index.replace(base, 499, { ...base[499]!, content: "Hello" });
    const snap2 = index.replace(snap1, 499, { ...snap1[499]!, content: "Hello world" });

    // Previous snapshots stay completely immutable
    expect(base[499]!.content).toBe("");
    expect(snap1[499]!.content).toBe("Hello");
    expect(snap2[499]!.content).toBe("Hello world");
    expect(snap1 !== snap2).toBe(true);

    // Pure text append keeps structureVersion unchanged (no full re-filter)
    const v2 = index.read(snap2);
    expect(v2.structureVersion).toBe(sv0);
    expect(v2.visible[499]!.content).toBe("Hello world");

    // Appending a new row increments structureVersion & updates positions in O(1)
    const snap3 = index.append(snap2, {
      id: "m-500",
      role: "assistant",
      content: "next",
      tokens: 1,
      createdAt: 1_700_000_001_000,
    });
    expect(index.read(snap3).structureVersion).toBe(sv0 + 1);
    expect(index.read(snap3).positions.get("m-500")).toBe(500);
    expect(snap3[499]!.content).toBe("Hello world");
    expect(snap3[500]!.content).toBe("next");

    // Finalize materializes a plain Array and filters empty assistant placeholders
    const finalized = index.finalize(
      snap3,
      (m) => m.role !== "assistant" || Boolean(m.content.trim()),
    );
    expect(Array.isArray(finalized)).toBe(true);
    expect(finalized.length).toBe(501);
    expect(finalized[499]!.content).toBe("Hello world");
  });

  test("handles hidden active handoff transitioning to visible and frozen backing arrays safely", () => {
    const index = createMessageIndex();
    const hiddenRow: ChatMessage = {
      id: "m-handoff",
      role: "assistant",
      content: "",
      createdAt: 1000,
      subagentHandoff: {
        childSessionId: "child-1",
        botId: "dragonfly",
        title: "Lit check",
        summary: "Checking citations",
        status: "running",
        stepCount: 1,
        startedAt: 1000,
        childMessages: [],
      },
    };
    const frozen = Object.freeze([hiddenRow]);
    const v0 = index.read(frozen);
    expect(v0.visible.length).toBe(0);
    expect(v0.children.length).toBe(1);
    expect(isVisibleMessage(hiddenRow)).toBe(false);

    // First non-blank text makes the row visible and increments structureVersion
    const sv0 = v0.structureVersion;
    const revealed = index.replace(frozen, 0, { ...hiddenRow, content: "Summary ready" });
    const v1 = index.read(revealed);
    expect(v1.visible.length).toBe(1);
    expect(v1.visible[0]!.content).toBe("Summary ready");
    expect(v1.structureVersion).toBeGreaterThan(sv0);
  });

  test("micro-benchmark: O(F) indexed streaming beats O(FM) legacy findIndex+slice+filter", () => {
    const initial = makeMessages(400);
    const batches = 400;

    const t0 = Date.now();
    let legacyRows: readonly ChatMessage[] = initial;
    for (let i = 0; i < batches; i++) {
      const idx = legacyRows.findIndex((m) => m.id === "m-399");
      const prev = legacyRows[idx]!;
      const next = legacyRows.slice();
      next[idx] = { ...prev, content: prev.content + "x" };
      legacyRows = next;
      filterVisibleMessages(legacyRows);
      selectActiveChildren(legacyRows);
    }
    const legacyMs = Date.now() - t0;

    const index = createMessageIndex();
    let fastRows: readonly ChatMessage[] = initial;
    index.read(fastRows);
    const t1 = Date.now();
    for (let i = 0; i < batches; i++) {
      const idx = index.read(fastRows).positions.get("m-399")!;
      const prev = fastRows[idx]!;
      fastRows = index.replace(fastRows, idx, { ...prev, content: prev.content + "x" });
      void index.read(fastRows).visible;
      void index.read(fastRows).children;
    }
    const fastMs = Date.now() - t1;

    expect(fastRows[399]!.content).toBe(legacyRows[399]!.content);
    expect(fastMs).toBeLessThanOrEqual(Math.max(legacyMs, 5));
  });
});

describe("I572-P1: StreamDeltaBatcher leading-edge 0ms TTFT & adaptive frame batching", () => {
  test("flushes first non-empty chunk immediately (0ms TTFT), coalesces follow-ups, and honors ordering barriers", async () => {
    const flushed: FlushedStreamBatch[] = [];
    const batcher = new StreamDeltaBatcher({
      onFlush: (b) => flushed.push(b),
    });

    // Leading empty chunk does NOT consume the leading-edge fast path
    batcher.push({ sessionId: "s1", messageId: "m1", delta: "" });
    // First non-empty text chunk flushes synchronously (0ms TTFT)
    batcher.push({ sessionId: "s1", messageId: "m1", delta: "First" });
    expect(flushed.length).toBe(1);
    expect(flushed[0]!.delta).toBe("First");
    expect(flushed[0]!.done).toBe(false);

    // Subsequent rapid chunks coalesce inside the adaptive 16ms frame window
    for (let i = 0; i < 6; i++) {
      batcher.push({ sessionId: "s1", messageId: "m1", delta: `-${i}` });
    }
    expect(flushed.length).toBe(1);
    expect(batcher.getMetrics().pendingBuffers).toBe(1);

    await wait(30);
    expect(flushed.length).toBe(2);
    expect(flushed[1]!.delta).toBe("-0-1-2-3-4-5");
    expect(flushed[1]!.chunkCount).toBe(6);

    // Non-text barrier (`todos`) flushes buffered text first in strict order
    batcher.push({ sessionId: "s1", messageId: "m1", delta: " before-todo" });
    expect(flushed.length).toBe(2);
    batcher.push({ sessionId: "s1", messageId: "m1", delta: " with-todo", todos: [{ id: "t1" }] });
    expect(flushed.length).toBe(4);
    expect(flushed[2]!.delta).toBe(" before-todo");
    expect(flushed[3]!.delta).toBe(" with-todo");

    // Byte threshold flushes immediately without waiting for timer
    batcher.push({ sessionId: "s1", messageId: "m1", delta: "a".repeat(9000) });
    expect(flushed.length).toBe(5);

    // Done flushes immediately and resets leading-edge state for next message
    batcher.push({ sessionId: "s1", messageId: "m1", delta: "!", done: true });
    expect(flushed.length).toBe(6);
    expect(flushed[5]!.done).toBe(true);

    batcher.push({ sessionId: "s1", messageId: "m2", delta: "Instant2" });
    expect(flushed.length).toBe(7);
    expect(flushed[6]!.delta).toBe("Instant2");

    batcher.dispose();
  });
});

describe("I572-P1: Rust Pipe 32-line batch coalescing", () => {
  test("coalesces adjacent plain-text stream_delta lines, preserves boundaries, and skips replayed seq <= lastSeq", async () => {
    const batches: string[][] = [
      [
        JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 99 }),
      ],
      [
        // 32 adjacent plain-text deltas -> 1 coalesced emit
        ...Array.from({ length: 32 }, (_, i) =>
          JSON.stringify({
            type: "event",
            seq: i + 1,
            event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: `c${i}|` },
          }),
        ),
      ],
      [
        // Duplicate replay seq=31,32 MUST NOT merge into seq=33
        JSON.stringify({ type: "event", seq: 31, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "DUP1" } }),
        JSON.stringify({ type: "event", seq: 32, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "DUP2" } }),
        JSON.stringify({ type: "event", seq: 33, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "A" } }),
        JSON.stringify({ type: "event", seq: 34, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "B" } }),
        JSON.stringify({ type: "event", seq: 35, event: { type: "tool_stage", sessionId: "s1", phase: "running", stage: "tool" } }),
        JSON.stringify({ type: "event", seq: 36, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "C", done: true } }),
      ],
    ];

    let cursor = 0;
    let resolveNext: ((lines: string[]) => void) | null = null;
    const nativePipe: NativeHostPipe = {
      nextBatch: () => {
        if (cursor < batches.length) return Promise.resolve(batches[cursor++]!);
        return new Promise<string[]>((resolve) => {
          resolveNext = resolve;
        });
      },
      write: () => {},
      dispose: () => {
        resolveNext?.([]);
      },
    };

    const driver = new RustPipeDriver({
      kind: "rust-pipe",
      pipeFactory: () => createHostPipeTransport(nativePipe),
    });

    const received: DroneEvent[] = [];
    const off = driver.events.subscribe((ev) => {
      if (ev.type !== "connection_state") received.push(ev);
    });

    await driver.connect();
    await wait(20);

    // Expect: [coalesced 32 deltas, coalesced A+B, tool_stage, done C] -> 4 events instead of 38!
    expect(received.length).toBe(4);
    const e0 = received[0]!;
    expect(e0.type).toBe("stream_delta");
    if (e0.type === "stream_delta") {
      expect(e0.delta.startsWith("c0|c1|")).toBe(true);
      expect(e0.delta.endsWith("c30|c31|")).toBe(true);
    }
    const e1 = received[1]!;
    expect(e1.type).toBe("stream_delta");
    if (e1.type === "stream_delta") {
      expect(e1.delta).toBe("AB");
    }
    expect(received[2]!.type).toBe("tool_stage");
    const e3 = received[3]!;
    expect(e3.type).toBe("stream_delta");
    if (e3.type === "stream_delta") {
      expect(e3.delta).toBe("C");
      expect(e3.done).toBe(true);
    }

    off();
    driver.disconnect();
  });

  test("batchListener flushes valid frames before stopping on malformed JSON", () => {
    const frames: HostToClientFrame[] = [];
    const errors: unknown[] = [];
    let alive = true;
    const listener = batchListener(
      () => alive,
      (f) => frames.push(f),
      (err) => {
        errors.push(err);
        alive = false;
      },
      () => 0,
    );

    listener.onBatch!([
      JSON.stringify({ type: "event", seq: 1, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "ok1" } }),
      JSON.stringify({ type: "event", seq: 2, event: { type: "stream_delta", sessionId: "s1", messageId: "m1", delta: "ok2" } }),
      "{broken-json",
    ]);

    expect(frames.length).toBe(1);
    expect(errors.length).toBe(1);
  });
});

describe("I572-P1: Swarm Board & Members 1,000-row indexing equivalence", () => {
  test("buildLatestReceiptIndex, buildBlindIsolationIndex, sortBoardPostsDesc & buildTicketTitleIndex match legacy semantics", () => {
    const tickets: ResearchTicketSnapshot[] = Array.from({ length: 120 }, (_, i) => ({
      id: `T${i}`,
      title: `Step ${i} title`,
      kind: i % 15 === 0 ? "blind_review" : "task",
      status: i % 10 === 0 ? "running" : "done",
      assigneeBotId: `member-${i}`,
      childSessionId: `child-${i}`,
      deps: [],
      artifactDigests: [],
      reworkRound: 0,
      maxReworkRounds: 2,
      blindVisibility: i % 15 === 0 ? "isolated" : "revealed",
      tainted: false,
      taintSources: [],
      updatedAt: "2026-12-23T06:00:00Z",
    }));

    const members: ResearchSwarmMemberSnapshot[] = Array.from({ length: 120 }, (_, i) => ({
      memberId: `member-${i}`,
      displayName: `Member ${i}`,
      roleSummary: `Role ${i}`,
      brief: `Brief ${i}`,
      ephemeral: true,
      status: i % 3 === 0 ? "working" : "done",
      capabilities: { exec: true, egress: false },
      currentTicketId: `T${i}`,
      childSessionId: `child-${i}`,
      spawnedAt: "2026-12-23T05:50:00Z",
      updatedAt: "2026-12-23T06:00:00Z",
    }));

    const posts: ResearchSwarmBoardPostSnapshot[] = Array.from({ length: 300 }, (_, i) => ({
      seq: i + 1,
      authorId: i % 2 === 0 ? `@Member-${i % 120}` : `member-${i % 120}`,
      targetIds: [],
      kind: i % 12 === 0 ? "brief" : "progress",
      ticketId: `T${i % 120}`,
      text: `receipt-${i + 1}`,
      createdAt: "2026-12-23T06:00:00Z",
    }));

    const receiptIndex = buildLatestReceiptIndex(posts);
    const blindIndex = buildBlindIsolationIndex(tickets);
    const titleIndex = buildTicketTitleIndex(tickets);

    for (const m of members) {
      const expectedReceipt = latestReceiptForMember(m.memberId, posts);
      expect(receiptIndex.get(m.memberId.toLowerCase())).toBe(expectedReceipt);

      const expectedIsolated = isMemberBlindIsolated(m, tickets);
      const actualIsolated =
        Boolean(m.currentTicketId && blindIndex.ticketIds.has(m.currentTicketId)) ||
        Boolean(m.childSessionId && blindIndex.childSessionIds.has(m.childSessionId)) ||
        blindIndex.assigneeBotIds.has(m.memberId);
      expect(actualIsolated).toBe(expectedIsolated);
    }

    expect(titleIndex.get("T0")).toBe("Step 0 title");

    // Descending fast-path avoids copying/sorting when already ordered newest-first
    const desc = sortBoardPostsDesc(posts);
    expect(desc[0]!.seq).toBe(300);
    expect(desc[desc.length - 1]!.seq).toBe(1);
    expect(sortBoardPostsDesc(desc)).toBe(desc);
  });
});

describe("I572-P1: Shared 1Hz clock & incremental live log tracker", () => {
  test("30 active subscribers share 1 interval, pause when hidden, and drop to 0 wakeups when idle", async () => {
    let fakeNow = 10_000;
    const clock = createSharedClock(15, () => {
      fakeNow += 1000;
      return fakeNow;
    });

    expect(clock.stats().running).toBe(false);
    expect(clock.stats().subscribers).toBe(0);

    const releases = Array.from({ length: 30 }, () => clock.acquire());
    expect(clock.stats().subscribers).toBe(30);
    expect(clock.stats().running).toBe(true);

    await wait(40);
    const ticksWhileVisible = clock.stats().ticks;
    expect(ticksWhileVisible).toBeGreaterThanOrEqual(1);

    // Visibility pause stops wakeups immediately
    clock.setVisible(false);
    expect(clock.stats().running).toBe(false);
    const ticksAfterHide = clock.stats().ticks;
    await wait(35);
    expect(clock.stats().ticks).toBe(ticksAfterHide);

    // Visibility restore resumes while subscribers > 0
    clock.setVisible(true);
    expect(clock.stats().running).toBe(true);

    // Double-release is idempotent; releasing all 30 stops timer (0 idle wakeups)
    releases[0]!();
    releases[0]!();
    expect(clock.stats().subscribers).toBe(29);
    for (let i = 1; i < releases.length; i++) releases[i]!();
    expect(clock.stats().subscribers).toBe(0);
    expect(clock.stats().running).toBe(false);
    const ticksAtIdle = clock.stats().ticks;
    await wait(35);
    expect(clock.stats().ticks).toBe(ticksAtIdle);
  });

  test("extractLogTail matches legacy split/slice and tracker backs off on unchanged polls", () => {
    const samples = [
      "",
      "single line",
      Array.from({ length: 120 }, (_, i) => `line-${i}: epoch output`).join("\n"),
      "x".repeat(10_000),
      `${"a".repeat(3000)}\n${Array.from({ length: 50 }, (_, i) => `中文日志-${i}`).join("\n")}`,
    ];
    for (const s of samples) {
      expect(extractLogTail(s)).toBe(s.split("\n").slice(-40).join("\n").slice(-4096));
    }

    const tracker = createLiveLogTracker();
    expect(tracker.buildRequestOptions()).toBeUndefined();

    const r1 = tracker.apply("line1\nline2\n");
    expect(r1.changed).toBe(true);
    expect(r1.nextDelayMs).toBe(LIVE_POLL_BASE_MS);
    expect(tracker.buildRequestOptions("/proj")).toEqual({ projectDir: "/proj", offset: 12 });

    // Unchanged full string skips update and backs off smoothly
    const r2 = tracker.apply("line1\nline2\n");
    expect(r2.changed).toBe(false);
    expect(r2.nextDelayMs).toBe(2500);
    const r3 = tracker.apply("line1\nline2\n");
    expect(r3.changed).toBe(false);
    expect(r3.nextDelayMs).toBe(4000);
    const r4 = tracker.apply("line1\nline2\n");
    expect(r4.changed).toBe(false);
    expect(r4.nextDelayMs).toBe(LIVE_POLL_MAX_MS);

    // Structured incremental chunk appends delta and snaps delay back to base 1500ms
    const r5 = tracker.apply({ text: "line3\n", offset: 18, cursor: "c-18", incremental: true });
    expect(r5.changed).toBe(true);
    expect(r5.fullText).toBe("line1\nline2\nline3\n");
    expect(r5.nextDelayMs).toBe(LIVE_POLL_BASE_MS);
    expect(tracker.getCursor()).toBe("c-18");
    expect(tracker.buildRequestOptions("/proj")).toEqual({
      projectDir: "/proj",
      offset: 18,
      cursor: "c-18",
    });
  });
});
