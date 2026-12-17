import { View } from "nsh";
import type { DroneClient, IntegrationToggleEntry } from "../../client";
import type { McpConnectorItem } from "./mcp-shelf-actions";
import { ResourceAcpShelf } from "./ResourceAcpShelf";
import { ResourceMcpShelf } from "./ResourceMcpShelf";
import { SHELF_GAP } from "./ResourceShelfParts";

export type { McpConnectorItem } from "./mcp-shelf-actions";

export interface AcpMcpSectionProps {
  readonly client: DroneClient;
  readonly integrations: readonly IntegrationToggleEntry[];
  readonly connectors: readonly McpConnectorItem[];
  readonly searchQuery: string;
  readonly onIntegrationsChange: (next: IntegrationToggleEntry[]) => void;
  readonly onConnectorsChange: (next: McpConnectorItem[]) => void;
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogConfirmId?: string;
}

/**
 * Compatibility wrapper: the 资源库 now shows MCP and ACP as separate shelves
 * (`ResourceMcpShelf`, `ResourceAcpShelf`); this stacks both for older hosts.
 */
export function AcpMcpSection(props: AcpMcpSectionProps) {
  return (
    <View testID="settings-tab-integrations" style={{ gap: SHELF_GAP * 2 }}>
      <ResourceAcpShelf
        client={props.client}
        integrations={props.integrations}
        searchQuery={props.searchQuery}
        onIntegrationsChange={props.onIntegrationsChange}
      />
      <ResourceMcpShelf
        client={props.client}
        integrations={props.integrations}
        connectors={props.connectors}
        searchQuery={props.searchQuery}
        onIntegrationsChange={props.onIntegrationsChange}
        onConnectorsChange={props.onConnectorsChange}
        initialCatalogOpen={props.initialCatalogOpen}
        initialCatalogConfirmId={props.initialCatalogConfirmId}
      />
    </View>
  );
}
