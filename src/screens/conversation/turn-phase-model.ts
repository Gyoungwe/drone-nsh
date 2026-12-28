import type { AskRequest, ChatMessage, PermissionRequest, ProcessTraceStep, SubagentHandoffSnapshot } from "../../client";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import type { SemanticPalette } from "../../theme";
import type { StageSnapshot } from "./StageProgressCard";

export type TurnPhaseKind =
  | "awaiting_approval" | "awaiting_question" | "compacting" | "tool_running"
  | "subagent_running" | "thinking" | "streaming_text" | "waiting_model";

export interface TurnPhaseDescriptor {
  readonly kind: TurnPhaseKind;
  readonly badge: string;
  readonly detail: string;
  /** True when the progress bar & text shimmer animate; false when paused awaiting user action. */
  readonly streamActive: boolean;
  readonly isMcp?: boolean;
}

export interface TurnPhaseVisual {
  readonly dotColor: string;
  readonly labelColor: string;
  readonly surfaceColor: string;
  readonly borderColor: string;
  readonly streamActive: boolean;
  readonly shimmerColor: string;
  readonly trackColor: string;
  readonly barColors: { readonly mid: string; readonly head: string; readonly core: string };
}

export interface TurnPhaseInput {
  readonly running: boolean;
  readonly activeStage: StageSnapshot | null;
  readonly pendingReviews: readonly (AskRequest | PermissionRequest)[];
  readonly activeSubagents: readonly SubagentHandoffSnapshot[];
  readonly activeMessage: ChatMessage | null;
  readonly zh: boolean;
  readonly timerKey?: string;
}

export interface HumanizedToolName {
  readonly displayName: string;
  readonly isMcp: boolean;
  readonly serverName?: string;
}

const COMPACT_RE = /compact|压缩上下文|整理上下文|压缩对话|对话历史压缩|summariz\w*\s+context/i;
const THINKING_STAGE_RE = /^(?:thinking|reasoning)(?:[_-]?start)?$|深度思考|正在思考|推演分析|思考过程|思考中/i;
const GENERIC_TOOL_STAGE_RE = /^tool(?:_execution(?:_start)?|_call|_running)?$/i;
const SUBAGENT_STAGE_RE = /^subagent(?:_running|_handoff)?$|^子助手(?:运行中|协作中)?$/i;
const WAITING_STAGE_RE = /等待模型|连接模型|准备回复|waiting[\s_-]+(?:for[\s_-]+)?model|connecting[\s_-]+to[\s_-]+model|starting[\s_-]+antigravity|正在启动\s+antigravity|处理研究任务|research[\s_-]+task/i;
const GENERIC_STARTUP_RE = /^(?:等待模型响应(?:\.{3}|…)?|waiting for model(?:\.{3}|…)?|处理研究任务|research task)$/i;
const GENERIC_THINKING = new Set(["思考", "思考中", "深度思考", "深度思考中", "thinking", "deep thinking", "reasoning"]);
const ZH_ACTION_RE = /^(?:正在|执行|运行|检索|搜索|读取|写入|分析|查询|调用|下载|上传|构建|测试|检查|网络重连|重试)/;
const MCP_DOUBLE_RE = /^mcp__([^_][^]*?)__([^]+)$/i;
const MCP_DELIM_RE = /^mcp[:/]([^:/]+)[:/](.+)$/i;
const THINK_OPEN_RE = /<think(?:ing)?>/gi;
const THINK_CLOSE_RE = /<\/think(?:ing)?>/gi;
const CLOSED_THINK_RE = /<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi;
const MAX_EXCERPT_LEN = 72;

const cleanSeg = (v: string) => v.trim().replace(/^[-_]+|[-_]+$/g, "");

function truncateLine(raw: string, maxLen = MAX_EXCERPT_LEN): string {
  const s = raw.replace(/\s+/g, " ").trim();
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

/** Normalize a raw tool or MCP identifier into a concise, human-readable label (never raw `mcp__a__b`). */
export function humanizeToolName(
  rawName: string,
  capability?: ProcessTraceStep["capability"],
): HumanizedToolName {
  const trimmed = rawName.trim();
  const m = MCP_DOUBLE_RE.exec(trimmed) ?? MCP_DELIM_RE.exec(trimmed);
  if (m) {
    const server = cleanSeg(m[1] ?? "") || "MCP";
    return { displayName: server, isMcp: true, serverName: server };
  }
  if (capability?.kind?.toLowerCase() === "mcp") {
    const server = cleanSeg(capability.name || trimmed) || "MCP";
    return { displayName: server, isMcp: true, serverName: server };
  }
  return { displayName: trimmed.replace(/\s+/g, " ") || "tool", isMcp: false };
}

function formatSingleToolDetail(parsed: HumanizedToolName, zh: boolean): string {
  if (parsed.isMcp) return truncateLine(zh ? `调用 ${parsed.displayName}` : `Calling ${parsed.displayName}`);
  if (zh) return truncateLine(ZH_ACTION_RE.test(parsed.displayName) ? parsed.displayName : `正在运行 ${parsed.displayName}`);
  return truncateLine(`Running ${parsed.displayName}`);
}

function extractPermissionToolLabel(req: PermissionRequest, zh: boolean): string | null {
  const notesTool = req.notes ? /^Tool:\s*(.+)$/im.exec(req.notes)?.[1]?.trim() : undefined;
  if (notesTool) return humanizeToolName(notesTool).displayName;
  const subject = req.subject?.trim() ?? "";
  if (MCP_DOUBLE_RE.test(subject) || MCP_DELIM_RE.test(subject)) return humanizeToolName(subject).displayName;
  if (req.sessionScope === "ssh-host-routine" || /^ssh:/i.test(subject)) return "SSH";
  if (/^(?:bash|sh|shell):/i.test(subject)) return "bash";
  if (req.action === "tool" && subject && !subject.includes("\n") && subject.length <= 40) {
    return humanizeToolName(subject).displayName;
  }
  const map: Record<string, [string, string]> = {
    command: ["终端命令", "shell"],
    sbatch_submit: ["集群作业", "cluster job"],
    path: ["文件访问", "file access"],
    project_trust: ["信任项目", "project trust"],
  };
  const pair = map[req.action];
  return pair ? (zh ? pair[0] : pair[1]) : null;
}

function extractThinkingExcerpt(step: ProcessTraceStep): string | null {
  const label = stripInlineMarkdown(step.label ?? "");
  if (label && !GENERIC_THINKING.has(label.toLowerCase())) return truncateLine(label);
  if (!step.detail) return null;
  for (const rawLine of step.detail.split(/\r?\n/)) {
    const cleaned = stripInlineMarkdown(rawLine);
    if (cleaned.length > 0 && !GENERIC_THINKING.has(cleaned.toLowerCase())) {
      return truncateLine(cleaned);
    }
  }
  return null;
}

function extractUnclosedThink(content: string): { active: boolean; excerpt: string | null } {
  let openEnd = -1;
  let closeStart = -1;
  let m: RegExpExecArray | null;
  THINK_OPEN_RE.lastIndex = 0;
  while ((m = THINK_OPEN_RE.exec(content)) !== null) openEnd = m.index + m[0].length;
  if (openEnd < 0) return { active: false, excerpt: null };
  THINK_CLOSE_RE.lastIndex = 0;
  while ((m = THINK_CLOSE_RE.exec(content)) !== null) closeStart = m.index;
  if (closeStart >= openEnd) return { active: false, excerpt: null };
  const lines = content.slice(openEnd).split(/\r?\n/);
  let line: string | undefined;
  for (let i = lines.length - 1; i >= 0; i--) {
    const cleaned = stripInlineMarkdown(lines[i]!);
    if (cleaned) {
      line = cleaned;
      break;
    }
  }
  return {
    active: true,
    excerpt: line && !GENERIC_THINKING.has(line.toLowerCase()) ? truncateLine(line) : null,
  };
}

/** Resolve the active assistant message for the current running turn (never leaks a prior turn's row). */
export function resolveActiveTurnMessage(
  messages: readonly ChatMessage[],
  streamingMessageId: string | null,
  running: boolean,
): ChatMessage | null {
  if (streamingMessageId) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.id === streamingMessageId) return messages[i]!;
    }
    return null;
  }
  if (!running || messages.length === 0) return null;
  const tail = messages[messages.length - 1];
  if (tail?.role !== "assistant") return null;
  const hasRunningStep = Boolean(tail.processSteps?.some((s) => s.status === "running"));
  if (tail.durationMs !== undefined && !hasRunningStep) return null;
  return tail;
}

/**
 * Derive the real-time live turn phase in strict priority order:
 * 1. awaiting_approval  2. awaiting_question  3. compacting  4. tool_running
 * 5. subagent_running   6. thinking           7. streaming_text  8. waiting_model
 */
export function deriveTurnPhase(input: TurnPhaseInput): TurnPhaseDescriptor | null {
  if (!input.running && input.activeStage?.phase !== "running") return null;

  const { zh, pendingReviews, activeSubagents, activeMessage, activeStage } = input;
  const permissions = pendingReviews.filter((r): r is PermissionRequest => !("questions" in r));
  if (permissions.length > 0) {
    const n = permissions.length;
    const tool = n === 1 ? extractPermissionToolLabel(permissions[0]!, zh) : null;
    const detail = zh
      ? tool ? `有 1 项操作待您确认（${tool}）` : `有 ${n} 项操作待您确认`
      : tool ? `1 action awaiting your confirmation (${tool})` : `${n} ${n === 1 ? "action" : "actions"} awaiting your confirmation`;
    return { kind: "awaiting_approval", badge: zh ? "等待审批" : "Approval needed", detail, streamActive: false };
  }

  const asks = pendingReviews.filter((r): r is AskRequest => "questions" in r);
  if (asks.length > 0) {
    const n = asks.length;
    const detail = zh
      ? n > 1 ? `有 ${n} 项问题等待您的选择` : "助手正在等待您的选择"
      : n > 1 ? `${n} questions waiting for your choice` : "Assistant is waiting for your choice";
    return { kind: "awaiting_question", badge: zh ? "等待回复" : "Awaiting reply", detail, streamActive: false };
  }

  const runningSteps = (activeMessage?.processSteps ?? []).filter((s) => s.status === "running");
  const rawStage = activeStage?.rawStage?.trim();
  const stageLabel = activeStage?.label?.trim() ?? "";
  const isRunningStage = activeStage?.phase === "running";
  if (
    (isRunningStage && (Boolean(rawStage && COMPACT_RE.test(rawStage)) || COMPACT_RE.test(stageLabel))) ||
    runningSteps.some((s) => COMPACT_RE.test(`${s.label} ${s.detail ?? ""}`))
  ) {
    return {
      kind: "compacting",
      badge: zh ? "整理上下文" : "Compacting context",
      detail: zh ? "正在压缩对话历史…" : "Compacting conversation history…",
      streamActive: true,
    };
  }

  const runningTools = runningSteps.filter((s) => s.kind === "tool");
  if (runningTools.length > 0) {
    const parsed = runningTools.map((s) => humanizeToolName(s.label, s.capability));
    const allMcp = parsed.every((h) => h.isMcp);
    const anyMcp = parsed.some((h) => h.isMcp);
    if (runningTools.length > 1) {
      return {
        kind: "tool_running",
        badge: allMcp ? (zh ? "调用 MCP" : "Calling MCP") : zh ? "执行工具" : "Running tools",
        detail: zh ? `并行执行 ${runningTools.length} 个工具` : `Running ${runningTools.length} tools in parallel`,
        streamActive: true,
        isMcp: anyMcp,
      };
    }
    const single = parsed[0]!;
    return {
      kind: "tool_running",
      badge: single.isMcp ? (zh ? "调用 MCP" : "Calling MCP") : zh ? "执行工具" : "Running tool",
      detail: formatSingleToolDetail(single, zh),
      streamActive: true,
      isMcp: single.isMcp,
    };
  }

  const stageIsThinking =
    isRunningStage && (Boolean(rawStage && THINKING_STAGE_RE.test(rawStage)) || THINKING_STAGE_RE.test(stageLabel));
  const stageIsSubagent = isRunningStage && Boolean(rawStage && SUBAGENT_STAGE_RE.test(rawStage));
  if (isRunningStage && rawStage && !WAITING_STAGE_RE.test(rawStage) && !stageIsThinking && !stageIsSubagent) {
    if (GENERIC_TOOL_STAGE_RE.test(rawStage)) {
      return {
        kind: "tool_running",
        badge: zh ? "执行工具" : "Running tool",
        detail: zh ? "正在执行工具…" : "Running tool…",
        streamActive: true,
        isMcp: false,
      };
    }
    const parsed = humanizeToolName(rawStage);
    return {
      kind: "tool_running",
      badge: parsed.isMcp ? (zh ? "调用 MCP" : "Calling MCP") : zh ? "执行工具" : "Running tool",
      detail: formatSingleToolDetail(parsed, zh),
      streamActive: true,
      isMcp: parsed.isMcp,
    };
  }

  const runningBots = activeSubagents.filter((b) => b.status === "running" || b.status === "blocked");
  if (runningBots.length > 0 || stageIsSubagent) {
    const n = runningBots.length;
    return {
      kind: "subagent_running",
      badge: zh ? "子助手协作" : "Subagents active",
      detail: n > 0
        ? (zh ? `${n} 个子助手正在执行` : `${n} ${n === 1 ? "subagent" : "subagents"} running`)
        : (zh ? "子助手正在执行…" : "Subagent running…"),
      streamActive: true,
    };
  }

  const runningThinking = runningSteps.filter((s) => s.kind === "thinking");
  const unclosedThink = activeMessage?.content ? extractUnclosedThink(activeMessage.content) : { active: false, excerpt: null };
  if (runningThinking.length > 0 || unclosedThink.active || stageIsThinking) {
    const latest = runningThinking[runningThinking.length - 1];
    const excerpt = (latest ? extractThinkingExcerpt(latest) : null) ?? unclosedThink.excerpt;
    return {
      kind: "thinking",
      badge: zh ? "深度思考" : "Deep thinking",
      detail: excerpt ?? (zh ? "正在推演分析…" : "Reasoning through the problem…"),
      streamActive: true,
    };
  }

  const visibleContent = activeMessage?.content ? activeMessage.content.replace(CLOSED_THINK_RE, "").trim() : "";
  if (visibleContent.length > 0) {
    return {
      kind: "streaming_text",
      badge: zh ? "正在回复" : "Responding",
      detail: zh ? "正在撰写回答…" : "Writing response…",
      streamActive: true,
    };
  }

  const cleanedStageLabel = isRunningStage ? stripInlineMarkdown(stageLabel) : "";
  const keepStartup = Boolean(cleanedStageLabel && !GENERIC_STARTUP_RE.test(cleanedStageLabel));
  return {
    kind: "waiting_model",
    badge: zh ? "连接模型" : "Connecting",
    detail: keepStartup ? truncateLine(cleanedStageLabel) : zh ? "等待模型响应…" : "Waiting for model…",
    streamActive: true,
  };
}

/** Structural equality check so high-frequency stream deltas do not churn downstream effects. */
export function sameStageSnapshot(a: StageSnapshot | null, b: StageSnapshot | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.phase === b.phase && a.label === b.label && a.progress === b.progress &&
    a.elapsedMs === b.elapsedMs && a.timerKey === b.timerKey &&
    a.turnPhase?.kind === b.turnPhase?.kind && a.turnPhase?.badge === b.turnPhase?.badge &&
    a.turnPhase?.detail === b.turnPhase?.detail && a.turnPhase?.streamActive === b.turnPhase?.streamActive
  );
}

/** Combine `deriveTurnPhase` with terminal error/done `activeStage` snapshots for `StageProgressCard`. */
export function deriveStageSnapshot(input: TurnPhaseInput): StageSnapshot | null {
  if (!input.running && (input.activeStage?.phase === "error" || input.activeStage?.phase === "done")) {
    return input.activeStage;
  }
  const turnPhase = deriveTurnPhase(input);
  if (!turnPhase) return null;
  return {
    phase: "running",
    label: turnPhase.detail,
    progress: input.activeStage?.phase === "running" ? input.activeStage.progress : undefined,
    elapsedMs: input.activeStage?.elapsedMs,
    timerKey: input.timerKey ?? "turn-active",
    turnPhase,
  };
}

/** Resolve semantic visual tokens for a given `TurnPhaseKind` strictly from `palette()` (zero cold blue). */
export function resolveTurnPhaseVisual(kind: TurnPhaseKind, p: SemanticPalette): TurnPhaseVisual {
  const base = { surfaceColor: p.surfaceSubtle, borderColor: p.border, streamActive: true, trackColor: p.border };
  switch (kind) {
    case "awaiting_approval":
      return { dotColor: p.destructive, labelColor: p.destructive, surfaceColor: p.warnSurface, borderColor: p.warn, streamActive: false, shimmerColor: p.warn, trackColor: p.warn, barColors: { mid: p.warn, head: p.destructive, core: p.destructive } };
    case "awaiting_question":
      return { dotColor: p.info, labelColor: p.info, surfaceColor: p.infoSurface, borderColor: p.borderStrong, streamActive: false, shimmerColor: p.info, trackColor: p.info, barColors: { mid: p.info, head: p.warn, core: p.info } };
    case "compacting":
      return { ...base, dotColor: p.idle, labelColor: p.inkMuted, shimmerColor: p.inkMuted, barColors: { mid: p.borderStrong, head: p.idle, core: p.inkMuted } };
    case "tool_running":
      return { ...base, dotColor: p.accent, labelColor: p.accent, shimmerColor: p.accent, barColors: { mid: p.accent, head: p.chartSeries[0], core: p.primary } };
    case "subagent_running":
      return { ...base, dotColor: p.ok, labelColor: p.ok, shimmerColor: p.ok, barColors: { mid: p.ok, head: p.stream.mid, core: p.ok } };
    case "thinking":
      return { ...base, dotColor: p.warn, labelColor: p.warn, shimmerColor: p.warn, barColors: { mid: p.warn, head: p.sun.stroke, core: p.stream.core } };
    case "streaming_text":
      return { ...base, dotColor: p.ok, labelColor: p.ok, shimmerColor: p.stream.head, barColors: { mid: p.stream.mid, head: p.ok, core: p.stream.head } };
    case "waiting_model":
    default:
      return { ...base, dotColor: p.idle, labelColor: p.inkMuted, shimmerColor: p.stream.head, barColors: { mid: p.borderStrong, head: p.idle, core: p.stream.mid } };
  }
}
