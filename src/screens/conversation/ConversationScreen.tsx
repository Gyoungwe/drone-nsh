import { language } from "../../i18n";
import {MAX_READING_WIDTH} from "./layout";
import {useFiles} from "./files";
import {hydrateChild, upsertTrace, updateChildren} from "./turn";
import {turnMemory} from "./Sources";
import { actionError, taskLabel } from "../../i18n/feedback";
import { batch, effect, List, signal, Text, View } from "nsh";
import {
  applyHistoryTokenDelta,
  type AskRequest,
  type ChatMessage,
  type ContextUsageSnapshot,
  type DroneClient,
  type DroneEvent,
  generateStressTurns,
  type ModelInfo,
  type PermissionDecision,
  type PermissionRequest,
  type SessionSummary,
  type SubagentHandoffSnapshot,
} from "../../client";
import { InlineBanner, MetaTag, V2Button } from "../../primitives";
import { palette, type InsectId } from "../../theme";
import { type AttachmentChipItem, ConversationComposer } from "./ConversationComposer";
import { InlineAskCard } from "./InlineAskCard";
import { MessageRow } from "./MessageRow";
import { MAX_PENDING_QUEUE, PendingQueueBar, type PendingQueueItem } from "./PendingQueueBar";
import { PermissionApprovalCard } from "./PermissionApprovalCard";
import { StageProgressCard, type StageSnapshot } from "./StageProgressCard";
import {
  type FlushedStreamBatch,
  type StreamBatcherMetrics,
  StreamDeltaBatcher,
} from "./stream-buffer";
import { ct } from "./strings";
import { SubagentChildView } from "./SubagentChildView";

export interface ConversationPerfMetrics {
  readonly batcher: StreamBatcherMetrics;
  readonly messageCount: number;
  readonly stressRenderMs?: number;
}

export interface ConversationScreenProps {
  project?: string;
  workspaceFiles?: readonly import("../../client").WorkspaceEntry[];
  readonly client: DroneClient;
  readonly sessionId: string;
  /** Coalescing window in ms for `StreamDeltaBatcher` (default 50). */
  readonly flushIntervalMs?: number;
  readonly takeFirstTurn?: (id: string) => import("../home").ResearchComposerSubmitPayload | undefined;
  readonly initialAttachments?: readonly AttachmentChipItem[];
  /** Triggered when the user clicks an attachment chip (e.g. open right-rail preview). */
  readonly onOpenAttachment?: (attachment: AttachmentChipItem) => void;
  /** Triggered when a Markdown link in an assistant message is pressed. */
  readonly onOpenLink?: (url: string) => void;
  /** Triggered after the built-in 200-turn stress dataset is injected. */
  readonly onLoadStress200?: (info: {
    turnCount: number;
    messageCount: number;
    renderMs: number;
  }) => void;
  readonly onMetricsChange?: (metrics: ConversationPerfMetrics) => void;
  /**
   * @deprecated Redundant header & stress button removed per NSH-8b spec;
   * trigger 200-turn stress via `stressTrigger` / `⌘K` instead.
   */
  readonly showStressButton?: boolean;
  /** Monotonic counter to trigger 200-turn stress test externally (e.g. from CommandPalette). */
  readonly stressTrigger?: number;
  /** Active insect bot role for on-demand switching in the composer toolbar. */
  readonly selectedBot?: InsectId;
  readonly onSelectBot?: (botId: InsectId) => void;
  /** Available models for the composer quick selector (only `enabled === true` shown). */
  readonly models?: readonly ModelInfo[];
  readonly selectedModelId?: string;
  readonly onSelectModel?: (modelId: string) => void;
  /** Triggered when the user clicks "从此处分叉" in a turn-end metadata row. */
  readonly onForkMessage?: (message: ChatMessage) => void;
  readonly testID?: string;
}



/**
 * Streaming scientific conversation screen built on NSH native `<List>` + `<TextView>`
 * with 50ms delta batching, merged 1-line process bars, quiet turn-end metadata,
 * coplanar `SubagentChildView`, pinned `InlineAskCard`/`PermissionApprovalCard` tray,
 * up-to-3 `PendingQueueBar`, 4-piece composer toolbar, and `stressTrigger` 200-turn mode.
 */
export function ConversationScreen(props: ConversationScreenProps) {
  const sessionMeta = signal<SessionSummary | null>(null);
  const messages = signal<readonly ChatMessage[]>([]);
  const contextUsage = signal<ContextUsageSnapshot>({
    usedTokens: 0,
    maxTokens: 200_000,
    ratio: 0,
  });
  const running = signal(false);
  const streamingMessageId = signal<string | null>(null);
  const activeStage = signal<StageSnapshot | null>(null);
  const pendingAsk = signal<AskRequest | null>(null);
  const showQuestions = signal(false);
  const bothPending = () => !!pendingAsk() && !!pendingPermission();
  const pendingPermission = signal<PermissionRequest | null>(null);
  const resolvedPermission = signal<PermissionDecision | null>(null);
  const draft = signal("");
  const thinking = signal<string | undefined>(undefined);
  const modelChoice = signal<string | undefined>(undefined);
  const pendingQueue = signal<readonly PendingQueueItem[]>([]);
  const queueLimitNotice = signal(false);
  const errorMessage = signal<string | null>(null);
  const files=useFiles(props,value=>errorMessage.set(value));
  const {attachments}=files;
  let scrollY=0;
  let restoreY:number|null=null;
  effect(()=>{
    const rows=messages();
    let start=rows.length;
    while(start>0 && rows[start-1]?.role!=="user") start--;
    const steps=rows.slice(start).flatMap(m=>m.processSteps??[]).filter(s=>s.kind==="memory");
    turnMemory.set({session:props.sessionId,client:props.client,cwd:sessionMeta()?.cwd,steps});
  });
  const failedPrompt = signal<{ text: string; attachments: readonly AttachmentChipItem[] } | null>(
    null,
  );
  const copiedMessageId = signal<string | null>(null);
  const stressBadge = signal<{ count: number; renderMs: number } | null>(null);
  const activeChildren = () => messages().flatMap(row => {
    const child = row.subagentHandoff;
    return child && (child.status === "running" || child.status === "blocked") ? [child] : [];
  });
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
  let suppressAutoDequeue = false;
  let streamTerminated = false;
  let turnGen = 0;
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  let queueSeq = 0;
  let lastStressTrigger = props.stressTrigger ?? 0;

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

  const dispatchPrompt = async (
    rawText: string,
    attached: readonly AttachmentChipItem[],
  ) => {
    const text = rawText.trim();
    if (!text) return;

    const targetSessionId = props.sessionId;
    const targetClient = props.client;
    const myTurnGen = ++turnGen;

    const attachmentSuffix =
      attached.length > 0
        ? `\n\n[Attachments: ${attached.map((a) => a.path).join(", ")}]`
        : "";
    const fullText = `${text}${attachmentSuffix}`;

    suppressAutoDequeue = false;
    streamTerminated = false;
    stageStartedAt = Date.now();
    const localUserMsgId = `local-u-${Date.now()}-${queueSeq++}`;

    batch(() => {
      errorMessage.set(null);
      files.recovery.set(false);
      failedPrompt.set(null);
      running.set(true);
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
      const paths=attached.map(a=>a.path);
      if(paths.length) {
        if(!targetClient.workspace.validateAttachments) throw Object.assign(Error(),{code:"ATTACHMENT_UNREADABLE"});
        await targetClient.workspace.validateAttachments(paths);
        if(turnGen!==myTurnGen || props.sessionId!==targetSessionId) return;
      }
      const { messageId } = await targetClient.sessions.send(targetSessionId, fullText, paths, { thinkingLevel: thinking(), modelRef: modelChoice() });
      if (
        props.sessionId !== targetSessionId ||
        props.client !== targetClient ||
        turnGen !== myTurnGen ||
        streamTerminated
      ) {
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
      batch(() => {
        messages.set(messages().filter((m) => m.id !== localUserMsgId));
        running.set(false);
        streamingMessageId.set(null);
        errorMessage.set(detail);
        const code=(err as {code?:string})?.code;
        files.recovery.set(code==="WORKSPACE_UNAVAILABLE");
        if(code==="ATTACHMENT_UNREADABLE"){
          draft.set(text);
          attachments.set(attached);
          files.blocked.set(true);
        }else if(code!=="SESSION_READ_ONLY") failedPrompt.set({ text, attachments: attached });
      });
    }
  };

  const handleSendOrQueue = () => {
    const text = draft().trim();
    if (!text) return;
    const currentAttachments = attachments();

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
            id: `q-${Date.now()}-${queueSeq++}`,
            text,
            createdAt: Date.now(),
            attachments: currentAttachments,
          },
        ]);
        draft.set("");
        attachments.set([]);
        queueLimitNotice.set(false);
      });
      return;
    }

    batch(() => {
      draft.set("");
      attachments.set([]);
      queueLimitNotice.set(false);
    });
    void dispatchPrompt(text, currentAttachments);
  };

  const handleAbort = async () => {
    const targetSessionId = props.sessionId;
    const targetClient = props.client;
    suppressAutoDequeue = true;
    streamTerminated = true;
    turnGen += 1;
    activeBatcher?.flushNow();
    batch(() => {
      running.set(false);
      streamingMessageId.set(null);
    });
    try {
      await targetClient.sessions.abort(targetSessionId);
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

  const handleRespondAsk = async (
    requestId: string,
    answers: Record<string, string | string[]>,
  ) => {
    await props.client.sessions.respondAsk(requestId, answers);
  };

  const handlePermissionDecision = async (
    requestId: string,
    decision: PermissionDecision,
  ) => {
    await props.client.ops.approveAction(requestId, decision);
    resolvedPermission.set(decision);
  };



  const handleLoadStress200 = () => {
    const t0 = Date.now();
    const turns = generateStressTurns(200);
    const totalTokens = turns.reduce(
      (sum, m) => sum + (m.tokens ?? Math.max(40, m.content.length)),
      0,
    );
    batch(() => {
      messages.set(turns);
      contextUsage.set({
        usedTokens: totalTokens,
        maxTokens: 200_000,
        ratio: Math.min(1, totalTokens / 200_000),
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
    let cancelled = false;

    turnGen += 1;
    suppressAutoDequeue = false;
    streamTerminated = false;
    stageStartedAt = null;

    batch(() => {
      activeSubagent.set(null);
      sessionMeta.set(null);
      messages.set([]);
      files.recovery.set(false);
      files.blocked.set(false);
      attachments.set(props.initialAttachments??[]);
      scrollY=0;
      restoreY=null;
      streamingMessageId.set(null);
      pendingQueue.set([]);
      queueLimitNotice.set(false);
      stressBadge.set(null);
      activeStage.set(null);
      pendingAsk.set(null);
      thinking.set(undefined);
      modelChoice.set(undefined);
      showQuestions.set(false);
      pendingPermission.set(null);
      resolvedPermission.set(null);
      errorMessage.set(null);
      failedPrompt.set(null);
      batchMetrics.set({
        receivedChunks: 0,
        flushedBatches: 0,
        avgBatchSize: 0,
        maxBatchSize: 0,
        pendingBuffers: 0,
      });
    });

    const batcher = new StreamDeltaBatcher({
      flushIntervalMs: props.flushIntervalMs ?? 50,
      onFlush: applyFlushedBatch,
    });
    activeBatcher = batcher;

    const hydrate=(row:ChatMessage)=>{
      if (row.subagentHandoff) void hydrateChild(activeClient,row.subagentHandoff,
        apply=>{if(!cancelled) messages.update(apply);});
    };
    void activeClient.sessions
      .get(sid)
      .then((detail) => {
        if (cancelled) return;
        batch(() => {
          sessionMeta.set(detail.meta);
          messages.set(detail.messages);
          detail.messages.forEach(hydrate);
          contextUsage.set(detail.context);
          running.set(detail.meta.running);
          pendingAsk.set(detail.pendingAsk ?? null);
          pendingPermission.set(detail.pendingPermission ?? null);
          resolvedPermission.set(null);
          activeStage.set(null);
          errorMessage.set(null);
          failedPrompt.set(null);
        });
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
          if (streamTerminated && !event.done) return;
          batcher.push(event);
          break;

        case "tool_stage": {
          if (event.sessionId !== sid) return;
          if(event.messageId && event.steps){
            const updated=upsertTrace(messages(),event);
            messages.set(updated);
            if(event.handoff) updated.filter(m=>m.subagentHandoff?.childSessionId===event.handoff?.childSessionId).forEach(hydrate);
            break;
          }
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
                running.set(true);
              }
            });
          }
          break;
        }

        case "ask_request":
          if (event.request.sessionId !== sid) return;
          pendingAsk.set(event.request);
          break;

        case "permission_request":
          if (event.request.sessionId !== sid) return;
          batch(() => {
            pendingPermission.set(event.request);
            showQuestions.set(false);
            resolvedPermission.set(null);
          });
          break;

        case "permission_resolved": {
          const perm = pendingPermission();
          if (perm && perm.requestId === event.requestId) {
            resolvedPermission.set(event.decision);
          }
          break;
        }

        default:
          break;
      }
    });

    return () => {
      turnMemory.set(null);
      cancelled = true;
      unsubscribe();
      batcher.dispose();
      if (activeBatcher === batcher) activeBatcher = null;
      if (copyResetTimer !== null) {
        clearTimeout(copyResetTimer);
        copyResetTimer = null;
      }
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

          <If when={activeChildren().length > 0}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
              <Each of={activeChildren()} key={item => item.childSessionId}>
                {item => <V2Button testID={"active-child-" + item().childSessionId} size="xs" variant="secondary"
                  onPress={() => { restoreY = scrollY; activeSubagent.set(item()); }}>
                  {(item().status === "blocked" ? "待回复 · " : "执行中 · ") + (item().task || item().title).slice(0, 18)}
                </V2Button>}
              </Each>
            </View>
          </If>
          <List
            ref={list=>{if(restoreY!==null){const offset=restoreY;restoreY=null;requestAnimationFrame(()=>list.scrollToOffset({offset,animated:false}));}}}
            onScroll={e=>{scrollY=e.offset.y;}}
            testID="conversation-message-list"
            each={messages()}
            keyExtractor={(m) => m.id}
            estimatedItemSize={150}
            initialScrollAtEnd={true}
            maintainVisibleContentPosition={{
              autoscrollToBottomThreshold: 64,
              animated: true,
            }}
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{ paddingVertical: 4 }}
            empty={
              <View
                style={{
                  paddingVertical: 48,
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: palette().ink }}>
                  {ct("conv.emptyTitle")}
                </Text>
                <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                  {ct("conv.emptyHint")}
                </Text>
              </View>
            }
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
              />
            )}
          </List>

          <If when={pendingAsk() !== null || pendingPermission() !== null}>
            <View testID="conv-pending-tray" style={{ width: "100%", minWidth: 0, gap: 6, flexShrink: 0 }}>
              <If when={bothPending()}>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <V2Button testID="review-permission" variant="secondary" size="xs"
                    selected={!showQuestions()} onPress={() => showQuestions.set(false)}>
                    {resolvedPermission() ? "审批结果" : "操作审批"}
                  </V2Button>
                  <V2Button testID="review-questions" variant="secondary" size="xs"
                    selected={showQuestions()} onPress={() => showQuestions.set(true)}>
                    待确认问题
                  </V2Button>
                </View>
              </If>
              <If when={pendingPermission() !== null}>
                <View style={{ width: "100%", flexDirection: "column", minWidth: 0, display: bothPending() && showQuestions() ? "none" : "flex" }}>
                <PermissionApprovalCard
                  request={pendingPermission()!}
                  resolvedDecision={resolvedPermission()}
                  onDecision={handlePermissionDecision}
                />
                </View>
              </If>

              <If when={pendingAsk() !== null}>
                <View style={{ width: "100%", flexDirection: "column", minWidth: 0, display: bothPending() && !showQuestions() ? "none" : "flex" }}>
                <InlineAskCard
                  request={pendingAsk()!}
                  onSubmit={handleRespondAsk}
                />
                </View>
              </If>
            </View>
          </If>

          {/* Compact Error Banner + 1-Click Retry */}
          <If when={files.recovery()}>
            <V2Button testID="select-original-workspace" variant="secondary" onPress={()=>void files.reselect(handleRetry)}>{language()==="zh"?"重新选择工作区":"Select workspace again"}</V2Button>
          </If>
          <If when={errorMessage() !== null}>
            <InlineBanner
              tone="err"
              title={ct("conv.errorTitle")}
              testID="conv-error-banner"
              actions={
                failedPrompt() ? (
                  <V2Button
                    variant="secondary"
                    size="xs"
                    testID="conv-retry-btn"
                    onPress={handleRetry}
                  >
                    {ct("conv.retry")}
                  </V2Button>
                ) : undefined
              }
            >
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
          <ConversationComposer project={props.project} workspaceFiles={props.workspaceFiles}
            quote={messages().filter(row => row.role === "assistant" && row.content).at(-1)?.content}
            thinking={thinking() ?? sessionMeta()?.thinkingLevel} onThinking={value => thinking.set(value)}
            draft={draft()}
            onDraftChange={(val) => draft.set(val)}
            running={running()}
            queueCount={pendingQueue().length}
            attachments={attachments()}
            blocked={files.blocked()||files.picking()}
            onAddAttachment={()=>void files.pick()}
            onRemoveAttachment={files.remove}
            onPreviewAttachment={(att) => props.onOpenAttachment?.(att)}
            onSend={handleSendOrQueue}
            onAbort={() => void handleAbort()}
            selectedBot={props.selectedBot}
            onSelectBot={props.onSelectBot}
            models={props.models}
            selectedModelId={props.selectedModelId}
            onSelectModel={value => { modelChoice.set(value); props.onSelectModel?.(value); }}
          />
        </View>
      </If>
    </View>
  );
}
