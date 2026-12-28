import { batch, signal, Text } from "nsh";
import type { AskRequest, DroneClient, DroneEvent, PermissionRequest, SessionDetail } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { EditorialModal, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { isWideApprovalRequest } from "./approval-display";
import { createAnswerDraft, InlineAskCard } from "./InlineAskCard";
import { PermissionApprovalCard } from "./PermissionApprovalCard";

type Review = AskRequest | PermissionRequest;
const key = (item: Review) => ("questions" in item ? "ask:" : "permission:") + item.requestId;

export interface ReviewSubmitOptions {
  readonly client?: DroneClient;
  readonly reconcileAfter?: boolean;
}

const STALE_APPROVAL_RE =
  /\bnot[\s_-]?found\b|approval\s+expired|already\s+(?:resolved|handled|approved|denied|settled)|unknown\s+(?:permission|approval)\s+request|已失效|已过期|已处理/i;

export function isStaleApprovalError(err: unknown): boolean {
  const rawCode = (err as { code?: unknown } | null)?.code;
  const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
  if (code === "NOT_FOUND" || code === "APPROVAL_EXPIRED" || code === "ALREADY_RESOLVED" || code === "EXPIRED") {
    return true;
  }
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return Boolean(message && STALE_APPROVAL_RE.test(message));
}

export function formatReviewError(err: unknown, isZh = language() === "zh"): string {
  const known = actionError(err, "", "");
  if (known) return known;
  const rawMessage = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = rawMessage.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (/pipe disconnected/i.test(cleaned)) {
    return isZh ? "与后台连接已断开，请重连后再试。" : "Disconnected from backend. Reconnect and try again.";
  }
  if (cleaned && !/^pipe invoke failed$/i.test(cleaned)) {
    const snippet = cleaned.length > 140 ? `${cleaned.slice(0, 137)}...` : cleaned;
    return isZh ? `操作未完成：${snippet}` : `Action failed: ${snippet}`;
  }
  return isZh ? "操作未完成，请重试。" : "Action did not complete. Please retry.";
}

function extractPendingReviews(detail: SessionDetail): Review[] {
  const perms = detail.pendingPermissions ?? (detail.pendingPermission ? [detail.pendingPermission] : []);
  const asks = detail.pendingAsks ?? (detail.pendingAsk ? [detail.pendingAsk] : []);
  return [...perms, ...asks];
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
  let generation = 0;
  let offline = false;

  function reset(disconnected = false) {
    generation++;
    offline = disconnected;
    settled.clear();
    batch(() => {
      pending.set([]);
      processed.set(0);
      later.set(false);
      busy.set(false);
      errorMessage.set(null);
    });
  }

  function enqueue(request: Review) {
    if (offline || settled.has(key(request)) || pending().some(item => key(item) === key(request))) return;
    const queue = pending().slice();
    insertReview(queue, request);
    pending.set(queue);
  }

  function restore(detail: SessionDetail) {
    if (offline) return;
    const serverItems = extractPendingReviews(detail);
    const serverKeys = new Set(serverItems.map(key));
    const prev = pending();
    const next: Review[] = [];
    let removedCount = 0;

    for (const item of prev) {
      const id = key(item);
      if (serverKeys.has(id) && !settled.has(id)) next.push(item);
      else {
        settled.add(id);
        removedCount++;
      }
    }
    for (const item of serverItems) {
      const id = key(item);
      if (settled.has(id) || next.some(existing => key(existing) === id)) continue;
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

  function resolve(id: string) {
    settled.add(id);
    const items = pending();
    const next = items.filter(item => key(item) !== id);
    if (items.length === next.length) return;
    batch(() => {
      if (items[0] !== next[0]) {
        busy.set(false);
        errorMessage.set(null);
        later.set(false);
      }
      processed.set(next.length ? processed() + 1 : 0);
      pending.set(next);
    });
  }

  async function syncFromServer(sessionId: string, client: DroneClient | undefined, expectedGen: number) {
    if (!client || !sessionId || offline) return;
    try {
      const detail = await client.sessions.get(sessionId);
      if (generation === expectedGen && !offline) restore(detail);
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
    busy.set(true);
    errorMessage.set(null);
    try {
      await send();
      if (generation !== current) return;
      resolve(key(item));
      if (options?.reconcileAfter && pending().length > 0 && item.sessionId) {
        await syncFromServer(item.sessionId, options.client, current);
      }
    } catch (err) {
      if (generation !== current) return;
      if (isStaleApprovalError(err)) {
        resolve(key(item));
        if (item.sessionId) await syncFromServer(item.sessionId, options?.client, current);
        return;
      }
      if (pending()[0] === item) {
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
    const cur = reviews.processed() + 1;
    const total = reviews.processed() + reviews.pending().length;
    return isZh() ? `第 ${cur}/${total} 条` : `${cur} of ${total}`;
  };
  return (
    <Each of={reviews.pending().slice(0, 1)} key={key}>
      {entry => {
        const item = entry();
        const ask = "questions" in item;
        const draft = ask ? createAnswerDraft() : undefined;
        const title = () =>
          ask
            ? (isZh() ? "待确认问题" : "Questions to confirm")
            : (isZh() ? "操作审批" : "Action approval");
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
              <Text testID="review-error" style={{ color: palette().destructive, fontSize: 12 }}>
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
