/**
 * Adaptive frame-paced stream-delta coalescing engine.
 *
 * - Leading-edge immediate flush (0ms TTFT): the first non-empty text chunk of a message
 *   flushes immediately in adaptive frame mode, eliminating the legacy 50ms first-token wait.
 * - Adaptive 16–33ms coalescing window (or byte threshold): high-frequency bursts widen
 *   smoothly from 16ms to 33ms to prevent QuickJS GC jitter, snapping back to 16ms on calm streams.
 * - Strict ordering barrier: `done`, `todos`, message switches, or explicit `flushNow()`
 *   (triggered before tool/error/cancel events) flush buffered text immediately without loss.
 */

import type { ChatInlineImage, DeliveredArtifact } from "../../client/protocol.generated";

export interface StreamDeltaInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly delta: string;
  readonly done?: boolean;
  readonly todos?: readonly unknown[];
  readonly deliverables?: readonly DeliveredArtifact[];
  readonly images?: readonly ChatInlineImage[];
}

export interface FlushedStreamBatch {
  readonly sessionId: string;
  readonly messageId: string;
  readonly delta: string;
  readonly done: boolean;
  readonly chunkCount: number;
  readonly flushedAt: number;
  readonly deliverables?: readonly DeliveredArtifact[];
  readonly images?: readonly ChatInlineImage[];
}

export interface StreamBatcherMetrics {
  readonly receivedChunks: number;
  readonly flushedBatches: number;
  readonly avgBatchSize: number;
  readonly maxBatchSize: number;
  readonly pendingBuffers: number;
}

export interface StreamDeltaBatcherOptions {
  /** Explicit fixed-window interval in ms. Omit (or set `adaptive: true`) for leading-edge 16–33ms frame pacing. */
  readonly flushIntervalMs?: number;
  /** Enable leading-edge immediate first chunk + adaptive 16–33ms frame coalescing. */
  readonly adaptive?: boolean;
  /** Maximum buffered characters before forcing an immediate flush (default 8192). */
  readonly maxBatchBytes?: number;
  /** Callback invoked once per coalesced batch. */
  readonly onFlush: (batch: FlushedStreamBatch) => void;
  /** Optional clock override for deterministic tests. */
  readonly now?: () => number;
}

interface PendingEntry {
  readonly sessionId: string;
  readonly messageId: string;
  readonly chunks: string[];
  deliverables?: DeliveredArtifact[];
  images?: ChatInlineImage[];
  size: number;
  chunkCount: number;
  done: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

const DEFAULT_MIN_FRAME_MS = 16;
const DEFAULT_MAX_FRAME_MS = 33;
const DEFAULT_MAX_BATCH_BYTES = 8192;
const HIGH_FREQ_CHUNK_THRESHOLD = 5;

function makeKey(sessionId: string, messageId: string): string {
  return `${sessionId}\u0000${messageId}`;
}

export class StreamDeltaBatcher {
  private readonly flushIntervalMs: number;
  private readonly maxBatchBytes: number;
  private readonly onFlush: (batch: FlushedStreamBatch) => void;
  private readonly now: () => number;
  private readonly pending = new Map<string, PendingEntry>();

  private adaptive: boolean;
  private activeTextKey?: string;
  private windowMs = DEFAULT_MIN_FRAME_MS;

  private disposed = false;
  private receivedChunks = 0;
  private flushedBatches = 0;
  private flushedChunks = 0;
  private maxBatchSize = 0;

  constructor(options: StreamDeltaBatcherOptions) {
    this.adaptive = options.adaptive ?? options.flushIntervalMs === undefined;
    this.flushIntervalMs = Math.max(0, options.flushIntervalMs ?? 50);
    this.maxBatchBytes = Math.max(256, options.maxBatchBytes ?? DEFAULT_MAX_BATCH_BYTES);
    this.onFlush = options.onFlush;
    this.now = options.now ?? (() => Date.now());
  }

  /** Switch a default-constructed session batcher into leading-edge 16–33ms frame pacing. */
  useFrames(): void {
    this.adaptive = true;
  }

  /** Buffer an incoming `stream_delta` chunk. Flushes immediately on leading text, `done`, `todos`, or byte cap. */
  push(input: StreamDeltaInput): void {
    if (this.disposed) return;

    this.receivedChunks += 1;
    const key = makeKey(input.sessionId, input.messageId);
    const hasText = input.delta.length > 0;
    const hasDeliverables = Boolean(input.deliverables?.length);
    const hasImages = Boolean(input.images?.length);
    const isLeadingText = this.adaptive && hasText && key !== this.activeTextKey;
    const hasBarrier =
      Boolean(input.todos) || hasDeliverables || hasImages || (this.pending.size > 0 && !this.pending.has(key));

    if (hasBarrier) {
      this.flushNow();
    } else if (isLeadingText && this.pending.size > 0) {
      for (const existingKey of [...this.pending.keys()]) {
        if (existingKey !== key) this.flushKey(existingKey);
      }
    }

    if (input.done) {
      this.activeTextKey = undefined;
    } else if (hasText) {
      this.activeTextKey = key;
    }

    let entry = this.pending.get(key);
    if (!entry) {
      entry = {
        sessionId: input.sessionId,
        messageId: input.messageId,
        chunks: [],
        size: 0,
        chunkCount: 0,
        done: false,
        timer: null,
      };
      this.pending.set(key, entry);
    }

    entry.chunkCount += 1;
    if (hasText) {
      entry.size += input.delta.length;
      entry.chunks.push(input.delta);
    }
    if (hasDeliverables && input.deliverables) {
      entry.deliverables = entry.deliverables
        ? [...entry.deliverables, ...input.deliverables]
        : [...input.deliverables];
    }
    if (hasImages && input.images) {
      const byPath = new Map<string, ChatInlineImage>();
      for (const img of entry.images ?? []) byPath.set(img.path, img);
      for (const img of input.images) byPath.set(img.path, img);
      entry.images = [...byPath.values()];
    }
    if (input.done) {
      entry.done = true;
    }

    if (
      isLeadingText ||
      Boolean(input.todos) ||
      hasDeliverables ||
      hasImages ||
      entry.size >= this.maxBatchBytes ||
      entry.done ||
      this.flushIntervalMs === 0
    ) {
      this.flushKey(key);
      return;
    }

    if (entry.timer === null) {
      const delayMs = this.adaptive
        ? Math.min(this.windowMs, Math.max(DEFAULT_MIN_FRAME_MS, this.flushIntervalMs))
        : this.flushIntervalMs;
      entry.timer = setTimeout(() => {
        this.flushKey(key);
      }, delayMs);
    }
  }

  /** Immediately flush a specific `(sessionId, messageId)` buffer or all pending buffers. */
  flushNow(target?: { readonly sessionId: string; readonly messageId: string }): void {
    if (this.disposed) return;

    if (target) {
      this.flushKey(makeKey(target.sessionId, target.messageId));
      return;
    }

    const keys = [...this.pending.keys()];
    for (const key of keys) {
      this.flushKey(key);
    }
  }

  /**
   * Discard pending unflushed delta buffers and cancel their timers without invoking `onFlush`.
   * Used by instant abort so clicking Stop never triggers synchronous Markdown re-layout.
   */
  dropPending(target?: { readonly sessionId: string; readonly messageId?: string }): number {
    if (this.disposed) return 0;

    if (target) {
      let dropped = 0;
      if (target.messageId !== undefined) {
        const key = makeKey(target.sessionId, target.messageId);
        const entry = this.pending.get(key);
        if (entry) {
          if (entry.timer !== null) clearTimeout(entry.timer);
          this.pending.delete(key);
          dropped = 1;
        }
        if (this.activeTextKey === key) this.activeTextKey = undefined;
      } else {
        const prefix = `${target.sessionId}\u0000`;
        for (const [key, entry] of [...this.pending.entries()]) {
          if (!key.startsWith(prefix)) continue;
          if (entry.timer !== null) clearTimeout(entry.timer);
          this.pending.delete(key);
          dropped += 1;
        }
        if (this.activeTextKey?.startsWith(prefix)) this.activeTextKey = undefined;
      }
      if (this.pending.size === 0) this.windowMs = DEFAULT_MIN_FRAME_MS;
      return dropped;
    }

    const dropped = this.pending.size;
    for (const entry of this.pending.values()) {
      if (entry.timer !== null) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
    }
    this.pending.clear();
    this.activeTextKey = undefined;
    this.windowMs = DEFAULT_MIN_FRAME_MS;
    return dropped;
  }

  /** Clear all pending timers and prevent any further flushes. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.pending.values()) {
      if (entry.timer !== null) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
    }
    this.pending.clear();
  }

  /** Return live batching telemetry for benchmarks and runtime verification. */
  getMetrics(): StreamBatcherMetrics {
    return {
      receivedChunks: this.receivedChunks,
      flushedBatches: this.flushedBatches,
      avgBatchSize:
        this.flushedBatches === 0
          ? 0
          : Number((this.flushedChunks / this.flushedBatches).toFixed(2)),
      maxBatchSize: this.maxBatchSize,
      pendingBuffers: this.pending.size,
    };
  }

  /** Reset telemetry counters (does not discard active buffers). */
  resetMetrics(): void {
    this.receivedChunks = 0;
    this.flushedBatches = 0;
    this.flushedChunks = 0;
    this.maxBatchSize = 0;
  }

  private flushKey(key: string): void {
    const entry = this.pending.get(key);
    if (!entry) return;

    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    this.pending.delete(key);

    const chunkCount = entry.chunkCount;
    const mergedDelta = entry.chunks.length === 1 ? entry.chunks[0]! : entry.chunks.join("");

    if (entry.done) {
      this.windowMs = DEFAULT_MIN_FRAME_MS;
    } else if (this.adaptive) {
      this.windowMs = chunkCount >= HIGH_FREQ_CHUNK_THRESHOLD ? DEFAULT_MAX_FRAME_MS : DEFAULT_MIN_FRAME_MS;
    }

    this.flushedBatches += 1;
    this.flushedChunks += chunkCount;
    if (chunkCount > this.maxBatchSize) {
      this.maxBatchSize = chunkCount;
    }

    this.onFlush({
      sessionId: entry.sessionId,
      messageId: entry.messageId,
      delta: mergedDelta,
      done: entry.done,
      chunkCount,
      flushedAt: this.now(),
      ...(entry.deliverables?.length ? { deliverables: entry.deliverables } : {}),
      ...(entry.images?.length ? { images: entry.images } : {}),
    });
  }
}
