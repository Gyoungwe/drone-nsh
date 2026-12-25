import type {
  AppRestartResult,
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  InterruptedOnRestartSnapshot,
  UpdateChannel,
  UpdateCheckResult,
  UpdatePreferencesPatch,
  UpdateSkipInput,
  UpdateStatusSnapshot,
} from "./protocol.generated";

export type UpdatesInvokeFn = <T>(method: string, args: unknown[]) => Promise<T>;

export interface DroneUpdatesClient {
  status(): Promise<UpdateStatusSnapshot>;
  check(): Promise<UpdateCheckResult>;
  applyHotUpdate(): Promise<HotUpdateApplyResult>;
  upgradeHomebrew(): Promise<HomebrewUpgradeResult>;
  setUpdateChannel(channel: UpdateChannel): Promise<UpdateStatusSnapshot>;
  setChannel?(channel: UpdateChannel): Promise<UpdateStatusSnapshot>;
  setPreferences?(patch: UpdatePreferencesPatch): Promise<UpdateStatusSnapshot>;
  skipVersion?(input?: UpdateSkipInput): Promise<UpdateStatusSnapshot>;
  getInterruptedOnRestart?(): Promise<InterruptedOnRestartSnapshot | null>;
  clearInterruptedOnRestart?(): Promise<{ readonly cleared: boolean }>;
  restartApp(): Promise<AppRestartResult>;
}

export function createUpdatesRpcApi(invoke: UpdatesInvokeFn): Required<DroneUpdatesClient> {
  return {
    status: () => invoke("updates.status", []),
    check: () => invoke("updates.check", []),
    applyHotUpdate: () => invoke("updates.applyHotUpdate", []),
    upgradeHomebrew: () => invoke("updates.upgradeHomebrew", []),
    setUpdateChannel: (channel) => invoke("updates.setChannel", [channel]),
    setChannel: (channel) => invoke("updates.setChannel", [channel]),
    setPreferences: (patch) => invoke("updates.setPreferences", [patch]),
    skipVersion: (input) => invoke("updates.skipVersion", input !== undefined ? [input] : []),
    getInterruptedOnRestart: () => invoke("updates.getInterruptedOnRestart", []),
    clearInterruptedOnRestart: () => invoke("updates.clearInterruptedOnRestart", []),
    restartApp: () => invoke("updates.restartApp", []),
  };
}
