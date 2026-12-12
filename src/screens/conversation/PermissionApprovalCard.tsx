import { effect, signal, Text, View } from "nsh";
import type { PermissionDecision, PermissionRequest } from "../../client";
import {
  InlineBanner,
  type InlineBannerTone,
  MetaTag,
  StatusChip,
  V2Button,
} from "../../primitives";
import { palette } from "../../theme";
import { ct } from "./strings";

export interface PermissionApprovalCardProps {
  readonly request: PermissionRequest;
  readonly resolvedDecision?: PermissionDecision | null;
  readonly onDecision: (
    requestId: string,
    decision: PermissionDecision,
  ) => Promise<void> | void;
  readonly testID?: string;
}

function approvalLabel(action: string): string {
  switch (action) {
    case "sbatch_submit": return ct("conv.submitJob");
    case "project_trust": return ct("conv.trustProject");
    case "tool": return ct("conv.useTool");
    default: return action;
  }
}

function riskToBannerTone(risk: PermissionRequest["risk"]): InlineBannerTone {
  if (risk === "high") return "err";
  if (risk === "medium") return "warn";
  return "info";
}

function riskTitle(risk: PermissionRequest["risk"]): string {
  if (risk === "high") return ct("conv.permTitleHigh");
  if (risk === "medium") return ct("conv.permTitleMedium");
  return ct("conv.permTitleLow");
}

function riskTagLabel(risk: PermissionRequest["risk"]): string {
  if (risk === "high") return ct("conv.permRiskHigh");
  if (risk === "medium") return ct("conv.permRiskMedium");
  return ct("conv.permRiskLow");
}

function decisionLabel(decision: PermissionDecision): string {
  switch (decision) {
    case "deny":
      return ct("conv.permDeny");
    case "once":
      return ct("conv.permOnce");
    case "session":
      return ct("conv.permSession");
    case "always":
      return ct("conv.permAlways");
  }
}

/**
 * Risk-tiered permission approval card (`low` / `medium` / `high`):
 * - Uses `InlineBanner` for quiet monochrome risk framing.
 * - Exposes Deny / Allow Once / Allow Session (and Allow Always when `!sessionOnly`) via `V2Button`.
 */
export function PermissionApprovalCard(props: PermissionApprovalCardProps) {
  const pending = signal(false);
  const localDecision = signal<PermissionDecision | null>(null);

  effect(() => {
    void props.request.requestId;
    pending.set(false);
    localDecision.set(null);
  });
  const effectiveDecision = () =>
    props.resolvedDecision ?? localDecision();

  const decide = async (decision: PermissionDecision) => {
    if (pending() || effectiveDecision() !== null) return;
    pending.set(true);
    try {
      await props.onDecision(props.request.requestId, decision);
      localDecision.set(decision);
    } finally {
      pending.set(false);
    }
  };

  return (
    <View testID={props.testID ?? `perm-card-${props.request.requestId}`}>
      <InlineBanner
        tone={
          effectiveDecision() === null
            ? riskToBannerTone(props.request.risk)
            : effectiveDecision() === "deny"
              ? "warn"
              : "ok"
        }
        title={riskTitle(props.request.risk)}
      >
        <View style={{ gap: 8, width: "100%" }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <MetaTag tone={props.request.risk === "high" ? "warn" : "default"}>
              {riskTagLabel(props.request.risk)}
            </MetaTag>
            <MetaTag>{approvalLabel(props.request.action)}</MetaTag>
          </View>

          <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink }}>
            {props.request.subject}
          </Text>

          <If when={Boolean(props.request.notes)}>
            <Text style={{ fontSize: 12, color: palette().inkMuted }}>
              {props.request.notes}
            </Text>
          </If>

          <If when={effectiveDecision() === null}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 6,
                paddingTop: 2,
              }}
            >
              <V2Button
                variant="destructive"
                size="sm"
                testID={`perm-deny-${props.request.requestId}`}
                disabled={pending()}
                onPress={() => void decide("deny")}
              >
                {ct("conv.permDeny")}
              </V2Button>
              <V2Button
                variant="secondary"
                size="sm"
                testID={`perm-once-${props.request.requestId}`}
                disabled={pending()}
                onPress={() => void decide("once")}
              >
                {ct("conv.permOnce")}
              </V2Button>
              <V2Button
                variant="primary"
                size="sm"
                testID={`perm-session-${props.request.requestId}`}
                disabled={pending()}
                onPress={() => void decide("session")}
              >
                {ct("conv.permSession")}
              </V2Button>
              <If when={!props.request.sessionOnly}>
                <V2Button
                  variant="ghost"
                  size="sm"
                  testID={`perm-always-${props.request.requestId}`}
                  disabled={pending()}
                  onPress={() => void decide("always")}
                >
                  {ct("conv.permAlways")}
                </V2Button>
              </If>
            </View>
          </If>

          <If when={effectiveDecision() !== null}>
            <StatusChip tone={effectiveDecision() === "deny" ? "warn" : "ok"}>
              {ct("conv.permResolved", {
                decision: decisionLabel(effectiveDecision() ?? "once"),
              })}
            </StatusChip>
          </If>
        </View>
      </InlineBanner>
    </View>
  );
}
