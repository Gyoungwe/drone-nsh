import { effect, type ListRef, signal, untracked } from "nsh";
import {
  activeCommentsRuntime,
  setActiveCommentsRuntime,
  stagedCommentRefs,
} from "../../app/artifact-comments-store";
import { isOptimisticSessionId } from "../../app/optimistic-session";
import type { MentionReference } from "../../app/use-global-asset-index";
import type { ArtifactCommentRef, ChatMessage, ContextUsageSnapshot, SessionSummary, SlashCommandInfo, SubagentHandoffSnapshot } from "../../client";
import { DEFAULT_CONTEXT_WINDOW, resolveModelContextWindow, withContextWindow } from "../../client/model-options";
import type { AttachmentChipItem } from "./ConversationComposer";
import { setSessionStoppingState } from "./abort-suppression";
import { type ConversationScreenProps, isActiveHandoff } from "./conversation-screen-types";
import { useFiles } from "./files";
import type { PendingQueueItem } from "./PendingQueueBar";
import { createReviews } from "./ReviewDialogs";
import { turnMemory } from "./Sources";
import type { StageSnapshot } from "./StageProgressCard";
import type { StreamBatcherMetrics, StreamDeltaBatcher } from "./stream-buffer";

/**
 * Reactive state of one `ConversationScreen`: its signals, the mutable per-turn runtime (`rt`),
 * the context-window helpers and the model-window effects. Shared by the turn / queue actions,
 * the session lifecycle and the rendered stream.
 */
export function createConversationState(props: ConversationScreenProps) {
  const sessionMeta = signal<SessionSummary | null>(null);
  const messages = signal<readonly ChatMessage[]>([]);
  const initialMaxTokens =
    resolveModelContextWindow(props.models, props.selectedModelId) ?? DEFAULT_CONTEXT_WINDOW;
  const contextUsage = signal<ContextUsageSnapshot>({
    usedTokens: 0,
    maxTokens: initialMaxTokens,
    ratio: 0,
  });
  const running = signal(false);
  const stopping = signal(false);
  const streamingMessageId = signal<string | null>(null);
  const activeStage = signal<StageSnapshot | null>(null);
  const reviews = createReviews();
  const draft = signal("");
  const mentions = signal<readonly MentionReference[]>([]);
  const slashCommands = signal<readonly SlashCommandInfo[]>([]);
  const thinking = signal<string | undefined>(undefined);
  const modelChoice = signal<string | undefined>(undefined);
  const pendingQueue = signal<readonly PendingQueueItem[]>([]);
  const queueLimitNotice = signal(false);
  const errorMessage = signal<string | null>(null);
  const files = useFiles(props, (value) => errorMessage.set(value));
  const { attachments } = files;
  const awayFromBottom = signal(false);
  const failedPrompt = signal<{ text: string; attachments: readonly AttachmentChipItem[]; commentRefs?: readonly ArtifactCommentRef[] } | null>(
    null,
  );
  const copiedMessageId = signal<string | null>(null);
  const stressBadge = signal<{ count: number; renderMs: number } | null>(null);
  const index = createMessageIndex();
  const activeChildren = () => index.read(messages()).children;
  const visibleMessages = () => index.read(messages()).visible;
  let activeBatcher: StreamDeltaBatcher | null = null;
  // Register ahead of the session reducer so non-text events never overtake buffered text.
  effect(() => {
    const sid = props.sessionId;
    return props.client.events.subscribe((event) => {
      if (event.type === "stream_delta" && event.sessionId === sid) return;
      if (rt.suppressUntilNextPrompt) return;
      if (event.type === "connection_state" || !("sessionId" in event) || event.sessionId === sid) {
        activeBatcher?.flushNow();
      }
    });
  });
  const activeSubagent = signal<SubagentHandoffSnapshot | null>(null);
  const batchMetrics = signal<StreamBatcherMetrics>({
    receivedChunks: 0,
    flushedBatches: 0,
    avgBatchSize: 0,
    maxBatchSize: 0,
    pendingBuffers: 0,
  });
  let pendingConnectStage = false;
  const rt = {
    lastQuoteSeq: 0,
    lastDirectCommentSeq: 0,
    listRef: null as ListRef | null,
    scrollY: 0,
    maxScrollY: 0,
    restoreY: null as number | null,
    index,
    get activeBatcher() {
      return activeBatcher;
    },
    set activeBatcher(value: StreamDeltaBatcher | null) {
      activeBatcher = value;
      if (props.flushIntervalMs === undefined) value?.useFrames();
    },
    stageStartedAt: null as number | null,
    get pendingConnectStage() {
      return pendingConnectStage;
    },
    set pendingConnectStage(value: boolean) {
      pendingConnectStage = value;
      if (value) {
        rt.suppressUntilNextPrompt = false;
        rt.clearAbortTimers();
        stopping.set(false);
        setSessionStoppingState(props.sessionId, null);
      }
    },
    lastSentPrompt: null as { text: string; attachments: readonly AttachmentChipItem[]; commentRefs?: readonly ArtifactCommentRef[] } | null,
    suppressAutoDequeue: false,
    streamTerminated: false,
    terminatedMessageId: null as string | null,
    abortGeneration: 0,
    abortedMessageIds: new Set<string>(),
    suppressUntilNextPrompt: false,
    abortForceTimer: null as ReturnType<typeof setTimeout> | null,
    cancelAbortSettle: null as (() => void) | null,
    clearAbortTimers() {
      if (rt.abortForceTimer !== null) {
        clearTimeout(rt.abortForceTimer);
        rt.abortForceTimer = null;
      }
      if (rt.cancelAbortSettle) {
        rt.cancelAbortSettle();
        rt.cancelAbortSettle = null;
      }
    },
    turnGen: 0,
    copyResetTimer: null as ReturnType<typeof setTimeout> | null,
    queueSeq: 0,
    lastStressTrigger: props.stressTrigger ?? 0,
    prevConfiguredWindow: resolveModelContextWindow(props.models, props.selectedModelId),
  };

  const resolveActiveModelRef = (meta?: SessionSummary | null): string | undefined =>
    modelChoice() ?? props.selectedModelId ?? (meta ?? sessionMeta())?.model;

  const resolveFallbackContextWindow = (
    modelRefOrId?: string,
    meta?: SessionSummary | null,
  ): number =>
    resolveModelContextWindow(props.models, modelRefOrId ?? resolveActiveModelRef(meta)) ??
    DEFAULT_CONTEXT_WINDOW;

  const normalizeUsage = (
    usage: ContextUsageSnapshot,
    modelRefOrId?: string,
    meta?: SessionSummary | null,
  ): ContextUsageSnapshot => {
    if (Number.isFinite(usage.maxTokens) && usage.maxTokens > 0) return usage;
    return withContextWindow(usage, resolveFallbackContextWindow(modelRefOrId, meta));
  };

  let lastRuntimeSid = "";
  effect(() => {
    const sid = props.sessionId;
    const cwd = sessionMeta()?.cwd || props.workspacePath || "";
    const switched = lastRuntimeSid !== "" && sid !== lastRuntimeSid;
    lastRuntimeSid = sid;
    if (!sid || props.active === false || props.focused === false) return;
    untracked(() => {
      const cur = activeCommentsRuntime();
      if (props.focused === true || !cur.sessionId || cur.sessionId === sid || switched) {
        setActiveCommentsRuntime({ client: props.client, sessionId: sid, projectCwd: cwd });
      }
    });
  });

  effect(() => {
    const q = props.pendingQuote;
    if (!q || q.seq <= rt.lastQuoteSeq) return;
    rt.lastQuoteSeq = q.seq;
    if (q.mention && !mentions().some((m) => m.id === q.mention!.id)) {
      mentions.set([...mentions(), q.mention]);
    }
    if (q.text) {
      draft.set(draft().trim() ? `${draft()}\n\n${q.text}` : q.text);
    }
  });

  let lastTurnMemoryKey = "";
  effect(() => {
    const rows = messages();
    let start = rows.length;
    while (start > 0 && rows[start - 1]?.role !== "user") start--;
    const steps: NonNullable<ChatMessage["processSteps"]>[number][] = [];
    for (let i = start; i < rows.length; i++) {
      const rowSteps = rows[i]?.processSteps;
      if (!rowSteps) continue;
      for (let j = 0; j < rowSteps.length; j++) {
        const step = rowSteps[j]!;
        if (step.kind === "memory" || step.kind === "knowledge") steps.push(step);
      }
    }
    const cwd = sessionMeta()?.cwd ?? "";
    const sig = `${props.sessionId}\0${cwd}\0${steps.length}\0${steps.map((s) => `${s.kind}:${s.status}:${s.label}`).join("|")}`;
    if (sig === lastTurnMemoryKey) return;
    lastTurnMemoryKey = sig;
    turnMemory.set({ session: props.sessionId, client: props.client, cwd: cwd || undefined, steps });
  });

  effect(() => {
    const ref = resolveActiveModelRef();
    const configuredWindow = resolveModelContextWindow(props.models, ref);
    if (running()) return;
    if (configuredWindow === undefined) {
      rt.prevConfiguredWindow = undefined;
      return;
    }
    if (configuredWindow === rt.prevConfiguredWindow) return;
    rt.prevConfiguredWindow = configuredWindow;
    const cur = contextUsage();
    if (cur.maxTokens === configuredWindow) return;
    const next = withContextWindow(cur, configuredWindow);
    contextUsage.set(next);
    props.onContextUsageChange?.(next);
  });

  const handleModelChange = (value: string) => {
    modelChoice.set(value);
    props.onSelectModel?.(value);
    const nextWindow = resolveModelContextWindow(props.models, value);
    if (nextWindow !== undefined) {
      rt.prevConfiguredWindow = nextWindow;
      const updated = withContextWindow(contextUsage(), nextWindow);
      contextUsage.set(updated);
      props.onContextUsageChange?.(updated);
    }
    const targetSessionId = props.sessionId;
    if (isOptimisticSessionId(targetSessionId)) return;
    const targetClient = props.client;
    void targetClient.sessions
      .contextUsage(targetSessionId)
      .then((u) => {
        if (props.sessionId !== targetSessionId || props.client !== targetClient) return;
        if (modelChoice() !== value) return;
        const latestWindow = resolveModelContextWindow(props.models, value);
        const refreshed =
          latestWindow !== undefined
            ? withContextWindow(u, latestWindow)
            : normalizeUsage(u, value);
        contextUsage.set(refreshed);
        props.onContextUsageChange?.(refreshed);
      })
      .catch(() => {});
  };

  const notifyMetrics = () => {
    const m = rt.activeBatcher?.getMetrics() ?? batchMetrics();
    batchMetrics.set(m);
    props.onMetricsChange?.({
      batcher: m,
      messageCount: messages().length,
      stressRenderMs: stressBadge()?.renderMs,
    });
  };

  return { sessionMeta, messages, initialMaxTokens, contextUsage, running, stopping, streamingMessageId, activeStage, reviews, draft, mentions, stagedCommentRefs, slashCommands, thinking, modelChoice, pendingQueue, queueLimitNotice, errorMessage, files, attachments, awayFromBottom, failedPrompt, copiedMessageId, stressBadge, activeChildren, visibleMessages, activeSubagent, batchMetrics, rt, resolveActiveModelRef, resolveFallbackContextWindow, normalizeUsage, handleModelChange, notifyMetrics };
}

export type ConversationState = ReturnType<typeof createConversationState>;

export function isVisibleMessage(row: ChatMessage): boolean {
  return !(
    row.role === "assistant" &&
    isActiveHandoff(row.subagentHandoff) &&
    !row.content.trim() &&
    !(row.processSteps && row.processSteps.length > 0) &&
    !row.stage
  );
}

// Persistent O(1) single-slot immutable snapshot overlay on a stable backing array.
// Earlier snapshots retain their own `row` closure while avoiding O(M) copies per delta.
function overlay(rows: readonly ChatMessage[], at: number, row: ChatMessage): readonly ChatMessage[] {
  const key = String(at);
  return new Proxy(rows, {
    get: (base, name) => (name === key ? row : Reflect.get(base, name)),
    getOwnPropertyDescriptor(base, name) {
      const descriptor = Reflect.getOwnPropertyDescriptor(base, name);
      return name === key && descriptor ? { ...descriptor, value: row } : descriptor;
    },
  });
}

export interface MessageIndexView {
  readonly positions: ReadonlyMap<string, number>;
  visible: readonly ChatMessage[];
  children: SubagentHandoffSnapshot[];
  structureVersion: number;
}

export function createMessageIndex() {
  let version: readonly ChatMessage[] | undefined;
  let base: readonly ChatMessage[] = [];
  let visibleBase: readonly ChatMessage[] = [];
  let target = -1;
  let structureVersion = 0;
  const positions = new Map<string, number>();
  const visibleSlotByIndex = new Map<number, number>();
  const view: MessageIndexView = {
    positions,
    visible: visibleBase,
    children: [],
    structureVersion: 0,
  };

  function read(rows: readonly ChatMessage[]): MessageIndexView {
    if (rows !== version) {
      version = rows;
      target = -1;
      structureVersion += 1;
      view.structureVersion = structureVersion;
      positions.clear();
      visibleSlotByIndex.clear();
      const nextVisible: ChatMessage[] = [];
      const nextChildren: SubagentHandoffSnapshot[] = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        if (!positions.has(row.id)) positions.set(row.id, i);
        if (isVisibleMessage(row)) {
          visibleSlotByIndex.set(i, nextVisible.length);
          nextVisible.push(row);
        }
        if (isActiveHandoff(row.subagentHandoff)) {
          nextChildren.push(row.subagentHandoff);
        }
      }
      base = rows;
      visibleBase = view.visible = nextVisible;
      view.children = nextChildren;
    }
    return view;
  }

  function replace(rows: readonly ChatMessage[], at: number, row: ChatMessage): readonly ChatMessage[] {
    read(rows);
    if (at < 0 || at >= rows.length) return rows;
    const prev = base[at]!;
    const slot = visibleSlotByIndex.get(at);
    const nowVisible = isVisibleMessage(row);
    const structuralChange =
      prev.id !== row.id ||
      prev.subagentHandoff !== row.subagentHandoff ||
      (slot !== undefined) !== nowVisible;
    if (structuralChange || (target !== at && (target !== -1 || Object.isFrozen(base)))) {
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

  function append(rows: readonly ChatMessage[], row: ChatMessage): readonly ChatMessage[] {
    read(rows);
    const copy = rows.slice();
    const at = copy.length;
    copy.push(row);
    base = copy;
    version = copy;
    target = -1;
    structureVersion += 1;
    view.structureVersion = structureVersion;
    if (!positions.has(row.id)) positions.set(row.id, at);
    if (isVisibleMessage(row)) {
      const nextVisible = visibleBase.slice();
      visibleSlotByIndex.set(at, nextVisible.length);
      nextVisible.push(row);
      visibleBase = view.visible = nextVisible;
    }
    if (isActiveHandoff(row.subagentHandoff)) {
      view.children = [...view.children, row.subagentHandoff];
    }
    return copy;
  }

  function finalize(
    rows: readonly ChatMessage[],
    keep: (row: ChatMessage) => boolean,
  ): ChatMessage[] {
    const out: ChatMessage[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      if (keep(row)) out.push(row);
    }
    read(out);
    return out;
  }

  return { read, replace, append, finalize };
}
