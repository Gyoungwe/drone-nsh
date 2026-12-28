import { batch, signal, Text } from "nsh";
import type { AskRequest, DroneClient, DroneEvent, PermissionRequest, SessionDetail } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { EditorialModal, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { isWideApprovalRequest } from "./approval-display";
import { sanitizeErrorSnippet } from "./approval-mcp";
import { createAnswerDraft, InlineAskCard } from "./InlineAskCard";
import { PermissionApprovalCard } from "./PermissionApprovalCard";

type Review = AskRequest | PermissionRequest;
const key = (item: Review) => ("questions" in item ? "ask:" : "permission:") + item.requestId;

export interface ReviewSubmitOptions {
  readonly client?: DroneClient;
  readonly reconcileAfter?: boolean;
}

const EXPLICIT_STALE_CODES = new Set([
  "APPROVAL_EXPIRED",
  "APPROVAL_NOT_FOUND",
  "ASK_EXPIRED",
  "ASK_NOT_FOUND",
  "ALREADY_RESOLVED",
]);

const STALE_APPROVAL_MSG_RE =
  /(?:^|[\s:(\[])(?:(?:approval|permission|ask)(?:\s+request)?\s+(?:(?:has|is)\s+)?(?:expired|not\s+found|already\s+(?:been\s+)?(?:resolved|handled|approved|denied|answered|settled))|(?:unknown|missing|expired|stale)\s+(?:permission|approval|ask)(?:\s+request)?)|(?:审批|授权|权限请求|确认请求|提问|询问)(?:请求)?(?:已失效|已过期|已处理|不存在)/i;

export function isStaleApprovalError(err: unknown): boolean {
  if (!err) return false;
  const obj = typeof err === "object" ? (err as { code?: unknown; status?: unknown; statusCode?: unknown }) : null;
  const status = typeof obj?.status === "number" ? obj.status : typeof obj?.statusCode === "number" ? obj.statusCode : undefined;
  if (status !== undefined && (status === 401 || status === 403 || status === 408 || status === 429 || status >= 500)) return false;
  const code = typeof obj?.code === "string" ? obj.code.trim().toUpperCase() : "";
  if (EXPLICIT_STALE_CODES.has(code)) return true;
  if (code && code !== "NOT_FOUND") return false;
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return Boolean(message && STALE_APPROVAL_MSG_RE.test(message));
}

export function formatReviewError(err: unknown, isZh = language() === "zh"): string {
  const rawCode = (err as { code?: unknown } | null)?.code;
  const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
  if (code === "TIMEOUT") return isZh ? "等待时间过长，请稍后重试。" : "The request took too long. Try again shortly.";
  if (code === "PERMISSION_DENIED" || code === "FORBIDDEN" || code === "UNAUTHORIZED") {
    return isZh ? "没有操作权限，请检查访问权限。" : "Check your access permissions and try again.";
  }
  if (code === "BUSY") return isZh ? "当前任务较多，请稍后重试。" : "The workspace is busy. Try again shortly.";
  if (code === "SERVICE_UNAVAILABLE") return isZh ? "后台服务暂不可用，请稍后重试。" : "Service temporarily unavailable. Try again shortly.";
  if (code === "NOT_FOUND") return isZh ? "找不到所选内容，请刷新后再试。" : "This item is unavailable. Refresh and try again.";
  if (isZh === (language() === "zh")) {
    const known = actionError(err, "", "");
    if (known) return known;
  }
  const rawMessage = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (/pipe disconnected|econnreset|econnrefused|socket hang up/i.test(rawMessage)) {
    return isZh ? "与后台连接已断开，请重连后再试。" : "Disconnected from backend. Reconnect and try again.";
  }
  if (/timeout|timed out/i.test(rawMessage)) {
    return isZh ? "等待时间过长，请稍后重试。" : "The request took too long. Try again shortly.";
  }
  const safe = sanitizeErrorSnippet(rawMessage);
  if (safe) {
    const snippet = safe.length > 140 ? `${safe.slice(0, 137)}...` : safe;
    return isZh ? `操作未完成：${snippet}` : `Action failed: ${snippet}`;
  }
  return isZh ? "操作未完成，请重试。" : "Action did not complete. Please retry.";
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
    batch(() => {
      pending.set([]);
      processed.set(0);
      later.set(false);
      busy.set(false);
      errorMessage.set(null);
    });
  }

  function enqueue(request: Review) {
    const id = key(request);
    if (offline || settled.has(id) || pending().some(item => key(item) === id)) return;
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

  return { pending, later, processed, busy, failed, errorMessage, reset, receive, restore, submit };
}

export function ReviewDialogs(props: { reviews: ReturnType<typeof createReviews>; client: DroneClient }) {
  const reviews = props.reviews;
  const isZh = () => language() === "zh";
  const defer = () => { if (!reviews.busy()) reviews.later.set(true); };
  const position = () => {
    const len = reviews.pending().length;
    if (len === 0) return "";
    const total = reviews.processed() + len;
    const cur = Math.min(reviews.processed() + 1, total);
    return isZh() ? `第 ${cur}/${total} 条` : `${cur} of ${total}`;
  };
  return (
    <Each of={reviews.pending().slice(0, 1)} key={key}>
      {entry => {
        const item = entry();
        const ask = "questions" in item;
        const draft = ask ? createAnswerDraft() : undefined;
        const title = () => ask ? (isZh() ? "待确认问题" : "Questions to confirm") : (isZh() ? "操作审批" : "Action approval");
        return (
          <EditorialModal
            open={!reviews.later()}
            testID="review-dialog"
            backdropTestID="review-backdrop"
            title={title()}
            badgeText={position()}
            badgeTestID="review-position"
            tone={ask ? "default" : "danger"}
            size={ask || isWideApprovalRequest(item) ? "lg" : "md"}
            closeOnBackdropClick={false}
            closeOnEscape={!reviews.busy()}
            animation="none"
            onClose={defer}
            headerTrailing={
              <V2Button testID="review-later" variant="ghost" size="sm" disabled={reviews.busy()} onPress={defer}>
                {isZh() ? "稍后" : "Later"}
              </V2Button>
            }
          >
            <If when={Boolean(reviews.errorMessage())}>
              <Text testID="review-error" role="alert" style={{ color: palette().destructive, fontSize: 12 }}>
                {reviews.errorMessage() ?? ""}
              </Text>
            </If>
            {ask ? (
              <InlineAskCard request={item} draft={draft} busy={reviews.busy()}
                onSubmit={(id, answers) =>
                  reviews.submit(item, () => props.client.sessions.respondAsk(id, answers), { client: props.client })} />
            ) : (
              <PermissionApprovalCard request={item} busy={reviews.busy()}
                onDecision={(id, decision) =>
                  reviews.submit(item, () => props.client.ops.approveAction(id, decision), {
                    client: props.client,
                    reconcileAfter: decision === "session" || decision === "always",
                  })} />
            )}
          </EditorialModal>
        );
      }}
    </Each>
  );
}
