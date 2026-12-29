import { cleanup, Clipboard, effect, type JSX, linkedSignal, Scroll, Text, View, windowSize } from "nsh";
import type { ApproveActionInput, DroneClient, PermissionDecision, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { buildApprovalDisplay } from "./approval-display";
import { ApprovalCodeReviewBox } from "./ApprovalCodeReviewBox";
import { ContextualApprovalCard, sanitizeContextualOptions } from "./ContextualApprovalCard";
import { CredentialGrantInlineCard } from "./CredentialGrantInlineCard";
import { subscribeProposalReceiptForRequest } from "./proposal-receipt-store";
import type { ResourceProposalApplyReceipt } from "./proposal-reload-status";
import { ResourceProposalInlineCard } from "./ResourceProposalInlineCard";
import { isBlockingReviewRequest } from "./review-errors";
import { ct } from "./strings";

export interface PermissionApprovalCardProps {
  readonly request: PermissionRequest;
  readonly client?: DroneClient;
  readonly projectCwd?: string;
  readonly busy?: boolean;
  readonly inline?: boolean;
  readonly shortcutsEnabled?: boolean;
  readonly headerTrailing?: JSX.Element;
  readonly applyReceipt?: ResourceProposalApplyReceipt | null;
  readonly onDismissReceipt?: () => void;
  readonly onDecision: (requestId: string, decision: ApproveActionInput) => void;
}

/** Subscribes to live `resource_proposal_receipt` events bound to `(sessionId, requestId)` and feeds `ResourceProposalInlineCard`. */
function LiveResourceProposalCard(props: PermissionApprovalCardProps) {
  const liveReceipt = linkedSignal<ResourceProposalApplyReceipt | null>(() => {
    void props.request.requestId;
    void props.request.sessionId;
    void props.client;
    return null;
  });
  effect(() => {
    if (props.applyReceipt) return;
    const req = props.request;
    const client = props.client;
    if (!client) return;
    return subscribeProposalReceiptForRequest(client, () => req, (receipt) => {
      liveReceipt.set(receipt);
    });
  });
  return (
    <ResourceProposalInlineCard
      request={props.request}
      busy={props.busy}
      shortcutsEnabled={props.shortcutsEnabled}
      headerTrailing={props.headerTrailing}
      applyReceipt={props.applyReceipt ?? liveReceipt()}
      onDismissReceipt={props.onDismissReceipt}
      onDecision={props.onDecision}
    />
  );
}

/**
 * Thin approval card router & legacy fallback shell (`<= 180L`):
 * - `credential_grant` with `credentialContext` -> `CredentialGrantInlineCard`
 * - contextual `options[]` -> `ContextualApprovalCard`
 * - legacy `PermissionRequest` -> calm fallback card using `ApprovalCodeReviewBox`
 */
export function PermissionApprovalCard(props: PermissionApprovalCardProps) {
  if (props.request.scenario === "credential_grant" && props.request.credentialContext && props.client) {
    return (
      <CredentialGrantInlineCard
        request={props.request}
        client={props.client}
        projectCwd={props.projectCwd}
        busy={props.busy}
        shortcutsEnabled={props.shortcutsEnabled}
        headerTrailing={props.headerTrailing}
        onDecision={props.onDecision}
      />
    );
  }
  if (props.request.scenario === "resource_proposal") {
    return <LiveResourceProposalCard {...props} />;
  }
  if (sanitizeContextualOptions(props.request).length > 0) {
    return (
      <ContextualApprovalCard
        request={props.request}
        busy={props.busy}
        inline={props.inline}
        shortcutsEnabled={props.shortcutsEnabled}
        headerTrailing={props.headerTrailing}
        onDecision={props.onDecision}
      />
    );
  }

  const isZh = () => language() === "zh";
  const model = () => buildApprovalDisplay(props.request, isZh());
  const expanded = linkedSignal(() => { void props.request.requestId; return false; });
  const copiedKey = linkedSignal<string | undefined>(() => { void props.request.requestId; return undefined; });
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  cleanup(() => {
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
  });

  const copyText = (key: string, text: string) => {
    if (!text) return;
    void Clipboard.writeText(text).then(() => {
      if (disposed) return;
      copiedKey.set(key);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => { if (!disposed) copiedKey.set(undefined); }, 1800);
    }).catch(() => {});
  };

  const decide = (decision: PermissionDecision) => props.onDecision(props.request.requestId, decision);
  const outerMaxHeight = () => {
    const h = windowSize().height;
    return Math.max(84, Math.min(props.inline ? Math.floor(h * 0.34) : Math.floor(h * 0.56), Math.floor(h * 0.84) - 252));
  };

  return (
    <View testID={"perm-card-" + props.request.requestId} style={{ gap: SPACE.md, minWidth: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
        <MetaTag
          testID="approval-risk-badge"
          framed={model().riskTone !== "medium"}
          tone={model().riskTone === "high" ? "destructive" : model().riskTone === "medium" ? "warn" : "default"}
        >
          {model().riskLabel}
        </MetaTag>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>{model().actionLabel}</Text>
        <If when={Boolean(model().scopeBadge)}><MetaTag framed tone="default">{model().scopeBadge ?? ""}</MetaTag></If>
        <If when={Boolean(model().secondaryCommand)}>
          <MetaTag testID="approval-secondary-alert" framed tone="warn">{isZh() ? "含补充待审内容" : "Extra payload"}</MetaTag>
        </If>
        <If when={Boolean(model().hasHiddenChars)}>
          <MetaTag testID="approval-hidden-chars-alert" framed tone="warn">{isZh() ? "含控制/双向字符" : "Hidden chars"}</MetaTag>
        </If>
      </View>

      <Scroll testID="approval-description" style={{ maxHeight: outerMaxHeight() }} contentStyle={{ gap: SPACE.mdOptical }}>
        <Text testID="approval-title" style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 22, fontWeight: "600", color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {model().title}
        </Text>
        <If when={model().meta.length > 0}>
          <View testID="approval-meta" style={{ gap: SPACE.smOptical, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle }}>
            <Each of={model().meta} key={(item) => item.key}>
              {(item) => (
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm, minWidth: 0 }}>
                  <Text style={{ width: isZh() ? 58 : 66, flexShrink: 0, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkSubtle }}>{item().label}</Text>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, fontFamily: item().mono ? EDITORIAL_MONO_FONT : undefined, color: item().warn ? palette().warn : palette().ink, userSelect: "text" }}>{item().value}</Text>
                </View>
              )}
            </Each>
          </View>
        </If>
        <If when={Boolean(model().reason)}>
          <View testID="approval-reason" style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>{model().reason ?? ""}</Text>
          </View>
        </If>
        <If when={Boolean(model().command)}>
          <ApprovalCodeReviewBox
            testPrefix="approval-code"
            label={model().commandLabel ?? ""}
            code={model().command ?? ""}
            lineCount={model().commandLines}
            isZh={isZh()}
            expanded={expanded()}
            collapsible={model().isCollapsible}
            copied={copiedKey() === "primary"}
            onToggleExpand={() => expanded.set(!expanded())}
            onCopy={() => copyText("primary", model().command ?? "")}
          />
        </If>
        <If when={Boolean(model().secondaryCommand)}>
          <ApprovalCodeReviewBox
            testPrefix="approval-code-secondary"
            label={model().secondaryCommandLabel ?? ""}
            code={model().secondaryCommand ?? ""}
            lineCount={(model().secondaryCommand ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").length}
            isZh={isZh()}
            expanded={expanded()}
            collapsible={false}
            copied={copiedKey() === "secondary"}
            tone="warn"
            onCopy={() => copyText("secondary", model().secondaryCommand ?? "")}
          />
        </If>
      </Scroll>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.md }}>
        <V2Button variant="destructive" size="sm" testID={"perm-deny-" + props.request.requestId} disabled={props.busy} onPress={() => decide("deny")}>{ct("conv.permDeny")}</V2Button>
        <View style={{ flexGrow: 1 }} />
        <V2Button variant="secondary" size="sm" testID={"perm-once-" + props.request.requestId} disabled={props.busy} onPress={() => decide("once")}>{ct("conv.permOnce")}</V2Button>
        <If when={!props.request.explicit && !isBlockingReviewRequest(props.request) && !model().hostUnresolved}>
          <V2Button variant="secondary" size="sm" testID={"perm-session-" + props.request.requestId} disabled={props.busy} onPress={() => decide("session")}>
            {props.request.sessionScope ? (isZh() ? "本会话允许此主机" : "Allow host for session") : ct("conv.permSession")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
