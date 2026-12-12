import { Sources } from "./Sources";
import { phase, traceSummary, recentSteps } from "./turn";
import { Clipboard, signal, Text, View } from "nsh";
import { Button, TextView } from "nsh/base";
import type {
  ChatMessage,
  ProcessTraceStep,
  SubagentHandoffSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { Fold, MetaTag, StatusChip, type StatusTone, V2Button } from "../../primitives";
import { assistantTheme, type InsectId, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { StageProgressCard } from "./StageProgressCard";
import { ct } from "./strings";

export interface MessageRowProps {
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
  readonly onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
  readonly onOpenLink?: (url: string) => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatDurationCompact(ms?: number): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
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

function buildProcessSummary(steps: readonly ProcessTraceStep[]): string {
  if(phase(steps)!=="done" || steps.some(s=>s.sourceCount)) return traceSummary(steps,language()==="zh");
  const parts: string[] = [];
  const hasJev = steps.some((s) => s.kind === "jev");
  const thinkingSteps = steps.filter((s) => s.kind === "thinking");
  const memoryCount = steps.filter((s) => s.kind === "memory").length;
  const knowledgeCount = steps.filter((s) => s.kind === "knowledge").length;
  const toolCount = steps.filter((s) => s.kind === "tool").length;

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

function handoffStatusTone(status: SubagentHandoffSnapshot["status"]): StatusTone {
  switch (status) {
    case "running":
      return "working";
    case "completed":
      return "ok";
    case "blocked":
      return "warn";
    case "failed":
      return "err";
  }
}

function handoffStatusLabel(status: SubagentHandoffSnapshot["status"]): string {
  switch (status) {
    case "running":
      return ct("conv.subagentStatusRunning");
    case "completed":
      return ct("conv.subagentStatusCompleted");
    case "blocked":
      return ct("conv.subagentStatusBlocked");
    case "failed":
      return ct("conv.subagentStatusFailed");
  }
}

/**
 * Recycled-cell-safe message row for `<List>`:
 * - User: quiet paper-ink bubble (`RADIUS.overlay` = 10px) with Copy & Resend actions.
 * - Assistant: zero-box editorial typography with 5-insect dot header, merged 1-line process bar
 *   (`Fold` auto-collapsed on completion), native `<TextView>` (Markdown + RaTeX + Tree-sitter),
 *   compact sub-bot handoff card, and quiet 1-line turn-end metadata footer.
 * - System: quiet hairline metadata notice.
 */
export function MessageRow(props: MessageRowProps) {
  // Per-message manual expand/collapse override (safe across recycled <List> cells)
  const processManualMap = signal<Record<string, boolean>>({});

  const m = () => props.message();
  const isUser = () => m().role === "user";
  const isAssistant = () => m().role === "assistant";
  const isStreaming = () =>
    isAssistant() && props.streamingMessageId?.() === m().id;
  const isCopied = () => props.copiedMessageId?.() === m().id;

  const processSteps = () => m().processSteps ?? [];
  const hasProcessSteps = () => processSteps().length > 0;
  const isProcessRunning = () => processSteps().some((s) => s.status === "running");
  const hasProcessError = () => processSteps().some((s) => s.status === "error");

  const isProcessOpen = () => {
    const manual = processManualMap()[m().id+phase(processSteps())];
    if (manual !== undefined) return manual;
    return hasProcessError();
  };

  const handleToggleProcess = (nextOpen: boolean) => {
    processManualMap.set({
      ...processManualMap(),
      [m().id+phase(processSteps())]: nextOpen,
    });
  };

  const handleCopy = () => {
    const current = m();
    void Clipboard.writeText(current.content).catch(() => {});
    props.onCopy?.(current);
  };

  const handleResend = () => {
    props.onResend?.(m());
  };

  const handleFork = () => {
    props.onForkMessage?.(m());
  };

  const authorName = () => {
    const insect = resolveInsect(m().botId);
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
            <Text
              style={{
                fontSize: 14,
                lineHeight: 22,
                color: palette().ink,
              }}
            >
              {m().content}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <V2Button
              variant="ghost"
              size="xs"
              testID={`msg-copy-${m().id}`}
              onPress={handleCopy}
            >
              {isCopied() ? ct("conv.copied") : ct("conv.copy")}
            </V2Button>
            <If when={Boolean(props.onResend)}>
              <V2Button
                variant="ghost"
                size="xs"
                testID={`msg-resend-${m().id}`}
                onPress={handleResend}
              >
                {ct("conv.resend")}
              </V2Button>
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
          {/* Editorial author header with 5-insect squadron dot */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 7,
            }}
          >
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: RADIUS.pill,
                backgroundColor: resolveInsect(m().botId).fill,
                borderWidth: 1.5,
                borderColor: resolveInsect(m().botId).stroke,
              }}
            />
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
                paddingVertical: 2,
                gap: 4,
              }}
            >
              <If when={isProcessRunning()}>
                <View style={{ paddingTop: 4 }}>
                  <HorizonStreamBar active={true} height={2} />
                </View>
              </If>
              <Fold
                testID={`msg-process-fold-${m().id}`}
                summary={buildProcessSummary(processSteps())}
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
                              {step().kind === "jev" ? ct("conv.procJev") : step().label}
                            </Text>
                            <Sources step={step()} client={props.client} cwd={props.cwd}/>
                            <If when={step().kind !== "jev" && Boolean(step().detail)}>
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
                    borderRadius: 1,
                  }}
                />
              ) : undefined
            }
            onLinkPress={(e) => props.onOpenLink?.(e.url)}
            styles={{
              paragraph: { color: palette().ink },
            }}
          />

          {/* Compact Sub-Bot Handoff Card (clicks into coplanar SubagentChildView) */}
          <If when={handoff() !== null}>
            <Button
              testID={`msg-subagent-card-${m().id}`}
              onPress={() => {
                const h = handoff();
                if (h) props.onOpenSubagent?.(h);
              }}
              style={{
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                paddingHorizontal: 12,
                paddingVertical: 10,
                gap: 6,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    minWidth: 0,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: RADIUS.pill,
                      backgroundColor: resolveInsect(handoff()?.botId).fill,
                      borderWidth: 1.5,
                      borderColor: resolveInsect(handoff()?.botId).stroke,
                    }}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: palette().ink,
                    }}
                  >
                    {language() === "en"
                      ? resolveInsect(handoff()?.botId).labelEn
                      : resolveInsect(handoff()?.botId).labelZh}
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color: palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {handoff()?.title ?? ""}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <StatusChip tone={handoffStatusTone(handoff()?.status ?? "completed")}>
                    {handoffStatusLabel(handoff()?.status ?? "completed")}
                  </StatusChip>
                  <Text
                    style={{
                      fontSize: 11,
                      fontFamily: "monospace",
                      color: palette().inkSubtle,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {[
                      ct("conv.subagentSteps", { count: handoff()?.stepCount ?? 0 }),
                      formatDurationCompact(handoff()?.durationMs),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
              </View>

              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 18,
                  color: palette().inkMuted,
                  numberOfLines: 2,
                  textOverflow: "ellipsis",
                }}
              >
                {handoff()?.summary ?? ""}
              </Text>

              <Each of={recentSteps(handoff())} key={(line,i)=>String(i)}>
                {line=><Text style={{fontSize:12,color:palette().inkMuted,numberOfLines:1}}>{line()}</Text>}
              </Each>
              <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                <Text style={{ fontSize: 11, fontWeight: "500", color: palette().ink }}>
                  {ct("conv.subagentOpen")}
                </Text>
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
              <V2Button
                variant="ghost"
                size="xs"
                testID={`msg-copy-${m().id}`}
                onPress={handleCopy}
              >
                {isCopied() ? ct("conv.copied") : ct("conv.copy")}
              </V2Button>
              <V2Button
                variant="ghost"
                size="xs"
                testID={`msg-fork-${m().id}`}
                onPress={handleFork}
              >
                {ct("conv.fork")}
              </V2Button>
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
