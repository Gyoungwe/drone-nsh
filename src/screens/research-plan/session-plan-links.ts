import { signal } from "nsh";
import { getSessionMessageLru } from "../../app/session-message-lru";
import type { ChatMessage, DroneClient, ResearchPlanSnapshot } from "../../client";

const MAX_TRACKED_SESSIONS = 32;
const MAX_OBSERVED_PLANS_PER_SESSION = 12;

const EXPLICIT_PLAN_ID_RE =
  /(?:["']?(?:planId|plan_id)["']?\s*[:=]\s*["']?([A-Za-z0-9][A-Za-z0-9._:-]{1,127})["']?)/g;
const SWARM_TOOL_RE = /\bresearch_plan\b|研究计划|蜂群/i;
const SWARM_SLASH_RE = /^\s*\/(?:swarm|plan)\b/i;

const sessionMessagesById = signal<Record<string, readonly ChatMessage[]>>({});
const observedPlanIdsBySession = signal<Record<string, readonly string[]>>({});

export interface SessionPlanLinkage {
  readonly planIds: readonly string[];
  readonly hasSwarmActivity: boolean;
}

function isTokenChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_-]/.test(ch));
}

function containsPlanIdToken(haystack: string, planId: string): boolean {
  if (!haystack || !planId) return false;
  let idx = haystack.indexOf(planId);
  while (idx >= 0) {
    const before = idx > 0 ? haystack[idx - 1] : undefined;
    const after = idx + planId.length < haystack.length ? haystack[idx + planId.length] : undefined;
    if (!isTokenChar(before) && !isTokenChar(after)) return true;
    idx = haystack.indexOf(planId, idx + 1);
  }
  return false;
}

function collectExplicitPlanIds(text: string, into: string[], seen: Set<string>): void {
  if (!text) return;
  EXPLICIT_PLAN_ID_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EXPLICIT_PLAN_ID_RE.exec(text)) !== null) {
    const id = match[1]?.trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      into.push(id);
    }
  }
}

/**
 * Extracts research plan IDs referenced in a session's messages (newest message first).
 * Checks explicit `planId` / `plan_id` fields in tool process steps and content, as well as
 * exact token mentions of candidate plan IDs from the current project.
 */
export function extractPlanIdsFromMessages(
  messages: readonly ChatMessage[],
  candidatePlanIds: readonly string[] = [],
): readonly string[] {
  if (messages.length === 0) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  const uniqueCandidates = [...new Set(candidatePlanIds.map((id) => id.trim()).filter(Boolean))];

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;

    const steps = msg.processSteps;
    if (steps && steps.length > 0) {
      for (let j = steps.length - 1; j >= 0; j--) {
        const step = steps[j];
        if (!step) continue;
        const stepText = `${step.label ?? ""} ${step.detail ?? ""}`;
        collectExplicitPlanIds(stepText, result, seen);
        for (const candidate of uniqueCandidates) {
          if (!seen.has(candidate) && containsPlanIdToken(stepText, candidate)) {
            seen.add(candidate);
            result.push(candidate);
          }
        }
      }
    }

    if (msg.content) {
      collectExplicitPlanIds(msg.content, result, seen);
      for (const candidate of uniqueCandidates) {
        if (!seen.has(candidate) && containsPlanIdToken(msg.content, candidate)) {
          seen.add(candidate);
          result.push(candidate);
        }
      }
    }
  }

  return result;
}

/** Returns true when a session's messages show explicit `/swarm` or `research_plan` tool activity. */
export function sessionHasSwarmActivity(messages: readonly ChatMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.role === "user" && msg.content && SWARM_SLASH_RE.test(msg.content)) {
      return true;
    }
    const steps = msg.processSteps;
    if (steps) {
      for (const step of steps) {
        if (step.kind !== "tool") continue;
        if (
          SWARM_TOOL_RE.test(step.label ?? "") ||
          SWARM_TOOL_RE.test(step.detail ?? "") ||
          SWARM_TOOL_RE.test(step.capability?.name ?? "")
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Publish the active session's message list so Swarm views can resolve session-linked plans reactively. */
export function publishSessionPlanHints(
  sessionId: string | null | undefined,
  messages: readonly ChatMessage[],
): void {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return;
  const current = sessionMessagesById();
  if (current[sid] === messages) return;
  const updated: Record<string, readonly ChatMessage[]> = { ...current, [sid]: messages };
  const keys = Object.keys(updated);
  if (keys.length > MAX_TRACKED_SESSIONS) {
    delete updated[keys[0]!];
  }
  sessionMessagesById.set(updated);
}

/** Record a plan ID observed via live `researchPlan.updated` push while `sessionId` was active. */
export function recordObservedSessionPlan(
  sessionId: string | null | undefined,
  planId: string | null | undefined,
): void {
  const sid = sessionId?.trim() ?? "";
  const pid = planId?.trim() ?? "";
  if (!sid || !pid) return;
  const current = observedPlanIdsBySession();
  const prev = current[sid] ?? [];
  if (prev[0] === pid) return;
  const nextList = [pid, ...prev.filter((id) => id !== pid)].slice(0, MAX_OBSERVED_PLANS_PER_SESSION);
  const updated: Record<string, readonly string[]> = { ...current, [sid]: nextList };
  const keys = Object.keys(updated);
  if (keys.length > MAX_TRACKED_SESSIONS) {
    delete updated[keys[0]!];
  }
  observedPlanIdsBySession.set(updated);
}

/**
 * Resolves all plan IDs linked to `sessionId` (live observed plans + message references),
 * plus whether the session showed Swarm/`research_plan` activity.
 */
export function resolveSessionPlanLinkage(
  sessionId: string | null | undefined,
  plans: readonly ResearchPlanSnapshot[],
  client?: DroneClient,
): SessionPlanLinkage {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return { planIds: [], hasSwarmActivity: false };

  const observed = observedPlanIdsBySession()[sid] ?? [];
  const publishedMessages = sessionMessagesById()[sid];
  const messages = publishedMessages ?? (client ? getSessionMessageLru(client).get(sid)?.messages : undefined) ?? [];

  const candidatePlanIds = plans
    .filter((p) => !p.sessionId || p.sessionId.trim() === sid)
    .map((p) => p.planId);
  const fromMessages = extractPlanIdsFromMessages(messages, candidatePlanIds);

  const merged: string[] = [];
  const seen = new Set<string>();
  for (const id of observed) {
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }
  for (const id of fromMessages) {
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }

  return {
    planIds: merged,
    hasSwarmActivity: sessionHasSwarmActivity(messages),
  };
}

/** Clear cached session-plan linkage state (useful for deterministic unit tests). */
export function resetSessionPlanLinks(): void {
  sessionMessagesById.set({});
  observedPlanIdsBySession.set({});
}
