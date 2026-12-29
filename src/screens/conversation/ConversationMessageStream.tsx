import { computed, effect, List, untracked, type ViewStyle, View } from "nsh";
import { publishSessionRecentArtifacts } from "../../app/i576-inspector-wiring";
import { language } from "../../i18n";
import { publishSessionPlanHints } from "../research-plan/session-plan-links";
import { ActionChip, EmptyState } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { buildKnownFilePathContext } from "./bare-filename-resolver";
import type { ConversationState } from "./conversation-state";
import type { QueueActions } from "./conversation-queue-actions";
import type { ConversationScreenProps } from "./conversation-screen-types";
import { classifyAttachmentKind, openLocalAttachment } from "./files";
import { MAX_READING_WIDTH } from "./layout";
import { MessageRow } from "./MessageRow";
import { shouldSuppressFooterStage } from "./process-stream-model";
import { isPureReceiptRow } from "./receipt-reducer";
import { StageProgressCard, type StageSnapshot } from "./StageProgressCard";
import { ct } from "./strings";
import { computeTurnDeliverablesByMessageId } from "./turn-deliverables";
import { deriveStageSnapshot, resolveActiveTurnMessage, sameStageSnapshot } from "./turn-phase-model";

/** Breathing room between a message bubble and the pane edge, where the list's scrollbar rides. */
export const STREAM_ROW_GUTTER = 20;

/**
 * Centered reading column for each row inside the full-width `<List>`. The list itself spans the
 * whole conversation pane, so its scrollbar sits on the canvas's outer edge, and every row keeps a
 * `STREAM_ROW_GUTTER` gutter so the bar never overlaps a bubble, its text or the jump chip.
 */
export function streamRowStyle(): ViewStyle {
  return {
    width: "100%",
    maxWidth: MAX_READING_WIDTH + STREAM_ROW_GUTTER * 2,
    alignSelf: "center",
    paddingHorizontal: STREAM_ROW_GUTTER,
  };
}

export interface ConversationMessageStreamProps {
  props: ConversationScreenProps;
  state: ConversationState;
  actions: QueueActions;
}

/** Full-width native message `<List>` (rows centered at reading width) plus the "jump to latest" chip. */
export function ConversationMessageStream(p: ConversationMessageStreamProps) {
  const { props, state, actions } = p;
  const { rt, sessionMeta, messages, streamingMessageId, copiedMessageId, activeSubagent, activeStage, activeChildren, reviews, awayFromBottom, running, visibleMessages } = state;
  const turnDeliverablesById = computed(() =>
    computeTurnDeliverablesByMessageId(visibleMessages(), sessionMeta()?.cwd),
  );
  const latestAssistantId = computed(() => {
    const msgs = visibleMessages();
    for (let i = msgs.length - 1; i >= 0; i--) {
      const msg = msgs[i]!;
      if (msg.role === "assistant" && !isPureReceiptRow(msg)) return msg.id;
    }
    return null;
  });
  const knownFileContext = computed(() => {
    const meta = sessionMeta();
    if (meta && meta.id && meta.id !== props.sessionId) {
      return buildKnownFilePathContext({});
    }
    return buildKnownFilePathContext({
      messages: visibleMessages(),
      workspaceFiles: props.workspaceFiles,
      cwd: meta?.cwd,
    });
  });
  const turnTimerKey = () => `${props.sessionId}:${rt.turnGen}`;
  let prevLiveStage: StageSnapshot | null = null;
  const liveStage = computed(() => {
    const isRunning = running();
    const activeMsg = resolveActiveTurnMessage(messages(), streamingMessageId(), isRunning);
    const next = deriveStageSnapshot({
      running: isRunning,
      activeStage: activeStage(),
      pendingReviews: reviews.later() ? [] : reviews.pending(),
      activeSubagents: activeChildren(),
      activeMessage: activeMsg,
      zh: language() === "zh",
      timerKey: turnTimerKey(),
    });
    const gated = shouldSuppressFooterStage(next, activeMsg) ? null : next;
    if (sameStageSnapshot(prevLiveStage, gated)) return prevLiveStage;
    prevLiveStage = gated;
    return gated;
  });
  effect(() => {
    if (props.active === false) return;
    const msgs = visibleMessages();
    const meta = sessionMeta();
    const sid = props.sessionId;
    if (meta && meta.id && meta.id !== sid) return;
    const cwd = meta?.cwd;
    untracked(() => {
      publishSessionRecentArtifacts(sid, msgs, cwd);
      publishSessionPlanHints(sid, msgs);
    });
  });
  return (
    <View style={{ position: "relative", flex: 1, minHeight: 0 }}>
      <List
        ref={(list) => {
          rt.listRef = list;
          if (rt.restoreY !== null) {
            const offset = rt.restoreY;
            rt.restoreY = null;
            requestAnimationFrame(() => list.scrollToOffset({ offset, animated: false }));
          }
        }}
        onScroll={actions.handleListScroll}
        testID="conversation-message-list"
        each={visibleMessages()}
        keyExtractor={(m) => m.id}
        estimatedItemSize={150}
        initialScrollAtEnd={true}
        maintainVisibleContentPosition={{
          autoscrollToBottomThreshold: 64,
          animated: true,
        }}
        style={{ flex: 1, minHeight: 0, width: "100%", paddingHorizontal: 0 }}
        contentStyle={{ paddingVertical: 4 }}
        empty={
          <View style={streamRowStyle()}>
            <EmptyState title={ct("conv.emptyTitle")} hint={ct("conv.emptyHint")} />
          </View>
        }
        footer={
          <If when={liveStage() !== null}>
            <View style={{ ...streamRowStyle(), paddingTop: 6, paddingBottom: 8 }}>
              <StageProgressCard
                testID="conv-active-stage"
                stage={liveStage() ?? { phase: "done", label: "" }}
              />
            </View>
          </If>
        }
      >
        {(item) => (
          <View testID={`conv-row-column-${item().id}`} style={streamRowStyle()}>
            <MessageRow
              active={props.active}
              session={props.sessionId}
              client={props.client}
              cwd={sessionMeta()?.cwd}
              message={item}
              defaultBot={sessionMeta()?.botId ?? props.selectedBot}
              streamingMessageId={streamingMessageId}
              copiedMessageId={copiedMessageId}
              turnDeliverables={turnDeliverablesById().get(item().id) ?? []}
              isTurnTail={turnDeliverablesById().has(item().id)}
              isLatestAssistant={latestAssistantId() === item().id}
              isLastVisible={visibleMessages().at(-1)?.id === item().id}
              turnTimerKey={turnTimerKey()}
              knownFileContext={knownFileContext()}
              onCopy={actions.handleCopyMessage}
              onResend={actions.handleResendMessage}
              onForkMessage={props.onForkMessage}
              onOpenSubagent={(handoff) => {rt.restoreY=rt.scrollY;activeSubagent.set(handoff);}}
              onOpenLink={props.onOpenLink}
              onOpenComputerUseSettings={props.onOpenComputerUseSettings}
              onSendPrompt={(prompt, autoSend) => {
                state.draft.set(prompt);
                if (autoSend) void actions.handleSendOrQueue();
              }}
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
          </View>
        )}
      </List>
      <If when={awayFromBottom() && visibleMessages().length > 0}>
        <View style={{ position: "absolute", right: STREAM_ROW_GUTTER, bottom: 12 }}>
          <ActionChip
            testID="conv-jump-latest-btn"
            active={running()}
            label={running() ? ct("conv.jumpLatestRunning") : ct("conv.jumpLatestIdle")}
            onPress={actions.handleJumpToLatest}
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
  );
}
