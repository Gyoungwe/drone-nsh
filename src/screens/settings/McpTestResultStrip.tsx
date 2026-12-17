import { Text, View } from "nsh";
import type { McpServerRefreshResult } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";

/** Result of the last 「测通」 of one MCP server, shown inside that server's own row. */
export interface McpTestResult {
  readonly tone: "ok" | "error" | "warn";
  readonly text: string;
  readonly testedAt?: number;
}

/** Builds the in-row result line for a refresh / ping response. */
export function mcpTestResultFromRefresh(name: string, res: McpServerRefreshResult, isZh: boolean): McpTestResult {
  if (res.ok) {
    return {
      tone: "ok",
      text: isZh
        ? `连接正常 · 发现 ${res.toolCount} 个工具 · ${res.latencyMs} ms`
        : `Connected · ${res.toolCount} tools · ${res.latencyMs} ms`,
      testedAt: Date.now(),
    };
  }
  return {
    tone: "error",
    text: res.error || (isZh ? `MCP「${name}」测通失败` : `MCP "${name}" ping failed`),
    testedAt: Date.now(),
  };
}

/**
 * Inline result strip under one MCP server row: a soft tinted line with a dot (ok / warn / error),
 * the message, and a `×` that clears it. While a test runs it shows a quiet "testing…" line.
 */
export function McpTestResultStrip(props: {
  readonly serverId: string;
  readonly testing: boolean;
  readonly result: McpTestResult | null;
  readonly onDismiss?: () => void;
}) {
  const isZh = () => language() === "zh";
  const tone = () => (props.testing ? "pending" : props.result?.tone ?? "pending");
  const accent = () =>
    tone() === "ok" ? palette().ok : tone() === "error" ? palette().destructive : tone() === "warn" ? palette().warn : palette().inkSubtle;
  const fill = () =>
    tone() === "ok" ? palette().okSurface : tone() === "error" ? palette().destructiveSurface : tone() === "warn" ? palette().warnSurface : palette().surfaceSubtle;

  return (
    <If when={props.testing || props.result !== null}>
      <View
        testID={props.testing ? `settings-mcp-testing-${props.serverId}` : `settings-mcp-ping-status-${props.serverId}`}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: RADIUS.control,
          backgroundColor: fill(),
        }}
      >
        <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: accent() }} />
        <Text
          testID={`settings-mcp-test-result-${props.serverId}`}
          style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 17, color: props.testing ? palette().inkMuted : palette().ink }}
        >
          {props.testing ? (isZh() ? "正在测试连接…" : "Testing connection…") : (props.result?.text ?? "")}
        </Text>
        <If when={!props.testing && Boolean(props.onDismiss)}>
          <V2Button
            testID={`settings-mcp-test-dismiss-${props.serverId}`}
            variant="ghost"
            size="xs"
            iconOnly={true}
            accessibilityLabel={isZh() ? "清除测试结果" : "Clear test result"}
            onPress={() => props.onDismiss?.()}
          >
            <UiIcon name="x" size={11} color={palette().inkMuted} />
          </V2Button>
        </If>
      </View>
    </If>
  );
}
