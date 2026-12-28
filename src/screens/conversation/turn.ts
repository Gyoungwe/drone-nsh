import type {
  DroneClient,
  ChatMessage,
  DroneEvent,
  ProcessTraceStep,
  SubagentHandoffSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { isTerminalHandoffStatus, upsertSubBotReceipt } from "./receipt-reducer";

export function phase(steps: readonly ProcessTraceStep[]) {
  if (steps.some((s) => s.status === "error")) return "error";
  return steps.some((s) => s.status === "running") ? "running" : "done";
}

export function traceSummary(steps: readonly ProcessTraceStep[], zh: boolean) {
  const count = steps.reduce((n, s) => n + (s.sourceCount ?? s.sources?.length ?? 0), 0);
  const state = phase(steps);
  const current = steps.find((s) => s.status === state);
  const title =
    state === "error"
      ? zh
        ? "有步骤失败"
        : "Step failed"
      : state === "running"
        ? current?.kind === "thinking"
          ? stripInlineMarkdown(current.label) || (zh ? "深度思考中" : "Deep thinking")
          : current?.label
        : zh
          ? `已完成 ${steps.length} 步`
          : `${steps.length} steps completed`;
  const base = title ?? "";
  if (count > 0) {
    return `${base} · ${count} ${zh ? "条来源" : "sources"}`;
  }
  return base;
}

export function recentSteps(h: SubagentHandoffSnapshot | null) {
  const thinkingFallback = language() === "zh" ? "深度思考" : "Deep thinking";
  return (h?.childMessages ?? [])
    .flatMap((m) => {
      if (m.processSteps?.length) {
        return m.processSteps.map(
          (s) =>
            `${s.status === "error" ? "×" : s.status === "running" ? "…" : "✓"}  ${
              s.kind === "thinking" ? stripInlineMarkdown(s.label) || thinkingFallback : s.label
            }`,
        );
      }
      if (!m.content.trim()) return [];
      for (const rawLine of m.content.split(/\r?\n/)) {
        const cleaned = stripInlineMarkdown(rawLine);
        if (cleaned) return [cleaned.slice(0, 80)];
      }
      return [];
    })
    .slice(-3);
}

type Stage = Extract<DroneEvent, { type: "tool_stage" }>;
export function upsertTrace(rows: readonly ChatMessage[], event: Stage): readonly ChatMessage[] {
  const hasSteps = Boolean(event.steps && event.steps.length > 0);
  if (event.handoff && !hasSteps) {
    return upsertSubBotReceipt(rows, {
      sessionId: event.sessionId,
      handoff: event.handoff,
      messageId: event.messageId,
    });
  }
  const id = event.messageId;
  if (!id) return rows;
  const next = rows.slice();
  const index = next.findIndex((m) => m.id === id);
  const old = next[index] ?? { id, role: "assistant" as const, content: "", createdAt: Date.now() };
  const steps = [...(old.processSteps ?? [])];
  for (const step of event.steps ?? []) {
    const i = steps.findIndex((s) => s.id === step.id);
    if (i >= 0) {
      steps[i] = step;
    } else if (step.kind === "jev") {
      steps.unshift(step);
    } else {
      steps.push(step);
    }
  }
  next[index < 0 ? next.length : index] = {
    ...old,
    processSteps: steps,
  };
  if (event.handoff) {
    return upsertSubBotReceipt(next, {
      sessionId: event.sessionId,
      handoff: event.handoff,
      messageId: event.messageId,
    });
  }
  return next;
}

type HandoffEvent = Extract<DroneEvent, { type: "subagent_handoff" }>;
export function upsertHandoff(rows: readonly ChatMessage[], event: HandoffEvent): readonly ChatMessage[] {
  return upsertSubBotReceipt(rows, {
    sessionId: event.sessionId,
    handoff: event.handoff,
    messageId: event.messageId,
  });
}

export function childEvent(h: SubagentHandoffSnapshot, event: DroneEvent): SubagentHandoffSnapshot {
  if (event.type !== "stream_delta" && event.type !== "tool_stage") return h;
  if (event.sessionId !== h.childSessionId) return h;
  let childMessages = h.childMessages;
  if (event.type === "tool_stage") childMessages = upsertTrace(childMessages, event);
  else if (event.delta) {
    const last = childMessages.at(-1);
    childMessages =
      last?.id === event.messageId
        ? [...childMessages.slice(0, -1), { ...last, content: last.content + event.delta }]
        : [
            ...childMessages,
            { id: event.messageId, content: event.delta, role: "assistant", createdAt: Date.now() },
          ];
  }
  const lockedTerminal = Boolean(h.receipt && !h.receipt.isUnreported && isTerminalHandoffStatus(h.status));
  const done = event.type === "stream_delta" && event.done;
  const liveStep = lockedTerminal
    ? h.currentStep
    : event.type === "tool_stage"
      ? event.steps?.find((s) => s.status === "running")?.label ??
        (event.phase === "running" && event.stage ? event.stage : h.currentStep)
      : done
        ? undefined
        : h.currentStep;
  return {
    ...h,
    currentStep: liveStep,
    childMessages,
    status: lockedTerminal
      ? h.status
      : event.type === "tool_stage" && event.phase === "error"
        ? "failed"
        : done
          ? "completed"
          : "running",
    stepCount: childMessages.reduce((n, m) => n + (m.processSteps?.length || 1), 0),
  };
}

// A dispatch may precede opening its parent. Hydrate the last steps once,
// then let newer stream events win over this snapshot.
export async function hydrateChild(
  client: DroneClient,
  h: SubagentHandoffSnapshot,
  update: (apply: (rows: readonly ChatMessage[]) => readonly ChatMessage[]) => void,
) {
  if (h.childMessages.length) return;
  const snapshot = await client.sessions.getChild(h.childSessionId).catch(() => null);
  if (!snapshot) return;
  update((rows) =>
    rows.map((row) =>
      row.subagentHandoff === h
        ? {
            ...row,
            subagentHandoff: {
              ...h,
              roleName: h.roleName || snapshot.roleName,
              task: h.task || snapshot.task,
              currentStep: h.currentStep ?? snapshot.currentStep,
              startedAt: h.startedAt ?? snapshot.startedAt,
              readOnly: h.readOnly || snapshot.readOnly,
              childMessages: snapshot.childMessages.slice(-3),
              stepCount: snapshot.stepCount,
            },
          }
        : row,
    ),
  );
}

export function updateChildren(rows: readonly ChatMessage[], event: DroneEvent) {
  return rows.map((m) => {
    const h = m.subagentHandoff;
    if (!h) return m;
    const next = childEvent(h, event);
    return next === h ? m : { ...m, subagentHandoff: next };
  });
}

export function receiptLabel(child: SubagentHandoffSnapshot | null) {
  if (!child) return "";
  const verdicts: Record<string, string> = {
    pass: "通过", revise: "有保留", fail: "不通过", issue: "有保留",
  };
  const completedOk =
    child.status === "completed" &&
    child.receipt?.outcome !== "cancelled" &&
    child.receipt?.outcome !== "failed";
  return [
    completedOk ? "已完成" : "任务未完成",
    completedOk && child.verdict && verdicts[child.verdict] ? "结论：" + verdicts[child.verdict] : "",
    child.artifactCount ? "产物 " + child.artifactCount + " 份" : "",
    child.checkCount ? "检查 " + child.checkCount + " 项" : "",
    child.failedChecks ? child.failedChecks + " 项未通过" : "",
  ].filter(Boolean).join(" · ");
}
