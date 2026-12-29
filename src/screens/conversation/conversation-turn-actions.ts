import { batch, effect } from "nsh";
import { notifyCommentRefsSubmitted } from "../../app/artifact-comments-staging";
import { buildDefaultCommentSubmitPrompt } from "../../app/artifact-comments-store";
import { applyHistoryTokenDelta, type ArtifactCommentRef, type ChatMessage } from "../../client";
import type { ChatInlineImage, DeliveredArtifact } from "../../client/protocol.generated";
import { actionError } from "../../i18n/feedback";
import { recordAbortedMessageId } from "./abort-suppression";
import type { AttachmentChipItem } from "./ConversationComposer";
import type { ConversationState } from "./conversation-state";
import type { ConversationScreenProps } from "./conversation-screen-types";
import {
  peekSessionFailedDraft,
  recordSessionFailedDraft,
  restoreDraftSafely,
  sessionFailedDraftVersion,
  takeSessionFailedDraft,
} from "./draft-restore";
import { isImageAttachment } from "./files";
import type { FlushedStreamBatch } from "./stream-buffer";
import { ct } from "./strings";

/** Turn dispatch: send a prompt, fold frame stream batches into messages, drain the follow-up queue. */
export function createTurnActions(props: ConversationScreenProps, state: ConversationState) {
  const { sessionMeta, messages, contextUsage, running, streamingMessageId, activeStage, draft, thinking, modelChoice, pendingQueue, queueLimitNotice, errorMessage, files, attachments, failedPrompt, rt, normalizeUsage, notifyMetrics } = state;
  // Bumps on every session/client switch (incl. switching away and back) and on unmount, so a late
  // failure from a turn the user left is stashed for its session instead of dropped or misapplied.
  let viewEpoch = 0;
  let disposed = false;
  effect(() => {
    void props.sessionId;
    void props.client;
    viewEpoch += 1;
  });
  effect(() => () => {
    disposed = true;
  });

  const applyStashedFailedDraft = (sid: string, activeClient: ConversationScreenProps["client"]) => {
    if (disposed || props.sessionId !== sid || props.client !== activeClient) return;
    const stashed = takeSessionFailedDraft(sid);
    if (!stashed) return;
    // A newer local turn is in flight on this session: surface the old failure without killing it.
    const newerTurnInFlight = rt.lastSentPrompt !== null && running();
    if (!newerTurnInFlight) {
      rt.turnGen += 1;
      rt.pendingConnectStage = false;
    }
    batch(() => {
      if (!newerTurnInFlight) {
        running.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
      }
      errorMessage.set(stashed.errorMessage);
      restoreDraftSafely(draft, stashed.text);
      if (stashed.attachments?.length) attachments.set(stashed.attachments);
      if (stashed.blocked) files.blocked.set(true);
      if (stashed.retryable !== false) {
        const retryText = stashed.retryText ?? stashed.text;
        if (retryText || stashed.attachments?.length || stashed.commentRefs?.length) {
          failedPrompt.set({
            text: retryText,
            attachments: stashed.attachments ?? [],
            commentRefs: stashed.commentRefs,
          });
        }
      }
    });
  };

  effect(() => {
    const sid = props.sessionId;
    const activeClient = props.client;
    sessionFailedDraftVersion();
    if (!sid || !peekSessionFailedDraft(sid)) return;
    queueMicrotask(() => applyStashedFailedDraft(sid, activeClient));
  });

  const mergeDeliverables = (
    prev?: readonly DeliveredArtifact[],
    incoming?: readonly DeliveredArtifact[],
  ): readonly DeliveredArtifact[] | undefined => {
    if (!incoming?.length) return prev;
    if (!prev?.length) return [...incoming];
    const byPath = new Map<string, DeliveredArtifact>();
    for (const item of prev) byPath.set(item.path, item);
    for (const item of incoming) byPath.set(item.path, item);
    return [...byPath.values()];
  };

  const mergeImages = (
    prev?: readonly ChatInlineImage[],
    incoming?: readonly ChatInlineImage[],
  ): readonly ChatInlineImage[] | undefined => {
    if (!incoming?.length) return prev;
    if (!prev?.length) return [...incoming];
    const byPath = new Map<string, ChatInlineImage>();
    for (const item of prev) byPath.set(item.path, item);
    for (const item of incoming) byPath.set(item.path, item);
    return [...byPath.values()];
  };

  const keepPersistedRow = (m: ChatMessage): boolean =>
    m.role !== "assistant" ||
    Boolean(
      m.content.trim() ||
        m.subagentHandoff ||
        m.processSteps?.length ||
        m.deliverables?.length ||
        m.images?.length,
    );

  const applyFlushedBatch = (flushed: FlushedStreamBatch) => {
    if (flushed.sessionId !== props.sessionId) return;

    batch(() => {
      const current = messages();
      const idx = rt.index.read(current).positions.get(flushed.messageId) ?? -1;
      const addedTokens = Math.max(1, Math.ceil(flushed.delta.length / 4));
      let nextRows: readonly ChatMessage[] = current;

      if (idx >= 0) {
        const prev = current[idx]!;
        const deliverables = mergeDeliverables(prev.deliverables, flushed.deliverables);
        const images = mergeImages(prev.images, flushed.images);
        const updated: ChatMessage = {
          ...prev,
          content: prev.content + flushed.delta,
          ...(deliverables ? { deliverables } : {}),
          ...(images ? { images } : {}),
          processSteps: flushed.done
            ? prev.processSteps?.map((s) => (s.status === "running" ? { ...s, status: "done" } : s))
            : prev.processSteps,
          tokens: (prev.tokens ?? 0) + addedTokens,
        };
        nextRows = rt.index.replace(current, idx, updated);
        messages.set(nextRows);
      } else if (flushed.delta || flushed.deliverables?.length || flushed.images?.length) {
        const lastIdx = !flushed.delta && !flushed.messageId
          ? current.reduce((acc, row, i) => (row.role === "assistant" ? i : acc), -1)
          : -1;
        if (lastIdx >= 0) {
          const prev = current[lastIdx]!;
          const deliverables = mergeDeliverables(prev.deliverables, flushed.deliverables);
          const images = mergeImages(prev.images, flushed.images);
          nextRows = rt.index.replace(current, lastIdx, {
            ...prev,
            ...(deliverables ? { deliverables } : {}),
            ...(images ? { images } : {}),
          });
          messages.set(nextRows);
        } else {
          const created: ChatMessage = {
            id: flushed.messageId || `a-deliv-${flushed.flushedAt}`,
            role: "assistant",
            botId: sessionMeta()?.botId ?? "bee",
            content: flushed.delta,
            ...(flushed.deliverables?.length ? { deliverables: [...flushed.deliverables] } : {}),
            ...(flushed.images?.length ? { images: [...flushed.images] } : {}),
            tokens: flushed.delta ? addedTokens : 0,
            createdAt: flushed.flushedAt,
          };
          nextRows = rt.index.append(current, created);
          messages.set(nextRows);
        }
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
        if (flushed.delta.trim().length > 0 && activeStage()?.phase === "running") {
          activeStage.set(null);
        }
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
    void dispatchPrompt(head.text, head.attachments ?? [], head.commentRefs);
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
    commentRefs?: readonly ArtifactCommentRef[],
  ) => {
    const text = rawText.trim();
    const refs = commentRefs?.length ? commentRefs : undefined;
    if (!text && attached.length === 0 && !refs) return;

    const targetSessionId = props.sessionId;
    const targetClient = props.client;
    const myTurnGen = ++rt.turnGen;
    const myEpoch = viewEpoch;
    const leftTargetView = () =>
      disposed || viewEpoch !== myEpoch || props.sessionId !== targetSessionId || props.client !== targetClient;

    const hasImage = attached.some((a) => isImageAttachment(a));
    const baseText =
      text ||
      (refs ? buildDefaultCommentSubmitPrompt(refs) : hasImage ? ct("conv.imageOnlyPrompt") : ct("conv.attachmentOnlyPrompt"));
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
    rt.lastSentPrompt = { text: baseText, attachments: attached, commentRefs: refs };
    const connectLabel = isAntigravityModel(activeModelRef)
      ? ct("conv.stageStartingAntigravity")
      : ct("conv.stageConnectingModel");
    const localUserMsgId = `local-u-${Date.now()}-${rt.queueSeq++}`;
    const stashForTarget = (code: string | undefined, detail: string) => {
      if (props.client !== targetClient || code === "SESSION_READ_ONLY") return;
      if (!text && attached.length === 0 && !refs) return;
      recordSessionFailedDraft(targetSessionId, {
        text,
        retryText: baseText,
        errorMessage: detail,
        attachments: attached,
        commentRefs: refs,
        retryable: code !== "ATTACHMENT_UNREADABLE" && code !== "VISION_UNSUPPORTED",
        blocked: code === "ATTACHMENT_UNREADABLE",
      });
    };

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
          ...(refs ? { commentRefs: refs } : {}),
          createdAt: Date.now(),
        }),
      );
    });

    try {
      const paths = attached.map((a) => a.path);
      if (paths.length) {
        if (targetClient.workspace.validateAttachments) {
          await targetClient.workspace.validateAttachments(paths);
          if (leftTargetView()) {
            // Switched away / unmounted mid-validation: never drop the prompt silently.
            stashForTarget(undefined, actionError(null, "消息未发送，请重试。", "Message not sent. Try again."));
            return;
          }
          if (rt.turnGen !== myTurnGen) return;
        }
      }
      const { messageId } = await targetClient.sessions.send(
        targetSessionId,
        fullText,
        paths,
        { thinkingLevel: thinking(), modelRef: activeModelRef, ...(refs ? { commentRefs: refs } : {}) },
      );
      if (refs?.length) notifyCommentRefsSubmitted(refs.map((r) => r.id));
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
          messageId
        ) {
          if (rt.terminatedMessageId === null) rt.terminatedMessageId = messageId;
          recordAbortedMessageId(rt, messageId);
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
      const code = (err as { code?: string })?.code;
      const detail = actionError(err, "消息未发送，请重试。", "Message not sent. Try again.");
      if (leftTargetView()) {
        // Late failure for a session the user left (even if they came back): stash it for that
        // session only; the stash effect re-applies it when (or if already) viewing it.
        stashForTarget(code, detail);
        return;
      }
      if (rt.turnGen !== myTurnGen) {
        return;
      }
      rt.pendingConnectStage = false;
      batch(() => {
        messages.set(messages().filter((m) => m.id !== localUserMsgId));
        running.set(false);
        streamingMessageId.set(null);
        activeStage.set(null);
        errorMessage.set(detail);
        files.recovery.set(code === "WORKSPACE_UNAVAILABLE");
        if (code === "ATTACHMENT_UNREADABLE") {
          rt.lastSentPrompt = null;
          restoreDraftSafely(draft, text);
          attachments.set(attached);
          files.blocked.set(true);
        } else if (code === "VISION_UNSUPPORTED") {
          rt.lastSentPrompt = null;
          restoreDraftSafely(draft, text);
          attachments.set(attached);
        } else if (code === "SESSION_READ_ONLY") {
          rt.lastSentPrompt = null;
        } else {
          restoreDraftSafely(draft, text);
          failedPrompt.set({ text: baseText, attachments: attached, commentRefs: refs });
        }
      });
    }
  };

  return { applyFlushedBatch, drainNextQueued, dispatchPrompt };
}

export type TurnActions = ReturnType<typeof createTurnActions>;
