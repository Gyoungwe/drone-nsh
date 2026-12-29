import { computed, Scroll, Text, View } from "nsh";
import type { ContextRecallSummary, DroneClient, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { PressableRow } from "../../primitives";
import { formatDurationCompact } from "../../text";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { stripComputerUseBannerMarkers } from "./computer-use-banner-parser";
import {
  buildProcessSummary,
  extractThinkingTailPreview,
  formatThinkingStepTitle,
  resolveProcessDotTone,
  resolveUnifiedTimerKey,
} from "./process-stream-model";
import { createProcessHeaderLayout, headerBadges, ProcessHeader } from "./ProcessHeader";
import { RecallDegradationNotice, resolveRecallDegradation } from "./RecallDegradation";
import { BadgeStrip, domainDisplayName, routeName } from "./RouteBadges";
import { sourceLabel, Sources } from "./Sources";
import { createElapsedTicker, formatRunningHeartbeat } from "./stage-heartbeat";
import { ct } from "./strings";

const GENERIC_JEV_LABELS = new Set(["任务分配", "路由", "task assignment", "route"]);
const THINKING_SCROLL_MAX_HEIGHT = 240;
const THINKING_FADE_THRESHOLD = 220;

function stepDotColor(step: ProcessTraceStep): string {
  if (step.status === "error") return palette().destructive;
  if (step.status === "running") return step.kind === "thinking" ? palette().warn : palette().accent;
  return palette().ok;
}

/** Format a human-readable routing summary for `kind === "jev"` steps from real step fields. */
export function formatJevRouteSummary(
  step: ProcessTraceStep,
  allSteps: readonly ProcessTraceStep[],
  zh = language() === "zh",
): string {
  const domainNames = (step.domains ?? [])
    .map((id) => domainDisplayName(id, zh))
    .filter((name): name is string => Boolean(name));

  const detail = step.detail?.trim() ?? "";
  const routerSource = /\blaya\b|\blocal\b|本地快脑/i.test(detail)
    ? (zh ? "Laya 快脑" : "Laya fast-brain")
    : /\brule\b|\bfallback\b|\bheuristic\b|规则兜底/i.test(detail)
      ? (zh ? "规则兜底" : "rule fallback")
      : /\bfast[-_\s]?brain\b|快脑/i.test(detail)
        ? (zh ? "快脑" : "fast-brain")
        : null;

  const durText =
    typeof step.durationMs === "number" && Number.isFinite(step.durationMs) && step.durationMs > 0
      ? step.durationMs < 1000
        ? `${Math.round(step.durationMs)}ms`
        : (formatDurationCompact(step.durationMs) ?? `${Math.round(step.durationMs)}ms`)
      : null;

  const metaParts = [routerSource, durText].filter((part): part is string => Boolean(part));
  const metaSuffix = metaParts.length > 0
    ? zh ? `（${metaParts.join(" · ")}）` : ` (${metaParts.join(" · ")})`
    : "";

  const hasKnowledge = allSteps.some((s) => s.kind === "knowledge");
  const hasMemory = allSteps.some((s) => s.kind === "memory");
  const recallNote = hasKnowledge && hasMemory
    ? (zh ? "触发知识库与记忆召回" : "Knowledge & memory recall triggered")
    : hasKnowledge
      ? (zh ? "触发知识库召回" : "Knowledge recall triggered")
      : hasMemory
        ? (zh ? "触发记忆召回" : "Memory recall triggered")
        : null;

  if (domainNames.length > 0) {
    const main = zh
      ? `命中「${domainNames.join("、")}」域${metaSuffix}${metaSuffix ? "· " : " · "}已按需解锁${domainNames.length === 1 ? domainNames[0] : "对应"}工具`
      : `Matched ${domainNames.join(", ")} domain${metaSuffix} · Unlocked tools on demand`;
    return recallNote ? `${main} · ${recallNote}` : main;
  }

  const strippedLabel = (step.label?.trim() ?? "")
    .replace(/^(?:任务分配|路由|task assignment|route)\s*[：:]\s*/i, "")
    .trim();
  if (strippedLabel && !GENERIC_JEV_LABELS.has(strippedLabel.toLowerCase())) {
    return recallNote ? `${strippedLabel}${metaSuffix} · ${recallNote}` : `${strippedLabel}${metaSuffix}`;
  }
  if (step.status === "running") {
    return zh ? "正在分析任务意图与能力域…" : "Analyzing task intent and domains…";
  }
  const fallback = `${zh ? "已完成任务路由" : "Task routing completed"}${metaSuffix}`;
  return recallNote ? `${fallback} · ${recallNote}` : fallback;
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
  readonly turnTimerKey?: string;
}

/**
 * Quiet Monochrome frameless single-track thinking & process rail:
 * - State 1 (running, collapsed): 1-line status header + 1.5px left rail with 1–2 line live thinking preview + 2px `HorizonStreamBar`.
 * - State 2 (expanded): unified 1.5px left rail timeline (thinking scrollable up to 240px with bottom fade, tool & route rows).
 * - State 3 (completed, collapsed): frameless 1-line minimal summary (`minHeight: 28`, warm hover capsule).
 */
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
    () => resolveUnifiedTimerKey(props.turnTimerKey, props.steps, props.composing),
  );
  const summary = computed(() =>
    heartbeatActive()
      ? formatRunningHeartbeat(props.steps, props.composing, elapsedSec(), language() === "zh")
      : buildProcessSummary(props.steps, props.composing, language() === "zh"),
  );
  const triggerLabel = computed(() =>
    [routeName(props.bot, props.childBot, language() === "zh"), summary()].filter(Boolean).join(" · ") ||
    ct("conv.procKindThinking"),
  );
  const thinkingPreview = computed(() =>
    props.isRunning && !props.open ? extractThinkingTailPreview(props.steps) : null,
  );
  const dotTone = computed(() => resolveProcessDotTone(props.steps, props.isRunning, props.hasError));
  const recallDegradation = computed(() =>
    resolveRecallDegradation(props.steps, props.contextRecall, language() === "zh"),
  );
  const railStyle = () => ({
    borderLeftWidth: 1.5,
    borderLeftColor: palette().border,
    marginLeft: SPACE.xs,
    paddingLeft: SPACE.mdOptical,
    gap: SPACE.smOptical,
  });

  return (
    <View testID={`msg-process-bar-${props.messageId}`} style={{ width: "100%", gap: SPACE.xs }}>
      <PressableRow
        testID={`msg-process-fold-${props.messageId}`}
        accessibilityLabel={triggerLabel()}
        accessibilityState={{ expanded: props.open }}
        radius={RADIUS.tag}
        disablePressOffset={true}
        hoverBackground={palette().surfaceHover}
        onPress={() => props.onToggle(!props.open)}
        style={{ width: "100%", minHeight: CONTROL_HEIGHT.xs, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs, justifyContent: "center" }}
      >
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
          quietRail={true}
          dotTone={dotTone()}
        />
      </PressableRow>

      <If when={props.isRunning && !props.open}>
        <View testID={`msg-process-rail-${props.messageId}`} style={{ ...railStyle(), gap: SPACE.xs, paddingBottom: SPACE.xxs }}>
          <If when={Boolean(thinkingPreview())}>
            <Text
              testID={`msg-thinking-preview-${props.messageId}`}
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}
            >
              {thinkingPreview() ?? ""}
            </Text>
          </If>
          <HorizonStreamBar testID={`msg-process-stream-bar-${props.messageId}`} active={true} height={2} />
        </View>
      </If>

      <If when={props.open}>
        <View testID={`msg-process-steps-${props.messageId}`} style={{ ...railStyle(), paddingVertical: SPACE.xs }}>
          <If when={recallDegradation().degradedToLexical}>
            <RecallDegradationNotice messageId={props.messageId} reason={recallDegradation().reason} />
          </If>
          <If when={showFullBadges() && items().length > 0}>
            <BadgeStrip items={items()} testID={`process-all-badges-${props.messageId}`} />
          </If>
          <Each of={props.steps} key={(step, idx) => step.id ?? `${step.kind}-${idx}`}>
            {(step) => {
              const thinkingTitle = () => (step().kind === "thinking" ? formatThinkingStepTitle(step()) : null);
              const toolDetail = () =>
                step().kind === "tool" ? stripComputerUseBannerMarkers(step().detail ?? "", Boolean(step().computerUseAction)) : "";
              const durationText = () => formatDurationCompact(step().durationMs);
              return (
                <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: SPACE.sm }}>
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-start", gap: SPACE.smOptical, minWidth: 0 }}>
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: RADIUS.pill,
                        backgroundColor: stepDotColor(step()),
                        marginTop: SPACE.smOptical,
                        flexShrink: 0,
                      }}
                    />
                    <View style={{ flex: 1, gap: SPACE.xxs, minWidth: 0 }}>
                      <If when={step().kind === "thinking"}>
                        <If when={Boolean(thinkingTitle())}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{thinkingTitle() ?? ""}</Text>
                        </If>
                        <If when={Boolean(step().detail)}>
                          <View style={{ position: "relative", maxHeight: THINKING_SCROLL_MAX_HEIGHT }}>
                            <Scroll style={{ maxHeight: THINKING_SCROLL_MAX_HEIGHT }} contentStyle={{ paddingBottom: SPACE.sm }}>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>{step().detail ?? ""}</Text>
                            </Scroll>
                            <If when={(step().detail?.length ?? 0) > THINKING_FADE_THRESHOLD}>
                              <View
                                style={{
                                  position: "absolute",
                                  left: 0,
                                  right: 0,
                                  bottom: 0,
                                  height: 20,
                                  pointerEvents: "none",
                                  backgroundImage: `linear-gradient(180deg, transparent 0%, ${palette().canvas} 100%)`,
                                }}
                              />
                            </If>
                          </View>
                        </If>
                      </If>
                      <If when={step().kind !== "thinking"}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
                          {step().kind === "jev" ? formatJevRouteSummary(step(), props.steps, language() === "zh") : sourceLabel(step())}
                        </Text>
                        <Sources step={step()} session={props.session} client={props.client} cwd={props.cwd} />
                        <If when={step().kind === "tool" && Boolean(toolDetail())}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle }}>{toolDetail()}</Text>
                        </If>
                        <If when={step().kind !== "jev" && step().kind !== "tool" && Boolean(step().detail)}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle }}>{step().detail ?? ""}</Text>
                        </If>
                      </If>
                    </View>
                  </View>
                  <If when={durationText() !== null}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], flexShrink: 0 }}>
                      {durationText() ?? ""}
                    </Text>
                  </If>
                </View>
              );
            }}
          </Each>
          <If when={props.isRunning}>
            <HorizonStreamBar testID={`msg-process-stream-bar-${props.messageId}`} active={true} height={2} />
          </If>
        </View>
      </If>
    </View>
  );
}
