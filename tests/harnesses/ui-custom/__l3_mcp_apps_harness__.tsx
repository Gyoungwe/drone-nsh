import { host, mount, signal, Text, View } from "nsh";
import { SidecarDockPanel } from "../../../src/app/SidecarDockPanel";
import { resetUiOverridesStoreForTests, uiOverridesStore } from "../../../src/app/ui-overrides-store";
import type { DroneAppController } from "../../../src/app/use-drone-app";
import type { ChatMessage, DroneClient, McpAppsCloseParams } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { InlineMcpAppCard } from "../../../src/screens/conversation/InlineMcpAppCard";
import { ToastHost } from "../../../src/primitives/ToastHost";
import { V2Button } from "../../../src/primitives";
import { applyDroneTheme, palette, setDroneThemePreset, SPACE, TYPOGRAPHY, type DroneThemePreset } from "../../../src/theme";
import { mcpAppsStore, resetMcpAppsStoreForTests } from "../../../src/ui-custom/mcp-apps-store";
import { createMockFixtureDriver } from "../../mocks";

applyDroneTheme();

type HarnessMode = "offline" | "approval" | "safemode" | "inline-card" | "unmount";

function L3McpAppsHarness() {
  const params = host.params as {
    mode?: HarnessMode;
    theme?: DroneThemePreset;
    url?: string;
    origin?: string;
  };
  const mode: HarnessMode = params.mode ?? "offline";
  const theme: DroneThemePreset = params.theme === "light-glass" ? "light-glass" : "warm-alabaster";

  setLanguage("zh");
  setDroneThemePreset(theme, { persist: false });
  resetUiOverridesStoreForTests();
  resetMcpAppsStoreForTests();

  const closedLog = signal<string[]>([]);
  const approvedLog = signal<string[]>([]);
  const mounted = signal(true);

  const baseClient = createMockFixtureDriver();
  const origin = params.origin || "http://127.0.0.1:45901";
  const url = params.url || `${origin}/bootstrap`;

  const client: DroneClient = {
    ...baseClient,
    mcpApps: {
      async open(openParams) {
        const id = "mcp-qa-01";
        return {
          instanceId: id,
          panelKey: `sidecar:${id}`,
          serverName: openParams.serverName,
          resourceUri: openParams.resourceUri,
          state: "running",
          url,
          origin,
          bootstrapTicket: "qa-ticket-01",
          csrfToken: "qa-csrf-01",
          bridgeToken: "qa-bridge-01",
          approvedDomains: [],
          pendingApprovalDomains: openParams.offlineMode ? [] : ["https://cdn.rcsb.org", "https://files.rcsb.org"],
          rejectedDomains: [],
          offlineMode: Boolean(openParams.offlineMode),
        };
      },
      async approveDomains(approveParams) {
        approvedLog.update((prev) => [...prev, ...approveParams.domains]);
        return {
          instanceId: approveParams.instanceId,
          approvedDomains: [...approveParams.domains],
          pendingApprovalDomains: [],
          rejectedDomains: [],
          cspHeader: `default-src 'none'; connect-src ${approveParams.domains.join(" ")}`,
        };
      },
      async callBridge(bridgeParams) {
        return { jsonrpc: "2.0", id: bridgeParams.message.id ?? null, result: { ok: true } };
      },
      async close(closeParams: McpAppsCloseParams) {
        closedLog.update((prev) => [...prev, closeParams.instanceId]);
        return { ok: true, instanceId: closeParams.instanceId, closed: true };
      },
    },
  };

  const instanceId = "mcp-qa-01";
  const isApproval = mode === "approval";
  const isSafeMode = mode === "safemode";

  mcpAppsStore.registerMockInstanceForPreview({
    instanceId,
    panelKey: `sidecar:${instanceId}`,
    serverName: "molstar-protein",
    resourceUri: "ui://molstar-protein/pocket-viewer",
    title: "蛋白结合口袋与差异表达交互视图",
    cwd: "/research/lung-gut-atlas",
    sessionId: "sess-lung-gut-01",
    state: "running",
    url,
    origin,
    bootstrapTicket: "qa-ticket-01",
    csrfToken: "qa-csrf-01",
    bridgeToken: "qa-bridge-01",
    approvedDomains: [],
    pendingApprovalDomains: isApproval ? ["https://cdn.rcsb.org", "https://files.rcsb.org"] : [],
    rejectedDomains: isApproval ? [{ domain: "http://127.0.0.1:9000", reason: "Local host blocked" }] : [],
    offlineMode: !isApproval,
    reloadRevision: 0,
  });

  if (isSafeMode) {
    uiOverridesStore.enterSafeMode("cli_flag");
  }

  const fakeApp = {
    client: () => client,
    activeCwd: () => "/research/lung-gut-atlas",
    activeSessionId: () => "sess-lung-gut-01",
  } as unknown as DroneAppController;

  if (mode === "inline-card") {
    const sampleMsg = {
      id: "msg-mcp-inline-1",
      role: "assistant",
      content: "已生成 SARS-CoV-2 Mpro（6LU7）结合口袋交互分析视图。",
      createdAt: Date.now(),
      mcpApps: [
        {
          serverName: "molstar-protein",
          resourceUri: "ui://molstar-protein/pocket-viewer",
          title: "蛋白结合口袋与差异表达交互视图",
        },
      ],
    } as unknown as ChatMessage;
    return (
      <View testID="l3-inline-root" style={{ flex: 1, backgroundColor: palette().canvas, padding: SPACE.xl, gap: SPACE.md }}>
        <InlineMcpAppCard message={sampleMsg} client={client} cwd="/research/lung-gut-atlas" sessionId="sess-lung-gut-01" />
        <ToastHost />
      </View>
    );
  }

  return (
    <View
      testID="l3-mcp-harness-root"
      style={{
        flex: 1,
        backgroundColor: palette().shellBackdrop,
        padding: SPACE.sm,
        gap: SPACE.sm,
      }}
    >
      <If when={mode === "unmount"}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <V2Button testID="l3-toggle-mount-btn" size="xs" variant="secondary" onPress={() => mounted.set(!mounted())}>
            切换卸载
          </V2Button>
          <Text testID="l3-closed-count" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
            {`closed:${closedLog().length}`}
          </Text>
          <Text testID="l3-approved-count" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
            {`approved:${approvedLog().length}`}
          </Text>
        </View>
      </If>
      <View
        style={{
          flex: 1,
          minHeight: 0,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().canvas,
          overflow: "hidden",
        }}
      >
        <If when={mounted()}>
          <SidecarDockPanel instanceId={instanceId} app={fakeApp} testID="l3-sidecar-dock-panel" />
        </If>
      </View>
      <ToastHost />
    </View>
  );
}

mount(L3McpAppsHarness);
