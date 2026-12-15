import { buildOptimisticMessages, isOptimisticSessionId } from "../../app/optimistic-session";
import { getSessionMessageLru, mergeSessionMessages } from "../../app/session-message-lru";
import { formatMentionsForPrompt, type MentionReference } from "../../app/use-global-asset-index";
import { language } from "../../i18n";
import { MAX_READING_WIDTH } from "./layout";
import { classifyAttachmentKind, isImageAttachment, openLocalAttachment, useFiles } from "./files";
import { hydrateChild, upsertHandoff, upsertTrace, updateChildren } from "./turn";
import { resetSource, turnMemory } from "./Sources";
import { TurnProposals } from "./TurnProposals";
import { actionError, taskLabel } from "../../i18n/feedback";
import { batch, effect, List, type ListRef, type ScrollEvent, signal, Text, View } from "nsh";
import { applyHistoryTokenDelta, type ChatMessage, type ContextUsageSnapshot, type DroneClient, type DroneEvent, type ModelInfo, type SessionSummary, type SessionTodoItem, type SlashCommandInfo, type SubagentHandoffSnapshot } from "../../client";
import { DEFAULT_CONTEXT_WINDOW, resolveModelContextWindow, withContextWindow } from "../../client/model-options";
import { ActionChip, EmptyState, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, type InsectId } from "../../theme";
import { type AttachmentChipItem, ConversationComposer } from "./ConversationComposer";
import { createReviews, ReviewDialogs } from "./ReviewDialogs";
import { MessageRow } from "./MessageRow";
import { MAX_PENDING_QUEUE, PendingQueueBar, type PendingQueueItem } from "./PendingQueueBar";
import { StageProgressCard, type StageSnapshot } from "./StageProgressCard";
import { type FlushedStreamBatch, type StreamBatcherMetrics, StreamDeltaBatcher } from "./stream-buffer";
import { ct } from "./strings";
import { SubagentChildView } from "./SubagentChildView";
import { type ConversationPerfMetrics, type ConversationScreenProps, filterVisibleMessages, selectActiveChildren } from "./conversation-screen-types";

export type { ConversationPerfMetrics, ConversationScreenProps } from "./conversation-screen-types";



/**
 * Streaming scientific conversation screen built on NSH native `<List>` + `<TextView>`
 * with 50ms delta batching, merged 1-line process bars, quiet turn-end metadata,
 * coplanar `SubagentChildView`, queued review dialogs,
 * up-to-3 `PendingQueueBar`, 4-piece composer toolbar, and `stressTrigger` 200-turn mode.
 */
export function ConversationScreen(props: ConversationScreenProps) {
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
  let lastQuoteSeq = 0;
  effect(() => {
    const q = props.pendingQuote;
    if (!q || q.seq <= lastQuoteSeq) return;
    lastQuoteSeq = q.seq;
    if (q.mention && !mentions().some((m) => m.id === q.mention!.id)) {
      mentions.set([...mentions(), q.mention]);
    }
    if (q.text) {
      draft.set(draft().trim() ? `${draft()}\n\n${q.text}` : q.text);
    }
  });
  const slashCommands = signal<readonly SlashCommandInfo[]>([]);
  const thinking = signal<string | undefined>(undefined);
  const modelChoice = signal<string | undefined>(undefined);
  const pendingQueue = signal<readonly PendingQueueItem[]>([]);
  const queueLimitNotice = signal(false);
  const errorMessage = signal<string | null>(null);
  const files=useFiles(props,value=>errorMessage.set(value));
  const {attachments}=files;
  let listRef: ListRef | null = null;
  let scrollY = 0;
  let maxScrollY = 0;
  let restoreY: number | null = null;
  const awayFromBottom = signal(false);
  effect(()=>{
    const rows=messages();
    let start=rows.length;
    while(start>0 && rows[start-1]?.role!=="user") start--;
    const steps = rows.slice(start).flatMap(row => row.processSteps ?? [])
      .filter(step => step.kind === "memory" || step.kind === "knowledge");
    turnMemory.set({session:props.sessionId,client:props.client,cwd:sessionMeta()?.cwd,steps});
  });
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

  let activeBatcher: StreamDeltaBatcher | null = null;
  let stageStartedAt: number | null = null;
  let pendingConnectStage = false;
  let suppressAutoDequeue = false;
  let streamTerminated = false;
  let terminatedMessageId: string | null = null;
  let turnGen = 0;
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  let queueSeq = 0;
  let lastStressTrigger = props.stressTrigger ?? 0;
  let prevConfiguredWindow = resolveModelContextWindow(props.models, props.selectedModelId);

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
    const ref = resolveActiveModelRef();
    const configuredWindow = resolveModelContextWindow(props.models, ref);
    if (running()) return;
    if (configuredWindow === undefined) {
      prevConfiguredWindow = undefined;
      return;
    }
    if (configuredWindow === prevConfiguredWindow) return;
    prevConfiguredWindow = configuredWindow;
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
      prevConfiguredWindow = nextWindow;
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
    const m = activeBatcher?.getMetrics() ?? batchMetrics();
    batchMetrics.set(m);
    props.onMetricsChange?.({
      batcher: m,
      messageCount: messages().length,
      stressRenderMs: stressBadge()?.renderMs,
    });
  };

  const applyFlushedBatch = (flushed: FlushedStreamBatch) => {
    if (flushed.sessionId !== props.sessionId) return;

    batch(() => {
      const current = messages();
      const idx = current.findIndex((item) => item.id === flushed.messageId);
      const addedTokens = Math.max(1, Math.ceil(flushed.delta.length / 4));

      if (idx >= 0) {
        const prev = current[idx]!;
        const updated: ChatMessage = {
          ...prev,
          content: prev.content + flushed.delta,
          processSteps:flushed.done?prev.processSteps?.map(s=>s.status==="running"?{...s,status:"done"}:s):prev.processSteps,
          tokens: (prev.tokens ?? 0) + addedTokens,
        };
        const next = current.slice();
        next[idx] = updated;
        messages.set(next);
      } else {
        const created: ChatMessage = {
          id: flushed.messageId,
          role: "assistant",
          botId: sessionMeta()?.botId ?? "bee",
          content: flushed.delta,
          tokens: addedTokens,
          createdAt: flushed.flushedAt,
        };
        if(flushed.delta) messages.set([...current, created]);
      }

      // Keep usedTokens === sum(breakdown) and ratio === usedTokens / maxTokens while streaming
      contextUsage.set(applyHistoryTokenDelta(contextUsage(), addedTokens));

      if (flushed.done || streamTerminated) {
        if (streamTerminated && terminatedMessageId === null && flushed.messageId) {
          terminatedMessageId = flushed.messageId;
        }
        messages.update(rows=>rows.filter(m=>m.role!=="assistant"||Boolean(m.content.trim()||m.subagentHandoff||m.processSteps?.length)));
        streamingMessageId.set(null);
        running.set(false);
      } else {
        streamingMessageId.set(flushed.messageId);
        running.set(true);
      }
    });

    notifyMetrics();

    if (flushed.done && !suppressAutoDequeue && !streamTerminated) {
      drainNextQueued();
    }
  };

  const drainNextQueued = () => {
    const queue = pendingQueue();
    if (queue.length === 0 || running()) return;
    const [head, ...rest] = queue;
    if (!head) return;
    batch(() => {
      pendingQueue.set(rest);
      queueLimitNotice.set(false);
    });
    void dispatchPrompt(head.text, head.attachments ?? []);
  };

  const isAntigravityModel = (ref?: string): boolean => {
    if (!ref) return false;
    if (ref.toLowerCase().startsWith("antigravity/")) return true;
    const matched = (props.models ?? []).find(
      (m) => `${m.provider}/${m.id}` === ref || m.id === ref,
    );
    return matched?.provider?.toLowerCase() === "antigravity";
  };

  const handleListScroll = (e: ScrollEvent) => {
    const offsetY = e.offset?.y ?? 0;
    scrollY = offsetY;
    if (offsetY > maxScrollY) maxScrollY = offsetY;
    const contentHeight = e.contentSize?.height ?? 0;
    const viewportHeight = e.size?.height ?? 0;
    const isAway =
      contentHeight > 0 && viewportHeight > 0
        ? contentHeight - (offsetY + viewportHeight) > 120
        : maxScrollY - offsetY > 120;
    if (awayFromBottom() !== isAway) {
      awayFromBottom.set(isAway);
    }
  };

  const handleJumpToLatest = () => {
    const list = listRef;
    if (list) {
      if (typeof list.scrollToEnd === "function") {
        list.scrollToEnd({ animated: true });
      } else {
        const lastIdx = visibleMessages().length - 1;
        if (lastIdx >= 0 && typeof list.scrollToIndex === "function") {
          list.scrollToIndex({ index: lastIdx, animated: true });
        }
      }
    }
    awayFromBottom.set(false);
  };

  const dispatchPrompt = async (
    rawText: string,
    attached: readonly AttachmentChipItem[],
  ) => {
    const text = rawText.trim();
    if (!text && attached.length === 0) return;

    const targetSessionId = props.sessionId;
    const targetClient = props.client;
    const myTurnGen = ++turnGen;

    const hasImage = attached.some((a) => isImageAttachment(a));
    const baseText = text || (hasImage ? ct("conv.imageOnlyPrompt") : ct("conv.attachmentOnlyPrompt"));
    const attachmentSuffix =
      attached.length > 0
        ? `\n\n[Attachments: ${attached.map((a) => a.path).join(", ")}]`
        : "";
    const fullText = `${baseText}${attachmentSuffix}`;
    const activeModelRef = modelChoice() ?? props.selectedModelId;

    suppressAutoDequeue = false;
    streamTerminated = false;
    terminatedMessageId = null;
    stageStartedAt = Date.now();
    pendingConnectStage = true;
    const connectLabel = isAntigravityModel(activeModelRef)
      ? ct("conv.stageStartingAntigravity")
      : ct("conv.stageConnectingModel");
    const localUserMsgId = `local-u-${Date.now()}-${queueSeq++}`;

    batch(() => {
      errorMessage.set(null);
      files.recovery.set(false);
      failedPrompt.set(null);
      running.set(true);
      activeStage.set({ phase: "running", label: connectLabel });
      messages.set([
        ...messages(),
        {
          id: localUserMsgId,
          role: "user",
          content: fullText,
          createdAt: Date.now(),
        },
      ]);
    });

    try {
      const paths = attached.map((a) => a.path);
      if (paths.length) {
        if (targetClient.workspace.validateAttachments) {
          await targetClient.workspace.validateAttachments(paths);
          if (turnGen !== myTurnGen || props.sessionId !== targetSessionId) return;
        }
      }
      const { messageId } = await targetClient.sessions.send(
        targetSessionId,
        fullText,
        paths,
        { thinkingLevel: thinking(), modelRef: activeModelRef },
      );
      if (props.sessionId === targetSessionId && props.client === targetClient) {
        void targetClient.sessions
          .contextUsage(targetSessionId)
          .then((u) => {
            if (props.sessionId === targetSessionId && props.client === targetClient) {
              const normalized = normalizeUsage(u, activeModelRef);
              contextUsage.set(normalized);
              props.onContextUsageChange?.(normalized);
            }
          })
          .catch(() => {});
      }
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        turnGen !== myTurnGen ||
        streamTerminated
      ) {
        if (
          props.sessionId === targetSessionId &&
          props.client === targetClient &&
          streamTerminated &&
          terminatedMessageId === null &&
          messageId
        ) {
          terminatedMessageId = messageId;
        }
        return;
      }
      const exists = messages().some((m) => m.id === messageId);
      if (!exists) {
        batch(() => {
          messages.set([
            ...messages(),
            {
              id: messageId,
              role: "assistant",
              botId: sessionMeta()?.botId ?? "bee",
              content: "",
              tokens: 0,
              createdAt: Date.now(),
            },
          ]);
          streamingMessageId.set(messageId);
        });
      }
    } catch (err) {
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        turnGen !== myTurnGen
      ) {
        return;
      }
      const detail = actionError(err, "消息未发送，请重试。", "Message not sent. Try again.");
      pendingConnectStage = false;
      batch(() => {
        messages.set(messages().filter((m) => m.id !== localUserMsgId));
        running.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
        errorMessage.set(detail);
        const code=(err as {code?:string})?.code;
        files.recovery.set(code==="WORKSPACE_UNAVAILABLE");
        if(code==="ATTACHMENT_UNREADABLE"){
          draft.set(text);
          attachments.set(attached);
          files.blocked.set(true);
        }else if(code==="VISION_UNSUPPORTED"){
          draft.set(text);
          attachments.set(attached);
        }else if(code!=="SESSION_READ_ONLY") failedPrompt.set({ text, attachments: attached });
      });
    }
  };

  const handleSendOrQueue = () => {
    if (isOptimisticSessionId(props.sessionId)) return;
    const rawText = draft().trim();
    const currentMentions = mentions();
    const currentAttachments = attachments();
    if (!rawText && currentAttachments.length === 0 && currentMentions.length === 0) return;
    const text = formatMentionsForPrompt(currentMentions, rawText);

    if (running()) {
      const queue = pendingQueue();
      if (queue.length >= MAX_PENDING_QUEUE) {
        queueLimitNotice.set(true);
        return;
      }
      batch(() => {
        pendingQueue.set([...queue, { id: `q-${Date.now()}-${queueSeq++}`, text, createdAt: Date.now(), attachments: currentAttachments }]);
        draft.set("");
        mentions.set([]);
        attachments.set([]);
        queueLimitNotice.set(false);
      });
      return;
    }

    batch(() => {
      draft.set("");
      mentions.set([]);
      attachments.set([]);
      queueLimitNotice.set(false);
    });
    void dispatchPrompt(text, currentAttachments);
  };

  const handleAbort = async () => {
    const targetSessionId = props.sessionId;
    if (isOptimisticSessionId(targetSessionId)) return;
    const targetClient = props.client;
    suppressAutoDequeue = true;
    streamTerminated = true;
    terminatedMessageId = streamingMessageId();
    pendingConnectStage = false;
    turnGen += 1;
    activeBatcher?.flushNow();
    batch(() => {
      running.set(false);
      streamingMessageId.set(null);
      activeStage.set(null);
    });
    try {
      await targetClient.sessions.abort(targetSessionId);
      if (props.sessionId === targetSessionId && props.client === targetClient) {
        void targetClient.sessions
          .contextUsage(targetSessionId)
          .then((u) => {
            if (props.sessionId === targetSessionId && props.client === targetClient) {
              const normalized = normalizeUsage(u);
              contextUsage.set(normalized);
              props.onContextUsageChange?.(normalized);
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      if (props.sessionId === targetSessionId && props.client === targetClient) {
        errorMessage.set(actionError(err, "未能停止当前任务，请重试。", "Could not stop this task. Try again."));
      }
    }
  };

  const handleSteer = async (id: string) => {
    const target = pendingQueue().find((item) => item.id === id);
    if (!target) return;

    const targetSessionId = props.sessionId;
    const targetClient = props.client;

    batch(() => {
      pendingQueue.set(pendingQueue().filter((item) => item.id !== id));
      queueLimitNotice.set(false);
    });

    if (running()) {
      suppressAutoDequeue = true;
      streamTerminated = true;
      terminatedMessageId = streamingMessageId();
      pendingConnectStage = false;
      turnGen += 1;
      activeBatcher?.flushNow();
      try {
        await targetClient.sessions.abort(targetSessionId);
      } catch {
        // Proceed with steering even if abort rejected.
      }
      if (props.sessionId !== targetSessionId || props.client !== targetClient) return;
      batch(() => {
        running.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
      });
    }

    if (props.sessionId !== targetSessionId || props.client !== targetClient) return;
    await dispatchPrompt(target.text, target.attachments ?? []);
  };

  const handleRecall = (id: string) => {
    const target = pendingQueue().find((item) => item.id === id);
    if (!target) return;
    batch(() => {
      pendingQueue.set(pendingQueue().filter((item) => item.id !== id));
      draft.set(target.text);
      if (target.attachments && target.attachments.length > 0) {
        attachments.set(target.attachments);
      }
      queueLimitNotice.set(false);
    });
  };

  const handleRemoveQueue = (id: string) => {
    batch(() => {
      pendingQueue.set(pendingQueue().filter((item) => item.id !== id));
      queueLimitNotice.set(false);
    });
  };

  const handleRetry = () => {
    const failed = failedPrompt();
    if (!failed) return;
    void dispatchPrompt(failed.text, failed.attachments);
  };

  const handleCopyMessage = (msg: ChatMessage) => {
    copiedMessageId.set(msg.id);
    if (copyResetTimer !== null) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copiedMessageId.set(null);
      copyResetTimer = null;
    }, 1500);
  };

  const handleResendMessage = (msg: ChatMessage) => {
    if (running()) {
      draft.set(msg.content);
      return;
    }
    void dispatchPrompt(msg.content, []);
  };

  const handleLoadStress200 = () => {
    const t0 = Date.now();
    const turns = props.buildStressTurns?.(200) ?? [];
    const totalTokens = turns.reduce(
      (sum, m) => sum + (m.tokens ?? Math.max(40, m.content.length)),
      0,
    );
    const maxTokens = resolveFallbackContextWindow();
    batch(() => {
      messages.set(turns);
      contextUsage.set({
        usedTokens: totalTokens,
        maxTokens,
        ratio: Math.min(1, totalTokens / maxTokens),
      });
    });
    const renderMs = Math.max(0, Date.now() - t0);
    stressBadge.set({ count: turns.length, renderMs });
    props.onLoadStress200?.({
      turnCount: 200,
      messageCount: turns.length,
      renderMs,
    });
    notifyMetrics();
  };

  effect(() => {
    const trig = props.stressTrigger ?? 0;
    if (trig > lastStressTrigger) {
      lastStressTrigger = trig;
      handleLoadStress200();
    }
  });

  // Lifecycle: load session + subscribe to unified DroneEvent stream with 50ms batcher
  effect(() => {
    const sid = props.sessionId;
    const activeClient = props.client;
    resetSource();
    let cancelled = false;

    turnGen += 1;
    suppressAutoDequeue = false;
    streamTerminated = false;
    terminatedMessageId = null;
    stageStartedAt = null;
    pendingConnectStage = false;

    const lru = getSessionMessageLru(activeClient);
    const cachedSession = !isOptimisticSessionId(sid) ? lru.get(sid) : undefined;
    batch(() => {
      activeSubagent.set(null);
      sessionMeta.set(cachedSession?.meta ?? null);
      slashCommands.set([]);
      messages.set(cachedSession?.messages ?? []);
      running.set(Boolean(cachedSession?.meta?.running));
      contextUsage.set(cachedSession?.context ?? { usedTokens: 0, maxTokens: initialMaxTokens, ratio: 0 });
      mentions.set([]);
      files.recovery.set(false);
      files.blocked.set(false);
      attachments.set(props.initialAttachments??[]);
      scrollY = 0;
      maxScrollY = 0;
      restoreY = null;
      awayFromBottom.set(false);
      streamingMessageId.set(null);
      pendingQueue.set([]);
      queueLimitNotice.set(false);
      stressBadge.set(null);
      activeStage.set(null);
      reviews.reset();
      thinking.set(undefined);
      modelChoice.set(undefined);
      errorMessage.set(null);
      failedPrompt.set(null);
      batchMetrics.set({ receivedChunks: 0, flushedBatches: 0, avgBatchSize: 0, maxBatchSize: 0, pendingBuffers: 0 });
    });
    if (cachedSession?.todos) props.onTodosChange?.(cachedSession.todos);

    if (isOptimisticSessionId(sid)) return;

    const batcher = new StreamDeltaBatcher({
      flushIntervalMs: props.flushIntervalMs ?? 50,
      onFlush: applyFlushedBatch,
    });
    activeBatcher = batcher;

    const hydrate=(row:ChatMessage)=>{
      if (row.subagentHandoff) void hydrateChild(activeClient,row.subagentHandoff,
        apply=>{if(!cancelled) messages.update(apply);});
    };
    let receivedStreamTodos = false;
    void activeClient.sessions
      .get(sid)
      .then((detail) => {
        if (cancelled) return;
        const normalizedContext = normalizeUsage(detail.context, undefined, detail.meta);
        const mergedMessages = mergeSessionMessages(messages(), detail.messages, streamingMessageId());
        lru.set(sid, { meta: detail.meta, messages: mergedMessages, context: normalizedContext, todos: detail.todos, updatedAt: Date.now() });
        batch(() => {
          sessionMeta.set(detail.meta);
          messages.set(mergedMessages);
          for (const message of mergedMessages) hydrate(message);
          contextUsage.set(normalizedContext);
          running.set(detail.meta.running);
          reviews.restore(detail);
          activeStage.set(null);
          errorMessage.set(null);
          failedPrompt.set(null);
        });
        props.onContextUsageChange?.(normalizedContext);
        if (!receivedStreamTodos) {
          props.onTodosChange?.(detail.todos ?? []);
        }
        notifyMetrics();
        const first = props.takeFirstTurn?.(sid);
        if (first) void dispatchPrompt(first.text, first.attachments);
      })
      .catch((err) => {
        if (cancelled) return;
        errorMessage.set(actionError(err, "未能加载对话，请重新打开。", "Reopen the conversation to try again."));
      });

    const unsubscribe = activeClient.events.subscribe((event: DroneEvent) => {
      if (cancelled) return;
      if((event.type==="stream_delta"||event.type==="tool_stage") && event.sessionId!==sid){
        if(messages().some(m=>m.subagentHandoff?.childSessionId===event.sessionId)) messages.set(updateChildren(messages(),event));
        return;
      }
      switch (event.type) {
        case "stream_delta":
          if (event.sessionId !== sid) return;
          if (Array.isArray(event.todos)) {
            receivedStreamTodos = true;
          }
          if (streamTerminated && !event.done) {
            const isFreshWakeMessage =
              Boolean(event.messageId) &&
              event.messageId !== terminatedMessageId &&
              !messages().some((m) => m.id === event.messageId) &&
              Boolean(event.delta);
            if (!isFreshWakeMessage) return;
            streamTerminated = false;
            terminatedMessageId = null;
            activeStage.set(null);
          }
          if (pendingConnectStage || event.done) {
            pendingConnectStage = false;
            activeStage.set(null);
          }
          batcher.push(event);
          if (event.done) {
            void activeClient.sessions.contextUsage(sid).then((u) => {
              if (!cancelled) {
                const normalized = normalizeUsage(u);
                contextUsage.set(normalized);
                props.onContextUsageChange?.(normalized);
              }
            }).catch(() => {});
          }
          break;

        case "subagent_handoff": {
          if (event.sessionId !== sid) return;
          const updated = upsertHandoff(messages(), event);
          messages.set(updated);
          if (activeSubagent()?.childSessionId === event.handoff.childSessionId) {
            const latest = updated.find(
              (m) => m.subagentHandoff?.childSessionId === event.handoff.childSessionId,
            )?.subagentHandoff;
            if (latest) activeSubagent.set(latest);
          }
          for (const message of updated) {
            if (message.subagentHandoff?.childSessionId === event.handoff.childSessionId) hydrate(message);
          }
          break;
        }

        case "tool_stage": {
          if (event.sessionId !== sid) return;
          if (event.messageId && event.steps) {
            if (pendingConnectStage) {
              pendingConnectStage = false;
              activeStage.set(null);
            }
            const isStaleTerminated =
              streamTerminated &&
              terminatedMessageId !== null &&
              event.messageId === terminatedMessageId;
            if (isStaleTerminated) break;
            const updated = upsertTrace(messages(), event);
            const shouldWake =
              !event.handoff &&
              event.steps.some((s) => s.status === "running") &&
              !running() &&
              event.messageId !== terminatedMessageId;
            if (shouldWake) {
              streamTerminated = false;
              terminatedMessageId = null;
              batch(() => {
                activeStage.set(null);
                messages.set(updated);
                running.set(true);
                streamingMessageId.set(event.messageId!);
              });
            } else {
              messages.set(updated);
            }
            if (event.handoff) {
              for (const message of updated) {
                if (message.subagentHandoff?.childSessionId === event.handoff.childSessionId) hydrate(message);
              }
            }
            break;
          }
          pendingConnectStage = false;
          const elapsedMs =
            stageStartedAt !== null ? Math.max(0, Date.now() - stageStartedAt) : undefined;
          const nextStage: StageSnapshot = {
            phase: event.phase,
            label: taskLabel(event.stage),
            progress: event.progress,
            elapsedMs: event.phase === "done" ? elapsedMs : undefined,
          };
          if (event.phase === "error") {
            streamTerminated = true;
            terminatedMessageId = streamingMessageId();
            suppressAutoDequeue = true;
            batcher.flushNow();
            batch(() => {
              activeStage.set(nextStage);
              running.set(false);
              streamingMessageId.set(null);
            });
          } else {
            batch(() => {
              activeStage.set(nextStage);
              if (event.phase === "running") {
                streamTerminated = false;
                terminatedMessageId = null;
                running.set(true);
              }
            });
          }
          break;
        }

        default:
          reviews.receive(event, sid, activeClient);
          break;
      }
    });

    return () => {
      batcher.flushNow();
      if (!isOptimisticSessionId(sid)) {
        const persisted = messages().filter((m) => !m.id.startsWith("local-u-"));
        if (persisted.length > 0) lru.set(sid, { meta: sessionMeta(), messages: persisted, context: contextUsage(), updatedAt: Date.now() });
        else lru.invalidate(sid);
      }
      turnMemory.set(null);
      resetSource();
      cancelled = true;
      unsubscribe();
      reviews.reset(true);
      batcher.dispose();
      if (activeBatcher === batcher) activeBatcher = null;
      if (copyResetTimer !== null) {
        clearTimeout(copyResetTimer);
        copyResetTimer = null;
      }
    };
  });

  effect(() => {
    if (!isOptimisticSessionId(props.sessionId)) return;
    const opt = props.optimisticEntry;
    messages.set(opt ? buildOptimisticMessages(opt) : []);
    running.set(opt?.status === "initializing");
  });

  effect(() => {
    const sid = props.sessionId;
    if (isOptimisticSessionId(sid)) { slashCommands.set([]); return; }
    const activeClient = props.client;
    const cwd = sessionMeta()?.cwd;
    if (!activeClient.sessions.listSlashCommands) {
      slashCommands.set([]);
      return;
    }
    let cancelled = false;
    void activeClient.sessions
      .listSlashCommands(sid, cwd)
      .then((list) => {
        if (!cancelled && Array.isArray(list)) slashCommands.set(list);
      })
      .catch(() => {
        // Keep previously loaded slash commands if transient fetch fails
      });
    return () => {
      cancelled = true;
    };
  });

  return (
    <View
      testID={props.testID ?? "conversation-screen"}
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        width:"100%",maxWidth:MAX_READING_WIDTH+32,alignSelf:"center",
        paddingHorizontal: 16,
        paddingVertical: 10,
        gap: 10,
      }}
    >
      <ReviewDialogs reviews={reviews} client={props.client} />
      <If when={reviews.later() && reviews.pending().length > 0}>
        <View style={{ flexDirection: "row", justifyContent: "center" }}>
          <V2Button testID="review-resume" variant="secondary" size="sm" onPress={() => reviews.later.set(false)}>
            {language() === "zh"
              ? `待处理 · ${reviews.pending().length} 条`
              : `Pending · ${reviews.pending().length}`}
          </V2Button>
        </View>
      </If>
      {/* Coplanar Sub-Bot Child Session View (replaces center stage without overlays) */}
      <If when={activeSubagent() !== null}>
        <SubagentChildView parentSessionId={props.sessionId}
          client={props.client}
          handoff={activeSubagent()!}
          onBack={() => activeSubagent.set(null)}
          onOpenLink={props.onOpenLink}
        />
      </If>

      {/* Main Parent Conversation Stream (zero redundant header — TopBar holds breadcrumb) */}
      <If when={activeSubagent() === null}>
        <View style={{ flex: 1, gap: 10, minHeight: 0 }}>
          {/* Ephemeral stress benchmark tag — only visible after Cmd+K / stressTrigger */}
          <If when={stressBadge() !== null}>
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <MetaTag tone="accent" testID="conv-stress-badge">
                {ct("conv.stressBadge", {
                  count: stressBadge()?.count ?? 0,
                  ms: stressBadge()?.renderMs ?? 0,
                })}
              </MetaTag>
            </View>
          </If>

          <View style={{ position: "relative", flex: 1, minHeight: 0 }}>
            <List
              ref={(list) => {
                listRef = list;
                if (restoreY !== null) {
                  const offset = restoreY;
                  restoreY = null;
                  requestAnimationFrame(() => list.scrollToOffset({ offset, animated: false }));
                }
              }}
              onScroll={handleListScroll}
              testID="conversation-message-list"
              each={visibleMessages()}
              keyExtractor={(m) => m.id}
              estimatedItemSize={150}
              initialScrollAtEnd={true}
              maintainVisibleContentPosition={{
                autoscrollToBottomThreshold: 64,
                animated: true,
              }}
              style={{ flex: 1, minHeight: 0 }}
              contentStyle={{ paddingVertical: 4 }}
              empty={<EmptyState title={ct("conv.emptyTitle")} hint={ct("conv.emptyHint")} />}
              footer={
                <If when={activeStage() !== null}>
                  <View style={{ paddingTop: 6, paddingBottom: 8 }}>
                    <StageProgressCard
                      testID="conv-active-stage"
                      stage={activeStage() ?? { phase: "done", label: "" }}
                    />
                  </View>
                </If>
              }
            >
              {(item) => (
                <MessageRow
                  session={props.sessionId}
                  client={props.client}
                  cwd={sessionMeta()?.cwd}
                  message={item}
                  defaultBot={sessionMeta()?.botId ?? props.selectedBot}
                  streamingMessageId={streamingMessageId}
                  copiedMessageId={copiedMessageId}
                  onCopy={handleCopyMessage}
                  onResend={handleResendMessage}
                  onForkMessage={props.onForkMessage}
                  onOpenSubagent={(handoff) => {restoreY=scrollY;activeSubagent.set(handoff);}}
                  onOpenLink={props.onOpenLink}
                  onOpenAttachment={(att) => {
                    if (props.onOpenAttachment) {
                      props.onOpenAttachment({
                        id: att.path,
                        name: att.name,
                        path: att.path,
                        kind: classifyAttachmentKind(att.name || att.path),
                      });
                    } else {
                      void openLocalAttachment(att.path);
                    }
                  }}
                />
              )}
            </List>
            <If when={awayFromBottom() && visibleMessages().length > 0}>
              <View style={{ position: "absolute", right: 12, bottom: 12 }}>
                <ActionChip
                  testID="conv-jump-latest-btn"
                  active={running()}
                  label={running() ? ct("conv.jumpLatestRunning") : ct("conv.jumpLatestIdle")}
                  onPress={handleJumpToLatest}
                  icon={
                    running() ? (
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: RADIUS.pill,
                          backgroundColor: palette().info,
                        }}
                      />
                    ) : undefined
                  }
                />
              </View>
            </If>
          </View>
          <TurnProposals
            session={props.sessionId}
            client={props.client}
            cwd={sessionMeta()?.cwd}
            running={running()}
            activeBots={activeChildren()}
            onOpenSubagent={(handoff) => { restoreY = scrollY; activeSubagent.set(handoff); }}
          />

          {/* Optimistic 0ms session initialization / error retry strip (Perf P4-FE) */}
          <If when={isOptimisticSessionId(props.sessionId) && Boolean(props.optimisticEntry)}>
            <InlineBanner
              testID={props.optimisticEntry?.status === "error" ? "conv-optimistic-error" : "conv-optimistic-initializing"}
              tone={props.optimisticEntry?.status === "error" ? "err" : "info"}
              title={props.optimisticEntry?.status === "error"
                ? (props.optimisticEntry.errorMessage ?? (language() === "zh" ? "初始化研究会话失败" : "Failed to initialize session"))
                : (language() === "zh" ? "正在初始化研究会话…" : "Initializing research session…")}
              actions={props.optimisticEntry?.status === "error" && props.onRetryOptimistic ? (
                <V2Button testID="conv-optimistic-retry-btn" variant="secondary" size="xs" onPress={() => props.onRetryOptimistic?.(props.sessionId)}>
                  {ct("conv.retry")}
                </V2Button>
              ) : undefined}
            />
          </If>

          {/* Compact Error Banner + 1-Click Retry */}
          <If when={files.recovery()}>
            <V2Button testID="select-original-workspace" variant="secondary" onPress={()=>void files.reselect(handleRetry)}>{language()==="zh"?"重新选择工作区":"Select workspace again"}</V2Button>
          </If>
          <If when={errorMessage() !== null}>
            <InlineBanner tone="err" title={ct("conv.errorTitle")} testID="conv-error-banner" actions={failedPrompt() ? (
              <V2Button variant="secondary" size="xs" testID="conv-retry-btn" onPress={handleRetry}>{ct("conv.retry")}</V2Button>
            ) : undefined}>
              {errorMessage() ?? ""}
            </InlineBanner>
          </If>

          {/* Up-to-3 Pending Follow-up Queue */}
          <PendingQueueBar
            items={pendingQueue()}
            limitReachedNotice={queueLimitNotice()}
            onSteer={(id) => void handleSteer(id)}
            onRecall={handleRecall}
            onRemove={handleRemoveQueue}
          />

          {/* Native 4-Piece Composer (Bot + Enabled Model + Attach + Stop/Send) */}
          <ConversationComposer active={props.active} client={props.client} project={props.project} workspaceFiles={props.workspaceFiles}
            mentions={mentions()}
            onAddMention={(ref) => { if (!mentions().some((m) => m.id === ref.id)) mentions.set([...mentions(), ref]); }}
            onRemoveMention={(id) => mentions.set(mentions().filter((m) => m.id !== id))}
            onPreviewMention={(ref) => {
              const target = ref.path ?? ref.label;
              if (props.onOpenAttachment) props.onOpenAttachment({ id: ref.id, name: ref.label, path: target, kind: classifyAttachmentKind(target) });
              else void openLocalAttachment(target);
            }}
            slashCommands={slashCommands()}
            quote={messages().filter(row => row.role === "assistant" && row.content).at(-1)?.content}
            thinking={thinking() ?? sessionMeta()?.thinkingLevel} onThinking={value => thinking.set(value)}
            draft={draft()}
            onDraftChange={(val) => draft.set(val)}
            running={running()}
            queueCount={pendingQueue().length}
            attachments={attachments()}
            blocked={files.blocked()||files.picking()||isOptimisticSessionId(props.sessionId)}
            onAddAttachment={()=>void files.pick()}
            onDropFiles={(uris) => void files.dropFiles(uris)}
            onRemoveAttachment={files.remove}
            onPreviewAttachment={(att) => {
              if (props.onOpenAttachment) {
                props.onOpenAttachment(att);
              } else {
                void openLocalAttachment(att.path);
              }
            }}
            onSend={handleSendOrQueue}
            onAbort={() => void handleAbort()}
            selectedBot={props.selectedBot}
            onSelectBot={props.onSelectBot}
            models={props.models}
            selectedModelId={modelChoice() ?? props.selectedModelId}
            onSelectModel={handleModelChange}
            workspacePath={props.workspacePath ?? sessionMeta()?.cwd}
            searchCwd={sessionMeta()?.cwd || props.workspacePath}
            computeHost={props.computeHost}
            todoDone={props.todoDone}
            todoTotal={props.todoTotal}
            contextUsage={contextUsage()}
            onCompact={() => {
              if (!running() && !isOptimisticSessionId(props.sessionId)) {
                void dispatchPrompt("/compact", []);
              }
            }}
          />
        </View>
      </If>
    </View>
  );
}
