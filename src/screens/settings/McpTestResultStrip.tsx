import { Text, View } from "nsh";
import type { McpReloadReceipt, McpServerRefreshResult, McpServerRefreshWithReloadResult } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatMcpReloadReceipt, sanitizeMcpError } from "./mcp-edit-helpers";

/** Result of the last 「测通」 of one MCP server, shown inside that server's own row. */
export interface McpTestResult {
  readonly tone: "ok" | "error" | "warn";
  readonly text: string;
  readonly testedAt?: number;
  readonly reload?: McpReloadReceipt;
}

/** Builds the in-row result line for a refresh / ping response (with sanitized error & reload receipt). */
export function mcpTestResultFromRefresh(
  name: string,
  res: McpServerRefreshResult | McpServerRefreshWithReloadResult,
  isZh: boolean,
): McpTestResult {
  const reload = "reload" in res ? res.reload : undefined;
  if (res.ok) {
    return {
      tone: "ok",
      text: isZh
        ? `连接正常 · 发现 ${res.toolCount} 个工具 · ${res.latencyMs} ms`
        : `Connected · ${res.toolCount} tools · ${res.latencyMs} ms`,
      testedAt: Date.now(),
      ...(reload ? { reload } : {}),
    };
  }
  return {
    tone: "error",
    text: sanitizeMcpError(res.error || (isZh ? `MCP「${name}」测通失败` : `MCP "${name}" ping failed`)),
    testedAt: Date.now(),
    ...(reload ? { reload } : {}),
  };
}

/**
 * Inline result strip under one MCP server row / inspector: a soft tinted line with a dot (ok / warn / error),
 * sanitized diagnostic text, optional reload receipt summary, and a `×` that clears it.
 */
export function McpTestResultStrip(props: {
  readonly serverId: string;
  readonly testing: boolean;
  readonly result: McpTestResult | null;
  readonly reload?: McpReloadReceipt | null;
  readonly onDismiss?: () => void;
}) {
  const isZh = () => language() === "zh";
  const tone = () => (props.testing ? "pending" : props.result?.tone ?? "pending");
  const accent = () =>
    tone() === "ok" ? palette().ok : tone() === "error" ? palette().destructive : tone() === "warn" ? palette().warn : palette().inkSubtle;
  const fill = () =>
    tone() === "ok" ? palette().okSurface : tone() === "error" ? palette().destructiveSurface : tone() === "warn" ? palette().warnSurface : palette().surfaceSubtle;
  const reloadInfo = () => formatMcpReloadReceipt(props.result?.reload ?? props.reload ?? null, isZh());
  const reloadColor = () => {
    const r = reloadInfo();
    if (!r) return palette().inkSubtle;
    return r.tone === "err" ? palette().destructive : r.tone === "warn" ? palette().warn : palette().ok;
  };

  return (
    <If when={props.testing || props.result !== null || reloadInfo() !== null}>
      <View style={{ gap: 4 }}>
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
            <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: accent(), flexShrink: 0 }} />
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
        <If when={!props.testing && reloadInfo() !== null}>
          <View
            testID={`settings-mcp-reload-receipt-${props.serverId}`}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: RADIUS.control,
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <View style={{ width: 5, height: 5, borderRadius: RADIUS.pill, backgroundColor: reloadColor(), flexShrink: 0 }} />
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, color: reloadColor() }}>
              {reloadInfo()!.summary}
            </Text>
          </View>
        </If>
      </View>
    </If>
  );
}
