import type {
  ChatMessage,
  ContextUsageSnapshot,
  SessionSummary,
  SessionTodoItem,
} from "../client";

export interface SessionMessageLruEntry {
  readonly meta: SessionSummary | null;
  readonly messages: readonly ChatMessage[];
  readonly context?: ContextUsageSnapshot;
  readonly todos?: readonly SessionTodoItem[];
  readonly updatedAt: number;
}

export const DEFAULT_SESSION_LRU_CAPACITY = 5;

/**
 * O(1) fixed-capacity LRU cache for recent conversation sessions (Perf P3-FE).
 * Enables 0ms instant message rendering when switching back to the last 5 sessions
 * while `sessions.get` reconciles incrementally in the background.
 */
export class SessionMessageLruCache {
  readonly capacity: number;
  private readonly store = new Map<string, SessionMessageLruEntry>();

  constructor(capacity = DEFAULT_SESSION_LRU_CAPACITY) {
    this.capacity = Math.max(1, Math.floor(capacity));
  }

  get(sessionId: string): SessionMessageLruEntry | undefined {
    if (!sessionId) return undefined;
    const hit = this.store.get(sessionId);
    if (!hit) return undefined;
    // Refresh recency in O(1)
    this.store.delete(sessionId);
    this.store.set(sessionId, hit);
    return hit;
  }

  set(sessionId: string, entry: SessionMessageLruEntry): void {
    if (!sessionId) return;
    if (this.store.has(sessionId)) {
      this.store.delete(sessionId);
    } else if (this.store.size >= this.capacity) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(sessionId, entry);
  }

  has(sessionId: string): boolean {
    return Boolean(sessionId) && this.store.has(sessionId);
  }

  invalidate(sessionId: string): boolean {
    if (!sessionId) return false;
    return this.store.delete(sessionId);
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }

  keys(): string[] {
    return Array.from(this.store.keys());
  }
}

/**
 * Incrementally merge remote `sessions.get` messages into currently displayed messages
 * without flashing blank or discarding in-flight streaming deltas / optimistic turns.
 */
export function mergeSessionMessages(
  current: readonly ChatMessage[],
  remote: readonly ChatMessage[],
  streamingMessageId: string | null,
): readonly ChatMessage[] {
  if (current.length === 0) return remote;
  if (remote.length === 0) {
    return streamingMessageId ? current : remote;
  }

  const currentById = new Map<string, ChatMessage>();
  for (const msg of current) currentById.set(msg.id, msg);

  const merged: ChatMessage[] = remote.map((remoteMsg) => {
    const localMsg = currentById.get(remoteMsg.id);
    if (!localMsg) return remoteMsg;

    const isStreaming = streamingMessageId !== null && remoteMsg.id === streamingMessageId;
    if (isStreaming) {
      const content =
        localMsg.content.length >= remoteMsg.content.length
          ? localMsg.content
          : remoteMsg.content;
      const processSteps =
        (localMsg.processSteps?.length ?? 0) >= (remoteMsg.processSteps?.length ?? 0)
          ? localMsg.processSteps
          : remoteMsg.processSteps;
      const tokens = Math.max(localMsg.tokens ?? 0, remoteMsg.tokens ?? 0) || undefined;
      const deliverables =
        localMsg.deliverables?.length || remoteMsg.deliverables?.length
          ? [...new Map([...(remoteMsg.deliverables ?? []), ...(localMsg.deliverables ?? [])].map((d) => [d.path, d])).values()]
          : undefined;
      return {
        ...remoteMsg,
        content,
        processSteps,
        ...(deliverables ? { deliverables } : {}),
        tokens,
      };
    }

    // Preserve already-hydrated subagent child messages when remote snapshot omits them
    if (
      remoteMsg.subagentHandoff &&
      localMsg.subagentHandoff &&
      remoteMsg.subagentHandoff.childMessages.length === 0 &&
      localMsg.subagentHandoff.childMessages.length > 0
    ) {
      return {
        ...remoteMsg,
        subagentHandoff: {
          ...remoteMsg.subagentHandoff,
          childMessages: localMsg.subagentHandoff.childMessages,
        },
      };
    }

    return remoteMsg;
  });

  const remoteIds = new Set(remote.map((m) => m.id));

  // Keep any in-flight streaming assistant message not yet flushed to disk
  if (streamingMessageId && !remoteIds.has(streamingMessageId)) {
    const streamingMsg = currentById.get(streamingMessageId);
    if (streamingMsg) merged.push(streamingMsg);
  }

  // Keep local optimistic user messages that haven't appeared in remote yet
  for (const msg of current) {
    if (!msg.id.startsWith("local-u-") || remoteIds.has(msg.id)) continue;
    const matchedInRemote = remote.some(
      (r) => r.role === "user" && r.content.trim() === msg.content.trim(),
    );
    if (!matchedInRemote) merged.push(msg);
  }

  return merged;
}

/** Shared singleton 5-session LRU cache (kept for direct unit tests). */
export const conversationMessageLru = new SessionMessageLruCache(DEFAULT_SESSION_LRU_CAPACITY);

const clientLruMap = new WeakMap<object, SessionMessageLruCache>();

/** Return a client-scoped 5-session LRU cache so switching or mocking clients never leaks stale messages. */
export function getSessionMessageLru(client: object | null | undefined): SessionMessageLruCache {
  if (!client) return conversationMessageLru;
  let cache = clientLruMap.get(client);
  if (!cache) {
    cache = new SessionMessageLruCache(DEFAULT_SESSION_LRU_CAPACITY);
    clientLruMap.set(client, cache);
  }
  return cache;
}
