import { signal } from "nsh";
import type {
  DroneClient,
  DroneEvent,
  PermissionRequest,
  ProtocolResourceProposalApplyReceipt,
  ResourceProposalReceiptEvent,
} from "../../client";
import { validateResourceProposal } from "./resource-proposal-model";

const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CONTROL_OR_FORMAT_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const MAX_TRACKED_PROPOSALS = 32;

function hasSafePlainShape(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.keys(raw)) {
    if (PROTOTYPE_KEYS.has(key)) return false;
  }
  return true;
}

function isSafeId(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || raw !== trimmed) return false;
  if (CONTROL_OR_FORMAT_RE.test(raw) || PROTOTYPE_KEYS.has(raw.toLowerCase())) return false;
  return true;
}

/** Validates an inbound `resource_proposal_receipt` event before trusting its payload. */
export function isValidProposalReceiptEvent(event: DroneEvent): event is ResourceProposalReceiptEvent {
  if (!hasSafePlainShape(event) || event.type !== "resource_proposal_receipt") return false;
  if (!isSafeId(event.sessionId)) return false;
  if (event.requestId !== undefined && !isSafeId(event.requestId)) return false;
  if (!hasSafePlainShape(event.receipt)) return false;
  const rec = event.receipt as unknown as Record<string, unknown>;
  if (rec.requestId !== undefined && !isSafeId(rec.requestId)) return false;
  if (rec.sessionId !== undefined && !isSafeId(rec.sessionId)) return false;
  if (
    typeof rec.targetId !== "string" ||
    !rec.targetId.trim() ||
    rec.targetId !== rec.targetId.trim() ||
    CONTROL_OR_FORMAT_RE.test(rec.targetId)
  ) {
    return false;
  }
  if (typeof rec.applied !== "boolean") return false;
  return true;
}

/** Resolves the canonical requestId from a receipt event; returns null if malformed or IDs disagree. */
export function resolveReceiptEventRequestId(event: ResourceProposalReceiptEvent): string | null {
  if (event.requestId !== undefined && !isSafeId(event.requestId)) return null;
  if (event.receipt.requestId !== undefined && !isSafeId(event.receipt.requestId)) return null;
  const topId = event.requestId ?? "";
  const recId = event.receipt.requestId ?? "";
  if (topId && recId && topId !== recId) return null;
  return topId || recId || null;
}

/** Strictly binds a `resource_proposal_receipt` event to a trusted `(sessionId, requestId, targetId)`. */
export function matchesProposalRequest(
  event: ResourceProposalReceiptEvent,
  request: PermissionRequest,
): boolean {
  if (!hasSafePlainShape(request) || request.scenario !== "resource_proposal") return false;
  if (!isSafeId(request.sessionId) || !isSafeId(request.requestId)) return false;
  if (event.sessionId !== request.sessionId) return false;
  if (event.receipt.sessionId !== undefined && event.receipt.sessionId !== request.sessionId) return false;
  const reqId = resolveReceiptEventRequestId(event);
  if (!reqId || reqId !== request.requestId) return false;
  const expectedTarget = request.resourceProposalContext?.targetId;
  if (typeof expectedTarget !== "string" || !expectedTarget.trim() || event.receipt.targetId !== expectedTarget) {
    return false;
  }
  // Fail-closed: high-risk, unknown-risk, or untrusted proposals must never accept apply receipts.
  return validateResourceProposal(request, false).trusted;
}

/** Subscribes to live `resource_proposal_receipt` events strictly bound to the active request and session. */
export function subscribeProposalReceiptForRequest(
  client: DroneClient | undefined,
  getRequest: () => PermissionRequest,
  onReceipt: (receipt: ProtocolResourceProposalApplyReceipt) => void,
): () => void {
  const events = client?.events;
  if (!events || typeof events.subscribe !== "function") return () => {};
  return events.subscribe((event: DroneEvent) => {
    if (!isValidProposalReceiptEvent(event)) return;
    if (!matchesProposalRequest(event, getRequest())) return;
    onReceipt(event.receipt);
  });
}

export interface SettledProposalReceiptEntry {
  readonly request: PermissionRequest;
  readonly receipt: ProtocolResourceProposalApplyReceipt;
}

/**
 * Session-scoped tracker that pairs `resource_proposal` requests with real-time
 * `resource_proposal_receipt` events. Wiped on session switch / disconnect to prevent bleed.
 */
export function createSessionProposalReceiptTracker() {
  const knownRequests = new Map<string, PermissionRequest>();
  const receiptsByRequestId = signal<Readonly<Record<string, ProtocolResourceProposalApplyReceipt>>>({});
  const latestReceipt = signal<SettledProposalReceiptEntry | null>(null);

  function pruneReceiptKey(keyToRemove: string) {
    receiptsByRequestId.update((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, keyToRemove)) return prev;
      const next = { ...prev };
      delete next[keyToRemove];
      return next;
    });
  }

  function recordRequest(request: PermissionRequest) {
    if (
      !hasSafePlainShape(request) ||
      request.scenario !== "resource_proposal" ||
      !isSafeId(request.requestId) ||
      !isSafeId(request.sessionId)
    ) {
      return;
    }
    if (!validateResourceProposal(request, false).trusted) return;
    knownRequests.delete(request.requestId);
    knownRequests.set(request.requestId, request);
    while (knownRequests.size > MAX_TRACKED_PROPOSALS) {
      const oldestKey = knownRequests.keys().next().value;
      if (oldestKey === undefined) break;
      knownRequests.delete(oldestKey);
      pruneReceiptKey(oldestKey);
    }
  }

  function ingestEvent(event: DroneEvent, sessionId: string): boolean {
    if (!isSafeId(sessionId) || !isValidProposalReceiptEvent(event)) return false;
    if (event.sessionId !== sessionId) return false;
    if (event.receipt.sessionId !== undefined && event.receipt.sessionId !== sessionId) return false;
    const reqId = resolveReceiptEventRequestId(event);
    if (!reqId) return false;
    const matched = knownRequests.get(reqId);
    if (!matched || !matchesProposalRequest(event, matched)) return false;
    receiptsByRequestId.update((prev) => {
      const next: Record<string, ProtocolResourceProposalApplyReceipt> = {};
      for (const k of Object.keys(prev)) {
        if (k !== reqId && knownRequests.has(k)) next[k] = prev[k]!;
      }
      next[reqId] = event.receipt;
      const keys = Object.keys(next);
      while (keys.length > MAX_TRACKED_PROPOSALS) {
        const drop = keys.shift();
        if (drop !== undefined) delete next[drop];
      }
      return next;
    });
    latestReceipt.set({ request: matched, receipt: event.receipt });
    return true;
  }

  function getReceipt(requestId: string): ProtocolResourceProposalApplyReceipt | null {
    if (!isSafeId(requestId)) return null;
    const map = receiptsByRequestId();
    return Object.prototype.hasOwnProperty.call(map, requestId) ? map[requestId]! : null;
  }

  function dismissLatest() {
    latestReceipt.set(null);
  }

  function clear() {
    knownRequests.clear();
    receiptsByRequestId.set({});
    latestReceipt.set(null);
  }

  return { recordRequest, ingestEvent, getReceipt, latestReceipt, dismissLatest, clear };
}
