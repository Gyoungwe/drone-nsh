import { cleanup, effect, type JSX, keymap, linkedSignal, Text, View } from "nsh";
import type { ApproveActionInput, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ApprovalOptionList } from "./approval-option-list";
import {
  formatDeferredOptionLabel,
  formatProposalApplyReceipt,
  isDeferredReloadReceipt,
  type ResourceProposalApplyReceipt,
} from "./proposal-reload-status";
import { resolveResourceProposalOptions, validateResourceProposal } from "./resource-proposal-model";

export interface ResourceProposalInlineCardProps {
  readonly request: PermissionRequest;
  readonly busy?: boolean;
  readonly shortcutsEnabled?: boolean;
  readonly headerTrailing?: JSX.Element;
  readonly applyReceipt?: ResourceProposalApplyReceipt | null;
  readonly onDecision: (requestId: string, decision: ApproveActionInput) => void | Promise<unknown>;
}

/**
 * Quiet Monochrome inline resource proposal card (`<= 210L`):
 * - Non-blocking inline decision positioned above the composer
 * - Covers pack install, local Antigravity sync, capability enable, update, and archive
 * - Fail-safe when context is missing, high-risk, or untrusted (disables one-click approval)
 */
export function ResourceProposalInlineCard(props: ResourceProposalInlineCardProps) {
  const isZh = () => language() === "zh";
  const model = () => validateResourceProposal(props.request, isZh());
  const resolved = () => resolveResourceProposalOptions(props.request, model().proposalType, isZh());
  const isDeferredReload = () => isDeferredReloadReceipt(props.applyReceipt);
  const approveOptions = () => {
    const base = resolved().approveOptions;
    if (!isDeferredReload()) return base;
    return base.map((o) => ({
      ...o,
      label: formatDeferredOptionLabel(o.label, isZh()),
      ...(o.description ? { description: formatDeferredOptionLabel(o.description, isZh()) } : {}),
    }));
  };
  const pickedId = linkedSignal<string | null>(() => { void props.request.requestId; return null; });
  const detailsOpen = linkedSignal(() => { void props.request.requestId; return false; });
  const localBusy = linkedSignal(() => { void props.request.requestId; return false; });
  let disposed = false;
  cleanup(() => { disposed = true; });
  const isBusy = () => Boolean(props.busy || localBusy());

  const selectedApprove = () => {
    const opts = approveOptions();
    const cur = pickedId();
    return (cur && opts.find((o) => o.id === cur)) || opts.find((o) => o.recommended) || opts[0];
  };

  const approvePrimaryLabel = () => {
    if (model().proposalType === "dedup_archive") return isZh() ? "批准并归档旧项" : "Approve & archive";
    if (isDeferredReload()) {
      if (model().proposalType === "update_upstream") return isZh() ? "确认并任务后升级" : "Confirm (updates after task)";
      return isZh() ? "确认并任务后生效" : "Confirm (applies after task)";
    }
    if (model().proposalType === "update_upstream") return isZh() ? "批准并升级" : "Approve & update";
    return isZh() ? "批准并立即生效" : "Approve & apply";
  };

  const dispatchDecision = (decision: ApproveActionInput) => {
    if (disposed || isBusy()) return;
    const reqId = props.request.requestId;
    const result = props.onDecision(reqId, decision);
    if (result && typeof (result as PromiseLike<unknown>).then === "function") {
      localBusy.set(true);
      void Promise.resolve(result).finally(() => {
        if (!disposed && props.request.requestId === reqId) localBusy.set(false);
      });
    }
  };

  const submitApprove = () => {
    const opt = selectedApprove();
    if (!model().trusted || !opt || isBusy()) return;
    dispatchDecision({ optionId: opt.id });
  };
  const submitDenyOnce = () => {
    if (isBusy()) return;
    const denyOpt = resolved().denyOption;
    dispatchDecision(denyOpt ? { optionId: denyOpt.id } : "deny");
  };
  const submitMuteSession = () => {
    if (!model().trusted || isBusy()) return;
    dispatchDecision({ optionId: resolved().dismissOption.id });
  };

  effect(() => {
    if (isBusy() || props.shortcutsEnabled === false) return;
    const m = model();
    const opts = approveOptions();
    const bindings: Record<string, () => void> = {
      escape: () => (m.trusted ? submitMuteSession() : submitDenyOnce()),
    };
    if (m.trusted && opts.length > 0) {
      bindings.enter = submitApprove;
      for (let i = 0; i < Math.min(2, opts.length); i++) {
        const target = opts[i]!;
        bindings[String(i + 1)] = () => pickedId.set(target.id);
      }
    }
    return keymap.bind(bindings, { when: "notEditing" });
  });

  const hasDetails = () => Boolean(model().diffSummary || model().digestSummary || model().archiveTargets.length > 0);
  const receiptBanner = () => formatProposalApplyReceipt(props.applyReceipt, isZh());
  const hasMetaRow = () =>
    Boolean(model().sourceLabel || model().metadataSummary || model().scopeSummary || model().runtimeLabel);

  return (
    <View testID={"resource-proposal-card-" + props.request.requestId} style={{ gap: SPACE.md, minWidth: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, flexShrink: 1, minWidth: 0 }}>
          <UiIcon name={model().icon} size={14} color={model().trusted ? palette().primary : palette().warn} />
          <Text testID="resource-proposal-eyebrow" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: model().trusted ? palette().primary : palette().warn }}>
            {model().eyebrowLabel}
          </Text>
          <If when={Boolean(model().license)}>
            <MetaTag testID="resource-proposal-license" tone={model().licenseUnverified ? "warn" : "default"} style={{ borderWidth: 0, backgroundColor: model().licenseUnverified ? palette().warnSurface : palette().surfaceSubtle }}>
              {model().license ?? ""}
            </MetaTag>
          </If>
          <If when={Boolean(model().securityLabel) && model().trusted}>
            <MetaTag testID="resource-proposal-security" tone="primary" style={{ borderWidth: 0 }}>
              {model().securityLabel ?? ""}
            </MetaTag>
          </If>
          <If when={Boolean(props.request.sessionOnly) && model().trusted}>
            <MetaTag testID="resource-proposal-session-only" tone="default" style={{ borderWidth: 0, backgroundColor: palette().surfaceSubtle }}>
              {isZh() ? "仅本次明确确认" : "Single explicit confirmation"}
            </MetaTag>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexShrink: 0 }}>{props.headerTrailing}</View>
      </View>

      <View style={{ gap: SPACE.xs, minWidth: 0 }}>
        <Text testID="resource-proposal-title" style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 20, fontWeight: "600", color: palette().ink }}>
          {model().title}
        </Text>
        <If when={Boolean(model().reason)}>
          <Text testID="resource-proposal-reason" style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 19, color: palette().inkMuted }}>
            {model().reason}
          </Text>
        </If>
      </View>

      <If when={model().trusted && hasMetaRow()}>
        <View testID="resource-proposal-scope" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
          <If when={Boolean(model().sourceLabel)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>
              {isZh() ? `来源：${model().sourceLabel}` : `Source: ${model().sourceLabel}`}
            </Text>
          </If>
          <If when={Boolean(model().sourceLabel) && Boolean(model().metadataSummary)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
          </If>
          <If when={Boolean(model().metadataSummary)}>
            <Text testID="resource-proposal-metadata" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {model().metadataSummary ?? ""}
            </Text>
          </If>
          <If when={(Boolean(model().sourceLabel) || Boolean(model().metadataSummary)) && Boolean(model().scopeSummary)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
          </If>
          <If when={Boolean(model().scopeSummary)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {model().scopeSummary ?? ""}
            </Text>
          </If>
          <If when={Boolean(model().runtimeLabel)}>
            <MetaTag
              testID="resource-proposal-runtime"
              tone={model().runtimeReady === false ? "warn" : "default"}
              style={{
                borderWidth: 0,
                backgroundColor: model().runtimeReady === false ? palette().warnSurface : palette().surfaceSubtle,
              }}
            >
              {model().runtimeLabel ?? ""}
            </MetaTag>
          </If>
        </View>
      </If>

      <If when={Boolean(receiptBanner())}>
        <InlineBanner
          tone={receiptBanner()?.tone ?? "info"}
          testID="resource-proposal-receipt-banner"
          title={receiptBanner()?.title ?? ""}
        >
          {receiptBanner()?.detail ?? ""}
        </InlineBanner>
      </If>

      <If when={model().trusted && hasDetails()}>
        <View style={{ gap: SPACE.xs }}>
          <PressableRow
            testID={"resource-proposal-details-toggle-" + props.request.requestId}
            accessibilityLabel={detailsOpen() ? (isZh() ? "收起影响明细" : "Hide impact details") : (isZh() ? "查看影响明细" : "Show impact details")}
            radius={RADIUS.tag}
            onPress={() => detailsOpen.set(!detailsOpen())}
            style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: SPACE.xs, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs }}
          >
            <UiIcon name={detailsOpen() ? "chevron-down" : "chevron-right"} size={12} color={palette().inkMuted} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {detailsOpen() ? (isZh() ? "收起明细" : "Hide details") : (isZh() ? "查看影响范围" : "Inspect impact")}
            </Text>
          </PressableRow>
          <If when={detailsOpen()}>
            <View testID="resource-proposal-details-body" style={{ gap: SPACE.xs, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
              <If when={Boolean(model().diffSummary)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().ink }}>{model().diffSummary ?? ""}</Text>
              </If>
              <If when={Boolean(model().digestSummary)}>
                <Text testID="resource-proposal-digest" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>
                  {model().digestSummary ?? ""}
                </Text>
              </If>
              <Each of={model().archiveTargets} key={(item) => item}>
                {(item) => <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>{item()}</Text>}
              </Each>
            </View>
          </If>
        </View>
      </If>

      <If when={!model().trusted}>
        <InlineBanner tone="warn" testID="resource-proposal-failsafe-banner" title={isZh() ? "已启用安全回退保护" : "Safe fallback active"}>
          {model().failReason ?? ""}
        </InlineBanner>
      </If>

      <If when={model().trusted && approveOptions().length > 1}>
        <ApprovalOptionList
          testID={"resource-proposal-scopes-" + props.request.requestId}
          optionTestPrefix="resource-proposal-scope-"
          options={approveOptions()}
          selectedId={selectedApprove()?.id ?? ""}
          isZh={isZh()}
          busy={isBusy()}
          onSelect={(id) => pickedId.set(id)}
        />
      </If>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
        <V2Button testID={"resource-proposal-deny-" + props.request.requestId} variant="secondary" size="sm" disabled={isBusy()} onPress={submitDenyOnce}>
          {isZh() ? "本次拒绝" : "Decline once"}
        </V2Button>
        <If when={model().trusted}>
          <V2Button testID={"resource-proposal-mute-" + props.request.requestId} variant="secondary" size="sm" disabled={isBusy()} onPress={submitMuteSession}>
            {isZh() ? "本会话不再提醒" : "Mute for session"}
          </V2Button>
        </If>
        <View style={{ flex: 1 }} />
        <If when={model().trusted && Boolean(selectedApprove())}>
          <V2Button testID={"resource-proposal-approve-" + props.request.requestId} variant="primary" size="sm" disabled={isBusy() || !selectedApprove()} busy={isBusy()} onPress={submitApprove}>
            {approvePrimaryLabel()}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
