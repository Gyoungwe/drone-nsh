import type { DroneClient } from "./types";

export type DroneUpdatesClient = NonNullable<DroneClient["updates"]>;
export type DroneExtensionsClient = NonNullable<DroneClient["extensions"]>;
export type DroneStatusBarClient = NonNullable<DroneClient["statusBar"]>;

export function createUpdatesRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): DroneUpdatesClient {
  return {
    status: () => invoke("updates.status", []),
    check: () => invoke("updates.check", []),
    applyHotUpdate: () => invoke("updates.applyHotUpdate", []),
    upgradeHomebrew: () => invoke("updates.upgradeHomebrew", []),
    setUpdateChannel: (channel) => invoke("updates.setChannel", [channel]),
    restartApp: () => invoke("updates.restartApp", []),
    getInterruptedOnRestart: () => invoke("updates.getInterruptedOnRestart", []),
    clearInterruptedOnRestart: () => invoke("updates.clearInterruptedOnRestart", []),
  };
}

export function createExtensionsRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): DroneExtensionsClient {
  return {
    listBuiltin: (...args) => invoke("extensions.listBuiltin", args),
    listLocal: (...args) => invoke("extensions.listLocal", args),
    addLocal: (...args) => invoke("extensions.addLocal", args),
    removeLocal: (...args) => invoke("extensions.removeLocal", args),
  };
}

export function createStatusBarRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): DroneStatusBarClient {
  return {
    listItems: (...args) => invoke("statusBar.listItems", args),
    quota: (force) => invoke("statusBar.quota", force !== undefined ? [force] : []),
  };
}
