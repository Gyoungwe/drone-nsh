import { computed, Text, View } from "nsh";
import type { ContextRecallSummary, DroneClient, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { stripComputerUseBannerMarkers } from "./computer-use-banner-parser";
import { HorizonStreamBar } from "../../motion";
import { Fold, MetaTag } from "../../primitives";
import { formatDurationCompact } from "../../text";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { createProcessHeaderLayout, headerBadges, ProcessHeader } from "./ProcessHeader";
import { RecallDegradationNotice, resolveRecallDegradation } from "./RecallDegradation";
import { BadgeStrip, domainDisplayName, routeName } from "./RouteBadges";
import { sourceLabel, Sources } from "./Sources";
import {
  activeProcessStageKey,
  createElapsedTicker,
  formatRunningHeartbeat,
} from "./stage-heartbeat";
import { ct } from "./strings";
import { phase, traceSummary } from "./turn";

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

export interface MessageProcessCardProps {
  readonly messageId: string;
  readonly steps: readonly ProcessTraceStep[];
  readonly bot?: string;
  readonly childBot?: string;
  readonly session?: string;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly isRunning: boolean;
  readonly hasError: boolean;
  readonly composing: boolean;
  readonly open: boolean;
  readonly onToggle: (nextOpen: boolean) => void;
  readonly contextRecall?: ContextRecallSummary;
}

export function MessageProcessCard(props: MessageProcessCardProps) {
  const headerLayout = createProcessHeaderLayout();
  const items = computed(() => headerBadges(props.steps));
  const resolvedHeader = computed(() => headerLayout.resolve(props.bot, props.childBot, items()));
  const showFullBadges = computed(
    () => resolvedHeader().hiddenCount > 0 || resolvedHeader().hasTruncatedVisible,
  );
  const heartbeatActive = () => props.isRunning || props.composing;
  const elapsedSec = createElapsedTicker(
    heartbeatActive,
    () => activeProcessStageKey(props.steps, props.composing),
  );
  const summary = computed(() =>
    heartbeatActive()
      ? formatRunningHeartbeat(props.steps, props.composing, elapsedSec(), language() === "zh")
      : buildProcessSummary(props.steps, props.composing),
  );
  const triggerLabel = computed(() => {
    const route = routeName(props.bot, props.childBot, language() === "zh");
    return [route, summary()].filter(Boolean).join(" · ");
  });
  const recallDegradation = computed(() =>
    resolveRecallDegradation(props.steps, props.contextRecall, language() === "zh"),
  );
  return (
    <View
      testID={`msg-process-bar-${props.messageId}`}
      style={{
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: props.isRunning ? palette().borderStrong : palette().border,
        backgroundColor: props.isRunning ? palette().surfaceSubtle : palette().canvas,
        paddingHorizontal: 10,
        paddingVertical: 6,
        gap: 4,
      }}
    >
      <If when={props.isRunning}>
        <View style={{ paddingTop: 2 }}>
          <HorizonStreamBar active={true} height={2} />
        </View>
      </If>
      <Fold
        borderless={true}
        hideCaret={true}
        testID={`msg-process-fold-${props.messageId}`}
        triggerLabel={triggerLabel()}
        header={
          <ProcessHeader
            messageId={props.messageId}
            sessionId={props.session}
            bot={props.bot}
            child={props.childBot}
            open={props.open}
            running={props.isRunning}
            error={props.hasError}
            summary={summary()}
            items={items()}
            layout={headerLayout}
            degradedToLexical={recallDegradation().degradedToLexical}
          />
        }
        open={props.open}
        onToggle={props.onToggle}
      >
        <View testID={`msg-process-steps-${props.messageId}`} style={{ gap: 6, paddingBottom: 4 }}>
          <If when={recallDegradation().degradedToLexical}>
            <RecallDegradationNotice
              messageId={props.messageId}
              reason={recallDegradation().reason}
            />
          </If>
          <If when={showFullBadges() && items().length > 0}>
            <BadgeStrip items={items()} testID={`process-all-badges-${props.messageId}`} />
          </If>
          <Each of={props.steps} key={(step, idx) => step.id ?? `${step.kind}-${idx}`}>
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
                      marginTop: SPACE.smOptical,
                    }}
                  />
                  <MetaTag>{stepKindLabel(step().kind)}</MetaTag>
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <Text style={{ fontSize: 12, color: palette().ink }}>
                      {step().kind === "jev"
                        ? formatJevRouteSummary(step(), props.steps, language() === "zh")
                        : step().kind === "thinking"
                          ? stripInlineMarkdown(sourceLabel(step())) || ct("conv.procKindThinking")
                          : sourceLabel(step())}
                    </Text>
                    <Sources step={step()} session={props.session} client={props.client} cwd={props.cwd} />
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
                    <If when={step().kind === "tool" && Boolean(stripComputerUseBannerMarkers(step().detail ?? "", Boolean(step().computerUseAction)))}>
                      <View
                        style={{
                          backgroundColor: palette().surfaceSubtle,
                          borderRadius: RADIUS.tag,
                          paddingHorizontal: SPACE.smOptical,
                          paddingVertical: SPACE.xs,
                          marginTop: SPACE.xxs,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontFamily: "monospace",
                            color: palette().inkSubtle,
                          }}
                        >
                          {stripComputerUseBannerMarkers(step().detail ?? "", Boolean(step().computerUseAction))}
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
  );
}
