import { signal } from "nsh";
import type {
  DroneClient,
  DroneEvent,
  PermissionRequest,
  ProtocolResourceProposalApplyReceipt,
  ResourceProposalReceiptEvent,
} from "../../client";

const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_TRACKED_PROPOSALS = 32;

function isSafePlainRecord(raw: unknown): raw is Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.keys(raw)) {
    if (PROTOTYPE_KEYS.has(key)) return false;
  }
  return true;
}

/** Validates an inbound `resource_proposal_receipt` event before trusting its payload. */
export function isValidProposalReceiptEvent(event: DroneEvent): event is ResourceProposalReceiptEvent {
  if (!event || event.type !== "resource_proposal_receipt") return false;
  if (typeof event.sessionId !== "string" || !event.sessionId.trim()) return false;
  if (!isSafePlainRecord(event.receipt)) return false;
  const rec = event.receipt as Record<string, unknown>;
  if (typeof rec.targetId !== "string" || !rec.targetId.trim()) return false;
  if (typeof rec.applied !== "boolean") return false;
  return true;
}

/** Resolves the canonical requestId from a receipt event; returns null if top-level and receipt IDs disagree. */
export function resolveReceiptEventRequestId(event: ResourceProposalReceiptEvent): string | null {
  const topId = typeof event.requestId === "string" ? event.requestId.trim() : "";
  const recId = typeof event.receipt.requestId === "string" ? event.receipt.requestId.trim() : "";
  if (topId && recId && topId !== recId) return null;
  return topId || recId || null;
}

/** Strictly binds a `resource_proposal_receipt` event to a specific `(sessionId, requestId, targetId)`. */
export function matchesProposalRequest(
  event: ResourceProposalReceiptEvent,
  request: PermissionRequest,
): boolean {
  if (!request.sessionId || event.sessionId !== request.sessionId) return false;
  if (event.receipt.sessionId && event.receipt.sessionId !== request.sessionId) return false;
  const reqId = resolveReceiptEventRequestId(event);
  if (!reqId || reqId !== request.requestId) return false;
  const expectedTarget = request.resourceProposalContext?.targetId;
  if (expectedTarget && event.receipt.targetId && event.receipt.targetId !== expectedTarget) return false;
  return true;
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

  function recordRequest(request: PermissionRequest) {
    if (request.scenario !== "resource_proposal" || !request.requestId) return;
    knownRequests.set(request.requestId, request);
    if (knownRequests.size > MAX_TRACKED_PROPOSALS) {
      const oldestKey = knownRequests.keys().next().value;
      if (oldestKey !== undefined) knownRequests.delete(oldestKey);
    }
  }

  function ingestEvent(event: DroneEvent, sessionId: string): boolean {
    if (!sessionId || !isValidProposalReceiptEvent(event)) return false;
    if (event.sessionId !== sessionId) return false;
    if (event.receipt.sessionId && event.receipt.sessionId !== sessionId) return false;
    const reqId = resolveReceiptEventRequestId(event);
    if (!reqId) return false;
    const matched = knownRequests.get(reqId);
    if (!matched || !matchesProposalRequest(event, matched)) return false;
    receiptsByRequestId.update((prev) => ({ ...prev, [reqId]: event.receipt }));
    latestReceipt.set({ request: matched, receipt: event.receipt });
    return true;
  }

  function getReceipt(requestId: string): ProtocolResourceProposalApplyReceipt | null {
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
