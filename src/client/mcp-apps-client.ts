import type {
  McpAppJsonRpcResponse,
  McpAppsApproveDomainsParams,
  McpAppsApproveDomainsResult,
  McpAppsCallBridgeParams,
  McpAppsCloseParams,
  McpAppsCloseResult,
  McpAppSessionDto,
  McpAppsOpenParams,
} from "./protocol.generated";
import type { DroneClient } from "./types";

export interface McpAppsClient {
  open(params: McpAppsOpenParams): Promise<McpAppSessionDto>;
  approveDomains(params: McpAppsApproveDomainsParams): Promise<McpAppsApproveDomainsResult>;
  callBridge(params: McpAppsCallBridgeParams): Promise<McpAppJsonRpcResponse>;
  close(params: McpAppsCloseParams): Promise<McpAppsCloseResult>;
}

export interface DroneClientWithMcpApps extends DroneClient {
  readonly mcpApps?: McpAppsClient;
}

export function createMcpAppsRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): McpAppsClient {
  return {
    open: (params: McpAppsOpenParams) => invoke<McpAppSessionDto>("mcpApps.open", [params]),
    approveDomains: (params: McpAppsApproveDomainsParams) =>
      invoke<McpAppsApproveDomainsResult>("mcpApps.approveDomains", [params]),
    callBridge: (params: McpAppsCallBridgeParams) =>
      invoke<McpAppJsonRpcResponse>("mcpApps.callBridge", [params]),
    close: (params: McpAppsCloseParams) => invoke<McpAppsCloseResult>("mcpApps.close", [params]),
  };
}

export function getMcpAppsApi(client: DroneClient): McpAppsClient | null {
  return (client as DroneClientWithMcpApps).mcpApps ?? null;
}
