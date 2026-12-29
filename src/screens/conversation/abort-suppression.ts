import { signal } from "nsh";
import type { DroneEvent } from "../../client";

export interface AbortSuppressionRuntime {
  suppressUntilNextPrompt: boolean;
  streamTerminated: boolean;
  terminatedMessageId: string | null;
  abortGeneration: number;
  abortedMessageIds?: Set<string>;
}

export function recordAbortedMessageId(rt: AbortSuppressionRuntime, messageId: string | null | undefined): void {
  if (!messageId) return;
  if (!rt.abortedMessageIds) rt.abortedMessageIds = new Set();
  rt.abortedMessageIds.add(messageId);
}

export interface SessionStoppingSnapshot {
  readonly stopping: boolean;
  readonly timedOut: boolean;
}

const stoppingBySession = signal<ReadonlyMap<string, SessionStoppingSnapshot>>(new Map());

export function getSessionStoppingState(sessionId?: string): SessionStoppingSnapshot | undefined {
  return sessionId ? stoppingBySession().get(sessionId) : undefined;
}

export function setSessionStoppingState(sessionId: string, next: SessionStoppingSnapshot | null): void {
  const cur = stoppingBySession();
  const prev = cur.get(sessionId);
  if (next === null) {
    if (!prev) return;
    const copy = new Map(cur);
    copy.delete(sessionId);
    stoppingBySession.set(copy);
    return;
  }
  if (prev && prev.stopping === next.stopping && prev.timedOut === next.timedOut) return;
  const copy = new Map(cur);
  copy.set(sessionId, next);
  stoppingBySession.set(copy);
}

export function isAbortedStreamDelta(event: DroneEvent): boolean {
  return event.type === "stream_delta" && Boolean((event as { aborted?: unknown }).aborted === true);
}

export function shouldSuppressStreamDelta(
  rt: AbortSuppressionRuntime,
  event: Extract<DroneEvent, { type: "stream_delta" }>,
  hasMessage: (id: string) => boolean,
  activeStreamingMessageId?: string | null,
  pendingConnectStage?: boolean,
): "drop" | "aborted_terminal" | "allow" {
  if (rt.suppressUntilNextPrompt) {
    return isAbortedStreamDelta(event) ? "aborted_terminal" : "drop";
  }
  if (event.messageId && rt.abortedMessageIds?.has(event.messageId)) {
    return "drop";
  }
  if (
    isAbortedStreamDelta(event) &&
    (pendingConnectStage || (Boolean(activeStreamingMessageId) && event.messageId !== activeStreamingMessageId))
  ) {
    return "drop";
  }
  if (rt.streamTerminated && !event.done) {
    const isFreshWake =
      Boolean(event.messageId) &&
      event.messageId !== rt.terminatedMessageId &&
      !hasMessage(event.messageId) &&
      Boolean(event.delta);
    return isFreshWake ? "allow" : "drop";
  }
  return "allow";
}

export function shouldSuppressToolStage(
  rt: AbortSuppressionRuntime,
  event: Extract<DroneEvent, { type: "tool_stage" }>,
): boolean {
  if (rt.suppressUntilNextPrompt) return true;
  if (event.messageId && rt.abortedMessageIds?.has(event.messageId)) return true;
  if (event.messageId && event.steps) {
    return Boolean(rt.streamTerminated && rt.terminatedMessageId !== null && event.messageId === rt.terminatedMessageId);
  }
  return false;
}

/** Defer cleanup to the next animation frame (with 16ms timer fallback if rAF is paused). */
export function scheduleOncePerFrame(fn: () => void): () => void {
  let done = false;
  let rafId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (rafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    if (timerId !== null) clearTimeout(timerId);
    rafId = null;
    timerId = null;
  };
  const run = () => {
    if (done) return;
    done = true;
    clear();
    fn();
  };
  if (typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(run);
    timerId = setTimeout(run, 16);
  } else {
    timerId = setTimeout(run, 0);
  }
  return () => {
    done = true;
    clear();
  };
}
