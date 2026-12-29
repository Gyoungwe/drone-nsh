import type { ChatMessage, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { formatDurationCompact } from "../../text";
import { activeProcessStageKey } from "./stage-heartbeat";
import type { StageSnapshot } from "./StageProgressCard";
import { ct } from "./strings";
import { phase, traceSummary } from "./turn";

export type ProcessDotTone = "error" | "thinking" | "active" | "none";

const GENERIC_THINKING_LABELS = new Set([
  "思考", "思考中", "深度思考", "深度思考中", "思考完成",
  "thinking", "deep thinking", "reasoning", "thought",
]);

/** True when an assistant message has already mounted `<MessageProcessCard>` in the stream. */
export function hasMountedProcessCard(message: ChatMessage | null | undefined): boolean {
  return Boolean(
    message && message.role === "assistant" && (message.processSteps?.length ?? 0) > 0,
  );
}

/**
 * Single Source of Truth gate for `ConversationMessageStream`'s footer `<StageProgressCard>`:
 * hides duplicate footer card once `<MessageProcessCard>` mounts on the active assistant message,
 * keeping only cold-start waiting, context compaction (`compacting`), and blocking review alerts.
 */
export function shouldSuppressFooterStage(
  stage: StageSnapshot | null,
  activeMessage: ChatMessage | null,
): boolean {
  if (!stage || stage.phase !== "running") return false;
  const kind = stage.turnPhase?.kind;
  if (kind === "compacting" || kind === "awaiting_approval" || kind === "awaiting_question") {
    return false;
  }
  return hasMountedProcessCard(activeMessage);
}

/** Unified elapsed-timer key anchored to the active turn generation when available. */
export function resolveUnifiedTimerKey(
  turnTimerKey: string | undefined,
  steps: readonly ProcessTraceStep[],
  composing: boolean,
): string {
  const key = turnTimerKey?.trim();
  return key || activeProcessStageKey(steps, composing);
}

/** True when a thinking step's label is a redundant generic placeholder like "思考" or "思考中". */
export function isGenericThinkingLabel(raw?: string): boolean {
  const cleaned = stripInlineMarkdown(raw ?? "").trim();
  return !cleaned || GENERIC_THINKING_LABELS.has(cleaned.toLowerCase());
}

/** Return a non-redundant thinking step title, or `null` when the label is generic noise. */
export function formatThinkingStepTitle(step: ProcessTraceStep): string | null {
  const cleaned = stripInlineMarkdown(step.label ?? "").trim();
  return isGenericThinkingLabel(cleaned) ? null : cleaned;
}

/**
 * Extract a concise 1–2 line tail preview from the currently active thinking step
 * for State 1 compact streaming mode (strips inline Markdown and generic placeholders).
 */
export function extractThinkingTailPreview(
  steps: readonly ProcessTraceStep[],
  maxChars = 140,
): string | null {
  let activeThinking: ProcessTraceStep | undefined;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i]!.kind === "thinking" && steps[i]!.status === "running") {
      activeThinking = steps[i];
      break;
    }
  }
  if (!activeThinking) return null;

  const lines: string[] = [];
  if (activeThinking.detail) {
    for (const rawLine of activeThinking.detail.split(/\r?\n/)) {
      const cleaned = stripInlineMarkdown(rawLine).replace(/\s+/g, " ").trim();
      if (cleaned && !GENERIC_THINKING_LABELS.has(cleaned.toLowerCase())) lines.push(cleaned);
    }
  }

  const preview = (lines.slice(-2).join(" ").replace(/\s+/g, " ").trim()) || formatThinkingStepTitle(activeThinking) || "";
  if (!preview) return null;
  return preview.length <= maxChars ? preview : `${preview.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Resolve the single-track leading status dot tone for `ProcessHeader`. */
export function resolveProcessDotTone(
  steps: readonly ProcessTraceStep[],
  isRunning: boolean,
  hasError: boolean,
): ProcessDotTone {
  if (hasError) return "error";
  if (!isRunning) return "none";
  return steps.some((s) => s.status === "running" && s.kind === "thinking") ? "thinking" : "active";
}

/** Build the calm 1-line summary shown in State 3 (completed) or composing gap. */
export function buildProcessSummary(
  steps: readonly ProcessTraceStep[],
  composing = false,
  zh = language() === "zh",
): string {
  if (composing && phase(steps) === "done") return ct("conv.procComposing");
  if (phase(steps) !== "done" || steps.some((s) => (s.sourceCount ?? 0) > 0)) {
    return traceSummary(steps, zh);
  }
  const parts: string[] = [];
  const thinkingSteps = steps.filter((s) => s.kind === "thinking");
  const memoryCount = steps.filter((s) => s.kind === "memory").length;
  const knowledgeCount = steps.filter((s) => s.kind === "knowledge").length;
  const toolCount = steps.filter((s) => s.kind === "tool" && !s.capability).length;

  if (steps.some((s) => s.kind === "jev")) parts.push(ct("conv.procJev"));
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
  if (toolCount > 0) parts.push(ct("conv.procTools", { count: toolCount }));
  if (parts.length === 0 && steps[0]) parts.push(steps[0].label);
  return parts.join(" · ");
}
