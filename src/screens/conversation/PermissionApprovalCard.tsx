import { Scroll, Text, View, windowSize } from "nsh";
import type { PermissionDecision, PermissionRequest } from "../../client";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ct } from "./strings";

export interface PermissionApprovalCardProps {
  readonly request: PermissionRequest;
  readonly busy?: boolean;
  readonly onDecision: (requestId: string, decision: PermissionDecision) => void;
}

function approvalLabel(action: string) {
  switch (action) {
    case "sbatch_submit": return ct("conv.submitJob");
    case "project_trust": return ct("conv.trustProject");
    case "path": return "文件访问";
    case "command": return "执行命令";
    case "bot-definition": return "助手配置";
    case "tool": return ct("conv.useTool");
    default: return "操作确认";
  }
}

export function PermissionApprovalCard(props: PermissionApprovalCardProps) {
  const request = props.request;
  const risk = request.risk === "high" ? ct("conv.permRiskHigh")
    : request.risk === "medium" ? ct("conv.permRiskMedium") : ct("conv.permRiskLow");
  const decide = (decision: PermissionDecision) => props.onDecision(request.requestId, decision);
  return (
    <View testID={"perm-card-" + request.requestId} style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <MetaTag tone={request.risk === "low" ? "default" : "warn"}>{risk}</MetaTag>
        <Text style={{ fontSize: 13, color: palette().inkMuted }}>{approvalLabel(request.action)}</Text>
      </View>
      <Scroll testID="approval-description" style={{ maxHeight: Math.max(84, windowSize().height * 0.54 - 45) }}
        contentStyle={{ gap: 10 }}>
        <Text style={{ fontSize: 15, lineHeight: 22, fontWeight: "600", color: palette().ink }}>{request.subject}</Text>
        <If when={!!request.notes}>
          <View style={{ padding: 12, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
            <Text style={{ fontSize: 13, lineHeight: 20, color: palette().ink }}>{request.notes}</Text>
          </View>
        </If>
      </Scroll>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6,
        borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 14 }}>
        <V2Button variant="destructive" size="sm" testID={"perm-deny-" + request.requestId}
          disabled={props.busy} onPress={() => decide("deny")}>{ct("conv.permDeny")}</V2Button>
        <View style={{ flexGrow: 1 }} />
        <V2Button variant="secondary" size="sm" testID={"perm-once-" + request.requestId}
          disabled={props.busy} onPress={() => decide("once")}>{ct("conv.permOnce")}</V2Button>
        <If when={!request.explicit}>
          <V2Button variant="secondary" size="sm" testID={"perm-session-" + request.requestId}
            disabled={props.busy} onPress={() => decide("session")}>
            {request.sessionScope ? "本会话允许此主机" : ct("conv.permSession")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
