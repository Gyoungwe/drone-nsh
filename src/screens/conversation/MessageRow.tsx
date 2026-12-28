import { Clipboard, signal, Text, View } from "nsh";
import { artifactBasename, requestJumpToComment } from "../../app/artifact-comments-store";
import { useSessionActivity } from "../../app/session-activity-store";
import { resolveWorkspaceFilePath } from "../projects/project-helpers";
import type { ChatMessage, DroneClient, SubagentHandoffSnapshot } from "../../client";
import { CopyActionButton, LabelTooltip, MetaTag, PressableRow, UiIcon } from "../../primitives";
import { formatClock } from "../../text";
import { type InsectId, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { AssistantMarkdown } from "./AssistantMarkdown";
import { MessageAuthorHeader } from "./MessageAuthorHeader";
import type { KnownFilePathContext } from "./bare-filename-resolver";
import { parseUserMessageAttachments } from "./attachment-format";
import { MessageCommentRefsStrip } from "./CommentRefChip";
import {
  DeliveryArtifactCard,
  type DeliveryArtifactItem,
  type DeliveryOpenMode,
  extractDeliveryArtifacts,
} from "./DeliveryArtifactCard";
import { isImageAttachment, openLocalAttachment } from "./files";
import type { InlineEntityRef } from "./InlineEntityChips";
import { InlineImageGallery } from "./InlineImageGallery";
import { MessageAction } from "./MessageAction";
import { MessageFooterActions } from "./MessageFooterActions";
import { MessageProcessCard } from "./MessageProcessCard";
import { isPureReceiptRow } from "./receipt-reducer";
import { StageProgressCard } from "./StageProgressCard";
import { ct } from "./strings";
import { SubBotReceiptRow } from "./SubBotReceiptRow";
import { dedupeTurnDeliverablesAgainstGallery } from "./turn-deliverable-dedupe";

export { formatJevRouteSummary } from "./MessageProcessCard";

export interface MessageRowProps {
  readonly session?: string;
  readonly client?: DroneClient;
  readonly cwd?: string;
  /** Reactive getter for recycled `<List>` cells. */
  readonly message: () => ChatMessage;
  /** Currently streaming assistant message id, if any. */
  readonly streamingMessageId?: () => string | null;
  /** Recently copied message id for brief confirmation feedback. */
  readonly copiedMessageId?: () => string | null;
  /** Aggregated turn-level deliverables projected onto the turn tail message (stream mode). */
  readonly turnDeliverables?: readonly DeliveryArtifactItem[];
  /** True when this message is the selected tail of its user turn. */
  readonly isTurnTail?: boolean;
  /** True only for the single latest visible assistant message in the session (gates 3s `done` live-eye smile). */
  readonly isLatestAssistant?: boolean;
  readonly knownFileContext?: KnownFilePathContext;
  readonly onCopy?: (message: ChatMessage) => void;
  readonly onResend?: (message: ChatMessage) => void;
  /** Fork a new branch from this assistant message. */
  readonly onForkMessage?: (message: ChatMessage) => void;
  /** Open the coplanar sub-bot child session view for a handoff card. */
  readonly defaultBot?: InsectId;
  readonly onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
  readonly onOpenLink?: (url: string) => void;
  readonly onOpenAttachment?: (attachment: { path: string; name: string }) => void;
}

/**
 * Recycled-cell-safe message row for `<List>`:
 * - User: quiet paper-ink bubble (`RADIUS.overlay` = 10px) with Copy & Resend actions.
 * - Pure sub-bot receipt: borderless 1-line Orca-style `SubBotReceiptRow` (skips empty TextView & footer).
 * - Assistant: editorial typography with header, process bar, `AssistantMarkdown` (`MarkdownBody` wide tables),
 *   deliverables, optional sub-bot receipt row, and quiet 1-line `MessageFooterActions`.
 * - System: quiet hairline metadata notice.
 */
export function MessageRow(props: MessageRowProps) {
  // Per-message manual expand/collapse state (safe across recycled <List> cells)
  const processManualMap = signal<Record<string, boolean>>({});
  const receiptExpandedMap = signal<Record<string, boolean>>({});

  const m = () => props.message();
  const isUser = () => m().role === "user";
  const userParsed = () => parseUserMessageAttachments(m().content);
  const isAssistant = () => m().role === "assistant";
  const isStreaming = () => isAssistant() && props.streamingMessageId?.() === m().id;
  const sessionActivity = useSessionActivity(() => props.session);
  const liveEyeActive = () =>
    isStreaming() || (Boolean(props.isLatestAssistant) && sessionActivity()?.kind === "done");
  const liveActivityKind = () =>
    liveEyeActive() ? (sessionActivity()?.kind ?? (isStreaming() ? "thinking" : undefined)) : undefined;
  const isCopied = () => props.copiedMessageId?.() === m().id;

  const processSteps = () => m().processSteps ?? [];
  const hasProcessSteps = () => processSteps().length > 0;
  const hasContent = () => m().content.trim().length > 0;
  const hasRunningStep = () => processSteps().some((s) => s.status === "running");
  const isProcessRunning = () => hasRunningStep() || (isStreaming() && !hasContent());
  const hasProcessError = () => processSteps().some((s) => s.status === "error");

  const handoff = () => m().subagentHandoff ?? null;
  const completedHandoff = () => {
    const h = handoff();
    if (!h || h.status === "running" || h.status === "blocked") return null;
    return h;
  };
  const pureReceipt = () => isPureReceiptRow(m()) && completedHandoff() !== null && !isStreaming();
  const deliverables = (): readonly DeliveryArtifactItem[] => {
    if (!isAssistant()) return [];
    if (props.turnDeliverables !== undefined) {
      return props.isTurnTail ? props.turnDeliverables : [];
    }
    return pureReceipt() ? [] : extractDeliveryArtifacts(m(), props.cwd);
  };
  const dedupedDeliverables = () =>
    dedupeTurnDeliverablesAgainstGallery(m().images ?? [], deliverables(), props.cwd);

  const isProcessOpen = () => {
    const manual = processManualMap()[m().id];
    if (manual !== undefined) return manual;
    return hasProcessError() || isProcessRunning();
  };
  const handleToggleProcess = (nextOpen: boolean) => {
    processManualMap.set({ ...processManualMap(), [m().id]: nextOpen });
  };

  const receiptStateKey = () => handoff()?.receipt?.receiptKey ?? m().id;
  const isReceiptExpanded = () => Boolean(receiptExpandedMap()[receiptStateKey()]);
  const handleToggleReceipt = () => {
    const key = receiptStateKey();
    receiptExpandedMap.set({ ...receiptExpandedMap(), [key]: !receiptExpandedMap()[key] });
  };

  const handleCopy = async (): Promise<boolean> => {
    const current = m();
    try {
      const result = await Clipboard.writeText(current.content);
      if (result !== "failed") {
        props.onCopy?.(current);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const openPath = (path: string, name: string) => {
    if (props.onOpenAttachment) {
      props.onOpenAttachment({ path, name });
    } else {
      void openLocalAttachment(path);
    }
  };

  const handleOpenInlineEntity = (entity: InlineEntityRef, resolvedPath?: string) => {
    const targetPath = resolvedPath || entity.target;
    if (props.onOpenAttachment) {
      props.onOpenAttachment({ path: targetPath, name: entity.label });
    } else if (props.onOpenLink) {
      props.onOpenLink(targetPath);
    } else {
      void openLocalAttachment(targetPath);
    }
  };

  const handleOpenDeliverable = (artifact: DeliveryArtifactItem, _mode: DeliveryOpenMode) => {
    openPath(artifact.resolvedPath, artifact.name);
  };

  return (
    <View
      testID={`msg-row-${m().id}`}
      style={{ width: "100%", paddingVertical: pureReceipt() ? 2 : 10 }}
    >
      <If when={isUser()}>
        <View style={{ alignItems: "flex-end", gap: 6 }}>
          <View
            style={{
              maxWidth: "84%",
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
                {ct("conv.you")}
              </Text>
              <Text style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {formatClock(m().createdAt)}
              </Text>
            </View>
            <If when={userParsed().text.length > 0}>
              <Text style={{ fontSize: 14.5, lineHeight: 24, color: palette().ink }}>
                {userParsed().text}
              </Text>
            </If>
            <If when={userParsed().attachments.length > 0}>
              <View
                testID={`msg-attachments-${m().id}`}
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}
              >
                <Each of={userParsed().attachments} key={(att) => att.path}>
                  {(att, idx) => (
                    <PressableRow
                      testID={`msg-attachment-${m().id}-${idx()}`}
                      radius={RADIUS.pill}
                      onPress={() => openPath(att().path, att().name)}
                      style={{
                        height: 24,
                        paddingHorizontal: 8,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().infoSurface,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <UiIcon
                        name={isImageAttachment({ kind: "file", name: att().name, path: att().path }) ? "image" : "file-text"}
                        size={11}
                        color={palette().info}
                        strokeWidth={1.7}
                      />
                      <Text style={{ fontSize: 11, fontWeight: "500", color: palette().info, textDecorationLine: "underline" }}>
                        {att().displayName}
                      </Text>
                    </PressableRow>
                  )}
                </Each>
              </View>
            </If>
            <If when={(m().commentRefs?.length ?? 0) > 0}>
              <MessageCommentRefsStrip
                testID={`msg-comment-refs-${m().id}`}
                refs={m().commentRefs}
                onJumpToComment={(ref) => {
                  requestJumpToComment(ref);
                  const fullPath = props.cwd ? resolveWorkspaceFilePath(props.cwd, ref.relativePath) : ref.relativePath;
                  openPath(fullPath, artifactBasename(ref.relativePath) || ref.relativePath);
                }}
              />
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <CopyActionButton
              testID={`msg-copy-${m().id}`}
              copiedTestID={`msg-copied-${m().id}`}
              iconOnly
              size="xs"
              iconSize={14}
              copied={isCopied()}
              resetKey={m().id}
              accessibilityLabel={ct("conv.copy")}
              copiedAccessibilityLabel={ct("conv.copied")}
              tooltip={<LabelTooltip label={ct("conv.copy")} />}
              onCopy={handleCopy}
            />
            <If when={Boolean(props.onResend)}>
              <MessageAction action="resend" messageId={m().id} onPress={() => props.onResend?.(m())} />
            </If>
          </View>
        </View>
      </If>

      {/* Pure sub-bot receipt row: ultra-minimal borderless strip, no empty TextView or assistant footer */}
      <If when={isAssistant() && pureReceipt()}>
        <View style={{ width: "100%", gap: 6 }}>
          <SubBotReceiptRow
            messageId={m().id}
            handoff={completedHandoff()!}
            expanded={isReceiptExpanded()}
            onToggle={handleToggleReceipt}
            cwd={props.cwd}
            onOpenSubagent={props.onOpenSubagent}
            onOpenLink={props.onOpenLink}
            onOpenAttachment={(att) => openPath(att.path, att.name)}
          />
          <DeliveryArtifactCard
            messageId={m().id}
            artifacts={deliverables()}
            client={props.client}
            cwd={props.cwd}
            onOpenArtifact={handleOpenDeliverable}
          />
        </View>
      </If>

      {/* Standard assistant message row */}
      <If when={isAssistant() && !pureReceipt()}>
        <View
          style={{
            width: "100%",
            gap: 8,
            paddingBottom: 10,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <If when={hasContent() || !handoff()}>
            <MessageAuthorHeader
              testID={`msg-author-${m().id}`}
              botId={m().botId ?? props.defaultBot}
              createdAt={m().createdAt}
              size={32}
              liveEyes={liveEyeActive()}
              activityKind={liveActivityKind()}
            />
          </If>

          <If when={hasProcessSteps()}>
            <MessageProcessCard
              messageId={m().id}
              steps={processSteps()}
              bot={m().botId ?? props.defaultBot}
              childBot={handoff()?.botId}
              session={props.session}
              client={props.client}
              cwd={props.cwd}
              isRunning={isProcessRunning()}
              hasError={hasProcessError()}
              composing={isStreaming() && !hasContent()}
              open={isProcessOpen()}
              onToggle={handleToggleProcess}
              contextRecall={m().contextRecall}
            />
          </If>

          <If when={!hasProcessSteps() && Boolean(m().stage)}>
            <StageProgressCard
              compact={true}
              stage={m().stage ?? { phase: "done", label: "" }}
            />
          </If>

          <If when={hasContent() || isStreaming()}>
            <AssistantMarkdown
              markdown={m().content}
              streaming={isStreaming()}
              client={props.client}
              cwd={props.cwd}
              knownFileContext={props.knownFileContext}
              onOpenEntity={handleOpenInlineEntity}
              onOpenFile={(path) => openPath(path, path.split(/[\\/]/).pop() || path)}
              onOpenLink={props.onOpenLink}
            />
          </If>

          <If when={(m().images?.length ?? 0) > 0}>
            <InlineImageGallery
              testID={`msg-inline-gallery-${m().id}`}
              images={m().images ?? []}
              deliveryBadges={dedupedDeliverables().galleryBadges}
              client={props.client}
              cwd={props.cwd}
              onOpenFile={(path, title) => openPath(path, title)}
            />
          </If>

          <DeliveryArtifactCard
            messageId={m().id}
            artifacts={dedupedDeliverables().remainingDeliverables}
            client={props.client}
            cwd={props.cwd}
            onOpenArtifact={handleOpenDeliverable}
          />

          <If when={completedHandoff() !== null}>
            <SubBotReceiptRow
              messageId={m().id}
              handoff={completedHandoff()!}
              expanded={isReceiptExpanded()}
              onToggle={handleToggleReceipt}
              cwd={props.cwd}
              onOpenSubagent={props.onOpenSubagent}
              onOpenLink={props.onOpenLink}
              onOpenAttachment={(att) => openPath(att.path, att.name)}
            />
          </If>

          <If when={hasContent()}>
            <MessageFooterActions
              message={m()}
              copied={isCopied()}
              onCopy={handleCopy}
              onFork={() => props.onForkMessage?.(m())}
            />
          </If>
        </View>
      </If>

      <If when={!isUser() && !isAssistant()}>
        <View style={{ alignItems: "center", paddingVertical: 4 }}>
          <MetaTag>{m().content}</MetaTag>
        </View>
      </If>
    </View>
  );
}
