import type { ChatMessage, DroneEvent, ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { s3 } from "../../lib/stage3-strings";
import { domainDisplayName } from "../conversation/RouteBadges";

export type LoadedCapabilityKind = "skill" | "mcp" | "connector" | "extension-tool";

export interface LoadedCapabilityEntry {
  readonly key: string;
  readonly kind: LoadedCapabilityKind;
  readonly name: string;
  readonly source?: string;
  readonly count: number;
  readonly status: "running" | "done" | "error";
}

export interface TurnRouteDiagnosticState {
  readonly turnMessageId?: string;
  readonly domains: readonly string[];
  readonly unlockedSkills: readonly LoadedCapabilityEntry[];
  readonly otherCapabilities: readonly LoadedCapabilityEntry[];
}

export const EMPTY_TURN_ROUTE_STATE: TurnRouteDiagnosticState = {
  domains: [],
  unlockedSkills: [],
  otherCapabilities: [],
};

const VALID_CAP_KINDS = new Set<LoadedCapabilityKind>(["skill", "mcp", "connector", "extension-tool"]);

function isCapabilityKind(raw: string): raw is LoadedCapabilityKind {
  return VALID_CAP_KINDS.has(raw as LoadedCapabilityKind);
}

function upsertCapability(
  target: Map<string, LoadedCapabilityEntry>,
  entry: LoadedCapabilityEntry,
): void {
  const prev = target.get(entry.key);
  if (!prev) {
    target.set(entry.key, entry);
    return;
  }
  target.set(entry.key, {
    ...prev,
    count: Math.max(prev.count, entry.count),
    status: entry.status,
  });
}

/** Extract deduplicated scientific domains & unlocked capabilities from trace steps. */
export function extractTurnRouteFromSteps(
  steps: readonly ProcessTraceStep[] | undefined,
  turnMessageId?: string,
): TurnRouteDiagnosticState {
  if (!Array.isArray(steps) || steps.length === 0) return EMPTY_TURN_ROUTE_STATE;
  const domainSet = new Set<string>();
  const skills = new Map<string, LoadedCapabilityEntry>();
  const others = new Map<string, LoadedCapabilityEntry>();

  for (const step of steps) {
    if (Array.isArray(step.domains)) {
      for (const raw of step.domains) {
        const id = typeof raw === "string" ? raw.trim() : "";
        if (id) domainSet.add(id);
      }
    }
    const cap = step.capability;
    if (cap && isCapabilityKind(cap.kind) && cap.name.trim()) {
      const name = cap.name.trim();
      const source = cap.source?.trim() || undefined;
      const count = typeof cap.count === "number" && Number.isFinite(cap.count) && cap.count > 0 ? cap.count : 1;
      const status = step.status === "error" || step.status === "running" ? step.status : "done";
      if (cap.kind === "skill") {
        upsertCapability(skills, {
          key: `skill:${source ?? ""}:${name}`,
          kind: "skill",
          name,
          source,
          count,
          status,
        });
      } else {
        upsertCapability(others, {
          key: `${cap.kind}:${source ?? ""}:${name}`,
          kind: cap.kind,
          name,
          source,
          count,
          status,
        });
      }
    }
  }

  return {
    turnMessageId,
    domains: Array.from(domainSet),
    unlockedSkills: Array.from(skills.values()),
    otherCapabilities: Array.from(others.values()),
  };
}

export function hasRouteDiagnosticContent(state: TurnRouteDiagnosticState): boolean {
  return (
    state.domains.length > 0 ||
    state.unlockedSkills.length > 0 ||
    state.otherCapabilities.length > 0
  );
}

/** Hydrate the latest assistant turn's route/capability state from message history. */
export function extractLatestTurnRouteFromMessages(
  messages: readonly ChatMessage[] | undefined,
): TurnRouteDiagnosticState {
  if (!Array.isArray(messages) || messages.length === 0) return EMPTY_TURN_ROUTE_STATE;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant" || !msg.processSteps?.length) continue;
    const extracted = extractTurnRouteFromSteps(msg.processSteps, msg.id);
    if (hasRouteDiagnosticContent(extracted)) return extracted;
  }
  return EMPTY_TURN_ROUTE_STATE;
}

/** Merge a live `tool_stage` event into the current turn's diagnostic state. */
export function mergeTurnRouteFromStageEvent(
  prev: TurnRouteDiagnosticState,
  event: Extract<DroneEvent, { type: "tool_stage" }>,
): TurnRouteDiagnosticState {
  if (!Array.isArray(event.steps) || event.steps.length === 0) return prev;
  const incoming = extractTurnRouteFromSteps(event.steps, event.messageId);
  if (!hasRouteDiagnosticContent(incoming)) return prev;

  const isNewTurn =
    Boolean(event.messageId) &&
    Boolean(prev.turnMessageId) &&
    event.messageId !== prev.turnMessageId;
  if (isNewTurn || !hasRouteDiagnosticContent(prev)) return incoming;

  const domainSet = new Set<string>(prev.domains);
  for (const d of incoming.domains) domainSet.add(d);

  const skillMap = new Map<string, LoadedCapabilityEntry>(prev.unlockedSkills.map((s) => [s.key, s]));
  for (const s of incoming.unlockedSkills) upsertCapability(skillMap, s);

  const otherMap = new Map<string, LoadedCapabilityEntry>(prev.otherCapabilities.map((c) => [c.key, c]));
  for (const c of incoming.otherCapabilities) upsertCapability(otherMap, c);

  return {
    turnMessageId: event.messageId ?? prev.turnMessageId,
    domains: Array.from(domainSet),
    unlockedSkills: Array.from(skillMap.values()),
    otherCapabilities: Array.from(otherMap.values()),
  };
}

export function formatDomainLabel(domainId: string, zh = language() === "zh"): string {
  return domainDisplayName(domainId, zh) ?? domainId;
}

export function formatCapabilityChipLabel(entry: LoadedCapabilityEntry): string {
  const base = entry.kind === "mcp" && entry.source ? `${entry.source} · ${entry.name}` : entry.name;
  return entry.count > 1 ? `${base} ×${entry.count}` : base;
}

export function formatDiagnosticSummary(input: {
  readonly domainCount: number;
  readonly skillCount: number;
  readonly toolCount: number;
  readonly contextCount: number;
  readonly errorCount: number;
  readonly zh?: boolean;
}): string {
  const strings = s3(input.zh ?? language() === "zh");
  const parts: string[] = [];
  if (input.domainCount > 0) parts.push(strings.routingSummaryDomains(input.domainCount));
  if (input.skillCount > 0) parts.push(strings.routingSummarySkills(input.skillCount));
  if (input.contextCount > 0) parts.push(strings.routingSummaryContexts(input.contextCount));
  if (parts.length === 0 && input.toolCount > 0) parts.push(String(input.toolCount));
  if (input.errorCount > 0) parts.push(strings.routingSummaryErrors(input.errorCount));
  return parts.join(" · ");
}
