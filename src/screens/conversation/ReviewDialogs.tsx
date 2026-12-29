import { batch, signal, Text } from "nsh";
import type { AskRequest, DroneClient, DroneEvent, PermissionRequest, SessionDetail } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { isWideApprovalRequest } from "./approval-display";
import { sanitizeContextualOptions } from "./ContextualApprovalCard";
import { PermissionApprovalCard } from "./PermissionApprovalCard";
import { createSessionProposalReceiptTracker } from "./proposal-receipt-store";
import {
  formatReviewError,
  isBlockingReviewRequest,
  isStaleApprovalError,
  type Review,
  reviewKey as key,
  shouldReconcileAfterDecision,
} from "./review-errors";

export {
  formatReviewError,
  isBlockingReviewRequest,
  isStaleApprovalError,
  shouldReconcileAfterDecision,
};

export interface ReviewSubmitOptions {
  readonly client?: DroneClient;
  readonly reconcileAfter?: boolean;
}

interface ParsedSessionSnapshot {
  readonly sessionId: string;
  readonly items: Review[];
  readonly hasPermField: boolean;
  readonly hasAskField: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const isValidPerm = (v: unknown): v is PermissionRequest => isObj(v) && typeof v.requestId === "string" && Boolean(v.requestId.trim()) && !("questions" in v);
const isValidAsk = (v: unknown): v is AskRequest => isObj(v) && typeof v.requestId === "string" && Boolean(v.requestId.trim()) && Array.isArray(v.questions);

function collectValidated<T extends Review>(
  listVal: unknown,
  singleVal: unknown,
  guard: (v: unknown) => v is T,
  metaId: string,
): T[] | null {
  const out: T[] = [];
  if (listVal !== undefined) {
    if (!Array.isArray(listVal)) return null;
    for (const item of listVal) {
      if (!guard(item)) return null;
      if (!item.sessionId || item.sessionId === metaId) out.push(item);
    }
  } else if (singleVal !== undefined) {
    if (!guard(singleVal)) return null;
    if (!singleVal.sessionId || singleVal.sessionId === metaId) out.push(singleVal);
  }
  return out;
}

function parseSessionSnapshot(detail: unknown, expectedSessionId?: string): ParsedSessionSnapshot | null {
  if (!isObj(detail) || !isObj(detail.meta)) return null;
  const metaId = detail.meta.id;
  if (typeof metaId !== "string" || !metaId.trim()) return null;
  if (expectedSessionId && metaId !== expectedSessionId) return null;

  const hasPermField = Object.prototype.hasOwnProperty.call(detail, "pendingPermissions") || Object.prototype.hasOwnProperty.call(detail, "pendingPermission");
  const hasAskField = Object.prototype.hasOwnProperty.call(detail, "pendingAsks") || Object.prototype.hasOwnProperty.call(detail, "pendingAsk");
  if (!hasPermField && !hasAskField) return null;

  const perms = collectValidated(detail.pendingPermissions, detail.pendingPermission, isValidPerm, metaId);
  const asks = collectValidated(detail.pendingAsks, detail.pendingAsk, isValidAsk, metaId);
  if (!perms || !asks) return null;
  return { sessionId: metaId, items: [...perms, ...asks], hasPermField, hasAskField };
}

function insertReview(queue: Review[], request: Review) {
  const nextAsk = queue.findIndex((item, index) => index > 0 && "questions" in item);
  if (!("questions" in request) && nextAsk >= 0) queue.splice(nextAsk, 0, request);
  else queue.push(request);
}

export function createReviews() {
  const pending = signal<Review[]>([]);
  const processed = signal(0);
  const later = signal(false);
  const busy = signal(false);
  const errorMessage = signal<string | null>(null);
  const failed = () => errorMessage() !== null;
  const settled = new Set<string>();
  const itemArrivalSeq = new Map<string, number>();
  const proposalReceipts = createSessionProposalReceiptTracker();
  let arrivalSeq = 0;
  let syncEpoch = 0;
  let appliedSyncEpoch = 0;
  let submitToken = 0;
  let generation = 0;
  let offline = false;

  function reset(disconnected = false) {
    generation++;
    syncEpoch++;
    appliedSyncEpoch = syncEpoch;
    submitToken++;
    arrivalSeq = 0;
    offline = disconnected;
    settled.clear();
    itemArrivalSeq.clear();
    proposalReceipts.clear();
    batch(() => {
      pending.set([]);
      processed.set(0);
      later.set(false);
      busy.set(false);
      errorMessage.set(null);
    });
  }

  function enqueue(request: Review) {
    if (offline) return;
    if (!("questions" in request)) proposalReceipts.recordRequest(request);
    const id = key(request);
    if (settled.has(id) || pending().some(item => key(item) === id)) return;
    itemArrivalSeq.set(id, ++arrivalSeq);
    const queue = pending().slice();
    insertReview(queue, request);
    pending.set(queue);
  }

  function reconcile(detail: unknown, options?: { readonly sessionId?: string; readonly pruneBeforeSeq?: number }) {
    if (offline) return;
    const snapshot = parseSessionSnapshot(detail, options?.sessionId);
    if (!snapshot) return;
    const targetSessionId = options?.sessionId ?? snapshot.sessionId;
    const pruneBeforeSeq = options?.pruneBeforeSeq ?? 0;
    const serverKeys = new Set(snapshot.items.map(key));
    const prev = pending();
    const next: Review[] = [];
    let removedCount = 0;

    for (const item of prev) {
      const id = key(item);
      const isAsk = "questions" in item;
      const keep =
        Boolean(item.sessionId && item.sessionId !== targetSessionId) ||
        (isAsk ? !snapshot.hasAskField : !snapshot.hasPermField) ||
        (itemArrivalSeq.get(id) ?? 0) > pruneBeforeSeq ||
        (serverKeys.has(id) && !settled.has(id));
      if (keep) next.push(item);
      else {
        settled.add(id);
        itemArrivalSeq.delete(id);
        removedCount++;
      }
    }
    for (const item of snapshot.items) {
      if (!("questions" in item)) proposalReceipts.recordRequest(item);
      const id = key(item);
      if (settled.has(id) || next.some(existing => key(existing) === id)) continue;
      itemArrivalSeq.set(id, 0);
      insertReview(next, item);
    }

    batch(() => {
      if (next.length === 0) {
        busy.set(false);
        errorMessage.set(null);
        later.set(false);
        processed.set(0);
        pending.set([]);
        return;
      }
      if (prev[0] !== next[0]) {
        busy.set(false);
        errorMessage.set(null);
        later.set(false);
      }
      if (removedCount > 0) processed.set(processed() + removedCount);
      pending.set(next);
    });
  }

  function restore(detail: SessionDetail) {
    reconcile(detail);
  }

  function resolve(id: string, keepBusy = false) {
    settled.add(id);
    itemArrivalSeq.delete(id);
    const items = pending();
    const next = items.filter(item => key(item) !== id);
    if (items.length === next.length) return;
    batch(() => {
      if (items[0] !== next[0]) {
        if (!keepBusy || next.length === 0) busy.set(false);
        errorMessage.set(null);
        later.set(false);
      }
      processed.set(next.length ? processed() + 1 : 0);
      pending.set(next);
    });
  }

  async function syncFromServer(sessionId: string, client: DroneClient | undefined, expectedGen: number) {
    if (!client || !sessionId || offline) return;
    const requestArrivalSeq = arrivalSeq;
    const thisSyncEpoch = ++syncEpoch;
    try {
      const detail = await client.sessions.get(sessionId);
      if (generation !== expectedGen || offline || thisSyncEpoch < appliedSyncEpoch) return;
      appliedSyncEpoch = thisSyncEpoch;
      reconcile(detail, { sessionId, pruneBeforeSeq: requestArrivalSeq });
    } catch {
      // Best-effort reconciliation; retain local queue when session reload fails.
    }
  }

  function receive(event: DroneEvent, sessionId: string, client: DroneClient) {
    if (event.type === "connection_state") {
      if (event.state !== "connected") reset(true);
      else if (offline) {
        reset();
        const current = generation;
        void syncFromServer(sessionId, client, current);
      }
    } else if (event.type === "permission_resolved") resolve("permission:" + event.requestId);
    else if (event.type === "resource_proposal_receipt") { if (!offline) proposalReceipts.ingestEvent(event, sessionId); }
    else if (event.type === "ask_resolved" && event.sessionId === sessionId) resolve("ask:" + event.requestId);
    else if ((event.type === "permission_request" || event.type === "ask_request") && event.request.sessionId === sessionId)
      enqueue(event.request);
  }

  async function submit(item: Review, send: () => Promise<void>, options?: ReviewSubmitOptions) {
    if (busy() || item !== pending()[0] || later()) return;
    const current = generation;
    const myToken = ++submitToken;
    const itemId = key(item);
    busy.set(true);
    errorMessage.set(null);
    const finishSync = async (holdBusy: boolean) => {
      if (!options?.client || !item.sessionId || submitToken !== myToken) return;
      if (holdBusy) busy.set(true);
      try {
        await syncFromServer(item.sessionId, options.client, current);
      } finally {
        if (generation === current && submitToken === myToken) busy.set(false);
      }
    };
    try {
      await send();
      if (generation !== current) return;
      const shouldReconcile = Boolean(
        options?.reconcileAfter && options.client && item.sessionId &&
        pending().some(p => key(p) !== itemId && p.sessionId === item.sessionId),
      );
      resolve(itemId, shouldReconcile);
      if (shouldReconcile && pending().some(p => p.sessionId === item.sessionId)) await finishSync(true);
      else if (generation === current && submitToken === myToken && pending().length === 0) busy.set(false);
    } catch (err) {
      if (generation !== current) return;
      if (isStaleApprovalError(err)) {
        const hasMore = Boolean(options?.client && item.sessionId && pending().some(p => key(p) !== itemId && p.sessionId === item.sessionId));
        resolve(itemId, hasMore);
        await finishSync(hasMore);
        return;
      }
      if (pending()[0] === item && submitToken === myToken) {
        busy.set(false);
        errorMessage.set(formatReviewError(err));
      }
    }
  }

  return {
    pending,
    later,
    processed,
    busy,
    failed,
    errorMessage,
    latestProposalReceipt: proposalReceipts.latestReceipt,
    getProposalReceipt: proposalReceipts.getReceipt,
    dismissProposalReceipt: proposalReceipts.dismissLatest,
    reset,
    receive,
    restore,
    submit,
  };
}

export function ReviewDialogs(props: {
  reviews: ReturnType<typeof createReviews>;
  client: DroneClient;
  projectCwd?: string;
  active?: boolean;
  focused?: boolean;
}) {
  const reviews = props.reviews;
  const isZh = () => language() === "zh";
  const defer = () => { if (!reviews.busy()) reviews.later.set(true); };
  const modalVisible = () => !reviews.later() && props.active !== false;
  const shortcutsActive = () => modalVisible() && props.focused !== false;
  const position = () => {
    const len = reviews.pending().length;
    const total = reviews.processed() + len;
    if (len === 0 || total <= 1) return "";
    const cur = Math.min(reviews.processed() + 1, total);
    return isZh() ? `第 ${cur}/${total} 条` : `${cur} of ${total}`;
  };
  const blockingItems = () =>
    reviews.pending().slice(0, 1).filter((item): item is PermissionRequest => isBlockingReviewRequest(item));
  return (
    <Each of={blockingItems()} key={key}>
      {(entry) => {
        const item = entry();
        const opts = sanitizeContextualOptions(item);
        const hasContextualEscape = opts.some((o) => o.effect === "deny" || o.shortcut?.toLowerCase() === "esc");
        const title = () =>
          item.scenario === "bash_irreversible"
            ? (isZh() ? "高风险不可逆操作确认" : "Irreversible command confirmation")
            : item.scenario === "protected_write"
              ? (isZh() ? "受保护路径写入确认" : "Protected write confirmation")
              : (isZh() ? "高风险操作审批" : "High-risk approval");
        return (
          <EditorialModal
            open={modalVisible()}
            testID="review-dialog"
            backdropTestID="review-backdrop"
            title={title()}
            badgeText={position()}
            badgeTestID="review-position"
            tone="danger"
            size={isWideApprovalRequest(item) ? "lg" : "md"}
            closeOnBackdropClick={false}
            closeOnEscape={!hasContextualEscape && !reviews.busy() && modalVisible()}
            autoFocus={false}
            animation="none"
            onClose={defer}
            headerTrailing={
              <V2Button testID="review-later" variant="ghost" size="sm" disabled={reviews.busy()} onPress={defer}>
                {isZh() ? "稍后" : "Later"}
              </V2Button>
            }
          >
            <If when={Boolean(reviews.errorMessage())}>
              <Text testID="review-error" role="alert" style={{ color: palette().destructive, fontSize: TYPOGRAPHY.fontSize.xs }}>
                {reviews.errorMessage() ?? ""}
              </Text>
            </If>
            <PermissionApprovalCard
              request={item}
              client={props.client}
              projectCwd={props.projectCwd}
              busy={reviews.busy()}
              inline={false}
              shortcutsEnabled={shortcutsActive()}
              onDecision={(id, decision) =>
                reviews.submit(item, () => props.client.ops.approveAction(id, decision), {
                  client: props.client,
                  reconcileAfter: shouldReconcileAfterDecision(item, decision),
                })
              }
            />
          </EditorialModal>
        );
      }}
    </Each>
  );
}
