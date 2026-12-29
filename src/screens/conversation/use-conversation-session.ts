import { batch, effect, signal, untracked } from "nsh";
import { buildOptimisticMessages, isOptimisticSessionId } from "../../app/optimistic-session";
import { getSessionMessageLru, mergeSessionMessages } from "../../app/session-message-lru";
import { isPluginsChangedEvent, type ChatMessage, type DroneEvent } from "../../client";
import { actionError, taskLabel } from "../../i18n/feedback";
import { scheduleOncePerFrame, setSessionStoppingState, shouldSuppressStreamDelta, shouldSuppressToolStage } from "./abort-suppression";
import type { ConversationState } from "./conversation-state";
import type { TurnActions } from "./conversation-turn-actions";
import type { ConversationScreenProps } from "./conversation-screen-types";
import { resetSource, turnMemory } from "./Sources";
import type { StageSnapshot } from "./StageProgressCard";
import { StreamDeltaBatcher, type FlushedStreamBatch } from "./stream-buffer";
import { ct } from "./strings";
import { hydrateChild, updateChildren, upsertHandoff, upsertTrace } from "./turn";

/** Session lifecycle effects: load + subscribe per session, optimistic placeholder rows, slash commands. */
export function useConversationSession(props: ConversationScreenProps, state: ConversationState, turn: TurnActions) {
  const { sessionMeta, messages, initialMaxTokens, contextUsage, running, stopping, streamingMessageId, activeStage, reviews, mentions, slashCommands, thinking, modelChoice, pendingQueue, queueLimitNotice, errorMessage, files, attachments, awayFromBottom, failedPrompt, stressBadge, activeSubagent, batchMetrics, rt, normalizeUsage, notifyMetrics } = state;
  const { applyFlushedBatch, dispatchPrompt } = turn;
  const pluginsRev = signal(0);

  // Lifecycle: load session + subscribe to unified DroneEvent stream with 50ms batcher
  effect(() => {
    const sid = props.sessionId;
    const activeClient = props.client;
    resetSource();
    let cancelled = false;

    rt.turnGen += 1;
    rt.abortGeneration += 1;
    rt.abortedMessageIds.clear();
    rt.suppressAutoDequeue = false;
    rt.streamTerminated = false;
    rt.suppressUntilNextPrompt = false;
    rt.terminatedMessageId = null;
    rt.clearAbortTimers();
    rt.stageStartedAt = null;
    rt.pendingConnectStage = false;
    rt.lastSentPrompt = null;

    const lru = getSessionMessageLru(activeClient);
    const isOptimistic = isOptimisticSessionId(sid);
    const cachedSession = !isOptimistic ? lru.get(sid) : undefined;
    const initAttachments = untracked(() => props.initialAttachments ?? []);
    rt.scrollY = 0;
    rt.maxScrollY = 0;
    rt.restoreY = null;
    untracked(() => {
      batch(() => {
        activeSubagent.set(null);
        sessionMeta.set(cachedSession?.meta ?? null);
        slashCommands.set([]);
        if (!isOptimistic) {
          messages.set(cachedSession?.messages ?? []);
          running.set(Boolean(cachedSession?.meta?.running));
        }
        stopping.set(false);
        setSessionStoppingState(sid, null);
        contextUsage.set(cachedSession?.context ?? { usedTokens: 0, maxTokens: initialMaxTokens, ratio: 0 });
        mentions.set([]);
        files.recovery.set(false);
        files.blocked.set(false);
        attachments.set(initAttachments);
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
    });
    if (cachedSession?.todos) props.onTodosChange?.(cachedSession.todos);

    if (isOptimistic) return;

    const cleanupBatches: FlushedStreamBatch[] = [];
    const batcher = new StreamDeltaBatcher({
      flushIntervalMs: props.flushIntervalMs ?? 50,
      onFlush: (flushed) => {
        if (flushed.sessionId !== sid) return;
        if (props.sessionId === sid) applyFlushedBatch(flushed);
        else cleanupBatches.push(flushed);
      },
    });
    rt.activeBatcher = batcher;

    const hydrate=(row:ChatMessage)=>{
      if (row.subagentHandoff) void hydrateChild(activeClient,row.subagentHandoff,
        apply=>{if(!cancelled) messages.update(apply);});
    };
    const loadTurnGen = rt.turnGen;
    let receivedStreamTodos = false;
    void activeClient.sessions
      .get(sid)
      .then((detail) => {
        if (cancelled) return;
        const normalizedContext = normalizeUsage(detail.context, undefined, detail.meta);
        const mergedMessages = mergeSessionMessages(messages(), detail.messages, streamingMessageId());
        lru.set(sid, { meta: detail.meta, messages: mergedMessages, context: normalizedContext, todos: detail.todos, updatedAt: Date.now() });
        const hasLocalTurn = rt.turnGen !== loadTurnGen;
        batch(() => {
          sessionMeta.set(detail.meta);
          messages.set(mergedMessages);
          for (const message of mergedMessages) hydrate(message);
          contextUsage.set(normalizedContext);
          if (!hasLocalTurn && !rt.suppressUntilNextPrompt) {
            running.set(detail.meta.running);
            activeStage.set(null);
            errorMessage.set(null);
            failedPrompt.set(null);
          }
          reviews.restore(detail);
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
        if (props.allowEmptyMissingSession && (err as { code?: string } | null)?.code === "NOT_FOUND") {
          if (rt.turnGen === loadTurnGen) errorMessage.set(null);
          return;
        }
        errorMessage.set(actionError(err, "未能加载对话，请重新打开。", "Reopen the conversation to try again."));
      });

    const unsubscribe = activeClient.events.subscribe((event: DroneEvent) => {
      if (cancelled) return;
      if (isPluginsChangedEvent(event)) { pluginsRev.update((n) => n + 1); return; }
      if((event.type==="stream_delta"||event.type==="tool_stage") && event.sessionId!==sid){
        if(messages().some(m=>m.subagentHandoff?.childSessionId===event.sessionId)) messages.set(updateChildren(messages(),event));
        return;
      }
      switch (event.type) {
        case "stream_delta": {
          if (event.sessionId !== sid) return;
          if (Array.isArray(event.todos)) receivedStreamTodos = true;
          const action = shouldSuppressStreamDelta(rt, event, (id) => messages().some((m) => m.id === id), streamingMessageId(), rt.pendingConnectStage);
          if (action === "drop") return;
          if (action === "aborted_terminal") {
            const abortGen = rt.abortGeneration;
            rt.cancelAbortSettle?.();
            rt.cancelAbortSettle = scheduleOncePerFrame(() => {
              if (cancelled || rt.abortGeneration !== abortGen || !rt.suppressUntilNextPrompt) return;
              rt.clearAbortTimers();
              batch(() => { running.set(false); stopping.set(false); streamingMessageId.set(null); activeStage.set(null); });
              setSessionStoppingState(sid, null);
            });
            return;
          }
          if (rt.streamTerminated && !event.done) { rt.streamTerminated = false; rt.terminatedMessageId = null; activeStage.set(null); }
          if (rt.pendingConnectStage || event.done) { rt.pendingConnectStage = false; activeStage.set(null); }
          batcher.push(event);
          if (event.done) {
            void activeClient.sessions.contextUsage(sid).then((u) => {
              if (cancelled) return;
              const normalized = normalizeUsage(u);
              contextUsage.set(normalized);
              props.onContextUsageChange?.(normalized);
            }).catch(() => {});
          }
          break;
        }

        case "subagent_handoff": {
          if (event.sessionId !== sid) return;
          const updated = upsertHandoff(messages(), event);
          messages.set(updated);
          const openChild = activeSubagent();
          if (openChild && openChild.childSessionId === event.handoff.childSessionId) {
            const targetKey = event.handoff.receipt?.receiptKey;
            const latest = updated.find((m) =>
              targetKey
                ? m.subagentHandoff?.receipt?.receiptKey === targetKey
                : m.subagentHandoff?.childSessionId === event.handoff.childSessionId,
            )?.subagentHandoff;
            if (latest) activeSubagent.set(latest);
          }
          if (!event.handoff.receipt) {
            for (const message of updated) {
              if (message.subagentHandoff?.childSessionId === event.handoff.childSessionId) hydrate(message);
            }
          }
          break;
        }

        case "tool_stage": {
          if (event.sessionId !== sid || shouldSuppressToolStage(rt, event)) return;
          if (event.messageId && event.steps) {
            const hasParentSteps = !event.handoff || event.steps.length > 0;
            const shouldClearStage = rt.pendingConnectStage || (hasParentSteps && activeStage()?.phase === "running");
            if (rt.pendingConnectStage) rt.pendingConnectStage = false;
            const updated = upsertTrace(messages(), event);
            const shouldWake = !event.handoff && event.steps.some((s) => s.status === "running") && !running() && event.messageId !== rt.terminatedMessageId;
            const shouldBindStream = !event.handoff && running() && !streamingMessageId() && event.messageId !== rt.terminatedMessageId;
            if (shouldWake) {
              rt.streamTerminated = false;
              rt.terminatedMessageId = null;
              batch(() => { activeStage.set(null); messages.set(updated); running.set(true); streamingMessageId.set(event.messageId!); });
            } else if (shouldBindStream || shouldClearStage) {
              batch(() => {
                if (shouldClearStage) activeStage.set(null);
                messages.set(updated);
                if (shouldBindStream) streamingMessageId.set(event.messageId!);
              });
            } else {
              messages.set(updated);
            }
            if (event.handoff && !event.handoff.receipt) {
              for (const message of updated) {
                if (message.subagentHandoff?.childSessionId === event.handoff.childSessionId) hydrate(message);
              }
            }
            break;
          }
          rt.pendingConnectStage = false;
          const elapsedMs =
            rt.stageStartedAt !== null ? Math.max(0, Date.now() - rt.stageStartedAt) : undefined;
          const nextStage: StageSnapshot = {
            phase: event.phase,
            label: taskLabel(event.stage),
            rawStage: event.stage,
            progress: event.progress,
            elapsedMs: event.phase === "done" ? elapsedMs : undefined,
          };
          if (event.phase === "error") {
            rt.streamTerminated = true;
            rt.terminatedMessageId = streamingMessageId();
            rt.suppressAutoDequeue = true;
            batcher.flushNow();
            batch(() => {
              activeStage.set(nextStage);
              running.set(false);
              streamingMessageId.set(null);
              if (rt.lastSentPrompt) {
                errorMessage.set(nextStage.label || ct("conv.stageError"));
                failedPrompt.set(rt.lastSentPrompt);
              }
            });
          } else if (event.phase === "done") {
            if (activeStage()?.phase === "running") activeStage.set(null);
          } else {
            batch(() => {
              activeStage.set(nextStage);
              rt.streamTerminated = false;
              rt.terminatedMessageId = null;
              rt.stageStartedAt = Date.now();
              running.set(true);
            });
          }
          break;
        }

        case "connection_state": {
          reviews.receive(event, sid, activeClient);
          if (event.state === "disconnected" && (running() || stopping())) {
            rt.streamTerminated = true;
            rt.terminatedMessageId = streamingMessageId();
            rt.pendingConnectStage = false;
            rt.suppressAutoDequeue = true;
            rt.clearAbortTimers();
            if (rt.suppressUntilNextPrompt) batcher.dropPending();
            else batcher.flushNow();
            const detail = event.detail?.trim();
            const disconnectMsg = detail ? `${ct("conv.disconnectedError")} (${detail})` : ct("conv.disconnectedError");
            batch(() => {
              running.set(false); stopping.set(false); streamingMessageId.set(null);
              activeStage.set({ phase: "error", label: disconnectMsg }); errorMessage.set(disconnectMsg);
              if (rt.lastSentPrompt) failedPrompt.set(rt.lastSentPrompt);
            });
            setSessionStoppingState(sid, null);
          }
          break;
        }

        default:
          reviews.receive(event, sid, activeClient);
          break;
      }
    });

    return () => {
      if (rt.suppressUntilNextPrompt) batcher.dropPending();
      else batcher.flushNow();
      rt.clearAbortTimers();
      setSessionStoppingState(sid, null);
      if (!isOptimisticSessionId(sid)) {
        const persisted = messages().filter((m) => !m.id.startsWith("local-u-")).slice();
        for (const flushed of cleanupBatches) {
          const idx = persisted.findIndex((m) => m.id === flushed.messageId);
          if (idx >= 0) {
            const prev = persisted[idx]!;
            const mergedDeliv = flushed.deliverables?.length
              ? [...new Map([...(prev.deliverables ?? []), ...flushed.deliverables].map((d) => [d.path, d])).values()]
              : prev.deliverables;
            const mergedImgs = flushed.images?.length
              ? [...new Map([...(prev.images ?? []), ...flushed.images].map((img) => [img.path, img])).values()]
              : prev.images;
            persisted[idx] = {
              ...prev,
              content: prev.content + flushed.delta,
              ...(mergedDeliv ? { deliverables: mergedDeliv } : {}),
              ...(mergedImgs ? { images: mergedImgs } : {}),
            };
          } else if (flushed.delta || flushed.deliverables?.length || flushed.images?.length) {
            persisted.push({
              id: flushed.messageId,
              role: "assistant",
              botId: sessionMeta()?.botId ?? "bee",
              content: flushed.delta,
              ...(flushed.deliverables?.length ? { deliverables: [...flushed.deliverables] } : {}),
              ...(flushed.images?.length ? { images: [...flushed.images] } : {}),
              createdAt: flushed.flushedAt,
            });
          }
        }
        if (persisted.length > 0) lru.set(sid, { meta: sessionMeta(), messages: persisted, context: contextUsage(), updatedAt: Date.now() });
        else lru.invalidate(sid);
      }
      turnMemory.set(null);
      resetSource();
      cancelled = true;
      unsubscribe();
      reviews.reset(true);
      batcher.dispose();
      if (rt.activeBatcher === batcher) rt.activeBatcher = null;
      if (rt.copyResetTimer !== null) {
        clearTimeout(rt.copyResetTimer);
        rt.copyResetTimer = null;
      }
    };
  });

  effect(() => {
    if (!isOptimisticSessionId(props.sessionId)) return;
    const opt = props.optimisticEntry;
    untracked(() => {
      batch(() => {
        messages.set(opt ? buildOptimisticMessages(opt) : []);
        running.set(opt?.status === "initializing");
      });
    });
  });

  effect(() => {
    void pluginsRev();
    const sid = props.sessionId;
    if (isOptimisticSessionId(sid)) { untracked(() => slashCommands.set([])); return; }
    const activeClient = props.client;
    const cwd = sessionMeta()?.cwd;
    if (!activeClient.sessions.listSlashCommands) {
      untracked(() => slashCommands.set([]));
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
}
