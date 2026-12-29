import type {
  UiOverridesGetParams,
  UiOverridesResetParams,
  UiOverridesRollbackParams,
  UiOverridesSaveParams,
  UiOverridesSnapshot,
  UiSafeModeStatus,
} from "./protocol.generated";
import type { DroneClient } from "./types";

export interface UiOverridesClient {
  get(params?: UiOverridesGetParams): Promise<UiOverridesSnapshot>;
  save(params: UiOverridesSaveParams): Promise<UiOverridesSnapshot>;
  reset(params: UiOverridesResetParams): Promise<UiOverridesSnapshot>;
  rollback(params: UiOverridesRollbackParams): Promise<UiOverridesSnapshot>;
  safeModeStatus(): Promise<UiSafeModeStatus>;
}

export interface DroneClientWithUiOverrides extends DroneClient {
  readonly uiOverrides?: UiOverridesClient;
}

export function createUiOverridesRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): UiOverridesClient {
  return {
    get: (params: UiOverridesGetParams = {}) =>
      invoke<UiOverridesSnapshot>("uiOverrides.get", [params]),
    save: (params: UiOverridesSaveParams) =>
      invoke<UiOverridesSnapshot>("uiOverrides.save", [params]),
    reset: (params: UiOverridesResetParams) =>
      invoke<UiOverridesSnapshot>("uiOverrides.reset", [params]),
    rollback: (params: UiOverridesRollbackParams) =>
      invoke<UiOverridesSnapshot>("uiOverrides.rollback", [params]),
    safeModeStatus: () => invoke<UiSafeModeStatus>("uiOverrides.safeModeStatus", []),
  };
}

export function getUiOverridesApi(client: DroneClient): UiOverridesClient | null {
  return (client as DroneClientWithUiOverrides).uiOverrides ?? null;
}
