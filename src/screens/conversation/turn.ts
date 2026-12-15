import type {
  DroneClient,
  ChatMessage,
  DroneEvent,
  ProcessTraceStep,
  SubagentHandoffSnapshot,
} from "../../client";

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
        ? current?.label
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
  return (h?.childMessages ?? [])
    .flatMap((m) =>
      m.processSteps?.length
        ? m.processSteps.map(
            (s) => `${s.status === "error" ? "×" : s.status === "running" ? "…" : "✓"}  ${s.label}`,
          )
        : m.content.trim()
          ? [m.content.split("\n")[0]!.slice(0, 80)]
          : [],
    )
    .slice(-3);
}

type Stage = Extract<DroneEvent, { type: "tool_stage" }>;
export function upsertTrace(rows: readonly ChatMessage[], event: Stage): readonly ChatMessage[] {
  const existing = event.handoff && rows.find(m => m.subagentHandoff?.childSessionId === event.handoff?.childSessionId);
  const id = existing?.id ?? event.messageId;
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
  const child = event.handoff;
  const previous = old.subagentHandoff;
  const same = previous && child && previous.childSessionId === child.childSessionId;
  if (same && child.revision !== undefined && previous.revision !== undefined && child.revision < previous.revision) return rows;
  const handoff =
    child && same
      ? {
          ...previous,
          ...child,
          roleName: child.roleName || previous.roleName,
          task: child.task || previous.task,
          currentStep:
            child.status !== "running"
              ? undefined
              : child.currentStep !== undefined
                ? child.currentStep
                : previous.currentStep,
          startedAt: child.startedAt ?? previous.startedAt,
          summary: child.summary || previous.summary,
          revision: child.revision ?? previous.revision,
          childMessages: previous.childMessages,
          stepCount: child.stepCount || previous.stepCount,
        }
      : child;
  if (child && previous && !same)
    next.push({ ...old, id: id + "-" + previous.childSessionId, content: "", processSteps: [] });
  next[index < 0 ? next.length : index] = {
    ...old,
    processSteps: steps,
    subagentHandoff: handoff ?? previous,
  };
  return next;
}

type HandoffEvent = Extract<DroneEvent, { type: "subagent_handoff" }>;
export function upsertHandoff(rows: readonly ChatMessage[], event: HandoffEvent): readonly ChatMessage[] {
  const child = event.handoff;
  if (!child?.childSessionId) return rows;
  const existingIdx = rows.findIndex(
    (m) =>
      m.subagentHandoff?.childSessionId === child.childSessionId ||
      (event.messageId !== undefined && m.id === event.messageId),
  );
  const next = rows.slice();
  if (existingIdx >= 0) {
    const old = next[existingIdx]!;
    const previous = old.subagentHandoff;
    const same = previous && previous.childSessionId === child.childSessionId;
    if (same && child.revision !== undefined && previous.revision !== undefined && child.revision < previous.revision) {
      return rows;
    }
    const merged: SubagentHandoffSnapshot = same
      ? {
          ...previous,
          ...child,
          roleName: child.roleName || previous.roleName,
          task: child.task || previous.task,
          currentStep:
            child.status !== "running"
              ? undefined
              : child.currentStep !== undefined
                ? child.currentStep
                : previous.currentStep,
          startedAt: child.startedAt ?? previous.startedAt,
          summary: child.summary || previous.summary,
          revision: child.revision ?? previous.revision,
          childMessages: child.childMessages?.length ? child.childMessages : previous.childMessages,
          stepCount: child.stepCount || previous.stepCount,
        }
      : child;
    next[existingIdx] = { ...old, subagentHandoff: merged };
    return next;
  }
  next.push({
    id: event.messageId ?? `subagent-${child.childSessionId}`,
    role: "assistant",
    content: "",
    createdAt: child.startedAt ?? Date.now(),
    subagentHandoff: child,
  });
  return next;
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
  const done = event.type === "stream_delta" && event.done;
  const liveStep =
    event.type === "tool_stage"
      ? event.steps?.find((s) => s.status === "running")?.label ??
        (event.phase === "running" && event.stage ? event.stage : h.currentStep)
      : done
        ? undefined
        : h.currentStep;
  return {
    ...h,
    currentStep: liveStep,
    childMessages,
    status: event.type === "tool_stage" && event.phase === "error" ? "failed" : done ? "completed" : "running",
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
  return [
    child.status === "completed" ? "已完成" : "任务未完成",
    child.status === "completed" && child.verdict && verdicts[child.verdict] ? "结论：" + verdicts[child.verdict] : "",
    child.artifactCount ? "产物 " + child.artifactCount + " 份" : "",
    child.checkCount ? "检查 " + child.checkCount + " 项" : "",
    child.failedChecks ? child.failedChecks + " 项未通过" : "",
  ].filter(Boolean).join(" · ");
}
