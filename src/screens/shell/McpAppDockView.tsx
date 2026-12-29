import { cleanup, effect, signal, Text, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { DroneClient, McpAppJsonRpcRequest, McpAppJsonRpcResponse } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { mcpAppsStore, type McpAppInstanceRecord } from "../../ui-custom/mcp-apps-store";
import { LazyArtifactWebView } from "../literature/LazyArtifactWebView";
import { McpAppDomainApprovalBar } from "./McpAppDomainApprovalBar";
import { resolveMcpAppThemeMode } from "./mcp-app-theme-sync";
import { panelKeyFor } from "./panel-registry";
import { workbenchWindowRegistry } from "./workbench-window-registry";

export interface McpAppDockViewProps {
  readonly instanceId: string;
  readonly client: DroneClient;
  readonly onReviewSnippet?: (payload: { readonly text: string; readonly locator?: string }) => void;
  readonly testID?: string;
}

function formatMcpAppTitle(rec: McpAppInstanceRecord | undefined, zh: boolean): string {
  if (!rec) return zh ? "隔离安全窗" : "Isolated Sandbox View";
  if (rec.title) return rec.title;
  const tail = rec.resourceUri.replace(/^ui:\/\//i, "").split("/").filter(Boolean).pop();
  return tail ? `${rec.serverName} · ${tail}` : rec.serverName;
}

/**
 * Single-`<WebView>` L3 MCP App isolated sandbox panel hosted inside `SidecarDockPanel`.
 * Strictly reuses `LazyArtifactWebView` (zero extra `<WebView>` nodes), respects Safe Mode,
 * and enforces explicit user approval before opening any external domain.
 */
export function McpAppDockView(props: McpAppDockViewProps) {
  const blockedNotice = signal<string | null>(null);
  const manualReloadNonce = signal<number>(0);
  const zh = () => language() === "zh";
  const isSafeMode = () => uiOverridesStore.safeMode();
  const record = () => mcpAppsStore.get(props.instanceId);
  const themeMode = () => resolveMcpAppThemeMode();

  // Immediately close active MCP App session if Safe Mode turns on while mounted.
  effect(() => {
    if (isSafeMode() && mcpAppsStore.get(props.instanceId)) {
      void mcpAppsStore.closeAllForSafeMode(props.client);
    }
  });

  // Unmount / Dock tab close cleanup (preserves instance during tear-off/re-dock relocation).
  effect(() => {
    const id = props.instanceId;
    const panelKey = panelKeyFor("sidecar", id);
    cleanup(() => {
      if (!workbenchWindowRegistry.ownerOf(panelKey) && !workbenchWindowRegistry.isPanelRelocating(panelKey)) {
        void mcpAppsStore.close(props.client, id);
      }
    });
  });

  const handleClose = () => {
    void mcpAppsStore.close(props.client, props.instanceId, workbenchWindowRegistry);
  };

  const handleApproveDomains = (domains: readonly string[]) => {
    blockedNotice.set(null);
    void mcpAppsStore.approveDomains(props.client, props.instanceId, domains);
  };

  const handleKeepOffline = () => {
    blockedNotice.set(null);
    void mcpAppsStore.keepOffline(props.client, props.instanceId, workbenchWindowRegistry);
  };

  const handleRefresh = () => {
    blockedNotice.set(null);
    manualReloadNonce.update((n) => n + 1);
  };

  const handleBridgeRequest = (msg: McpAppJsonRpcRequest, reply: (res: McpAppJsonRpcResponse) => void) => {
    void mcpAppsStore.callBridge(props.client, props.instanceId, msg).then(
      (res) => {
        if (res.error && msg.method === "ui/open-link") {
          blockedNotice.set(
            zh() ? "已拦截不安全的外部链接请求（仅允许公网 HTTPS 链接）" : "Blocked unsafe external link request",
          );
        }
        reply(res);
      },
      () => {
        reply({
          jsonrpc: "2.0",
          id: typeof msg.id === "string" || typeof msg.id === "number" ? msg.id : null,
          error: { code: -32000, message: "Bridge call failed" },
        });
      },
    );
  };

  const approvedCount = () => record()?.approvedDomains.length ?? 0;
  const pendingDomains = () => (record()?.offlineMode ? [] : record()?.pendingApprovalDomains ?? []);
  const statusLabel = () => {
    if (isSafeMode()) return zh() ? "安全模式已暂停" : "Paused in Safe Mode";
    const count = approvedCount();
    if (count > 0) return zh() ? `已放行 ${count} 个外网域` : `${count} domain(s) allowed`;
    return zh() ? "离线沙箱 · 零外网" : "Offline sandbox · Zero egress";
  };

  return (
    <View
      testID={props.testID ?? `mcp-app-dock-${props.instanceId}`}
      style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().canvas }}
    >
      <View
        testID="mcp-app-topbar"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.sm,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.sm, minWidth: 0 }}>
          <UiIcon name="lock" size={14} color={approvedCount() > 0 ? palette().warn : palette().primary} strokeWidth={1.7} />
          <Text
            testID="mcp-app-title"
            style={{
              flexShrink: 1,
              minWidth: 0,
              fontSize: TYPOGRAPHY.fontSize.sm,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {formatMcpAppTitle(record(), zh())}
          </Text>
          <MetaTag
            testID="mcp-app-network-badge"
            tone={isSafeMode() ? "warn" : approvedCount() > 0 ? "warn" : "ok"}
          >
            {statusLabel()}
          </MetaTag>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
          <If when={!isSafeMode() && approvedCount() > 0}>
            <V2Button
              variant="ghost"
              size="xs"
              testID="mcp-app-switch-offline-btn"
              onPress={handleKeepOffline}
            >
              {zh() ? "切回纯离线" : "Switch offline"}
            </V2Button>
          </If>
          <If when={!isSafeMode() && Boolean(record()?.url)}>
            <V2Button
              variant="ghost"
              size="xs"
              testID="mcp-app-refresh-btn"
              onPress={handleRefresh}
            >
              {zh() ? "刷新" : "Refresh"}
            </V2Button>
          </If>
          <V2Button
            variant="secondary"
            size="xs"
            testID="mcp-app-close-btn"
            onPress={handleClose}
          >
            {zh() ? "关闭" : "Close"}
          </V2Button>
        </View>
      </View>

      <If when={isSafeMode()}>
        <View
          testID="mcp-app-safemode-card"
          style={{
            flex: 1,
            padding: SPACE.xl,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <View
            style={{
              maxWidth: 460,
              width: "100%",
              padding: SPACE.lg,
              gap: SPACE.md,
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
              <UiIcon name="lock" size={16} color={palette().warn} strokeWidth={1.8} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
                {zh() ? "安全模式已暂停外部交互视图" : "External interactive views paused in Safe Mode"}
              </Text>
            </View>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
              {zh()
                ? "为保障基础工作台稳定运行，安全模式下不会加载外部交互视图，也不会发起外网或工具调用。退出安全模式后可重新打开。"
                : "To keep the core workbench stable, external interactive views are paused in Safe Mode and make no network or tool requests. Exit Safe Mode to reopen."}
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <V2Button variant="secondary" size="xs" testID="mcp-app-safemode-close-btn" onPress={handleClose}>
                {zh() ? "关闭面板" : "Close panel"}
              </V2Button>
            </View>
          </View>
        </View>
      </If>

      <If when={!isSafeMode() && pendingDomains().length > 0}>
        <McpAppDomainApprovalBar
          pendingDomains={pendingDomains()}
          rejectedDomains={record()?.rejectedDomains}
          busy={mcpAppsStore.approving()}
          onApprove={handleApproveDomains}
          onKeepOffline={handleKeepOffline}
        />
      </If>

      <If when={!isSafeMode() && Boolean(blockedNotice())}>
        <View style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm }}>
          <InlineBanner
            tone="warn"
            testID="mcp-app-blocked-notice"
            title={zh() ? "已拦截安全受限请求" : "Blocked restricted request"}
            actions={
              <V2Button size="xs" variant="ghost" onPress={() => blockedNotice.set(null)}>
                {zh() ? "知道了" : "Dismiss"}
              </V2Button>
            }
          >
            {blockedNotice() ?? ""}
          </InlineBanner>
        </View>
      </If>

      <If when={!isSafeMode() && !record()}>
        <View testID="mcp-app-closed-placeholder" style={{ flex: 1, padding: SPACE.xl, gap: SPACE.md, justifyContent: "center", alignItems: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {zh() ? "隔离安全窗已关闭" : "Isolated view closed"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, textAlign: "center" }}>
            {zh() ? "如需继续查看，请从对话卡片或工具结果重新打开该视图。" : "Reopen the view from the conversation card to continue."}
          </Text>
          <V2Button variant="secondary" size="sm" testID="mcp-app-closed-dismiss-btn" onPress={handleClose}>
            {zh() ? "关闭面板" : "Close panel"}
          </V2Button>
        </View>
      </If>

      <If when={!isSafeMode() && Boolean(record()?.url && record()?.origin)}>
        <LazyArtifactWebView
          open={true}
          kind="sidecar"
          hideHeader={true}
          frameless={true}
          hideLoadingBar={Boolean(record()?.url && record()?.state === "running")}
          fillHeight={true}
          title={formatMcpAppTitle(record(), zh())}
          error={record()?.error ?? null}
          sidecar={{
            url: record()!.url,
            origin: record()!.origin,
            instanceId: record()!.instanceId,
            bootstrapTicket: record()!.bootstrapTicket,
            csrfToken: record()!.csrfToken,
            themeMode: themeMode(),
            reloadNonce: (record()?.reloadRevision ?? 0) + manualReloadNonce(),
            onReviewSnippet: props.onReviewSnippet,
            onMcpBridgeRequest: handleBridgeRequest,
            onBlockedNavigation: (detail) => blockedNotice.set(detail),
            onBootstrapConsumed: () => mcpAppsStore.consumeBootstrapTicket(props.instanceId),
          }}
          onClose={handleClose}
          testID={`mcp-app-webview-${props.instanceId}`}
        />
      </If>
    </View>
  );
}
