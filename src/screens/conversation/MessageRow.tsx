import { formatClock, formatDurationCompact } from "../../text";
import { BotAvatar } from "../home/BotSelect";
import { MessageAction } from "./MessageAction";
import { MessageProcessCard } from "./MessageProcessCard";
import { receiptLabel } from "./turn";
import { Clipboard, signal, Text, View } from "nsh";
import { Button, TextView } from "nsh/base";
import type {
  ChatMessage,
  SubagentHandoffSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { MetaTag } from "../../primitives";
import {
  assistantTheme,
  createEditorialMarkdownStyles,
  type InsectId,
  palette,
  RADIUS,
  TYPOGRAPHY,
} from "../../theme";
import { parseUserMessageAttachments } from "./attachment-format";
import {
  DeliveryArtifactCard,
  type DeliveryArtifactItem,
  type DeliveryOpenMode,
  extractDeliveryArtifacts,
} from "./DeliveryArtifactCard";
import { isImageAttachment, openLocalAttachment } from "./files";
import {
  INLINE_ENTITY_EXTENSIONS,
  type InlineEntityRef,
  renderInlineEntityCustomNode,
} from "./InlineEntityChips";
import { StageProgressCard } from "./StageProgressCard";
import { ct } from "./strings";

export { formatJevRouteSummary } from "./MessageProcessCard";

export interface MessageRowProps {
  readonly session?: string;
  readonly client?: import("../../client").DroneClient;
  readonly cwd?:string;
  /** Reactive getter for recycled `<List>` cells. */
  readonly message: () => ChatMessage;
  /** Currently streaming assistant message id, if any. */
  readonly streamingMessageId?: () => string | null;
  /** Recently copied message id for brief confirmation feedback. */
  readonly copiedMessageId?: () => string | null;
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

function resolveInsect(botId?: InsectId) {
  return assistantTheme(botId ?? "bee");
}

/**
 * Recycled-cell-safe message row for `<List>`:
 * - User: quiet paper-ink bubble (`RADIUS.overlay` = 10px) with Copy & Resend actions.
 * - Assistant: zero-box editorial typography with assistant header, merged 1-line process bar
 *   (`Fold` auto-collapsed on completion), native `<TextView>` (Markdown + RaTeX + Tree-sitter),
 *   compact sub-bot handoff card, and quiet 1-line turn-end metadata footer.
 * - System: quiet hairline metadata notice.
 */
export function MessageRow(props: MessageRowProps) {
  // Per-message manual expand/collapse override (safe across recycled <List> cells)
  const processManualMap = signal<Record<string, boolean>>({});

  const m = () => props.message();
  const isUser = () => m().role === "user";
  const userParsed = () => parseUserMessageAttachments(m().content);
  const isAssistant = () => m().role === "assistant";
  const isStreaming = () =>
    isAssistant() && props.streamingMessageId?.() === m().id;
  const isCopied = () => props.copiedMessageId?.() === m().id;

  const processSteps = () => m().processSteps ?? [];
  const hasProcessSteps = () => processSteps().length > 0;
  const hasContent = () => m().content.trim().length > 0;
  const hasRunningStep = () => processSteps().some((s) => s.status === "running");
  const isProcessRunning = () => hasRunningStep() || (isStreaming() && !hasContent());
  const hasProcessError = () => processSteps().some((s) => s.status === "error");

  const isProcessOpen = () => {
    const manual = processManualMap()[m().id];
    if (manual !== undefined) return manual;
    return hasProcessError() || isProcessRunning();
  };

  const handleToggleProcess = (nextOpen: boolean) => {
    processManualMap.set({
      ...processManualMap(),
      [m().id]: nextOpen,
    });
  };

  const handleCopy = () => {
    const current = m();
    void Clipboard.writeText(current.content).then((result) => {
      if (result === "written") props.onCopy?.(current);
    }).catch(() => {});
  };

  const handleResend = () => {
    props.onResend?.(m());
  };

  const handleFork = () => {
    props.onForkMessage?.(m());
  };

  const authorName = () => {
    const insect = resolveInsect(m().botId ?? props.defaultBot);
    return language() === "en" ? insect.labelEn : insect.labelZh;
  };

  const turnMetaRight = (): string => {
    const cur = m();
    const parts: string[] = [];
    const dur = formatDurationCompact(cur.durationMs);
    if (dur) parts.push(dur);
    if (cur.tokens && cur.tokens > 0) {
      parts.push(`${cur.tokens.toLocaleString("en-US")} ${ct("conv.tokens")}`);
    }
    if (cur.costUsd !== undefined && cur.costUsd > 0) {
      parts.push(`$${cur.costUsd.toFixed(4)}`);
    }
    return parts.join(" · ");
  };

  const handoff = () => m().subagentHandoff ?? null;
  const completedHandoff = () => {
    const h = handoff();
    if (!h || h.status === "running" || h.status === "blocked") return null;
    return h;
  };
  const deliverables = () => (isAssistant() ? extractDeliveryArtifacts(m(), props.cwd) : []);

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
    if (props.onOpenAttachment) {
      props.onOpenAttachment({ path: artifact.resolvedPath, name: artifact.name });
    } else {
      void openLocalAttachment(artifact.resolvedPath);
    }
  };

  return (
    <View
      testID={`msg-row-${m().id}`}
      style={{
        width: "100%",
        paddingVertical: 10,
      }}
    >
      <If when={isUser()}>
        <View
          style={{
            alignItems: "flex-end",
            gap: 6,
          }}
        >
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
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: palette().inkMuted,
                }}
              >
                {ct("conv.you")}
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {formatClock(m().createdAt)}
              </Text>
            </View>
            <If when={userParsed().text.length > 0}>
              <Text
                style={{
                  fontSize: 14.5,
                  lineHeight: 24,
                  color: palette().ink,
                }}
              >
                {userParsed().text}
              </Text>
            </If>
            <If when={userParsed().attachments.length > 0}>
              <View
                testID={`msg-attachments-${m().id}`}
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Each of={userParsed().attachments} key={(att) => att.path}>
                  {(att, idx) => (
                    <Button
                      testID={`msg-attachment-${m().id}-${idx()}`}
                      onPress={() => {
                        if (props.onOpenAttachment) {
                          props.onOpenAttachment({ path: att().path, name: att().name });
                        } else {
                          void openLocalAttachment(att().path);
                        }
                      }}
                      style={{
                        height: 24,
                        paddingHorizontal: 8,
                        borderRadius: RADIUS.pill,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().infoSurface,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: palette().info }}>
                        {isImageAttachment({ kind: "file", name: att().name, path: att().path }) ? "◫" : "▫"}
                      </Text>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "500",
                          color: palette().info,
                          textDecorationLine: "underline",
                        }}
                      >
                        {att().displayName}
                      </Text>
                    </Button>
                  )}
                </Each>
              </View>
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <MessageAction action="copy" messageId={m().id} copied={isCopied()} onPress={handleCopy} />
            <If when={Boolean(props.onResend)}>
              <MessageAction action="resend" messageId={m().id} onPress={handleResend} />
            </If>
          </View>
        </View>
      </If>

      <If when={isAssistant()}>
        <View
          style={{
            width: "100%",
            gap: 8,
            paddingBottom: 10,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <If when={!!m().content.trim() || !handoff()}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 7,
            }}
          >
            <BotAvatar id={m().botId ?? props.defaultBot} />
            <Text
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: palette().ink,
              }}
            >
              {authorName()}
            </Text>
            <Text
              style={{
                fontSize: 11,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {formatClock(m().createdAt)}
            </Text>
          </View>

          </If>
          {/* Merged 1-line Process Trace Bar (expand errors, summarize active and completed work) */}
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
            />
          </If>

          {/* Fallback turn stage indicator when processSteps is not populated */}
          <If when={!hasProcessSteps() && Boolean(m().stage)}>
            <StageProgressCard
              compact={true}
              stage={m().stage ?? { phase: "done", label: "" }}
            />
          </If>

          {/* Native Markdown + RaTeX math + Tree-sitter highlighted code + Inline Entity Chips */}
          <TextView
            markdown={m().content}
            selectable={true}
            options={{
              math: true,
              alerts: true,
              links: true,
              streaming: isStreaming(),
            }}
            extensions={INLINE_ENTITY_EXTENSIONS}
            renderCustom={(node) =>
              renderInlineEntityCustomNode(node, {
                client: props.client,
                cwd: props.cwd,
                onOpenEntity: handleOpenInlineEntity,
              })
            }
            codeBlockActions={[{ id: "copy" }]}
            streamingCaret={
              isStreaming() ? (
                <View
                  style={{
                    width: 2,
                    height: 14,
                    backgroundColor: palette().stream.mid,
                    borderRadius: RADIUS.none,
                  }}
                />
              ) : undefined
            }
            onLinkPress={(e) => props.onOpenLink?.(e.url)}
            styles={createEditorialMarkdownStyles(palette())}
          />

          {/* ClawsGO-style horizontal serif deliverable cards */}
          <DeliveryArtifactCard
            messageId={m().id}
            artifacts={deliverables()}
            onOpenArtifact={handleOpenDeliverable}
          />

          {/* Minimal 1-line Sub-Bot Receipt Row (completed/failed only; active bots live in bottom pill) */}
          <If when={completedHandoff() !== null}>
            <Button
              testID={`msg-subagent-card-${m().id}`}
              onPress={() => {
                const h = completedHandoff();
                if (h) props.onOpenSubagent?.(h);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                paddingVertical: 6, paddingLeft: 2, paddingRight: 12,
              }}
            >
              <View
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <BotAvatar id={handoff()?.botId} />
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: RADIUS.pill,
                      marginLeft: -5,
                      marginTop: 12,
                      borderWidth: 1.5,
                      borderColor: palette().canvas,
                      backgroundColor:
                        handoff()?.status === "failed"
                          ? palette().destructive
                          : handoff()?.status === "blocked"
                            ? palette().warn
                            : palette().ok,
                    }}
                  />
                </View>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "600",
                    color: palette().ink,
                    flexShrink: 0,
                  }}
                >
                  {language() === "en"
                    ? resolveInsect(handoff()?.botId).labelEn
                    : resolveInsect(handoff()?.botId).labelZh}
                </Text>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 13,
                    color: palette().inkMuted,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {handoff()?.task || handoff()?.title || handoff()?.summary || (language() === "zh" ? "子任务" : "Subtask")}
                </Text>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
                <If when={handoff()?.status === "completed" || handoff()?.status === "failed"}>
                  <Text testID={"receipt-" + m().id} style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {receiptLabel(handoff())}
                  </Text>
                </If>
                <Text style={{ fontSize: 15, color: palette().inkSubtle }}>{"›"}</Text>
              </View>
            </Button>
          </If>

          <If when={Boolean(m().content.trim())}>
          <View
            testID={`msg-meta-${m().id}`}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              paddingTop: 2, paddingRight: 14,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <MessageAction action="copy" messageId={m().id} copied={isCopied()} onPress={handleCopy} />
              <MessageAction action="fork" messageId={m().id} onPress={handleFork} />
            </View>

            <If when={turnMetaRight().length > 0}>
              <Text
                testID={`msg-meta-stats-${m().id}`}
                style={{
                  fontSize: 11,
                  fontFamily: "monospace",
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {turnMetaRight()}
              </Text>
            </If>
          </View>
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
