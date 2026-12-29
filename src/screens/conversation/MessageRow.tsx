import { Clipboard, signal, Text, View } from "nsh";
import { artifactBasename, requestJumpToComment } from "../../app/artifact-comments-store";
import { useSessionActivity } from "../../app/session-activity-store";
import { resolveWorkspaceFilePath } from "../projects/project-helpers";
import type { ChatMessage, DroneClient, SubagentHandoffSnapshot } from "../../client";
import { CopyActionButton, LabelTooltip, MetaTag } from "../../primitives";
import { formatClock } from "../../text";
import { type InsectId, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { AssistantMarkdown } from "./AssistantMarkdown";
import { ComputerUseGuidanceBanner } from "./ComputerUseGuidanceBanner";
import { extractComputerUseBannerAction, parseComputerUseBanner, type ComputerUseBannerAction } from "./computer-use-banner-parser";
import { MessageAuthorHeader } from "./MessageAuthorHeader";
import type { KnownFilePathContext } from "./bare-filename-resolver";
import { parseUserMessageAttachments } from "./attachment-format";
import { MessageCommentRefsStrip } from "./CommentRefChip";
import { DeliveryArtifactCard, type DeliveryArtifactItem, type DeliveryOpenMode, extractDeliveryArtifacts } from "./DeliveryArtifactCard";
import { openLocalAttachment } from "./files";
import { SentMessageAttachments } from "./SentMessageAttachments";
import type { InlineEntityRef } from "./InlineEntityChips";
import { InlineImageGallery } from "./InlineImageGallery";
import { InlineCustomPanelHost, stripInlineDroneViewBlocks } from "./InlineCustomPanelHost";
import { InlineMcpAppCard } from "./InlineMcpAppCard";
import { openCustomViewInDock } from "../../ui-custom/CustomViewDockPanel";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";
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
  readonly active?: boolean;
  readonly session?: string;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly message: () => ChatMessage;
  readonly streamingMessageId?: () => string | null;
  readonly copiedMessageId?: () => string | null;
  readonly turnDeliverables?: readonly DeliveryArtifactItem[];
  readonly isTurnTail?: boolean;
  readonly isLatestAssistant?: boolean;
  readonly isLastVisible?: boolean;
  readonly turnTimerKey?: string;
  readonly knownFileContext?: KnownFilePathContext;
  readonly onCopy?: (message: ChatMessage) => void;
  readonly onResend?: (message: ChatMessage) => void;
  readonly onForkMessage?: (message: ChatMessage) => void;
  readonly defaultBot?: InsectId;
  readonly onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
  readonly onOpenLink?: (url: string) => void;
  readonly onOpenAttachment?: (attachment: { path: string; name: string }) => void;
  readonly onOpenComputerUseSettings?: (action: ComputerUseBannerAction) => void;
  readonly onSendPrompt?: (prompt: string, autoSend?: boolean) => void;
}

/**
 * Recycled-cell-safe message row for `<List>`:
 * user bubble, pure sub-bot receipt strip, or assistant editorial row with
 * single-track frameless process rail and content-gated `AssistantMarkdown`.
 */
export function MessageRow(props: MessageRowProps) {
  const processManualMap = signal<Record<string, boolean>>({});
  const receiptExpandedMap = signal<Record<string, boolean>>({});

  const m = () => props.message();
  const isUser = () => m().role === "user";
  const userParsed = () => parseUserMessageAttachments(m().content);
  const isAssistant = () => m().role === "assistant";
  const isStreaming = () => isAssistant() && props.streamingMessageId?.() === m().id;
  const sessionActivity = useSessionActivity(() => props.session);
  const liveEyeActive = () =>
    props.active !== false &&
    (isStreaming() || (Boolean(props.isLatestAssistant) && sessionActivity()?.kind === "done"));
  const liveActivityKind = () =>
    liveEyeActive() ? (sessionActivity()?.kind ?? (isStreaming() ? "thinking" : undefined)) : undefined;
  const isCopied = () => props.copiedMessageId?.() === m().id;

  const processSteps = () => m().processSteps ?? [];
  const hasProcessSteps = () => processSteps().length > 0;
  const parsedContent = () => parseComputerUseBanner(m().content);
  const renderedMarkdown = () => stripInlineDroneViewBlocks(parsedContent().cleanedText);
  const computerUseAction = () => extractComputerUseBannerAction(m().content, processSteps());
  const hasContent = () => renderedMarkdown().trim().length > 0;
  const hasRunningStep = () => processSteps().some((s) => s.status === "running");
  const isProcessRunning = () => hasRunningStep() || (isStreaming() && !hasContent());
  const hasProcessError = () => processSteps().some((s) => s.status === "error");
  const showBottomDivider = () => !isStreaming() && !props.isLastVisible;

  const handoff = () => m().subagentHandoff ?? null;
  const completedHandoff = () => {
    const h = handoff();
    return !h || h.status === "running" || h.status === "blocked" ? null : h;
  };
  const pureReceipt = () => isPureReceiptRow(m()) && completedHandoff() !== null && !isStreaming();
  const deliverables = (): readonly DeliveryArtifactItem[] => {
    if (!isAssistant()) return [];
    if (props.turnDeliverables !== undefined) return props.isTurnTail ? props.turnDeliverables : [];
    return pureReceipt() ? [] : extractDeliveryArtifacts(m(), props.cwd);
  };
  const dedupedDeliverables = () =>
    dedupeTurnDeliverablesAgainstGallery(m().images ?? [], deliverables(), props.cwd);

  const isProcessOpen = () => {
    const manual = processManualMap()[m().id];
    return manual !== undefined ? manual : hasProcessError();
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
    if (props.onOpenAttachment) props.onOpenAttachment({ path, name });
    else void openLocalAttachment(path);
  };

  const handleOpenInlineEntity = (entity: InlineEntityRef, resolvedPath?: string) => {
    const targetPath = resolvedPath || entity.target;
    if (props.onOpenAttachment) props.onOpenAttachment({ path: targetPath, name: entity.label });
    else if (props.onOpenLink) props.onOpenLink(targetPath);
    else void openLocalAttachment(targetPath);
  };

  const handleOpenDeliverable = (artifact: DeliveryArtifactItem, _mode: DeliveryOpenMode) => {
    openPath(artifact.resolvedPath, artifact.name);
  };

  return (
    <View testID={`msg-row-${m().id}`} style={{ width: "100%", paddingVertical: pureReceipt() ? SPACE.xxs : SPACE.mdOptical }}>
      <If when={isUser()}>
        <View style={{ alignItems: "flex-end", gap: SPACE.smOptical }}>
          <View
            style={{
              maxWidth: "84%",
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              paddingHorizontal: SPACE.lg,
              paddingVertical: SPACE.mdOptical,
              gap: SPACE.smOptical,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.mdOptical }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>{ct("conv.you")}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {formatClock(m().createdAt)}
              </Text>
            </View>
            <If when={userParsed().text.length > 0}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 24, color: palette().ink }}>{userParsed().text}</Text>
            </If>
            <If when={userParsed().attachments.length > 0}>
              <SentMessageAttachments
                messageId={m().id}
                attachments={userParsed().attachments}
                client={props.client}
                sessionId={props.session}
                cwd={props.cwd}
                onOpenAttachment={(att) => openPath(att.path, att.name)}
              />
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
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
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

      <If when={isAssistant() && pureReceipt()}>
        <View style={{ width: "100%", gap: SPACE.smOptical }}>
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

      <If when={isAssistant() && !pureReceipt()}>
        <View
          testID={`msg-assistant-body-${m().id}`}
          style={{
            width: "100%",
            gap: SPACE.sm,
            paddingBottom: showBottomDivider() ? SPACE.mdOptical : SPACE.xs,
            ...(showBottomDivider() ? { borderBottomWidth: 1, borderBottomColor: palette().border } : {}),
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
              turnTimerKey={props.turnTimerKey}
            />
          </If>

          <If when={!hasProcessSteps() && Boolean(m().stage)}>
            <StageProgressCard compact={true} stage={m().stage ?? { phase: "done", label: "" }} />
          </If>

          <If when={hasContent()}>
            <View testID={`msg-markdown-${m().id}`} style={{ minWidth: 0, alignSelf: "stretch", paddingTop: hasProcessSteps() ? SPACE.xs : SPACE.none }}>
              <AssistantMarkdown
                markdown={renderedMarkdown()}
                streaming={isStreaming()}
                client={props.client}
                cwd={props.cwd}
                knownFileContext={props.knownFileContext}
                onOpenEntity={handleOpenInlineEntity}
                onOpenFile={(path) => openPath(path, path.split(/[\\/]/).pop() || path)}
                onOpenLink={props.onOpenLink}
              />
            </View>
          </If>

          <InlineCustomPanelHost
            message={m()}
            active={props.active}
            onSendPrompt={props.onSendPrompt}
            onOpenFile={(relPath) => {
              const full = props.cwd ? resolveWorkspaceFilePath(props.cwd, relPath) : relPath;
              openPath(full, relPath.split(/[\\/]/).pop() || relPath);
            }}
            onRunSkill={(slug, args) => props.onSendPrompt?.(args ? `/skill:${slug} ${args}` : `/skill:${slug}`, false)}
            onOpenExternalUrl={props.onOpenLink}
            onOpenInDock={(viewId) => openCustomViewInDock(workbenchWindowRegistry, viewId)}
          />

          <InlineMcpAppCard
            message={m()}
            client={props.client}
            cwd={props.cwd}
            sessionId={props.session}
            active={props.active}
          />

          <If when={computerUseAction() !== null}>
            <ComputerUseGuidanceBanner
              testID={`msg-computer-use-banner-${m().id}`}
              action={computerUseAction()!}
              onOpenSettings={props.onOpenComputerUseSettings}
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
        <View style={{ alignItems: "center", paddingVertical: SPACE.xs }}>
          <MetaTag>{m().content}</MetaTag>
        </View>
      </If>
    </View>
  );
}
