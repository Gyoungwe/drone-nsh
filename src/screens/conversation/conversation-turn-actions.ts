import { batch } from "nsh";
import { applyHistoryTokenDelta, type ChatMessage } from "../../client";
import { actionError } from "../../i18n/feedback";
import type { AttachmentChipItem } from "./ConversationComposer";
import type { ConversationState } from "./conversation-state";
import type { ConversationScreenProps } from "./conversation-screen-types";
import { isImageAttachment } from "./files";
import type { FlushedStreamBatch } from "./stream-buffer";
import { ct } from "./strings";

/** Turn dispatch: send a prompt, fold frame stream batches into messages, drain the follow-up queue. */
export function createTurnActions(props: ConversationScreenProps, state: ConversationState) {
  const { sessionMeta, messages, contextUsage, running, streamingMessageId, activeStage, draft, thinking, modelChoice, pendingQueue, queueLimitNotice, errorMessage, files, attachments, failedPrompt, rt, normalizeUsage, notifyMetrics } = state;

  const keepPersistedRow = (m: ChatMessage): boolean =>
    m.role !== "assistant" ||
    Boolean(m.content.trim() || m.subagentHandoff || m.processSteps?.length);

  const applyFlushedBatch = (flushed: FlushedStreamBatch) => {
    if (flushed.sessionId !== props.sessionId) return;

    batch(() => {
      const current = messages();
      const idx = rt.index.read(current).positions.get(flushed.messageId) ?? -1;
      const addedTokens = Math.max(1, Math.ceil(flushed.delta.length / 4));
      let nextRows: readonly ChatMessage[] = current;

      if (idx >= 0) {
        const prev = current[idx]!;
        const updated: ChatMessage = {
          ...prev,
          content: prev.content + flushed.delta,
          processSteps: flushed.done
            ? prev.processSteps?.map((s) => (s.status === "running" ? { ...s, status: "done" } : s))
            : prev.processSteps,
          tokens: (prev.tokens ?? 0) + addedTokens,
        };
        nextRows = rt.index.replace(current, idx, updated);
        messages.set(nextRows);
      } else if (flushed.delta) {
        const created: ChatMessage = {
          id: flushed.messageId,
          role: "assistant",
          botId: sessionMeta()?.botId ?? "bee",
          content: flushed.delta,
          tokens: addedTokens,
          createdAt: flushed.flushedAt,
        };
        nextRows = rt.index.append(current, created);
        messages.set(nextRows);
      }

      // Keep usedTokens === sum(breakdown) and ratio === usedTokens / maxTokens while streaming
      contextUsage.set(applyHistoryTokenDelta(contextUsage(), addedTokens));

      if (flushed.done || rt.streamTerminated) {
        if (flushed.done && !rt.streamTerminated) {
          rt.lastSentPrompt = null;
        }
        if (rt.streamTerminated && rt.terminatedMessageId === null && flushed.messageId) {
          rt.terminatedMessageId = flushed.messageId;
        }
        messages.set(rt.index.finalize(nextRows, keepPersistedRow));
        streamingMessageId.set(null);
        running.set(false);
      } else {
        streamingMessageId.set(flushed.messageId);
        running.set(true);
      }
    });

    notifyMetrics();

    if (flushed.done && !rt.suppressAutoDequeue && !rt.streamTerminated) {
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

  const dispatchPrompt = async (
    rawText: string,
    attached: readonly AttachmentChipItem[],
  ) => {
    const text = rawText.trim();
    if (!text && attached.length === 0) return;

    const targetSessionId = props.sessionId;
    const targetClient = props.client;
    const myTurnGen = ++rt.turnGen;

    const hasImage = attached.some((a) => isImageAttachment(a));
    const baseText = text || (hasImage ? ct("conv.imageOnlyPrompt") : ct("conv.attachmentOnlyPrompt"));
    const attachmentSuffix =
      attached.length > 0
        ? `\n\n[Attachments: ${attached.map((a) => a.path).join(", ")}]`
        : "";
    const fullText = `${baseText}${attachmentSuffix}`;
    const activeModelRef = modelChoice() ?? props.selectedModelId;

    rt.suppressAutoDequeue = false;
    rt.streamTerminated = false;
    rt.terminatedMessageId = null;
    rt.stageStartedAt = Date.now();
    rt.pendingConnectStage = true;
    rt.lastSentPrompt = { text, attachments: attached };
    const connectLabel = isAntigravityModel(activeModelRef)
      ? ct("conv.stageStartingAntigravity")
      : ct("conv.stageConnectingModel");
    const localUserMsgId = `local-u-${Date.now()}-${rt.queueSeq++}`;

    batch(() => {
      errorMessage.set(null);
      files.recovery.set(false);
      failedPrompt.set(null);
      running.set(true);
      activeStage.set({ phase: "running", label: connectLabel });
      messages.set(
        rt.index.append(messages(), {
          id: localUserMsgId,
          role: "user",
          content: fullText,
          createdAt: Date.now(),
        }),
      );
    });

    try {
      const paths = attached.map((a) => a.path);
      if (paths.length) {
        if (targetClient.workspace.validateAttachments) {
          await targetClient.workspace.validateAttachments(paths);
          if (rt.turnGen !== myTurnGen || props.sessionId !== targetSessionId) return;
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
        rt.turnGen !== myTurnGen ||
        rt.streamTerminated
      ) {
        if (
          props.sessionId === targetSessionId &&
          props.client === targetClient &&
          rt.streamTerminated &&
          rt.terminatedMessageId === null &&
          messageId
        ) {
          rt.terminatedMessageId = messageId;
        }
        return;
      }
      const current = messages();
      const exists = rt.index.read(current).positions.has(messageId);
      batch(() => {
        if (!exists) {
          messages.set(
            rt.index.append(current, {
              id: messageId,
              role: "assistant",
              botId: sessionMeta()?.botId ?? "bee",
              content: "",
              tokens: 0,
              createdAt: Date.now(),
            }),
          );
        }
        streamingMessageId.set(messageId);
      });
    } catch (err) {
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        rt.turnGen !== myTurnGen
      ) {
        return;
      }
      const detail = actionError(err, "消息未发送，请重试。", "Message not sent. Try again.");
      rt.pendingConnectStage = false;
      batch(() => {
        messages.set(messages().filter((m) => m.id !== localUserMsgId));
        running.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
        errorMessage.set(detail);
        const code = (err as { code?: string })?.code;
        files.recovery.set(code === "WORKSPACE_UNAVAILABLE");
        if (code === "ATTACHMENT_UNREADABLE") {
          rt.lastSentPrompt = null;
          draft.set(text);
          attachments.set(attached);
          files.blocked.set(true);
        } else if (code === "VISION_UNSUPPORTED") {
          rt.lastSentPrompt = null;
          draft.set(text);
          attachments.set(attached);
        } else if (code === "SESSION_READ_ONLY") {
          rt.lastSentPrompt = null;
        } else failedPrompt.set({ text, attachments: attached });
      });
    }
  };

  return { applyFlushedBatch, drainNextQueued, dispatchPrompt };
}

export type TurnActions = ReturnType<typeof createTurnActions>;
