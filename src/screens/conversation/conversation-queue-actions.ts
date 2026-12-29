import { batch, effect, type ScrollEvent } from "nsh";
import {
  buildDefaultCommentSubmitPrompt,
  clearStagedCommentRefsForSession,
  getStagedCommentRefsForSession,
  markDirectCommentSubmitConsumed,
  pendingDirectCommentSubmit,
  stageCommentRefs,
} from "../../app/artifact-comments-store";
import { isOptimisticSessionId } from "../../app/optimistic-session";
import { formatMentionsForPrompt } from "../../app/use-global-asset-index";
import type { ChatMessage } from "../../client";
import { actionError } from "../../i18n/feedback";
import {
  getSessionStoppingState,
  recordAbortedMessageId,
  scheduleOncePerFrame,
  setSessionStoppingState,
} from "./abort-suppression";
import type { ConversationState } from "./conversation-state";
import type { TurnActions } from "./conversation-turn-actions";
import type { ConversationScreenProps } from "./conversation-screen-types";
import { consumeRestoredDraft } from "./draft-restore";
import { MAX_PENDING_QUEUE } from "./PendingQueueBar";
import { ct } from "./strings";

const ABORT_FORCE_ENABLE_MS = 3_000;

/** User actions on a conversation: send or queue, stop, steer / recall the queue, copy, resend, scroll, stress load. */
export function createQueueActions(props: ConversationScreenProps, state: ConversationState, turn: TurnActions) {
  const { messages, contextUsage, running, stopping, streamingMessageId, activeStage, draft, mentions, pendingQueue, queueLimitNotice, errorMessage, attachments, awayFromBottom, failedPrompt, copiedMessageId, stressBadge, visibleMessages, rt, resolveFallbackContextWindow, normalizeUsage, notifyMetrics } = state;
  const { dispatchPrompt } = turn;

  effect(() => {
    const req = pendingDirectCommentSubmit();
    if (!req || req.seq <= rt.lastDirectCommentSeq) return;
    if (!req.sessionId || req.sessionId !== props.sessionId) return;
    if (props.active === false || props.focused === false) return;
    if (!markDirectCommentSubmitConsumed(req.seq)) {
      rt.lastDirectCommentSeq = req.seq;
      return;
    }
    rt.lastDirectCommentSeq = req.seq;
    if (req.commentRefs.length === 0 || isOptimisticSessionId(props.sessionId)) return;
    const targetSid = props.sessionId;
    queueMicrotask(() => {
      if (props.sessionId !== targetSid) return;
      if (running()) {
        const queue = pendingQueue();
        if (queue.length >= MAX_PENDING_QUEUE) {
          queueLimitNotice.set(true);
          return;
        }
        batch(() => {
          pendingQueue.set([
            ...queue,
            {
              id: `q-${Date.now()}-${rt.queueSeq++}`,
              text: req.prompt,
              createdAt: Date.now(),
              attachments: [],
              commentRefs: [...req.commentRefs],
            },
          ]);
          queueLimitNotice.set(false);
        });
        return;
      }
      void dispatchPrompt(req.prompt, [], req.commentRefs);
    });
  });

  const handleListScroll = (e: ScrollEvent) => {
    const offsetY = e.offset?.y ?? 0;
    rt.scrollY = offsetY;
    if (offsetY > rt.maxScrollY) rt.maxScrollY = offsetY;
    const contentHeight = e.contentSize?.height ?? 0;
    const viewportHeight = e.size?.height ?? 0;
    const isAway =
      contentHeight > 0 && viewportHeight > 0
        ? contentHeight - (offsetY + viewportHeight) > 120
        : rt.maxScrollY - offsetY > 120;
    if (awayFromBottom() !== isAway) {
      awayFromBottom.set(isAway);
    }
  };

  const handleJumpToLatest = () => {
    const list = rt.listRef;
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

  const handleSendOrQueue = () => {
    if (isOptimisticSessionId(props.sessionId) || stopping()) return;
    const rawText = draft().trim();
    const currentMentions = mentions();
    const currentAttachments = attachments();
    const currentCommentRefs = getStagedCommentRefsForSession(props.sessionId);
    if (!rawText && currentAttachments.length === 0 && currentMentions.length === 0 && currentCommentRefs.length === 0) return;
    const effectiveRawText = rawText || (currentCommentRefs.length > 0 ? buildDefaultCommentSubmitPrompt(currentCommentRefs) : "");
    const text = formatMentionsForPrompt(currentMentions, effectiveRawText);
    const refs = currentCommentRefs.length > 0 ? [...currentCommentRefs] : undefined;

    if (running()) {
      const queue = pendingQueue();
      if (queue.length >= MAX_PENDING_QUEUE) {
        queueLimitNotice.set(true);
        return;
      }
      batch(() => {
        pendingQueue.set([...queue, { id: `q-${Date.now()}-${rt.queueSeq++}`, text, createdAt: Date.now(), attachments: currentAttachments, ...(refs ? { commentRefs: refs } : {}) }]);
        draft.set("");
        mentions.set([]);
        attachments.set([]);
        clearStagedCommentRefsForSession(props.sessionId);
        queueLimitNotice.set(false);
      });
      return;
    }

    batch(() => {
      draft.set("");
      mentions.set([]);
      attachments.set([]);
      clearStagedCommentRefsForSession(props.sessionId);
      queueLimitNotice.set(false);
    });
    void dispatchPrompt(text, currentAttachments, refs);
  };

  const finalizeAbortLocal = (targetSessionId: string) => {
    rt.clearAbortTimers();
    batch(() => {
      running.set(false);
      stopping.set(false);
      streamingMessageId.set(null);
      activeStage.set(null);
      failedPrompt.set(null);
    });
    setSessionStoppingState(targetSessionId, null);
  };

  const handleAbort = async () => {
    const targetSessionId = props.sessionId;
    if (isOptimisticSessionId(targetSessionId)) return;
    const targetClient = props.client;

    if (stopping()) {
      const stopState = getSessionStoppingState(targetSessionId);
      if (!stopState?.timedOut) return;
      rt.abortGeneration += 1;
      rt.suppressUntilNextPrompt = true;
      rt.streamTerminated = true;
      rt.suppressAutoDequeue = true;
      recordAbortedMessageId(rt, streamingMessageId() ?? rt.terminatedMessageId);
      rt.activeBatcher?.dropPending();
      finalizeAbortLocal(targetSessionId);
      void targetClient.sessions.abort(targetSessionId).catch(() => {});
      return;
    }

    // Synchronous click path (<2ms): drop pending chunks without flushNow() to avoid double Markdown layout.
    const abortGen = ++rt.abortGeneration;
    rt.suppressAutoDequeue = true;
    rt.streamTerminated = true;
    rt.suppressUntilNextPrompt = true;
    rt.terminatedMessageId = streamingMessageId();
    recordAbortedMessageId(rt, rt.terminatedMessageId);
    rt.pendingConnectStage = false;
    rt.lastSentPrompt = null;
    rt.turnGen += 1;
    rt.clearAbortTimers();
    rt.activeBatcher?.dropPending();
    batch(() => {
      stopping.set(true);
      failedPrompt.set(null);
    });
    setSessionStoppingState(targetSessionId, { stopping: true, timedOut: false });

    rt.abortForceTimer = setTimeout(() => {
      rt.abortForceTimer = null;
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        rt.abortGeneration !== abortGen ||
        !stopping()
      ) {
        return;
      }
      setSessionStoppingState(targetSessionId, { stopping: true, timedOut: true });
    }, ABORT_FORCE_ENABLE_MS);

    try {
      await targetClient.sessions.abort(targetSessionId);
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        rt.abortGeneration !== abortGen ||
        !rt.suppressUntilNextPrompt
      ) {
        return;
      }
      rt.cancelAbortSettle?.();
      rt.cancelAbortSettle = scheduleOncePerFrame(() => {
        if (
          props.sessionId !== targetSessionId ||
          props.client !== targetClient ||
          rt.abortGeneration !== abortGen ||
          !rt.suppressUntilNextPrompt
        ) {
          return;
        }
        finalizeAbortLocal(targetSessionId);
      });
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
    } catch (err) {
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        rt.abortGeneration !== abortGen
      ) {
        return;
      }
      if (rt.abortForceTimer !== null) {
        clearTimeout(rt.abortForceTimer);
        rt.abortForceTimer = null;
      }
      setSessionStoppingState(targetSessionId, { stopping: true, timedOut: true });
      errorMessage.set(
        actionError(
          err,
          "未能确认停止，请再次点击强制重置。",
          "Could not confirm stop. Click again to force reset.",
        ),
      );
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
      rt.abortGeneration += 1;
      rt.suppressAutoDequeue = true;
      rt.streamTerminated = true;
      rt.suppressUntilNextPrompt = true;
      rt.terminatedMessageId = streamingMessageId();
      recordAbortedMessageId(rt, rt.terminatedMessageId);
      rt.pendingConnectStage = false;
      rt.turnGen += 1;
      rt.clearAbortTimers();
      rt.activeBatcher?.dropPending();
      try {
        await targetClient.sessions.abort(targetSessionId);
      } catch {
        // Proceed with steering even if abort rejected.
      }
      if (props.sessionId !== targetSessionId || props.client !== targetClient) return;
      batch(() => {
        running.set(false);
        stopping.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
      });
      setSessionStoppingState(targetSessionId, null);
    }

    if (props.sessionId !== targetSessionId || props.client !== targetClient) return;
    await dispatchPrompt(target.text, target.attachments ?? [], target.commentRefs);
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
      if (target.commentRefs && target.commentRefs.length > 0) {
        stageCommentRefs(target.commentRefs, props.sessionId);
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
    consumeRestoredDraft(draft, failed.text);
    void dispatchPrompt(failed.text, failed.attachments, failed.commentRefs);
  };

  const handleCopyMessage = (msg: ChatMessage) => {
    copiedMessageId.set(msg.id);
    if (rt.copyResetTimer !== null) clearTimeout(rt.copyResetTimer);
    rt.copyResetTimer = setTimeout(() => {
      copiedMessageId.set(null);
      rt.copyResetTimer = null;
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
    if (trig > rt.lastStressTrigger) {
      rt.lastStressTrigger = trig;
      handleLoadStress200();
    }
  });

  return {
    handleListScroll, handleJumpToLatest, handleSendOrQueue, handleAbort, handleSteer, handleRecall,
    handleRemoveQueue, handleRetry, handleCopyMessage, handleResendMessage,
  };
}

export type QueueActions = ReturnType<typeof createQueueActions>;
