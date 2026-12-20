import type {
  HarnessConfigClient,
  HarnessConfigGetParams,
  HarnessConfigResetParams,
  HarnessConfigRollbackParams,
  HarnessConfigSaveParams,
  HarnessConfigSnapshot,
} from "./protocol.generated";
import type { DroneClient } from "./types";

export interface DroneClientWithHarnessConfig extends DroneClient {
  readonly harnessConfig?: HarnessConfigClient;
}

export function createHarnessConfigRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): HarnessConfigClient {
  return {
    get: (params: HarnessConfigGetParams = {}) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.get", [params]),
    save: (params: HarnessConfigSaveParams) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.save", [params]),
    reset: (params: HarnessConfigResetParams) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.reset", [params]),
    rollback: (params: HarnessConfigRollbackParams) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.rollback", [params]),
  };
}

export function getHarnessConfigApi(client: DroneClient): HarnessConfigClient | null {
  return (client as DroneClientWithHarnessConfig).harnessConfig ?? null;
}
