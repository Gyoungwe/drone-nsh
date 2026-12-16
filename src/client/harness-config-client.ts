import type {
  HarnessConfigApi,
  HarnessConfigSnapshot,
  HarnessProjectParams,
  HarnessResetInput,
  HarnessRollbackInput,
  HarnessSaveInput,
} from "./harness-config-types";
import type { DroneClient } from "./types";

export interface DroneClientWithHarnessConfig extends DroneClient {
  readonly harnessConfig?: HarnessConfigApi;
}

export function createHarnessConfigRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): HarnessConfigApi {
  return {
    get: (params: HarnessProjectParams = {}) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.get", [params]),
    save: (params: HarnessSaveInput) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.save", [params]),
    reset: (params: HarnessResetInput) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.reset", [params]),
    rollback: (params: HarnessRollbackInput) =>
      invoke<HarnessConfigSnapshot>("harnessConfig.rollback", [params]),
  };
}

export function getHarnessConfigApi(client: DroneClient): HarnessConfigApi | null {
  return (client as DroneClientWithHarnessConfig).harnessConfig ?? null;
}
