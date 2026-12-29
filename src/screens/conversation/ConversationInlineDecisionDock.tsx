import { effect, keymap, Text, View } from "nsh";
import type { AskRequest, DroneClient, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { sanitizeContextualOptions } from "./ContextualApprovalCard";
import { createAnswerDraft, InlineAskCard } from "./InlineAskCard";
import { PermissionApprovalCard } from "./PermissionApprovalCard";
import {
  type createReviews,
  isBlockingReviewRequest,
  shouldReconcileAfterDecision,
} from "./ReviewDialogs";

type ReviewItem = AskRequest | PermissionRequest;
const reviewKey = (item: ReviewItem) => ("questions" in item ? "ask:" : "permission:") + item.requestId;

export interface ConversationInlineDecisionDockProps {
  readonly reviews: ReturnType<typeof createReviews>;
  readonly client: DroneClient;
  readonly projectCwd?: string;
  readonly active?: boolean;
  readonly focused?: boolean;
}

function hasContextualEscapeHandler(item: ReviewItem): boolean {
  if ("questions" in item) return false;
  if (item.scenario === "resource_proposal") return true;
  if (item.scenario === "credential_grant" && item.credentialContext) {
    return Boolean(item.credentialContext.hasStoredAccount);
  }
  const opts = sanitizeContextualOptions(item);
  return opts.some((o) => o.effect === "deny" || o.shortcut?.toLowerCase() === "esc");
}

/**
 * Non-blocking inline decision dock positioned cleanly above the conversation composer.
 * Hosts low/medium-risk contextual approvals, zero-secret credential grants, legacy non-blocking
 * approvals, and rich clarification `InlineAskCard` without obscuring the composer or blocking
 * scrolling/reading of the assistant response above.
 */
export function ConversationInlineDecisionDock(props: ConversationInlineDecisionDockProps) {
  const { reviews } = props;
  const isZh = () => language() === "zh";
  const askDrafts = new Map<string, ReturnType<typeof createAnswerDraft>>();

  const getOrCreateDraft = (requestId: string) => {
    let existing = askDrafts.get(requestId);
    if (!existing) {
      existing = createAnswerDraft();
      askDrafts.set(requestId, existing);
    }
    return existing;
  };

  effect(() => {
    const activeIds = new Set(
      reviews.pending().filter((item): item is AskRequest => "questions" in item).map((a) => a.requestId),
    );
    for (const id of [...askDrafts.keys()]) {
      if (!activeIds.has(id)) askDrafts.delete(id);
    }
  });

  const inlineItems = () =>
    reviews.later()
      ? []
      : reviews.pending().slice(0, 1).filter((item) => !isBlockingReviewRequest(item));
  const settledReceipt = () => (inlineItems().length === 0 ? reviews.latestProposalReceipt() : null);

  const defer = () => {
    if (!reviews.busy()) reviews.later.set(true);
  };

  const shortcutsActive = () => props.active !== false && props.focused !== false;

  effect(() => {
    const head = inlineItems()[0];
    if (!head || reviews.busy() || !shortcutsActive() || hasContextualEscapeHandler(head)) return;
    return keymap.bind({ escape: defer }, { when: "notEditing" });
  });

  const position = () => {
    const len = reviews.pending().length;
    const total = reviews.processed() + len;
    if (len === 0 || total <= 1) return "";
    const cur = Math.min(reviews.processed() + 1, total);
    return isZh() ? `第 ${cur}/${total} 条` : `${cur} of ${total}`;
  };

  return (
    <If when={inlineItems().length > 0 || Boolean(settledReceipt())}>
      <View testID="conversation-inline-decision-dock" style={{ minWidth: 0 }}>
        <If when={Boolean(settledReceipt())}>
          {() => {
            const entry = settledReceipt();
            if (!entry) return null;
            return (
              <View
                testID="review-receipt-dialog"
                style={{
                  borderRadius: RADIUS.panel,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().canvas,
                  paddingHorizontal: SPACE.lg,
                  paddingVertical: SPACE.md,
                  gap: SPACE.md,
                  minWidth: 0,
                }}
              >
                <PermissionApprovalCard
                  request={entry.request}
                  client={props.client}
                  projectCwd={props.projectCwd}
                  inline={true}
                  shortcutsEnabled={shortcutsActive()}
                  applyReceipt={entry.receipt}
                  onDismissReceipt={() => reviews.dismissProposalReceipt()}
                  onDecision={() => {}}
                />
              </View>
            );
          }}
        </If>
        <Each of={inlineItems()} key={reviewKey}>
          {(entry) => {
            const item = entry();
            const ask = "questions" in item;
            const draft = ask ? getOrCreateDraft(item.requestId) : undefined;
            const isContextual = !ask && (
              item.scenario === "resource_proposal" ||
              (item.scenario === "credential_grant" && Boolean(item.credentialContext)) ||
              sanitizeContextualOptions(item).length > 0
            );
            const headerLabel = () => (ask ? (isZh() ? "待确认问题" : "Questions to confirm") : (isZh() ? "操作审批" : "Action approval"));
            const inlineHeaderTrailing = (
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexShrink: 0 }}>
                <If when={Boolean(position())}>
                  <MetaTag testID="review-position" framed tone="default">
                    {position()}
                  </MetaTag>
                </If>
                <V2Button testID="review-later" variant="ghost" size="xs" disabled={reviews.busy()} onPress={defer}>
                  {isZh() ? "稍后" : "Later"}
                </V2Button>
              </View>
            );
            return (
              <View
                testID="review-dialog"
                style={{
                  borderRadius: RADIUS.panel,
                  borderWidth: 1,
                  borderColor: palette().borderStrong,
                  backgroundColor: palette().canvas,
                  paddingHorizontal: SPACE.lg,
                  paddingVertical: SPACE.md,
                  gap: SPACE.md,
                  minWidth: 0,
                }}
              >
                <If when={!isContextual}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexShrink: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                        {headerLabel()}
                      </Text>
                      <If when={Boolean(position())}>
                        <MetaTag testID="review-position" framed tone="default">
                          {position()}
                        </MetaTag>
                      </If>
                    </View>
                    <V2Button testID="review-later" variant="ghost" size="xs" disabled={reviews.busy()} onPress={defer}>
                      {isZh() ? "稍后" : "Later"}
                    </V2Button>
                  </View>
                </If>

                <If when={Boolean(reviews.errorMessage())}>
                  <Text testID="review-error" role="alert" style={{ color: palette().destructive, fontSize: TYPOGRAPHY.fontSize.xs }}>
                    {reviews.errorMessage() ?? ""}
                  </Text>
                </If>

                {ask ? (
                  <InlineAskCard
                    request={item}
                    draft={draft}
                    busy={reviews.busy()}
                    inline={true}
                    onSubmit={(id, answers) =>
                      reviews.submit(item, () => props.client.sessions.respondAsk(id, answers), { client: props.client })
                    }
                  />
                ) : (
                  <PermissionApprovalCard
                    request={item}
                    client={props.client}
                    projectCwd={props.projectCwd}
                    busy={reviews.busy()}
                    inline={true}
                    shortcutsEnabled={shortcutsActive()}
                    applyReceipt={reviews.getProposalReceipt(item.requestId)}
                    headerTrailing={isContextual ? inlineHeaderTrailing : undefined}
                    onDecision={(id, decision) =>
                      reviews.submit(item, () => props.client.ops.approveAction(id, decision), {
                        client: props.client,
                        reconcileAfter: shouldReconcileAfterDecision(item, decision),
                      })
                    }
                  />
                )}
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
