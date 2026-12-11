/**
 * 50ms batched stream-delta coalescing engine.
 *
 * Prevents QuickJS GC jitter and redundant UI-tree updates by merging high-frequency
 * token chunks for the same `(sessionId, messageId)` inside a configurable flush window
 * (default 50ms), flushing immediately on `done: true` or explicit `flushNow()`.
 */

export interface StreamDeltaInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly delta: string;
  readonly done?: boolean;
}

export interface FlushedStreamBatch {
  readonly sessionId: string;
  readonly messageId: string;
  readonly delta: string;
  readonly done: boolean;
  readonly chunkCount: number;
  readonly flushedAt: number;
}

export interface StreamBatcherMetrics {
  readonly receivedChunks: number;
  readonly flushedBatches: number;
  readonly avgBatchSize: number;
  readonly maxBatchSize: number;
  readonly pendingBuffers: number;
}

export interface StreamDeltaBatcherOptions {
  /** Coalescing window in milliseconds (default 50ms). */
  readonly flushIntervalMs?: number;
  /** Callback invoked once per coalesced batch. */
  readonly onFlush: (batch: FlushedStreamBatch) => void;
  /** Optional clock override for deterministic tests. */
  readonly now?: () => number;
}

interface PendingEntry {
  readonly sessionId: string;
  readonly messageId: string;
  readonly chunks: string[];
  chunkCount: number;
  done: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

function makeKey(sessionId: string, messageId: string): string {
  return `${sessionId}\u0000${messageId}`;
}

export class StreamDeltaBatcher {
  private readonly flushIntervalMs: number;
  private readonly onFlush: (batch: FlushedStreamBatch) => void;
  private readonly now: () => number;
  private readonly pending = new Map<string, PendingEntry>();

  private disposed = false;
  private receivedChunks = 0;
  private flushedBatches = 0;
  private flushedChunks = 0;
  private maxBatchSize = 0;

  constructor(options: StreamDeltaBatcherOptions) {
    this.flushIntervalMs = Math.max(0, options.flushIntervalMs ?? 50);
    this.onFlush = options.onFlush;
    this.now = options.now ?? (() => Date.now());
  }

  /** Buffer an incoming `stream_delta` chunk. Flushes immediately when `done` is true. */
  push(input: StreamDeltaInput): void {
    if (this.disposed) return;

    this.receivedChunks += 1;
    const key = makeKey(input.sessionId, input.messageId);
    let entry = this.pending.get(key);

    if (!entry) {
      entry = {
        sessionId: input.sessionId,
        messageId: input.messageId,
        chunks: [],
        chunkCount: 0,
        done: false,
        timer: null,
      };
      this.pending.set(key, entry);
    }

    entry.chunkCount += 1;
    if (input.delta.length > 0) {
      entry.chunks.push(input.delta);
    }
    if (input.done) {
      entry.done = true;
    }

    if (entry.done || this.flushIntervalMs === 0) {
      this.flushKey(key);
      return;
    }

    if (entry.timer === null) {
      entry.timer = setTimeout(() => {
        this.flushKey(key);
      }, this.flushIntervalMs);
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
    });
  }
}
