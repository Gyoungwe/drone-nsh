import { type ViewStyle, View } from "nsh";
import { isOptimisticSessionId } from "../../app/optimistic-session";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, V2Button } from "../../primitives";
import { hasOptimisticDismiss, triggerOptimisticDismiss } from "../shell/reveal-new-stage";
import { palette } from "../../theme";
import { ConversationComposer } from "./ConversationComposer";
import { ComputerUseGuidanceBanner } from "./ComputerUseGuidanceBanner";
import { parseComputerUseBanner } from "./computer-use-banner-parser";
import { ConversationInlineDecisionDock } from "./ConversationInlineDecisionDock";
import { ConversationMessageStream } from "./ConversationMessageStream";
import { createQueueActions } from "./conversation-queue-actions";
import type { ConversationScreenProps } from "./conversation-screen-types";
import { createConversationState } from "./conversation-state";
import { createTurnActions } from "./conversation-turn-actions";
import { classifyAttachmentKind, openLocalAttachment } from "./files";
import { MAX_READING_WIDTH } from "./layout";
import { PendingQueueBar } from "./PendingQueueBar";
import { ReviewDialogs } from "./ReviewDialogs";
import { ct } from "./strings";
import { SubagentChildView } from "./SubagentChildView";
import { TurnProposals } from "./TurnProposals";
import { useConversationSession } from "./use-conversation-session";

export type { ConversationPerfMetrics, ConversationScreenProps } from "./conversation-screen-types";

/** Centered reading column (with its 16pt side inset) for everything outside the full-width message list. */
function readingColumnStyle(): ViewStyle {
  return { width: "100%", maxWidth: MAX_READING_WIDTH + 32, alignSelf: "center", paddingHorizontal: 16 };
}

/**
 * Streaming scientific conversation screen built on NSH native `<List>` + `<TextView>`
 * with 50ms delta batching, merged 1-line process bars, quiet turn-end metadata,
 * coplanar `SubagentChildView`, queued review dialogs,
 * up-to-3 `PendingQueueBar`, 4-piece composer toolbar, and `stressTrigger` 200-turn mode.
 * The message list spans the whole pane so its scrollbar rides the canvas edge, clear of bubbles.
 */
export function ConversationScreen(props: ConversationScreenProps) {
  const state = createConversationState(props);
  const turn = createTurnActions(props, state);
  const actions = createQueueActions(props, state, turn);
  useConversationSession(props, state, turn);
  const {
    rt, reviews, files, attachments, mentions, stressBadge, activeSubagent, activeChildren, sessionMeta, running,
    messages, slashCommands, thinking, draft, pendingQueue, queueLimitNotice, errorMessage, failedPrompt, modelChoice,
    contextUsage,
  } = state;

  return (
    <View
      testID={props.testID ?? "conversation-screen"}
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        width: "100%",
        paddingVertical: 10,
        gap: 10,
      }}
    >
      <ReviewDialogs
        reviews={reviews}
        client={props.client}
        projectCwd={props.workspacePath ?? sessionMeta()?.cwd}
        active={props.active}
        focused={props.focused}
      />
      <If when={reviews.later() && reviews.pending().length > 0}>
        <View style={{ ...readingColumnStyle(), flexDirection: "row", justifyContent: "center" }}>
          <V2Button testID="review-resume" variant="secondary" size="sm" onPress={() => reviews.later.set(false)}>
            {language() === "zh"
              ? `待处理 · ${reviews.pending().length} 条`
              : `Pending · ${reviews.pending().length}`}
          </V2Button>
        </View>
      </If>
      {/* Coplanar Sub-Bot Child Session View (replaces center stage without overlays) */}
      <If when={activeSubagent() !== null}>
        <View style={{ ...readingColumnStyle(), flex: 1, minHeight: 0 }}>
        <SubagentChildView parentSessionId={props.sessionId}
          active={props.active}
          client={props.client}
          handoff={activeSubagent()!}
          onBack={() => activeSubagent.set(null)}
          onOpenLink={props.onOpenLink}
        />
        </View>
      </If>

      {/* Main Parent Conversation Stream (zero redundant header — TopBar holds breadcrumb) */}
      <If when={activeSubagent() === null}>
        <View style={{ flex: 1, gap: 10, minHeight: 0 }}>
          {/* Ephemeral stress benchmark tag — only visible after Cmd+K / stressTrigger */}
          <If when={stressBadge() !== null}>
            <View style={{ ...readingColumnStyle(), flexDirection: "row", justifyContent: "flex-end" }}>
              <MetaTag tone="accent" testID="conv-stress-badge">
                {ct("conv.stressBadge", {
                  count: stressBadge()?.count ?? 0,
                  ms: stressBadge()?.renderMs ?? 0,
                })}
              </MetaTag>
            </View>
          </If>

          <ConversationMessageStream props={props} state={state} actions={actions} />
          <View style={{ ...readingColumnStyle(), gap: 10 }}>
          <TurnProposals
            active={props.active}
            session={props.sessionId}
            client={props.client}
            cwd={sessionMeta()?.cwd}
            running={running()}
            activeBots={activeChildren()}
            onOpenSubagent={(handoff) => { rt.restoreY = rt.scrollY; activeSubagent.set(handoff); }}
            memoryActivities={props.memoryTurnBindings?.getMemoryActivities()}
            knowledgeActivities={props.memoryTurnBindings?.getKnowledgeActivities()}
            pendingK3Count={props.memoryTurnBindings?.getPendingK3Count()}
            onToggleMemoryLock={props.memoryTurnBindings?.onToggleMemoryLock}
            onUndoMemoryActivity={props.memoryTurnBindings?.onUndoMemoryActivity}
            onOpenKnowledgeNote={props.memoryTurnBindings?.onOpenKnowledgeNote}
            onUndoKnowledgeActivity={props.memoryTurnBindings?.onUndoKnowledgeActivity}
            onReviewK3Changes={props.memoryTurnBindings?.onReviewK3Changes}
          />

          {/* Optimistic 0ms session initialization / error retry strip (Perf P4-FE) */}
          <If when={isOptimisticSessionId(props.sessionId) && Boolean(props.optimisticEntry)}>
            <InlineBanner
              testID={props.optimisticEntry?.status === "error" ? "conv-optimistic-error" : "conv-optimistic-initializing"}
              tone={props.optimisticEntry?.status === "error" ? "err" : "info"}
              title={props.optimisticEntry?.status === "error"
                ? (props.optimisticEntry.errorMessage ?? (language() === "zh" ? "初始化研究会话失败" : "Failed to initialize session"))
                : (language() === "zh" ? "正在初始化研究会话…" : "Initializing research session…")}
              actions={props.optimisticEntry?.status === "error" && (props.onRetryOptimistic || hasOptimisticDismiss(props.sessionId)) ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <If when={Boolean(props.onRetryOptimistic)}>
                    <V2Button testID="conv-optimistic-retry-btn" variant="secondary" size="xs" onPress={() => props.onRetryOptimistic?.(props.sessionId)}>
                      {ct("conv.retry")}
                    </V2Button>
                  </If>
                  <If when={hasOptimisticDismiss(props.sessionId)}>
                    <V2Button testID="conv-optimistic-dismiss-btn" variant="ghost" size="xs" onPress={() => triggerOptimisticDismiss(props.sessionId)}>
                      {language() === "zh" ? "关闭" : "Dismiss"}
                    </V2Button>
                  </If>
                </View>
              ) : undefined}
            />
          </If>

          {/* Compact Error Banner + 1-Click Retry */}
          <If when={files.recovery()}>
            <V2Button testID="select-original-workspace" variant="secondary" onPress={()=>void files.reselect(actions.handleRetry)}>{language()==="zh"?"重新选择工作区":"Select workspace again"}</V2Button>
          </If>
          <If when={errorMessage() !== null}>
            {() => {
              const parsedErr = parseComputerUseBanner(errorMessage() ?? "");
              if (parsedErr.action) {
                return (
                  <ComputerUseGuidanceBanner
                    testID="conv-error-computer-use-banner"
                    action={parsedErr.action}
                    onOpenSettings={props.onOpenComputerUseSettings}
                  />
                );
              }
              return (
                <InlineBanner tone="err" title={ct("conv.errorTitle")} testID="conv-error-banner" actions={failedPrompt() ? (
                  <V2Button variant="secondary" size="xs" testID="conv-retry-btn" onPress={actions.handleRetry}>{ct("conv.retry")}</V2Button>
                ) : undefined}>
                  {parsedErr.cleanedText}
                </InlineBanner>
              );
            }}
          </If>

          {/* Up-to-3 Pending Follow-up Queue */}
          <PendingQueueBar
            items={pendingQueue()}
            limitReachedNotice={queueLimitNotice()}
            onSteer={(id) => void actions.handleSteer(id)}
            onRecall={actions.handleRecall}
            onRemove={actions.handleRemoveQueue}
          />

          {/* Non-blocking Inline Decision Dock (low/medium approvals, credential grants, ask cards) */}
          <ConversationInlineDecisionDock
            reviews={reviews}
            client={props.client}
            projectCwd={props.workspacePath ?? sessionMeta()?.cwd}
            active={props.active}
            focused={props.focused}
          />

          {/* Native 4-Piece Composer (Bot + Enabled Model + Attach + Stop/Send) */}
          <ConversationComposer active={props.active} sessionId={props.sessionId} client={props.client} project={props.project} workspaceFiles={props.workspaceFiles}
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
            onSend={actions.handleSendOrQueue}
            onAbort={() => void actions.handleAbort()}
            selectedBot={props.selectedBot}
            onSelectBot={props.onSelectBot}
            models={props.models}
            selectedModelId={modelChoice() ?? props.selectedModelId}
            onSelectModel={state.handleModelChange}
            workspacePath={props.workspacePath ?? sessionMeta()?.cwd}
            searchCwd={sessionMeta()?.cwd || props.workspacePath}
            computeHost={props.computeHost}
            todoDone={props.todoDone}
            todoTotal={props.todoTotal}
            contextUsage={contextUsage()}
          />
          </View>
        </View>
      </If>
    </View>
  );
}
