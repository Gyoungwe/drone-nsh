import { signal, untracked } from "nsh";
import { getSessionMessageLru } from "../../app/session-message-lru";
import type { ChatMessage, DroneClient, ProcessTraceStep, ResearchPlanSnapshot } from "../../client";
import { normalizeScopePath } from "./swarm-project-scope";

const MAX_TRACKED_SESSIONS = 32;
const MAX_OBSERVED_PLANS_PER_SESSION = 12;

const EXPLICIT_PLAN_ID_RE =
  /(?:^|[^A-Za-z0-9_])["']?(?:planId|plan_id)["']?\s{0,8}[:=]\s{0,8}["']?([A-Za-z0-9](?:[A-Za-z0-9._:-]{0,126}[A-Za-z0-9])?)["']?/g;
const SWARM_TOOL_NAME_RE = /^(?:research[-_]plans?|swarm(?:[-_][a-z0-9_-]+)?)$/i;
const SWARM_TOOL_LABEL_RE =
  /(?:^|[^A-Za-z0-9_])research_plan(?:[^A-Za-z0-9_]|$)|^(?:研究计划|蜂群(?:协作|看板|任务)?|research\s+plan)(?:\s*[:：·(（-].*)?$/i;
const SWARM_SLASH_RE = /^\s*\/(?:swarm|plan)\b/i;
const MIN_REAL_EPOCH_MS = 1_000_000_000_000;

interface ObservedPlanRecord {
  readonly planId: string;
  readonly projectKey: string;
}

const sessionMessagesById = signal<ReadonlyMap<string, readonly ChatMessage[]>>(new Map());
const observedPlanIdsBySession = signal<ReadonlyMap<string, readonly ObservedPlanRecord[]>>(new Map());

export interface SessionPlanLinkage {
  readonly planIds: readonly string[];
  readonly hasSwarmActivity: boolean;
  readonly sessionStartedAtMs?: number;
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

/** True only when a trace step represents an actual `research_plan` / Swarm tool invocation (never prose in `detail`). */
export function isSwarmToolStep(step: ProcessTraceStep): boolean {
  if (step.kind !== "tool") return false;
  const capName = step.capability?.name?.trim() ?? "";
  if (capName && SWARM_TOOL_NAME_RE.test(capName)) return true;
  const label = step.label?.trim() ?? "";
  return Boolean(label && SWARM_TOOL_LABEL_RE.test(label));
}

function readSessionMessages(sid: string, client?: DroneClient): readonly ChatMessage[] {
  const published = sessionMessagesById().get(sid);
  if (published !== undefined) return published;
  return (client ? getSessionMessageLru(client).get(sid)?.messages : undefined) ?? [];
}

function upsertBoundedLru<V>(
  current: ReadonlyMap<string, V>,
  key: string,
  value: V,
  maxEntries: number,
): Map<string, V> {
  const next = new Map(current);
  next.delete(key);
  next.set(key, value);
  while (next.size > maxEntries) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
}

/**
 * Extracts research plan IDs referenced in a session's messages (newest message first).
 * - Always checks explicit `planId` / `plan_id` fields and candidate tokens inside verified
 *   `research_plan` / Swarm tool `processSteps`.
 * - Checks assistant message content ONLY when the session has verified Swarm activity
 *   (prevents untrusted user/document text or non-Swarm tool outputs from hijacking linkage).
 */
export function extractPlanIdsFromMessages(
  messages: readonly ChatMessage[],
  candidatePlanIds: readonly string[] = [],
): readonly string[] {
  if (messages.length === 0) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  const uniqueCandidates = [...new Set(candidatePlanIds.map((id) => id.trim()).filter(Boolean))];
  const hasSwarm = sessionHasSwarmActivity(messages);

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;

    const steps = msg.processSteps;
    if (steps && steps.length > 0) {
      for (let j = steps.length - 1; j >= 0; j--) {
        const step = steps[j];
        if (!step || !isSwarmToolStep(step)) continue;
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

    if (hasSwarm && msg.role === "assistant" && msg.content) {
      collectExplicitPlanIds(msg.content, result, seen);
      for (const candidate of uniqueCandidates) {
        if (candidate.length >= 3 && !seen.has(candidate) && containsPlanIdToken(msg.content, candidate)) {
          seen.add(candidate);
          result.push(candidate);
        }
      }
    }
  }

  return result;
}

/** Returns true when a session's messages show explicit `/swarm` / `/plan` or `research_plan` tool activity. */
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
        if (isSwarmToolStep(step)) return true;
      }
    }
  }
  return false;
}

function sameProcessSteps(
  a: readonly ProcessTraceStep[] | undefined,
  b: readonly ProcessTraceStep[] | undefined,
): boolean {
  if (a === b) return true;
  const al = a?.length ?? 0;
  const bl = b?.length ?? 0;
  if (al !== bl) return false;
  for (let i = 0; i < al; i++) {
    const sa = a![i];
    const sb = b![i];
    if (sa === sb) continue;
    if (!sa || !sb) return false;
    if (
      sa.kind !== sb.kind ||
      sa.label !== sb.label ||
      sa.detail !== sb.detail ||
      sa.capability?.name !== sb.capability?.name
    ) {
      return false;
    }
  }
  return true;
}

function sameSessionMessages(
  a: readonly ChatMessage[] | undefined,
  b: readonly ChatMessage[],
): boolean {
  if (a === b) return true;
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ma = a[i];
    const mb = b[i];
    if (ma === mb) continue;
    if (!ma || !mb) return false;
    if (
      ma.id !== mb.id ||
      ma.role !== mb.role ||
      ma.content !== mb.content ||
      ma.createdAt !== mb.createdAt ||
      !sameProcessSteps(ma.processSteps, mb.processSteps)
    ) {
      return false;
    }
  }
  return true;
}

/** Publish the active session's message list so Swarm views can resolve session-linked plans reactively. */
export function publishSessionPlanHints(
  sessionId: string | null | undefined,
  messages: readonly ChatMessage[],
): void {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return;
  const current = untracked(sessionMessagesById);
  if (sameSessionMessages(current.get(sid), messages)) return;
  sessionMessagesById.set(upsertBoundedLru(current, sid, messages, MAX_TRACKED_SESSIONS));
}

/**
 * Returns true when an unbound live `researchPlan.updated` push (missing `plan.sessionId`)
 * may safely be associated with `sessionId` — requires verified Swarm activity or an existing
 * reference/observation for that plan in the same session, preventing background Swarm pushes
 * from hijacking unrelated ordinary conversations.
 */
export function canSessionAdoptObservedPlan(
  sessionId: string | null | undefined,
  planId: string | null | undefined,
  client?: DroneClient,
  projectDir?: string,
): boolean {
  const sid = sessionId?.trim() ?? "";
  const pid = planId?.trim() ?? "";
  if (!sid || !pid) return false;
  const projectKey = normalizeScopePath(projectDir);
  const existing = observedPlanIdsBySession().get(sid) ?? [];
  if (existing.some((rec) => rec.planId === pid && (!projectKey || !rec.projectKey || rec.projectKey === projectKey))) {
    return true;
  }
  const messages = readSessionMessages(sid, client);
  if (messages.length === 0) return false;
  if (sessionHasSwarmActivity(messages)) return true;
  return extractPlanIdsFromMessages(messages, [pid]).includes(pid);
}

/** Record a plan ID observed via live `researchPlan.updated` push while `sessionId` was active. */
export function recordObservedSessionPlan(
  sessionId: string | null | undefined,
  planId: string | null | undefined,
  projectDir?: string,
): void {
  const sid = sessionId?.trim() ?? "";
  const pid = planId?.trim() ?? "";
  if (!sid || !pid) return;
  const projectKey = normalizeScopePath(projectDir);
  const current = untracked(observedPlanIdsBySession);
  const prev = current.get(sid) ?? [];
  if (prev[0]?.planId === pid && prev[0]?.projectKey === projectKey) return;
  const nextList: ObservedPlanRecord[] = [
    { planId: pid, projectKey },
    ...prev.filter((rec) => !(rec.planId === pid && rec.projectKey === projectKey)),
  ].slice(0, MAX_OBSERVED_PLANS_PER_SESSION);
  observedPlanIdsBySession.set(upsertBoundedLru(current, sid, nextList, MAX_TRACKED_SESSIONS));
}

function resolveSessionStartedAtMs(messages: readonly ChatMessage[]): number | undefined {
  let earliest: number | undefined;
  for (const msg of messages) {
    const ts = msg?.createdAt;
    if (typeof ts === "number" && Number.isFinite(ts) && ts >= MIN_REAL_EPOCH_MS) {
      if (earliest === undefined || ts < earliest) earliest = ts;
    }
  }
  return earliest;
}

/**
 * Resolves all plan IDs linked to `sessionId` (live observed plans + message references),
 * plus whether the session showed Swarm/`research_plan` activity.
 */
export function resolveSessionPlanLinkage(
  sessionId: string | null | undefined,
  plans: readonly ResearchPlanSnapshot[],
  client?: DroneClient,
  projectDir?: string,
): SessionPlanLinkage {
  const sid = sessionId?.trim() ?? "";
  if (!sid) return { planIds: [], hasSwarmActivity: false };

  const projectKey = normalizeScopePath(projectDir);
  const observedRecords = observedPlanIdsBySession().get(sid) ?? [];
  const observed = observedRecords
    .filter((rec) => !projectKey || !rec.projectKey || rec.projectKey === projectKey)
    .map((rec) => rec.planId);
  const messages = readSessionMessages(sid, client);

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

  const sessionStartedAtMs = resolveSessionStartedAtMs(messages);
  return {
    planIds: merged,
    hasSwarmActivity: sessionHasSwarmActivity(messages),
    ...(sessionStartedAtMs !== undefined ? { sessionStartedAtMs } : {}),
  };
}

/** Clear cached session-plan linkage state (useful for deterministic unit tests). */
export function resetSessionPlanLinks(): void {
  sessionMessagesById.set(new Map());
  observedPlanIdsBySession.set(new Map());
}
