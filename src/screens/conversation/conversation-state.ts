import { effect, type ListRef, signal } from "nsh";
import { isOptimisticSessionId } from "../../app/optimistic-session";
import type { MentionReference } from "../../app/use-global-asset-index";
import type { ChatMessage, ContextUsageSnapshot, SessionSummary, SlashCommandInfo, SubagentHandoffSnapshot } from "../../client";
import { DEFAULT_CONTEXT_WINDOW, resolveModelContextWindow, withContextWindow } from "../../client/model-options";
import type { AttachmentChipItem } from "./ConversationComposer";
import { type ConversationScreenProps, filterVisibleMessages, selectActiveChildren } from "./conversation-screen-types";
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
  const files=useFiles(props,value=>errorMessage.set(value));
  const {attachments}=files;
  const awayFromBottom = signal(false);
  const failedPrompt = signal<{ text: string; attachments: readonly AttachmentChipItem[] } | null>(
    null,
  );
  const copiedMessageId = signal<string | null>(null);
  const stressBadge = signal<{ count: number; renderMs: number } | null>(null);
  const activeChildren = () => selectActiveChildren(messages());
  const visibleMessages = () => filterVisibleMessages(messages());
  const activeSubagent = signal<SubagentHandoffSnapshot | null>(null);
  const batchMetrics = signal<StreamBatcherMetrics>({
    receivedChunks: 0,
    flushedBatches: 0,
    avgBatchSize: 0,
    maxBatchSize: 0,
    pendingBuffers: 0,
  });
  const rt = {
    lastQuoteSeq: 0,
    listRef: null as ListRef | null,
    scrollY: 0,
    maxScrollY: 0,
    restoreY: null as number | null,
    activeBatcher: null as StreamDeltaBatcher | null,
    stageStartedAt: null as number | null,
    pendingConnectStage: false,
    suppressAutoDequeue: false,
    streamTerminated: false,
    terminatedMessageId: null as string | null,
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
  effect(()=>{
    const rows=messages();
    let start=rows.length;
    while(start>0 && rows[start-1]?.role!=="user") start--;
    const steps = rows.slice(start).flatMap(row => row.processSteps ?? [])
      .filter(step => step.kind === "memory" || step.kind === "knowledge");
    turnMemory.set({session:props.sessionId,client:props.client,cwd:sessionMeta()?.cwd,steps});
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

  return { sessionMeta, messages, initialMaxTokens, contextUsage, running, streamingMessageId, activeStage, reviews, draft, mentions, slashCommands, thinking, modelChoice, pendingQueue, queueLimitNotice, errorMessage, files, attachments, awayFromBottom, failedPrompt, copiedMessageId, stressBadge, activeChildren, visibleMessages, activeSubagent, batchMetrics, rt, resolveActiveModelRef, resolveFallbackContextWindow, normalizeUsage, handleModelChange, notifyMetrics };
}

export type ConversationState = ReturnType<typeof createConversationState>;
