import { mount, signal, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import { ConnectorCatalogModal } from "../../../../src/screens/settings/ConnectorCatalogModal";
import { ResourceMcpMasterDetail } from "../../../../src/screens/settings/ResourceMcpMasterDetail";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette } from "../../../../src/theme";
import type { ScopedIntegrationEntry } from "../../../../src/client";
import type { McpConnectorItem } from "../../../../src/screens/settings/mcp-shelf-actions";

export default function ConnectorCatalogModalHarness() {
  applyDroneTheme();
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const open = signal(false);
  const integrations = signal<ScopedIntegrationEntry[]>([]);
  const connectors = signal<McpConnectorItem[]>([]);
  void client.settings.listIntegrations().then((list) => integrations.set(list));
  void client.settings.listConnectors?.().then((list) => connectors.set(list));

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View style={{ padding: 8, flexDirection: "row" }}>
        <V2Button testID="settings-connectors-discover-btn" size="xs" variant="secondary" onPress={() => open.set(true)}>
          Discover Connectors
        </V2Button>
      </View>
      <ResourceMcpMasterDetail
        client={client}
        integrations={integrations()}
        connectors={connectors()}
        searchQuery=""
        onlyActive={false}
        narrow={false}
        addModalNonce={0}
        onIntegrationsChange={(next) => integrations.set(next)}
        onConnectorsChange={(next) => connectors.set(next)}
        onOpenDiscovery={() => {}}
      />
      <ConnectorCatalogModal
        open={open()}
        client={client}
        onClose={() => open.set(false)}
        onInstalled={async () => {
          integrations.set(await client.settings.listIntegrations());
          connectors.set((await client.settings.listConnectors?.()) ?? []);
        }}
      />
    </View>
  );
}

mount(ConnectorCatalogModalHarness);
