import { Text } from "nsh";
import type { McpStatusSnapshot } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, V2Button } from "../../primitives";
import { palette } from "../../theme";

export type McpBuiltinBannerKind = "restorable" | "project" | "third-party" | "other";

/** Which variant of the `-builtin:mcp` banner applies, or null when built-in MCP is on. */
export function mcpBuiltinBannerKind(status: McpStatusSnapshot | null | undefined): McpBuiltinBannerKind | null {
  if (!status || status.builtinMcpEnabled !== false) return null;
  if (status.thirdPartyMcp) return "third-party";
  if (status.builtinMcpDisabledBy === "project") return "project";
  if (status.builtinMcpDisabledBy === "global") return "restorable";
  return "other";
}

/**
 * Quiet warning at the top of 资源库 › MCP when Pi's built-in MCP is switched off by
 * `-builtin:mcp`: the servers listed below will not load in conversations until it is restored.
 */
export function McpBuiltinBanner(props: {
  readonly status: McpStatusSnapshot | null | undefined;
  readonly restoring: boolean;
  readonly canRestore: boolean;
  readonly onRestore: () => void;
}) {
  const zh = () => language() === "zh";
  const kind = () => mcpBuiltinBannerKind(props.status);
  const detail = () => {
    switch (kind()) {
      case "third-party":
        return zh()
          ? "已由第三方 MCP 扩展接管，为避免冲突不建议恢复内置 MCP。"
          : "A third-party MCP extension has taken over; keep built-in MCP off to avoid conflicts.";
      case "project":
        return zh()
          ? "这是当前项目 .pi/settings.json 里的设置，请在该文件中调整。"
          : "This comes from the current project's .pi/settings.json; change it there.";
      case "restorable":
        return zh() ? "这是 Pi 全局设置里的开关，可一键恢复。" : "This is set in Pi's global settings and can be restored here.";
      default:
        return "";
    }
  };
  return (
    <If when={kind() !== null}>
      <InlineBanner
        testID="resources-mcp-builtin-banner"
        tone="warn"
        title={zh()
          ? "内置 MCP 已被 -builtin:mcp 关闭，当前 MCP 服务器不会在会话中加载"
          : "Built-in MCP is off (-builtin:mcp); these MCP servers will not load in conversations"}
        actions={
          kind() === "restorable" && props.canRestore ? (
            <V2Button
              testID="resources-mcp-builtin-restore"
              variant="secondary"
              size="xs"
              busy={props.restoring}
              disabled={props.restoring}
              onPress={props.onRestore}
            >
              {zh() ? "恢复启用 MCP" : "Restore MCP"}
            </V2Button>
          ) : undefined
        }
      >
        <If when={detail() !== ""}>
          <Text testID="resources-mcp-builtin-detail" style={{ fontSize: 12, lineHeight: 17, color: palette().inkMuted }}>
            {detail()}
          </Text>
        </If>
      </InlineBanner>
    </If>
  );
}
