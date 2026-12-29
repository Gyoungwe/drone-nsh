import { Text, View } from "nsh";
import type { McpAppRejectedDomainDto } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { sanitizeMcpAppDisplayDomain } from "../../ui-custom/mcp-apps-uri";

export interface McpAppDomainApprovalBarProps {
  readonly pendingDomains: readonly string[];
  readonly rejectedDomains?: readonly McpAppRejectedDomainDto[];
  readonly busy?: boolean;
  readonly onApprove: (domains: readonly string[]) => void;
  readonly onKeepOffline: () => void;
  readonly testID?: string;
}

/**
 * Calm, non-blocking external-domain confirmation strip for L3 MCP App views.
 * Strictly zero cold blue, zero nested box-in-box, zero modal blocking the chat composer.
 */
export function McpAppDomainApprovalBar(props: McpAppDomainApprovalBarProps) {
  const zh = () => language() === "zh";
  const pending = () =>
    props.pendingDomains
      .map((raw) => sanitizeMcpAppDisplayDomain(raw, 120))
      .filter(Boolean);
  const rejectedCount = () => props.rejectedDomains?.length ?? 0;
  const domainTestId = (label: string) =>
    `mcp-app-pending-domain-${label.slice(0, 80).replace(/[^A-Za-z0-9.:/_-]+/g, "_")}`;

  return (
    <If when={pending().length > 0}>
      <View
        testID={props.testID ?? "mcp-app-domain-approval-bar"}
        role="region"
        accessibilityLabel={zh() ? "外网域名访问请求" : "External domain access request"}
        style={{
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.sm,
          gap: SPACE.smOptical,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().warnSurface,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: SPACE.md }}>
          <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
              <UiIcon name="lock" size={14} color={palette().warn} strokeWidth={1.8} />
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: "600",
                  color: palette().ink,
                }}
              >
                {zh() ? "外网域名访问请求" : "External domain access request"}
              </Text>
              <Text
                testID="mcp-app-pending-count"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: palette().inkMuted,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {zh() ? `· ${pending().length} 个待确认` : `· ${pending().length} pending`}
              </Text>
            </View>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                lineHeight: 18,
                color: palette().inkMuted,
              }}
            >
              {zh()
                ? "当前视图默认运行在零外网离线沙箱中。允许后仅开放以下受限域名，不会自动授权本地文件或命令执行。"
                : "This view runs offline by default. Approving only permits network access to the listed domains below and never grants local file or command access."}
            </Text>
          </View>
        </View>

        <View
          testID="mcp-app-pending-domains-list"
          style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: SPACE.smOptical }}
        >
          <Each of={pending()} key={(domain) => domain}>
            {(domain) => (
              <View
                testID={domainTestId(domain())}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: SPACE.xs,
                  maxWidth: "100%",
                  paddingHorizontal: SPACE.sm,
                  paddingVertical: SPACE.xs,
                  borderRadius: RADIUS.tag,
                  borderWidth: 1,
                  borderColor: palette().borderStrong,
                  backgroundColor: palette().canvas,
                }}
              >
                <UiIcon name="globe" size={12} color={palette().warn} strokeWidth={1.7} />
                <Text
                  style={{
                    flexShrink: 1,
                    minWidth: 0,
                    fontFamily: "monospace",
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "500",
                    color: palette().ink,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {domain()}
                </Text>
              </View>
            )}
          </Each>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <V2Button
              variant="primary"
              size="xs"
              busy={Boolean(props.busy)}
              disabled={Boolean(props.busy)}
              testID="mcp-app-approve-domains-btn"
              onPress={() => props.onApprove(pending())}
            >
              {zh() ? "放行并重新加载" : "Allow & reload"}
            </V2Button>
            <V2Button
              variant="secondary"
              size="xs"
              disabled={Boolean(props.busy)}
              testID="mcp-app-keep-offline-btn"
              onPress={props.onKeepOffline}
            >
              {zh() ? "继续纯离线查看" : "Stay offline"}
            </V2Button>
          </View>
          <If when={rejectedCount() > 0}>
            <Text
              testID="mcp-app-rejected-domains-note"
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                color: palette().inkMuted,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {zh()
                ? `已自动拦截 ${rejectedCount()} 个不符合安全策略的域名`
                : `Automatically blocked ${rejectedCount()} disallowed domain(s)`}
            </Text>
          </If>
        </View>
      </View>
    </If>
  );
}
