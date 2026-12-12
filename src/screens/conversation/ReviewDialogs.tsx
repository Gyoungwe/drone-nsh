import { batch, signal, Text, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import type { AskRequest, DroneClient, DroneEvent, PermissionRequest, SessionDetail } from "../../client";
import { V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { createAnswerDraft, InlineAskCard } from "./InlineAskCard";
import { PermissionApprovalCard } from "./PermissionApprovalCard";

type Review = AskRequest | PermissionRequest;
const key = (item: Review) => ("questions" in item ? "ask:" : "permission:") + item.requestId;

export function createReviews() {
  const pending = signal<Review[]>([]);
  const processed = signal(0);
  const later = signal(false);
  const busy = signal(false);
  const failed = signal(false);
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
      failed.set(false);
    });
  }

  function enqueue(request: Review) {
    if (offline || settled.has(key(request)) || pending().some(item => key(item) === key(request))) return;
    const queue = pending().slice();
    const nextAsk = queue.findIndex((item, index) => index > 0 && "questions" in item);
    if (!("questions" in request) && nextAsk >= 0) queue.splice(nextAsk, 0, request);
    else queue.push(request);
    pending.set(queue);
  }

  function restore(detail: SessionDetail) {
    batch(() => {
      for (const item of detail.pendingPermissions ?? (detail.pendingPermission ? [detail.pendingPermission] : [])) enqueue(item);
      for (const item of detail.pendingAsks ?? (detail.pendingAsk ? [detail.pendingAsk] : [])) enqueue(item);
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
        failed.set(false);
        later.set(false);
      }
      processed.set(next.length ? processed() + 1 : 0);
      pending.set(next);
    });
  }

  function receive(event: DroneEvent, sessionId: string, client: DroneClient) {
    if (event.type === "connection_state") {
      if (event.state !== "connected") reset(true);
      else if (offline) {
        reset();
        const current = generation;
        void client.sessions.get(sessionId).then(detail => {
          if (generation === current) restore(detail);
        }).catch(() => {});
      }
    } else if (event.type === "permission_resolved") resolve("permission:" + event.requestId);
    else if (event.type === "ask_resolved" && event.sessionId === sessionId) resolve("ask:" + event.requestId);
    else if ((event.type === "permission_request" || event.type === "ask_request") && event.request.sessionId === sessionId)
      enqueue(event.request);
  }

  async function submit(item: Review, send: () => Promise<void>) {
    if (busy() || item !== pending()[0] || later()) return;
    const current = generation;
    busy.set(true);
    failed.set(false);
    try {
      await send();
      if (generation === current) resolve(key(item));
    } catch {
      if (generation === current && pending()[0] === item) {
        busy.set(false);
        failed.set(true);
      }
    }
  }

  return { pending, later, processed, busy, failed, reset, receive, restore, submit };
}

export function ReviewDialogs(props: { reviews: ReturnType<typeof createReviews>; client: DroneClient }) {
  const reviews = props.reviews;
  const defer = () => { if (!reviews.busy()) reviews.later.set(true); };
  const position = () => "第 " + (reviews.processed() + 1) + "/" + (reviews.processed() + reviews.pending().length) + " 条";
  return (
    <Each of={reviews.pending().slice(0, 1)} key={key}>
      {entry => {
        const item = entry();
        const ask = "questions" in item;
        const draft = ask ? createAnswerDraft() : undefined;
        const title = ask ? "待确认问题" : "操作审批";
        return (
          <Dialog open={!reviews.later()} testID="review-dialog" backdropTestID="review-backdrop"
            autoFocus={true} animation="none" role={ask ? "dialog" : "alertdialog"}
            accessibilityLabel={title} closeOnBackdropPress={false} closeOnEscape={!reviews.busy()}
            closeOnSwipe={false} onOpenChange={event => { if (!event.open) defer(); }}
            backdropStyle={{ backgroundColor: palette().backdrop }}
            style={{ width: "92%", maxWidth: 540, maxHeight: "94%", alignSelf: "center",
              marginHorizontal: "auto", marginVertical: "auto", backgroundColor: palette().surface,
              top: windowSize().width < 600 ? -44 : 0,
              borderRadius: RADIUS.dialog, borderWidth: 1, borderColor: palette().border,
              padding: windowSize().width < 480 ? 16 : 22, gap: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text style={{ fontSize: 17, color: palette().ink, fontWeight: "600" }}>{title}</Text>
              <Text testID="review-position" style={{ fontSize: 12, color: palette().inkMuted }}>{position()}</Text>
              <View style={{ flex: 1 }} />
              <V2Button testID="review-later" variant="ghost" size="sm" disabled={reviews.busy()} onPress={defer}>稍后</V2Button>
            </View>
            <If when={reviews.failed()}>
              <Text style={{ color: palette().destructive, fontSize: 12 }}>操作未完成，请重试。</Text>
            </If>
            {ask ? (
              <InlineAskCard request={item} draft={draft} busy={reviews.busy()}
                onSubmit={(id, answers) => reviews.submit(item, () => props.client.sessions.respondAsk(id, answers))} />
            ) : (
              <PermissionApprovalCard request={item} busy={reviews.busy()}
                onDecision={(id, decision) => reviews.submit(item, () => props.client.ops.approveAction(id, decision))} />
            )}
          </Dialog>
        );
      }}
    </Each>
  );
}
