import { formatClock, formatDurationCompact } from "../../text";
import { handoffStatusLabel, handoffStatusTone } from "./handoff";
import { BotAvatar } from "../home/BotSelect";
import { MessageAction } from "./MessageAction";
import { sourceLabel, Sources } from "./Sources";
import { domainDisplayName, RouteBadges } from "./RouteBadges";
import { phase, traceSummary, recentSteps, receiptLabel } from "./turn";
import { Clipboard, signal, Text, View } from "nsh";
import { Button, TextView } from "nsh/base";
import type {
  ChatMessage,
  ProcessTraceStep,
  SubagentHandoffSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { Fold, MetaTag, StatusChip } from "../../primitives";
import {
  assistantTheme,
  createEditorialMarkdownStyles,
  type InsectId,
  palette,
  RADIUS,
  TYPOGRAPHY,
} from "../../theme";
import { parseUserMessageAttachments } from "./attachment-format";
import { isImageAttachment, openLocalAttachment } from "./files";
import { StageProgressCard } from "./StageProgressCard";
import { ct } from "./strings";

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

function stepKindLabel(kind: ProcessTraceStep["kind"]): string {
  switch (kind) {
    case "jev":
      return ct("conv.procKindJev");
    case "thinking":
      return ct("conv.procKindThinking");
    case "tool":
      return ct("conv.procKindTool");
    case "memory":
      return ct("conv.procKindMemory");
    case "knowledge":
      return ct("conv.procKindKnowledge");
  }
}

function stepStatusColor(status: ProcessTraceStep["status"]): string {
  switch (status) {
    case "running":
      return palette().warn;
    case "error":
      return palette().destructive;
    default:
      return palette().ok;
  }
}

const GENERIC_JEV_LABELS = new Set(["任务分配", "路由", "task assignment", "route"]);

/**
 * Format a human-readable routing summary for `kind === "jev"` process trace steps
 * using only real fields present on the step & sibling steps (never fabricating numbers).
 */
export function formatJevRouteSummary(
  step: ProcessTraceStep,
  allSteps: readonly ProcessTraceStep[],
  zh = language() === "zh",
): string {
  const domainNames = (step.domains ?? [])
    .map((id) => domainDisplayName(id, zh))
    .filter((name): name is string => Boolean(name));

  const detail = step.detail?.trim() ?? "";
  let routerSource: string | null = null;
  if (/\blaya\b|\blocal\b|本地快脑/i.test(detail)) {
    routerSource = zh ? "Laya 快脑" : "Laya fast-brain";
  } else if (/\brule\b|\bfallback\b|\bheuristic\b|规则兜底/i.test(detail)) {
    routerSource = zh ? "规则兜底" : "rule fallback";
  } else if (/\bfast[-_\s]?brain\b|快脑/i.test(detail)) {
    routerSource = zh ? "快脑" : "fast-brain";
  }

  const durText =
    typeof step.durationMs === "number" && Number.isFinite(step.durationMs) && step.durationMs > 0
      ? step.durationMs < 1000
        ? `${Math.round(step.durationMs)}ms`
        : (formatDurationCompact(step.durationMs) ?? `${Math.round(step.durationMs)}ms`)
      : null;

  const metaParts = [routerSource, durText].filter((part): part is string => Boolean(part));
  const metaSuffix = metaParts.length > 0
    ? zh
      ? `（${metaParts.join(" · ")}）`
      : ` (${metaParts.join(" · ")})`
    : "";

  const hasKnowledge = allSteps.some((s) => s.kind === "knowledge");
  const hasMemory = allSteps.some((s) => s.kind === "memory");
  const recallNote =
    hasKnowledge && hasMemory
      ? zh
        ? "触发知识库与记忆召回"
        : "Knowledge & memory recall triggered"
      : hasKnowledge
        ? zh
          ? "触发知识库召回"
          : "Knowledge recall triggered"
        : hasMemory
          ? zh
            ? "触发记忆召回"
            : "Memory recall triggered"
          : null;

  if (domainNames.length > 0) {
    const main = zh
      ? `命中「${domainNames.join("、")}」域${metaSuffix}${metaSuffix ? "· " : " · "}已按需解锁${domainNames.length === 1 ? domainNames[0] : "对应"}工具`
      : `Matched ${domainNames.join(", ")} domain${metaSuffix} · Unlocked tools on demand`;
    return recallNote ? `${main} · ${recallNote}` : main;
  }

  const rawLabel = step.label?.trim() ?? "";
  const strippedLabel = rawLabel
    .replace(/^(?:任务分配|路由|task assignment|route)\s*[：:]\s*/i, "")
    .trim();
  if (strippedLabel && !GENERIC_JEV_LABELS.has(strippedLabel.toLowerCase())) {
    const main = `${strippedLabel}${metaSuffix}`;
    return recallNote ? `${main} · ${recallNote}` : main;
  }

  if (step.status === "running") {
    return zh ? "正在分析任务意图与能力域…" : "Analyzing task intent and domains…";
  }

  const fallback = `${zh ? "已完成任务路由" : "Task routing completed"}${metaSuffix}`;
  return recallNote ? `${fallback} · ${recallNote}` : fallback;
}

function buildProcessSummary(steps: readonly ProcessTraceStep[], composing = false): string {
  if (composing && phase(steps) === "done") {
    return ct("conv.procComposing");
  }
  if (phase(steps) !== "done" || steps.some((s) => (s.sourceCount ?? 0) > 0)) {
    return traceSummary(steps, language() === "zh");
  }
  const parts: string[] = [];
  const hasJev = steps.some((s) => s.kind === "jev");
  const thinkingSteps = steps.filter((s) => s.kind === "thinking");
  const memoryCount = steps.filter((s) => s.kind === "memory").length;
  const knowledgeCount = steps.filter((s) => s.kind === "knowledge").length;
  const toolCount = steps.filter((s) => s.kind === "tool" && !s.capability).length;

  if (hasJev) {
    parts.push(ct("conv.procJev"));
  }
  if (thinkingSteps.length > 0) {
    const thinkMs = thinkingSteps.reduce((acc, s) => acc + (s.durationMs ?? 0), 0);
    const dur = thinkMs > 0 ? formatDurationCompact(thinkMs) : null;
    parts.push(dur ? ct("conv.procThinking", { duration: dur }) : ct("conv.procThinkingPlain"));
  }
  if (memoryCount > 0 && knowledgeCount > 0) {
    parts.push(ct("conv.procRecall", { count: memoryCount + knowledgeCount }));
  } else if (knowledgeCount > 0) {
    parts.push(ct("conv.procKnowledge", { count: knowledgeCount }));
  } else if (memoryCount > 0) {
    parts.push(ct("conv.procMemory", { count: memoryCount }));
  }
  if (toolCount > 0) {
    parts.push(ct("conv.procTools", { count: toolCount }));
  }
  if (parts.length === 0 && steps[0]) {
    parts.push(steps[0].label);
  }
  return parts.join(" · ");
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
                  fontSize: 14,
                  lineHeight: 22,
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
            <View
              testID={`msg-process-bar-${m().id}`}
              style={{
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: isProcessRunning() ? palette().borderStrong : palette().border,
                backgroundColor: isProcessRunning() ? palette().surfaceSubtle : palette().canvas,
                paddingHorizontal: 10,
                paddingVertical: 6,
                gap: 4,
              }}
            >
              <If when={isProcessRunning()}>
                <View style={{ paddingTop: 2 }}>
                  <HorizonStreamBar active={true} height={2} />
                </View>
              </If>
              <Fold
                borderless={true}
                testID={`msg-process-fold-${m().id}`}
                leading={<RouteBadges steps={processSteps()} bot={m().botId ?? props.defaultBot} child={handoff()?.botId} />}
                summary={buildProcessSummary(processSteps(), isStreaming() && !hasContent())}
                open={isProcessOpen()}
                onToggle={handleToggleProcess}
                trailing={
                  <StatusChip
                    tone={
                      isProcessRunning()
                        ? "working"
                        : hasProcessError()
                          ? "err"
                          : "ok"
                    }
                  >
                    {isProcessRunning()
                      ? ct("conv.procRunning")
                      : hasProcessError()
                        ? ct("conv.procError")
                        : ct("conv.procDone")}
                  </StatusChip>
                }
              >
                <View testID={`msg-process-steps-${m().id}`} style={{ gap: 6, paddingBottom: 4 }}>
                  <Each of={processSteps()} key={(step, idx) => step.id ?? `${step.kind}-${idx}`}>
                    {(step) => (
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            alignItems: "flex-start",
                            gap: 6,
                            minWidth: 0,
                          }}
                        >
                          <View
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: RADIUS.pill,
                              backgroundColor: stepStatusColor(step().status),
                              marginTop: 5,
                            }}
                          />
                          <MetaTag>{stepKindLabel(step().kind)}</MetaTag>
                          <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                            <Text style={{ fontSize: 12, color: palette().ink }}>
                              {step().kind === "jev"
                                ? formatJevRouteSummary(step(), processSteps(), language() === "zh")
                                : sourceLabel(step())}
                            </Text>
                            <Sources step={step()} session={props.session} client={props.client} cwd={props.cwd}/>
                            <If when={step().kind === "thinking" && Boolean(step().detail)}>
                              <View
                                style={{
                                  borderLeftWidth: 2,
                                  borderLeftColor: palette().border,
                                  paddingLeft: 8,
                                  marginTop: 2,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 12,
                                    lineHeight: 18,
                                    color: palette().inkMuted,
                                  }}
                                >
                                  {step().detail ?? ""}
                                </Text>
                              </View>
                            </If>
                            <If when={step().kind === "tool" && Boolean(step().detail)}>
                              <View
                                style={{
                                  backgroundColor: palette().surfaceSubtle,
                                  borderRadius: RADIUS.tag,
                                  paddingHorizontal: 6,
                                  paddingVertical: 3,
                                  marginTop: 2,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontFamily: "monospace",
                                    color: palette().inkSubtle,
                                  }}
                                >
                                  {step().detail ?? ""}
                                </Text>
                              </View>
                            </If>
                            <If
                              when={
                                step().kind !== "jev" &&
                                step().kind !== "thinking" &&
                                step().kind !== "tool" &&
                                Boolean(step().detail)
                              }
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontFamily: "monospace",
                                  color: palette().inkSubtle,
                                }}
                              >
                                {step().detail ?? ""}
                              </Text>
                            </If>
                          </View>
                        </View>
                        <If when={formatDurationCompact(step().durationMs) !== null}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontFamily: "monospace",
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {formatDurationCompact(step().durationMs) ?? ""}
                          </Text>
                        </If>
                      </View>
                    )}
                  </Each>
                </View>
              </Fold>
            </View>
          </If>

          {/* Fallback turn stage indicator when processSteps is not populated */}
          <If when={!hasProcessSteps() && Boolean(m().stage)}>
            <StageProgressCard
              compact={true}
              stage={m().stage ?? { phase: "done", label: "" }}
            />
          </If>

          {/* Native Markdown + RaTeX math + Tree-sitter highlighted code */}
          <TextView
            markdown={m().content}
            selectable={true}
            options={{
              math: true,
              alerts: true,
              links: true,
              streaming: isStreaming(),
            }}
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
                paddingVertical: 6,
                paddingHorizontal: 2,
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
              paddingTop: 2,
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
