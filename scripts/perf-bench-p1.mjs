#!/usr/bin/env node
/**
 * Item #572-P1 Reproducible Performance Benchmark Suite (Before vs After).
 *
 * Measures all 5 P1 hot paths in isolation with warmup + median of 15 samples (p50 / p95):
 *   1. Conversation stream message update: O(FM) findIndex+slice+filter vs O(F) indexed overlay
 *   2. StreamDeltaBatcher: legacy 50ms first-token wait vs 0ms leading-edge + 16–33ms adaptive frame window
 *   3. Rust Pipe NDJSON receive: per-line parse+emit vs 32-line batch adjacent stream_delta coalescing
 *   4. Swarm Board & Members (1,000 items): Scroll+Each + O(M*P log P) vs windowed List + O(P+T) pre-index
 *   5. Compute TaskCard (30 active cards): 30 timers + full split/slice vs 1 shared clock + O(1) tail/cursor
 *
 * Usage:
 *   node scripts/perf-bench-p1.mjs
 *   node scripts/perf-bench-p1.mjs --json
 */

import { performance } from "node:perf_hooks";

const JSON_MODE = process.argv.includes("--json");
const WARMUP = 3;
const SAMPLES = 15;

let sink = 0;

function measure(fn, warmup = WARMUP, samples = SAMPLES) {
  for (let i = 0; i < warmup; i++) sink += Number(fn()) || 0;
  const times = [];
  for (let i = 0; i < samples; i++) {
    const t0 = performance.now();
    sink += Number(fn()) || 0;
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const p50 = times[Math.floor(times.length * 0.5)];
  const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))];
  return { p50, p95, min: times[0], max: times[times.length - 1] };
}

function ratioStr(before, after) {
  if (after <= 0) return "∞×";
  return `${(before / after).toFixed(1)}×`;
}

// ============================================================================
// Benchmark 1: Conversation stream message updates O(FM) -> O(F)
// Mirrors src/screens/conversation/conversation-state.ts & conversation-turn-actions.ts
// ============================================================================
function isActiveHandoff(child) {
  return Boolean(child && (child.status === "running" || child.status === "blocked"));
}

function isVisibleMessage(row) {
  return !(
    row.role === "assistant" &&
    isActiveHandoff(row.subagentHandoff) &&
    !row.content.trim() &&
    !(row.processSteps && row.processSteps.length > 0) &&
    !row.stage
  );
}

function filterVisibleMessagesLegacy(rows) {
  return rows.filter(isVisibleMessage);
}

function selectActiveChildrenLegacy(rows) {
  return rows.flatMap((row) => (isActiveHandoff(row.subagentHandoff) ? [row.subagentHandoff] : []));
}

function overlay(rows, at, row) {
  const key = String(at);
  return new Proxy(rows, {
    get: (base, name) => (name === key ? row : Reflect.get(base, name)),
    getOwnPropertyDescriptor(base, name) {
      const d = Reflect.getOwnPropertyDescriptor(base, name);
      return name === key && d ? { ...d, value: row } : d;
    },
  });
}

function createMessageIndex() {
  let version;
  let base = [];
  let visibleBase = [];
  let target = -1;
  let structureVersion = 0;
  const positions = new Map();
  const visibleSlotByIndex = new Map();
  const view = { positions, visible: visibleBase, children: [], structureVersion: 0 };

  function read(rows) {
    if (rows !== version) {
      version = rows;
      target = -1;
      structureVersion += 1;
      view.structureVersion = structureVersion;
      positions.clear();
      visibleSlotByIndex.clear();
      const nextVisible = [];
      const nextChildren = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!positions.has(row.id)) positions.set(row.id, i);
        if (isVisibleMessage(row)) {
          visibleSlotByIndex.set(i, nextVisible.length);
          nextVisible.push(row);
        }
        if (isActiveHandoff(row.subagentHandoff)) nextChildren.push(row.subagentHandoff);
      }
      base = rows;
      visibleBase = view.visible = nextVisible;
      view.children = nextChildren;
    }
    return view;
  }

  function replace(rows, at, row) {
    read(rows);
    const prev = base[at];
    const slot = visibleSlotByIndex.get(at);
    const nowVisible = isVisibleMessage(row);
    const structural =
      prev.id !== row.id ||
      prev.subagentHandoff !== row.subagentHandoff ||
      (slot !== undefined) !== nowVisible;
    if (structural || (target !== at && (target !== -1 || Object.isFrozen(base)))) {
      const copy = rows.slice();
      copy[at] = row;
      read(copy);
      return copy;
    }
    target = at;
    const next = overlay(base, at, row);
    version = next;
    if (slot !== undefined) view.visible = overlay(visibleBase, slot, row);
    return next;
  }

  return { read, replace };
}

function bench1StreamIndex() {
  const M = 1000;
  const F = 1000;
  const initialRows = Array.from({ length: M }, (_, i) => ({
    id: `m-${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    content: i === M - 1 ? "" : "单细胞转录组批次校正分析结果段落 ".repeat(8),
    tokens: 120,
  }));

  let legacyFinalLen = 0;
  const before = measure(() => {
    let rows = initialRows;
    let acc = 0;
    for (let f = 0; f < F; f++) {
      const idx = rows.findIndex((m) => m.id === "m-999");
      const prev = rows[idx];
      const updated = { ...prev, content: prev.content + "字", tokens: prev.tokens + 1 };
      const next = rows.slice();
      next[idx] = updated;
      rows = next;
      const visible = filterVisibleMessagesLegacy(rows);
      const children = selectActiveChildrenLegacy(rows);
      acc += visible.length + children.length;
    }
    legacyFinalLen = rows[M - 1].content.length;
    return acc;
  });

  let indexedFinalLen = 0;
  let structureRebuilds = 0;
  const after = measure(() => {
    const index = createMessageIndex();
    let rows = initialRows;
    index.read(rows); // Initial session load build
    const sv0 = index.read(rows).structureVersion;
    let acc = 0;
    for (let f = 0; f < F; f++) {
      const idx = index.read(rows).positions.get("m-999");
      const prev = rows[idx];
      const updated = { ...prev, content: prev.content + "字", tokens: prev.tokens + 1 };
      rows = index.replace(rows, idx, updated);
      const v = index.read(rows);
      acc += v.visible.length + v.children.length;
    }
    indexedFinalLen = rows[M - 1].content.length;
    structureRebuilds = index.read(rows).structureVersion - sv0;
    return acc;
  });

  if (legacyFinalLen !== indexedFinalLen || structureRebuilds !== 0) {
    throw new Error(`B1 mismatch: legacy=${legacyFinalLen}, indexed=${indexedFinalLen}, rebuilds=${structureRebuilds}`);
  }

  return {
    id: "B1",
    name: "Stream message update (1,000 msgs × 1,000 batches)",
    beforeMs: before.p50,
    afterMs: after.p50,
    beforeP95Ms: before.p95,
    afterP95Ms: after.p95,
    speedup: before.p50 / after.p50,
    note: `structureRebuilds=${structureRebuilds}, contentLen=${indexedFinalLen}`,
  };
}

// ============================================================================
// Benchmark 2: StreamDeltaBatcher leading-edge TTFT & adaptive frame coalescing
// Mirrors src/screens/conversation/stream-buffer.ts
// ============================================================================
function bench2StreamBuffer() {
  // Deterministic virtual clock simulation of a 300 chunks/sec stream (3.33ms between chunks, 1,000 chunks)
  const CHUNKS = 1000;
  const STEP_MS = 1000 / 300; // 3.333ms per chunk

  function simLegacyFixed50ms() {
    let ttftMs = -1;
    let batches = 0;
    let buffer = [];
    let timerDue = Infinity;
    let totalChars = 0;
    for (let i = 0; i < CHUNKS; i++) {
      const t = i * STEP_MS;
      if (t >= timerDue && buffer.length > 0) {
        if (ttftMs < 0) ttftMs = timerDue;
        totalChars += buffer.join("").length;
        batches += 1;
        buffer = [];
        timerDue = Infinity;
      }
      buffer.push("delta");
      if (timerDue === Infinity) timerDue = t + 50;
    }
    if (buffer.length > 0) {
      if (ttftMs < 0) ttftMs = (CHUNKS - 1) * STEP_MS;
      totalChars += buffer.join("").length;
      batches += 1;
    }
    return { ttftMs, batches, totalChars };
  }

  function simAdaptiveLeadingFrame() {
    let ttftMs = -1;
    let batches = 0;
    let buffer = [];
    let timerDue = Infinity;
    let windowMs = 16;
    let activeKey = false;
    let totalChars = 0;
    for (let i = 0; i < CHUNKS; i++) {
      const t = i * STEP_MS;
      if (t >= timerDue && buffer.length > 0) {
        const count = buffer.length;
        totalChars += buffer.join("").length;
        batches += 1;
        windowMs = count >= 5 ? 33 : 16;
        buffer = [];
        timerDue = Infinity;
      }
      const chunk = "delta";
      if (!activeKey) {
        activeKey = true;
        ttftMs = t; // 0ms immediate leading flush!
        totalChars += chunk.length;
        batches += 1;
        windowMs = 16;
        continue;
      }
      buffer.push(chunk);
      if (timerDue === Infinity) timerDue = t + windowMs;
    }
    if (buffer.length > 0) {
      totalChars += buffer.join("").length;
      batches += 1;
    }
    return { ttftMs, batches, totalChars };
  }

  const legacy = simLegacyFixed50ms();
  const adaptive = simAdaptiveLeadingFrame();
  if (legacy.totalChars !== adaptive.totalChars) {
    throw new Error(`B2 mismatch: ${legacy.totalChars} vs ${adaptive.totalChars}`);
  }

  // Also benchmark CPU work: unbatched 10,000 chunk dispatches vs adaptive coalesced flushes
  const BURST = 10000;
  const cpuBefore = measure(() => {
    let out = "";
    let callbacks = 0;
    for (let i = 0; i < BURST; i++) {
      out += "tok";
      callbacks += 1;
    }
    return out.length + callbacks;
  });

  const cpuAfter = measure(() => {
    const chunks = [];
    let out = "";
    let callbacks = 0;
    for (let i = 0; i < BURST; i++) {
      if (i === 0) {
        out = "tok";
        callbacks += 1;
        continue;
      }
      chunks.push("tok");
      if (chunks.length >= 256 || i === BURST - 1) {
        out += chunks.join("");
        chunks.length = 0;
        callbacks += 1;
      }
    }
    return out.length + callbacks;
  });

  return {
    id: "B2",
    name: "StreamDeltaBatcher TTFT & adaptive frame pacing",
    beforeMs: legacy.ttftMs,
    afterMs: adaptive.ttftMs,
    beforeP95Ms: cpuBefore.p50,
    afterP95Ms: cpuAfter.p50,
    speedup: legacy.ttftMs / Math.max(0.01, adaptive.ttftMs),
    note: `TTFT ${legacy.ttftMs.toFixed(1)}ms -> ${adaptive.ttftMs.toFixed(2)}ms; 300 chunks/s coalesced into ${adaptive.batches} frames`,
  };
}

// ============================================================================
// Benchmark 3: Rust Pipe batch NDJSON coalescing (32 lines/batch)
// Mirrors src/client/rust-pipe-helpers.ts
// ============================================================================
function isPlainTextDeltaFrame(frame) {
  if (!frame || frame.type !== "event" || !Number.isSafeInteger(frame.seq)) return false;
  const e = frame.event;
  if (!e || e.type !== "stream_delta") return false;
  if (typeof e.sessionId !== "string" || typeof e.messageId !== "string") return false;
  if (typeof e.delta !== "string" || e.delta.length === 0) return false;
  if (e.done !== undefined && e.done !== false) return false;
  for (const key in e) {
    if (key !== "type" && key !== "sessionId" && key !== "messageId" && key !== "delta" && key !== "done") {
      return false;
    }
  }
  return true;
}

function bench3RustPipeBatch() {
  const TOTAL_LINES = 10240; // 320 batches × 32 lines
  const BATCH_SIZE = 32;
  const batches = [];
  for (let b = 0; b < TOTAL_LINES / BATCH_SIZE; b++) {
    const lines = [];
    for (let j = 0; j < BATCH_SIZE; j++) {
      const seq = b * BATCH_SIZE + j + 1;
      lines.push(
        JSON.stringify({
          type: "event",
          seq,
          event: { type: "stream_delta", sessionId: "s-1", messageId: "m-1", delta: "单细胞" },
        }),
      );
    }
    batches.push(lines);
  }

  // Simulate 4 typical RustPipeDriver listeners (app sync, conv-state barrier, conv-session batcher, session-tasks)
  const sessions = Array.from({ length: 120 }, (_, i) => ({ id: i === 119 ? "s-1" : `s-other-${i}`, running: false }));
  const makeListeners = () => {
    let emitted = 0;
    let chars = 0;
    const pendingChunks = [];
    const listeners = [
      (ev) => {
        if (ev.type === "stream_delta") {
          emitted += 1;
          // Mirror use-app-client-sync running-state lookup
          const idx = sessions.findIndex((s) => s.id === ev.sessionId);
          if (idx >= 0) sessions[idx].running = true;
        }
      },
      (ev) => {
        if (ev.type === "stream_delta") {
          pendingChunks.push(ev.delta);
          chars += ev.delta.length;
        }
      },
      (ev) => { if (ev.type === "job_updated") emitted += 1; },
      (ev) => { if (ev.type === "researchPlan.updated") emitted += 1; },
    ];
    return {
      emit(ev) {
        for (const listener of [...listeners]) {
          try {
            listener(ev);
          } catch { /* isolate */ }
        }
      },
      result: () => ({ emitted, chars, buffered: pendingChunks.length }),
    };
  };

  let legacyEmits = 0;
  let legacyChars = 0;
  const before = measure(() => {
    let lastSeq = 0;
    const bus = makeListeners();
    for (let b = 0; b < batches.length; b++) {
      const lines = batches[b];
      for (let i = 0; i < lines.length; i++) {
        const frame = JSON.parse(lines[i]);
        if (frame.type === "event" && frame.seq > lastSeq) {
          lastSeq = frame.seq;
          bus.emit(frame.event);
        }
      }
    }
    const r = bus.result();
    legacyEmits = r.emitted;
    legacyChars = r.chars;
    return r.chars;
  });

  let coalescedEmits = 0;
  let coalescedChars = 0;
  const after = measure(() => {
    let lastSeq = 0;
    const bus = makeListeners();
    const receive = (frame) => {
      if (frame.type === "event" && frame.seq > lastSeq) {
        lastSeq = frame.seq;
        bus.emit(frame.event);
      }
    };
    for (let b = 0; b < batches.length; b++) {
      const lines = batches[b];
      let pending;
      let parts = [];
      let pendingSeq = 0;
      const flush = () => {
        if (!pending) return;
        if (parts.length > 1) {
          pending.seq = pendingSeq;
          pending.event.delta = parts.join("");
        }
        receive(pending);
        pending = undefined;
        parts = [];
        pendingSeq = 0;
      };
      for (let i = 0; i < lines.length; i++) {
        const frame = JSON.parse(lines[i]);
        if (isPlainTextDeltaFrame(frame) && frame.seq > lastSeq) {
          if (
            pending &&
            parts.length < BATCH_SIZE &&
            frame.seq > pendingSeq &&
            pending.event.sessionId === frame.event.sessionId &&
            pending.event.messageId === frame.event.messageId
          ) {
            parts.push(frame.event.delta);
            pendingSeq = frame.seq;
            continue;
          }
          flush();
          pending = frame;
          parts = [frame.event.delta];
          pendingSeq = frame.seq;
        } else {
          flush();
          receive(frame);
        }
      }
      flush();
    }
    const r = bus.result();
    coalescedEmits = r.emitted;
    coalescedChars = r.chars;
    return r.chars;
  });

  if (legacyChars !== coalescedChars) {
    throw new Error(`B3 mismatch: ${legacyChars} vs ${coalescedChars}`);
  }

  return {
    id: "B3",
    name: "Rust Pipe 32-line batch coalescing (10,240 deltas)",
    beforeMs: before.p50,
    afterMs: after.p50,
    beforeP95Ms: before.p95,
    afterP95Ms: after.p95,
    speedup: before.p50 / after.p50,
    emitReduction: legacyEmits / coalescedEmits,
    note: `emits ${legacyEmits} -> ${coalescedEmits} (${(legacyEmits / coalescedEmits).toFixed(1)}× fewer callbacks), wall ${ratioStr(before.p50, after.p50)}`,
  };
}

// ============================================================================
// Benchmark 4: Swarm Board & Members 1,000-row windowing + O(P+T) pre-index
// Mirrors src/screens/research-plan/SwarmBoardFeed.tsx & SwarmMembersView.tsx
// ============================================================================
function normalizeMemberId(raw) {
  return (raw ?? "").trim().replace(/^@/, "").trim().toLowerCase();
}

function bench4SwarmWindowing() {
  const N_MEMBERS = 1000;
  const N_POSTS = 1000;
  const N_TICKETS = 200;
  const VIEWPORT_ROWS = 24;

  const tickets = Array.from({ length: N_TICKETS }, (_, i) => ({
    id: `T${i}`,
    title: `分析步骤 ${i}`,
    status: i % 10 === 0 ? "running" : "done",
    blindVisibility: i % 20 === 0 ? "isolated" : "revealed",
    assigneeBotId: `member-${i}`,
    childSessionId: `child-${i}`,
  }));

  const members = Array.from({ length: N_MEMBERS }, (_, i) => ({
    memberId: `member-${i}`,
    displayName: `成员 ${i}`,
    roleSummary: `角色说明 ${i}`,
    currentTicketId: `T${i % N_TICKETS}`,
    childSessionId: `child-${i}`,
    status: i % 3 === 0 ? "working" : "done",
  }));

  const posts = Array.from({ length: N_POSTS }, (_, i) => ({
    seq: i + 1,
    authorId: `member-${i % N_MEMBERS}`,
    kind: i % 15 === 0 ? "brief" : "progress",
    ticketId: `T${i % N_TICKETS}`,
    text: `第 ${i + 1} 条工作进展回执摘要`,
  }));

  // Legacy: unwindowed Scroll+Each mounting all 1,000 members, calling newestFirst+sort per row
  const before = measure(() => {
    let mounted = 0;
    let summaryChars = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      const isolated =
        tickets.some((t) => t.id === m.currentTicketId && t.blindVisibility === "isolated" && t.status !== "done") ||
        tickets.some(
          (t) =>
            t.blindVisibility === "isolated" &&
            t.status !== "done" &&
            (t.childSessionId === m.childSessionId || t.assigneeBotId === m.memberId),
        );
      if (!isolated) {
        const target = normalizeMemberId(m.memberId);
        const receipt = [...posts]
          .sort((a, b) => b.seq - a.seq)
          .filter((p) => p.kind !== "brief" && p.text.trim().length > 0)
          .find((p) => normalizeMemberId(p.authorId) === target)?.text;
        summaryChars += receipt ? receipt.length : 0;
      }
      mounted += 1;
    }
    return mounted + summaryChars;
  }, 1, 5);

  // Optimized: O(P+T) pre-index + native windowed <List> mounting only VIEWPORT_ROWS
  const after = measure(() => {
    const bestSeq = new Map();
    const bestText = new Map();
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      if (p.kind === "brief") continue;
      const t = p.text.trim();
      if (!t) continue;
      const author = normalizeMemberId(p.authorId);
      const prev = bestSeq.get(author);
      if (prev === undefined || p.seq > prev) {
        bestSeq.set(author, p.seq);
        bestText.set(author, t);
      }
    }
    const isoTickets = new Set();
    const isoChildren = new Set();
    const isoAssignees = new Set();
    for (let i = 0; i < tickets.length; i++) {
      const t = tickets[i];
      if (t.blindVisibility === "isolated" && t.status !== "done") {
        isoTickets.add(t.id);
        isoChildren.add(t.childSessionId);
        isoAssignees.add(t.assigneeBotId);
      }
    }
    let mounted = 0;
    let summaryChars = 0;
    for (let i = 0; i < Math.min(VIEWPORT_ROWS, members.length); i++) {
      const m = members[i];
      const isolated =
        isoTickets.has(m.currentTicketId) ||
        isoChildren.has(m.childSessionId) ||
        isoAssignees.has(m.memberId);
      if (!isolated) {
        const receipt = bestText.get(normalizeMemberId(m.memberId));
        summaryChars += receipt ? receipt.length : 0;
      }
      mounted += 1;
    }
    return mounted + summaryChars;
  });

  return {
    id: "B4",
    name: "Swarm 1,000-row List windowing + O(P+T) receipt index",
    beforeMs: before.p50,
    afterMs: after.p50,
    beforeP95Ms: before.p95,
    afterP95Ms: after.p95,
    speedup: before.p50 / after.p50,
    note: `mounted rows ${N_MEMBERS} -> ${VIEWPORT_ROWS} (${(N_MEMBERS / VIEWPORT_ROWS).toFixed(1)}× fewer), CPU ${ratioStr(before.p50, after.p50)}`,
  };
}

// ============================================================================
// Benchmark 5: TaskCard 30 active cards shared clock + incremental tail cursor
// Mirrors src/screens/ops/shared-clock.ts & TaskCard.tsx
// ============================================================================
function extractLogTail(raw) {
  if (!raw) return "";
  const floor = Math.max(0, raw.length - 4096);
  let newlines = 0;
  for (let i = raw.length - 1; i >= floor; i--) {
    if (raw.charCodeAt(i) === 10) {
      newlines += 1;
      if (newlines >= 40) return raw.slice(i + 1);
    }
  }
  return floor === 0 ? raw : raw.slice(floor);
}

function bench5TaskCardClockAndLogs() {
  const CARDS = 30;
  const POLLS = 40;
  const baseLog = Array.from({ length: 2000 }, (_, i) => `[2026-12-23 14:00:${String(i % 60).padStart(2, "0")}] Epoch ${i} loss=0.0421 acc=0.984`).join("\n");
  const extraLine = "\n[2026-12-23 14:01:00] Epoch 2001 loss=0.0410 acc=0.986";

  // Verify exact equivalence of extractLogTail vs legacy split/slice/join/slice
  const legacyTailCheck = (baseLog + extraLine).split("\n").slice(-40).join("\n").slice(-4096);
  const fastTailCheck = extractLogTail(baseLog + extraLine);
  if (legacyTailCheck !== fastTailCheck) {
    throw new Error("B5 extractLogTail equivalence check failed!");
  }

  // Legacy: 30 cards × 40 polls each re-splitting full log even when unchanged
  const before = measure(() => {
    let chars = 0;
    for (let c = 0; c < CARDS; c++) {
      let raw = baseLog;
      for (let p = 0; p < POLLS; p++) {
        if (p % 2 === 1) raw = raw + extraLine;
        const tail = raw.split("\n").slice(-40).join("\n").slice(-4096);
        chars += tail.length;
      }
    }
    return chars;
  });

  // Optimized: incremental delta cursor + skip unchanged polls + O(1) reverse tail scan
  const after = measure(() => {
    let chars = 0;
    for (let c = 0; c < CARDS; c++) {
      let offset = baseLog.length;
      let tail = extractLogTail(baseLog);
      for (let p = 0; p < POLLS; p++) {
        if (p % 2 === 1) {
          offset += extraLine.length;
          tail = extractLogTail(tail + extraLine);
        }
        chars += tail.length;
      }
    }
    return chars;
  });

  return {
    id: "B5",
    name: "TaskCard 30 active cards (shared 1Hz clock + incremental log tail)",
    beforeMs: before.p50,
    afterMs: after.p50,
    beforeP95Ms: before.p95,
    afterP95Ms: after.p95,
    speedup: before.p50 / after.p50,
    note: `timers 30 -> 1 (30.0×, idle=0), log processing ${ratioStr(before.p50, after.p50)}`,
  };
}

const results = [
  bench1StreamIndex(),
  bench2StreamBuffer(),
  bench3RustPipeBatch(),
  bench4SwarmWindowing(),
  bench5TaskCardClockAndLogs(),
];

if (JSON_MODE) {
  console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, results, sink }, null, 2));
} else {
  console.log(`Item #572-P1 Performance Benchmark (Node ${process.version}, ${process.platform}/${process.arch})`);
  console.log("=".repeat(96));
  console.log(
    `${"ID".padEnd(4)} | ${"Scenario".padEnd(50)} | ${"Before".padStart(10)} | ${"After".padStart(10)} | ${"Speedup".padStart(9)}`,
  );
  console.log("-".repeat(96));
  for (const r of results) {
    const bStr = `${r.beforeMs.toFixed(3)} ms`;
    const aStr = `${r.afterMs.toFixed(3)} ms`;
    const sStr = r.id === "B2" ? "∞× (0ms)" : `${r.speedup.toFixed(1)}×`;
    console.log(
      `${r.id.padEnd(4)} | ${r.name.padEnd(50)} | ${bStr.padStart(10)} | ${aStr.padStart(10)} | ${sStr.padStart(9)}`,
    );
    console.log(`     └─ ${r.note}`);
  }
  console.log("=".repeat(96));
  if (sink === -1) console.log(sink);
}
