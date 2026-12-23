import { batch, effect, type ScrollEvent } from "nsh";
import {
  buildDefaultCommentSubmitPrompt,
  clearStagedCommentRefs,
  pendingDirectCommentSubmit,
} from "../../app/artifact-comments-store";
import { isOptimisticSessionId } from "../../app/optimistic-session";
import { formatMentionsForPrompt } from "../../app/use-global-asset-index";
import type { ArtifactCommentRef, ChatMessage } from "../../client";
import { actionError } from "../../i18n/feedback";
import type { AttachmentChipItem } from "./ConversationComposer";
import type { ConversationState } from "./conversation-state";
import type { TurnActions } from "./conversation-turn-actions";
import type { ConversationScreenProps } from "./conversation-screen-types";
import { MAX_PENDING_QUEUE } from "./PendingQueueBar";
import { ct } from "./strings";

/** User actions on a conversation: send or queue, stop, steer / recall the queue, copy, resend, scroll, stress load. */
export function createQueueActions(props: ConversationScreenProps, state: ConversationState, turn: TurnActions) {
  const { sessionMeta, messages, contextUsage, running, streamingMessageId, activeStage, draft, mentions, stagedCommentRefs, thinking, modelChoice, pendingQueue, queueLimitNotice, errorMessage, files, attachments, awayFromBottom, failedPrompt, copiedMessageId, stressBadge, visibleMessages, rt, resolveFallbackContextWindow, normalizeUsage, notifyMetrics } = state;
  const { dispatchPrompt } = turn;

  const dispatchWithCommentRefs = async (
    rawText: string,
    attached: readonly AttachmentChipItem[],
    commentRefs: readonly ArtifactCommentRef[],
  ) => {
    const targetSessionId = props.sessionId;
    const targetClient = props.client;
    if (isOptimisticSessionId(targetSessionId)) return;
    const baseText = rawText.trim() || buildDefaultCommentSubmitPrompt(commentRefs);
    const attachmentSuffix =
      attached.length > 0 ? `\n\n[Attachments: ${attached.map((a) => a.path).join(", ")}]` : "";
    const fullText = `${baseText}${attachmentSuffix}`;
    const activeModelRef = modelChoice() ?? props.selectedModelId;
    const myTurnGen = ++rt.turnGen;
    const localUserMsgId = `local-u-${Date.now()}-${rt.queueSeq++}`;

    rt.suppressAutoDequeue = false;
    rt.streamTerminated = false;
    rt.terminatedMessageId = null;
    rt.stageStartedAt = Date.now();
    rt.pendingConnectStage = true;
    rt.lastSentPrompt = { text: baseText, attachments: attached };

    batch(() => {
      errorMessage.set(null);
      files.recovery.set(false);
      failedPrompt.set(null);
      running.set(true);
      activeStage.set({ phase: "running", label: ct("conv.stageConnectingModel") });
      messages.set(
        rt.index.append(messages(), {
          id: localUserMsgId,
          role: "user",
          content: fullText,
          commentRefs,
          createdAt: Date.now(),
        }),
      );
    });

    try {
      const paths = attached.map((a) => a.path);
      if (paths.length && targetClient.workspace.validateAttachments) {
        await targetClient.workspace.validateAttachments(paths);
        if (rt.turnGen !== myTurnGen || props.sessionId !== targetSessionId) return;
      }
      const { messageId } = await targetClient.sessions.send(targetSessionId, fullText, paths, {
        thinkingLevel: thinking(),
        modelRef: activeModelRef,
        commentRefs,
      });
      if (props.sessionId === targetSessionId && props.client === targetClient) {
        void targetClient.sessions.contextUsage(targetSessionId).then((u) => {
          if (props.sessionId === targetSessionId && props.client === targetClient) {
            const normalized = normalizeUsage(u, activeModelRef);
            contextUsage.set(normalized);
            props.onContextUsageChange?.(normalized);
          }
        }).catch(() => {});
      }
      if (props.sessionId !== targetSessionId || props.client !== targetClient || rt.turnGen !== myTurnGen || rt.streamTerminated) return;
      const current = messages();
      const exists = rt.index.read(current).positions.has(messageId);
      batch(() => {
        if (!exists) {
          messages.set(rt.index.append(current, { id: messageId, role: "assistant", botId: sessionMeta()?.botId ?? "bee", content: "", tokens: 0, createdAt: Date.now() }));
        }
        streamingMessageId.set(messageId);
      });
    } catch (err) {
      if (props.sessionId !== targetSessionId || props.client !== targetClient || rt.turnGen !== myTurnGen) return;
      rt.pendingConnectStage = false;
      batch(() => {
        messages.set(messages().filter((m) => m.id !== localUserMsgId));
        running.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
        errorMessage.set(actionError(err, "消息未发送，请重试。", "Message not sent. Try again."));
        failedPrompt.set({ text: baseText, attachments: attached });
      });
    }
  };

  effect(() => {
    const req = pendingDirectCommentSubmit();
    if (!req || req.seq <= rt.lastDirectCommentSeq) return;
    if (req.sessionId && req.sessionId !== props.sessionId) return;
    rt.lastDirectCommentSeq = req.seq;
    if (req.commentRefs.length === 0) return;
    queueMicrotask(() => {
      void dispatchWithCommentRefs(req.prompt, [], req.commentRefs);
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
    if (isOptimisticSessionId(props.sessionId)) return;
    const rawText = draft().trim();
    const currentMentions = mentions();
    const currentAttachments = attachments();
    const currentCommentRefs = stagedCommentRefs();
    if (!rawText && currentAttachments.length === 0 && currentMentions.length === 0 && currentCommentRefs.length === 0) return;
    const effectiveRawText = rawText || (currentCommentRefs.length > 0 ? buildDefaultCommentSubmitPrompt(currentCommentRefs) : "");
    const text = formatMentionsForPrompt(currentMentions, effectiveRawText);

    if (running()) {
      const queue = pendingQueue();
      if (queue.length >= MAX_PENDING_QUEUE) {
        queueLimitNotice.set(true);
        return;
      }
      batch(() => {
        pendingQueue.set([...queue, { id: `q-${Date.now()}-${rt.queueSeq++}`, text, createdAt: Date.now(), attachments: currentAttachments }]);
        draft.set("");
        mentions.set([]);
        attachments.set([]);
        clearStagedCommentRefs();
        queueLimitNotice.set(false);
      });
      return;
    }

    batch(() => {
      draft.set("");
      mentions.set([]);
      attachments.set([]);
      clearStagedCommentRefs();
      queueLimitNotice.set(false);
    });
    if (currentCommentRefs.length > 0) {
      void dispatchWithCommentRefs(text, currentAttachments, currentCommentRefs);
    } else {
      void dispatchPrompt(text, currentAttachments);
    }
  };

  const handleAbort = async () => {
    const targetSessionId = props.sessionId;
    if (isOptimisticSessionId(targetSessionId)) return;
    const targetClient = props.client;
    rt.suppressAutoDequeue = true;
    rt.streamTerminated = true;
    rt.terminatedMessageId = streamingMessageId();
    rt.pendingConnectStage = false;
    rt.lastSentPrompt = null;
    rt.turnGen += 1;
    rt.activeBatcher?.flushNow();
    batch(() => {
      running.set(false);
      streamingMessageId.set(null);
      activeStage.set(null);
      failedPrompt.set(null);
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
      rt.suppressAutoDequeue = true;
      rt.streamTerminated = true;
      rt.terminatedMessageId = streamingMessageId();
      rt.pendingConnectStage = false;
      rt.turnGen += 1;
      rt.activeBatcher?.flushNow();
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
